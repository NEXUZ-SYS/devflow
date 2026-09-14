// tests/integration/test-progress-cli.mjs — CLI local do Progresso (ADR-015).
// SAFETY: repositórios em tmpdir, com HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appendEvent, readEvents } from "../../scripts/lib/progress-ledger.mjs";
import { withoutInheritedGitEnv } from "../helpers/git-env.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const HOME = mkdtempSync(join(tmpdir(), "pc-home-"));
const ENV = {
  ...withoutInheritedGitEnv(), HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();

function repo(yaml = ON) {
  const d = mkdtempSync(join(tmpdir(), "pc-repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), yaml);
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  g(d, "checkout", "-q", "-b", "feat/x");
  return d;
}
const cli = (d, ...args) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8" });
function prevc(d, project) {
  mkdirSync(join(d, ".context/runtime/workflows"), { recursive: true });
  writeFileSync(join(d, ".context/runtime/workflows/prevc.json"), JSON.stringify({ status: { project, phases: {} } }));
}
function commitObserved(d, f, msg) {
  writeFileSync(join(d, f), `${f}\n`); g(d, "add", "-A"); g(d, "commit", "-q", "-m", msg);
  const h = g(d, "rev-parse", "HEAD");
  appendEvent(d, { ev: "observed", hash: h, branch: "feat/x" }); // no lugar do git hook
  return h;
}

describe("progress-cli local", () => {
  it("enrich resolve hash curto e grava; fase inválida sai 1 e não grava", () => {
    const d = repo();
    const h = g(d, "rev-parse", "HEAD");
    assert.equal(cli(d, "enrich", `--hash=${h.slice(0, 9)}`, "--workflow=wf-x", "--phase=E", "--scale=large").status, 0);
    const e = readEvents(d).find((x) => x.ev === "enrich");
    assert.deepEqual([e.hash, e.workflow, e.phase, e.scale, e.branch], [h, "wf-x", "E", "LARGE", "feat/x"]);
    assert.equal(cli(d, "enrich", `--hash=${h}`, "--workflow=wf-x", "--phase=Z").status, 1);
    assert.equal(readEvents(d).filter((x) => x.ev === "enrich").length, 1);
  });

  it("tracker desligado: comandos de escrita saem 1", () => {
    const d = repo("git:\n  strategy: branch-flow\n");
    const r = cli(d, "note", "--title=Pesquisa");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /tracker desligado/);
  });

  it("note vira Progresso pendente no status", () => {
    const d = repo();
    assert.equal(cli(d, "note", "--title=Investigação do bug", "--body=reproduzido em staging").status, 0);
    const s = JSON.parse(cli(d, "status").stdout);
    assert.equal(s.pending, 1);
    assert.equal(s.byBranch["feat/x"].pending, 1);
  });

  it("comando desconhecido (inclusive __proto__) sai 2", () => {
    assert.equal(cli(repo(), "hack").status, 2);
    assert.equal(cli(repo(), "__proto__").status, 2);
  });

  it("de dentro de uma worktree, a nota cai no ledger da árvore principal", () => {
    const d = repo();
    const wt = join(mkdtempSync(join(tmpdir(), "pc-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "feat/wt");
    assert.equal(cli(wt, "note", "--title=Da worktree").status, 0);
    assert.equal(readEvents(d).find((e) => e.ev === "note")?.branch, "feat/wt");
    assert.equal(existsSync(join(wt, ".context/runtime/progress")), false);
  });

  it("runtime versionado: recusa ler e escrever; enrich-auto só devolve ok:false", () => {
    const d = repo();
    commitObserved(d, "a.txt", "feat: a");
    g(d, "add", "-f", ".context/runtime/progress/ledger.jsonl");
    const r = cli(d, "status");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /versionado/);
    assert.equal(JSON.parse(cli(d, "enrich-auto").stdout).ok, false);
  });

  it("layout não suportado (bare + worktree): exit 1 com a explicação", () => {
    const d = repo();
    const bare = join(mkdtempSync(join(tmpdir(), "pc-bare-")), "b.git");
    execFileSync("git", ["clone", "-q", "--bare", d, bare], { env: ENV });
    const wt = join(mkdtempSync(join(tmpdir(), "pc-bwt-")), "wt");
    execFileSync("git", ["-C", bare, "worktree", "add", "-q", wt, "feat/x"], { env: ENV, stdio: "ignore" });
    const r = cli(wt, "note", "--title=x");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /layout de repositório não suportado/);
  });

  it("symlink no caminho do ledger: exit 1, nada escrito fora", () => {
    const d = repo();
    const fora = mkdtempSync(join(tmpdir(), "pc-fora-"));
    mkdirSync(join(d, ".context/runtime"), { recursive: true });
    symlinkSync(fora, join(d, ".context/runtime/progress"));
    const r = cli(d, "note", "--title=x");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink/);
    assert.equal(existsSync(join(fora, "ledger.jsonl")), false);
  });

  it("enrich-auto: HEAD observado e recente + workflow ativo → enrich; segunda vez não repete", () => {
    const d = repo();
    prevc(d, { name: "wf-x", scale: "Medium", current_phase: "E" });
    const h = commitObserved(d, "a.txt", "feat: a");
    const r = cli(d, "enrich-auto");
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).ok, true);
    const e = readEvents(d).find((x) => x.ev === "enrich");
    assert.deepEqual([e.hash, e.workflow, e.phase, e.scale], [h, "wf-x", "E", "MEDIUM"]);
    assert.equal(JSON.parse(cli(d, "enrich-auto").stdout).reason, "já enriquecido");
    assert.equal(readEvents(d).filter((x) => x.ev === "enrich").length, 1);
  });

  it("enrich-auto não enriquece: HEAD não observado, sem workflow, nome fora da allowlist ou commit antigo", () => {
    const d = repo();
    prevc(d, { name: "wf-x", scale: "Medium", current_phase: "E" });
    writeFileSync(join(d, "n.txt"), "n\n"); g(d, "add", "-A"); g(d, "commit", "-q", "-m", "feat: sem hook");
    assert.match(JSON.parse(cli(d, "enrich-auto").stdout).reason, /não observado/);
    const semWf = repo();
    commitObserved(semWf, "a.txt", "feat: a");
    assert.equal(JSON.parse(cli(semWf, "enrich-auto").stdout).reason, "sem workflow PREVC");
    prevc(d, { name: "wf; rm -rf /", scale: "Medium", current_phase: "E" });
    commitObserved(d, "b.txt", "feat: b");
    assert.equal(JSON.parse(cli(d, "enrich-auto").stdout).reason, "workflow fora da allowlist");
    prevc(d, { name: "wf-x", scale: "Medium", current_phase: "E" });
    writeFileSync(join(d, "c.txt"), "c\n"); g(d, "add", "-A");
    execFileSync("git", ["-C", d, "commit", "-q", "-m", "feat: c"], { env: { ...ENV, GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" } });
    appendEvent(d, { ev: "observed", hash: g(d, "rev-parse", "HEAD"), branch: "feat/x" });
    assert.equal(JSON.parse(cli(d, "enrich-auto").stdout).reason, "HEAD não é recente");
    assert.equal(readEvents(d).filter((x) => x.ev === "enrich").length, 0);
  });

  it("mcp-servers lista só nomes e marca os fora do charset", () => {
    const d = repo();
    writeFileSync(join(d, ".mcp.json"), JSON.stringify({ mcpServers: {
      "MCP_interno": { type: "http", url: "https://segredo.example/mcp?token=abc" },
      "odoo interno": { type: "http", url: "https://x.example" },
    } }));
    const r = cli(d, "mcp-servers");
    assert.equal(r.status, 0);
    assert.deepEqual(JSON.parse(r.stdout).servers, [{ name: "MCP_interno", valid: true }, { name: "odoo interno", valid: false }]);
    assert.doesNotMatch(r.stdout, /segredo|token|https/);
  });

  // Achado I3 (rodada 1): HEAD destacado faz `git branch --show-current` sair vazio; opt("")
  // tratava --branch= vazio igual a "sem filtro", incluindo outras branches no lote sem aviso.
  it("--branch vazio (--branch=) é recusado em sync-plan e on-finish; sem a flag segue sem filtro", () => {
    const d = repo();
    commitObserved(d, "a.txt", "feat: a");
    const r1 = cli(d, "sync-plan", "--branch=");
    assert.notEqual(r1.status, 0, "sync-plan --branch= deveria falhar");
    assert.match(r1.stderr, /--branch/);
    const r2 = cli(d, "on-finish", "--branch=");
    assert.notEqual(r2.status, 0, "on-finish --branch= deveria falhar");
    assert.match(r2.stderr, /--branch/);
    const r3 = cli(d, "sync-plan");
    assert.equal(r3.status, 0, r3.stderr);
  });
});

// --- Correção — rodada 1: flag nua (boolean `true`) engolindo texto do usuário via String(...) ---
describe("progress-cli local — correção rodada 1 (validação de entrada)", () => {
  it("note com --title nua (sem valor) falha com erro de uso; nada é gravado", () => {
    const d = repo();
    const r = cli(d, "note", "--title");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--title/);
    assert.doesNotMatch(r.stderr, /evento inválido/);
    assert.equal(readEvents(d).filter((e) => e.ev === "note").length, 0);
  });

  it("note --title=<texto> grava o título exato, nunca 'true'", () => {
    const d = repo();
    assert.equal(cli(d, "note", "--title=Investigação do bug de pagamento").status, 0);
    const e = readEvents(d).find((x) => x.ev === "note");
    assert.equal(e.title, "Investigação do bug de pagamento");
  });

  it("note com --body nua (sem valor) falha com erro de uso; nada é gravado", () => {
    const d = repo();
    const r = cli(d, "note", "--title=x", "--body");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--body/);
    assert.equal(readEvents(d).filter((e) => e.ev === "note").length, 0);
  });

  it("enrich com --workflow nua falha com erro de uso, não 'evento inválido'", () => {
    const d = repo();
    const h = g(d, "rev-parse", "HEAD");
    const r = cli(d, "enrich", `--hash=${h}`, "--workflow", "--phase=E");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--workflow inválido/);
    assert.doesNotMatch(r.stderr, /evento inválido/);
    assert.equal(readEvents(d).filter((x) => x.ev === "enrich").length, 0);
  });

  it("enrich com --contract nua falha com erro de uso, não 'evento inválido'", () => {
    const d = repo();
    const h = g(d, "rev-parse", "HEAD");
    const r = cli(d, "enrich", `--hash=${h}`, "--workflow=wf-x", "--phase=E", "--contract");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--contract inválido/);
    assert.doesNotMatch(r.stderr, /evento inválido/);
  });

  it("milestone e daily gravam corretamente", () => {
    const d = repo();
    assert.equal(cli(d, "milestone", "--title=Release 1.0").status, 0);
    assert.equal(cli(d, "daily", "--title=Resumo do dia", "--body=nada relevante").status, 0);
    const events = readEvents(d);
    assert.ok(events.some((e) => e.ev === "milestone" && e.title === "Release 1.0"));
    assert.ok(events.some((e) => e.ev === "daily" && e.title === "Resumo do dia" && e.body === "nada relevante"));
  });

  it("título acima de 200 e corpo acima de 4000 caracteres são recusados", () => {
    const d = repo();
    assert.equal(cli(d, "note", `--title=${"a".repeat(201)}`).status, 1);
    const r = cli(d, "note", `--title=${"b".repeat(200)}`, `--body=${"c".repeat(4001)}`);
    assert.equal(r.status, 1);
    assert.equal(readEvents(d).filter((e) => e.ev === "note").length, 0);
  });

  it("enrich-auto: nome do workflow não-string (prevc.json forjado) não vira 'Error' — allowlist recusa direto", () => {
    const d = repo();
    prevc(d, { name: 123, scale: "Medium", current_phase: "E" });
    commitObserved(d, "a.txt", "feat: a");
    const r = cli(d, "enrich-auto");
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).reason, "workflow fora da allowlist");
  });
});

// --- Task 18b: abort na CLI (validação de entrada e tracker desligado) ---
describe("progress-cli abort — Task 18b", () => {
  it("abort com --plan ausente, nu, vazio ou fora do formato sai 1 e não grava", () => {
    const d = repo();
    const casos = [
      [[], /--plan obrigatório/],
      [["--plan"], /--plan obrigatório/],
      [["--plan="], /--plan obrigatório/],
      [["--plan=xyz"], /--plan inválido/],
      [["--plan=0123456789ABCDEF"], /--plan inválido/],
    ];
    for (const [args, re] of casos) {
      const r = cli(d, "abort", ...args);
      assert.equal(r.status, 1, `${JSON.stringify(args)}: ${r.stderr}`);
      assert.match(r.stderr, re, JSON.stringify(args));
    }
    assert.equal(readEvents(d).length, 0, "nada gravado no ledger");
  });

  it("abort com o tracker desligado recusa como os demais comandos de escrita, sem gravar", () => {
    const d = repo("git:\n  strategy: branch-flow\n");
    const r = cli(d, "abort", "--plan=0123456789abcdef");
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /tracker desligado/);
    assert.equal(readEvents(d).length, 0);
  });
});
