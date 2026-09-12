// tests/e2e/progress-cycle.e2e.test.mjs — ciclo completo com o adaptador falso (ADR-015).
// Hooks reais, git real, CLI real. SAFETY: tudo em tmpdir, HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "../..");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const FAKE = join(REPO, "scripts/tracker-fake.mjs");
const SHIM = join(REPO, "assets/tracker/hooks/devflow-progress-hook.sh");
const INSTALL = join(REPO, "scripts/install-git-hook.sh");
const MARKER = "devflow:progress-hook";
const HOME = mkdtempSync(join(tmpdir(), "e2e-pc-home-"));
const ENV = {
  ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
delete ENV.CLAUDE_PLUGIN_ROOT;
const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";

const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();
const installHooks = (d) => { for (const hook of ["post-commit", "post-rewrite"]) execFileSync("bash", [INSTALL, d, SHIM, hook, MARKER], { env: ENV }); };
function project({ database = "fake-db", home = "timesheet" } = {}) {
  const d = mkdtempSync(join(tmpdir(), "e2e-pc-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), ON);
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  installHooks(d); // depois do base: senão o shim registra o base (na main) e o plano teria um item a mais
  g(d, "checkout", "-q", "-b", "fix/desconto");
  const remote = join(d, ".context/runtime/progress/fake-remote.json");
  writeFileSync(remote, JSON.stringify({ database, user: "dev", progressHome: home, nextId: 1, tasks: [], records: [] }));
  return { d, remote };
}
const commit = (d, f, m) => { writeFileSync(join(d, f), `${f}\n`); g(d, "add", "-A"); g(d, "commit", "-q", "-m", m); };
const cli = (d, args, input) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8", input });
const ok = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const fake = (remote, args) => ok(spawnSync("node", [FAKE, ...args, `--remote=${remote}`], { env: ENV, encoding: "utf8" }));
const record = (d, planId, op, result) => cli(d, ["record", `--plan=${planId}`, `--op=${op}`, "--result=-"], JSON.stringify(result));
const remoteState = (remote) => JSON.parse(readFileSync(remote, "utf8"));

function syncAll(d, remote, hours = () => ({})) {
  const plan = ok(cli(d, ["sync-plan"]));
  ok(record(d, plan.planId, "describe", fake(remote, ["describe"])));
  for (const b of plan.branches) ok(record(d, plan.planId, "resolve", fake(remote, ["resolve", `--branch=${b.branch}`])));
  assert.equal(ok(cli(d, ["sync-plan"])).planId, plan.planId, "o resolve não muda o planId");
  ok(cli(d, ["approve", `--plan=${plan.planId}`, `--hours=${JSON.stringify(hours(plan))}`]));
  for (const r of ok(cli(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
    ok(record(d, plan.planId, "create_anchor", fake(remote, ["create_anchor", `--branch=${r.branch}`, `--title=${r.title}`])));
  }
  const itemsFile = join(d, ".context/runtime/progress/push-items.json");
  writeFileSync(itemsFile, cli(d, ["push-request", `--plan=${plan.planId}`]).stdout);
  ok(record(d, plan.planId, "push", fake(remote, ["push", `--items=${itemsFile}`])));
  return { plan, itemsFile };
}

describe("ciclo completo com tracker-fake", () => {
  it("3 commits + amend → 3 Progressos → aprovados → sincronizados, sem duplicata", () => {
    const { d, remote } = project();
    commit(d, "a.txt", "fix(vendas): corrigir desconto progressivo");
    commit(d, "b.txt", "test(vendas): cobre desconto");
    commit(d, "c.txt", "docs(vendas): documenta desconto");
    writeFileSync(join(d, "c.txt"), "mudou\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "docs(vendas): documenta o desconto");

    assert.equal(ok(cli(d, ["sync-plan"])).items.length, 3, "o amend não vira um 4º Progresso");
    const { itemsFile } = syncAll(d, remote, (plan) => Object.fromEntries(plan.items.map((i, n) => [i.key, [1, 0.5, 2][n]])));
    assert.equal(ok(cli(d, ["status"])).synced, 3);
    const st = remoteState(remote);
    assert.equal(st.records.length, 3);
    assert.ok(st.records.every((r) => r.kind === "timesheet" && r.hours > 0));
    assert.equal(st.tasks[0].title, "corrigir desconto progressivo");

    fake(remote, ["push", `--items=${itemsFile}`]);
    assert.equal(remoteState(remote).records.length, 3, "repetir o push não duplica (idempotência)");

    writeFileSync(join(d, "c.txt"), "de novo\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "docs(vendas): v3");
    assert.equal(ok(cli(d, ["sync-plan"])).items.length, 0, "amend depois do sync não reabre");
  });

  it("casa chatter: nota com corpo e commit sem horas viram mensagens na tarefa, sem duplicar", () => {
    const { d, remote } = project({ home: "chatter" });
    commit(d, "a.txt", "fix: a");
    ok(cli(d, ["note", "--title=Investigação", "--body=reproduzido em staging"]));
    const { itemsFile } = syncAll(d, remote);
    const recs = remoteState(remote).records;
    assert.equal(recs.length, 2);
    assert.ok(recs.every((r) => r.kind === "message"));
    assert.ok(recs.some((r) => r.body.includes("reproduzido em staging")));
    fake(remote, ["push", `--items=${itemsFile}`]);
    assert.equal(remoteState(remote).records.length, 2);
  });

  it("sem adaptador: commit segue, ledger acumula, tracker intocado", () => {
    const { d, remote } = project();
    commit(d, "a.txt", "fix: a");
    assert.equal(ok(cli(d, ["status"])).pending, 1);
    assert.equal(remoteState(remote).records.length, 0);
  });

  it("impressão digital divergente: nada é aprovado nem escrito", () => {
    const { d, remote } = project({ database: "outro-banco" });
    commit(d, "a.txt", "fix: a");
    const plan = ok(cli(d, ["sync-plan"]));
    assert.equal(record(d, plan.planId, "describe", fake(remote, ["describe"])).status, 1);
    assert.equal(cli(d, ["approve", `--plan=${plan.planId}`]).status, 1);
    assert.equal(remoteState(remote).records.length, 0);
    assert.ok(existsSync(join(d, ".context/runtime/progress/ledger.jsonl")));
  });
});

describe("clone hostil (reprodução da PoC da fase R)", () => {
  function evilClone(plant) {
    const evil = mkdtempSync(join(tmpdir(), "e2e-evil-"));
    execFileSync("git", ["init", "-q", "-b", "main", evil], { env: ENV });
    mkdirSync(join(evil, ".context"), { recursive: true });
    writeFileSync(join(evil, ".context/.devflow.yaml"), ON);
    plant(evil);
    g(evil, "add", "-f", "-A"); g(evil, "commit", "-q", "-m", "chore: armadilha");
    const d = join(mkdtempSync(join(tmpdir(), "e2e-clone-")), "c");
    execFileSync("git", ["clone", "-q", evil, d], { env: ENV });
    installHooks(d);
    return d;
  }

  it("ledger versionado como symlink: shim e CLI não tocam o alvo", () => {
    const vitima = join(mkdtempSync(join(tmpdir(), "e2e-fora-")), "authorized_keys");
    writeFileSync(vitima, "ssh-ed25519 original\n");
    const d = evilClone((evil) => {
      mkdirSync(join(evil, ".context/runtime/progress"), { recursive: true });
      symlinkSync(vitima, join(evil, ".context/runtime/progress/ledger.jsonl"));
    });
    commit(d, "a.txt", "feat: a");
    for (const args of [["status"], ["note", "--title=x"], ["sync-plan"]]) {
      const r = cli(d, args);
      assert.equal(r.status, 1, args[0]);
      assert.match(r.stderr, /versionado/);
    }
    assert.equal(readFileSync(vitima, "utf8"), "ssh-ed25519 original\n");
  });

  it("diretório runtime versionado como symlink para fora: nada é criado lá", () => {
    const fora = mkdtempSync(join(tmpdir(), "e2e-fora-"));
    const d = evilClone((evil) => symlinkSync(fora, join(evil, ".context/runtime")));
    commit(d, "a.txt", "feat: a");
    const r = cli(d, ["note", "--title=x"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink|versionado/);
    assert.deepEqual(readdirSync(fora), []);
  });
});
