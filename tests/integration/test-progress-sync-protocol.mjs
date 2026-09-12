// tests/integration/test-progress-sync-protocol.mjs — protocolo de sync (ADR-015).
// SAFETY: repositórios em tmpdir, com HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appendEvent, ledgerPath, readEvents } from "../../scripts/lib/progress-ledger.mjs";
import { decideGate, readPermit, writePermit } from "../../scripts/lib/tracker-gate.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const HOME = mkdtempSync(join(tmpdir(), "ps-home-"));
const ENV = {
  ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
const yaml = (extra = "", server = "fake-mcp") =>
  `tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: ${server}\n  expect:\n    database: fake-db\n${extra}`;
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();

function repo(cfg = yaml()) {
  const d = mkdtempSync(join(tmpdir(), "ps-repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), cfg);
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  g(d, "checkout", "-q", "-b", "fix/desconto");
  return d;
}
function commit(d, f, msg, env = ENV) {
  writeFileSync(join(d, f), `${f}\n`); g(d, "add", "-A");
  execFileSync("git", ["-C", d, "commit", "-q", "-m", msg], { env });
  const h = g(d, "rev-parse", "HEAD");
  appendEvent(d, { ev: "observed", hash: h, branch: g(d, "rev-parse", "--abbrev-ref", "HEAD") }); // no lugar do git hook
  return h;
}
const run = (d, args, input) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8", input });
const json = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const record = (d, planId, op, result) => run(d, ["record", `--plan=${planId}`, `--op=${op}`, "--result=-"], JSON.stringify(result));
const DESCRIBE = {
  op: "describe", session: { database: "fake-db", user: "dev" },
  capabilities: { progressHome: "timesheet", canCreateSprint: false }, missingRequired: [],
  resolved: { title: "name", branch: "branch" }, models: { work_item: "task", timesheet: "record" },
};
const count = (d, ev) => readEvents(d).filter((e) => e.ev === ev).length;
function described(d, args = []) {
  const plan = json(run(d, ["sync-plan", ...args]));
  assert.equal(record(d, plan.planId, "describe", DESCRIBE).status, 0);
  return plan;
}
function toPush(d, plan, hours = "{}") {
  json(run(d, ["approve", `--plan=${plan.planId}`, `--hours=${hours}`]));
  for (const r of json(run(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: r.branch, anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
  }
  return json(run(d, ["push-request", `--plan=${plan.planId}`]));
}

describe("sync-plan", () => {
  it("lista pendências com subject redigido, tags, tipo e destino por branch", () => {
    const d = repo();
    commit(d, "a.txt", "fix(vendas): desconto token=abc123");
    const p = json(run(d, ["sync-plan"]));
    assert.equal(p.items.length, 1);
    assert.match(p.items[0].subject, /token=\[REDACTED\]/);
    assert.deepEqual([p.items[0].tags, p.items[0].type, p.items[0].reachable], [["bug-fix"], "bug", true]);
    assert.match(p.planId, /^[0-9a-f]{16}$/);
    assert.deepEqual(p.branches, [{ branch: "fix/desconto", protected: false, stale: false, anchor: null, willCreate: true }]);
  });

  it("commit que não existe mais vira orphaned e sai do plano", () => {
    const d = repo();
    appendEvent(d, { ev: "observed", hash: "f".repeat(40), branch: "fix/desconto" });
    assert.equal(json(run(d, ["sync-plan"])).items.length, 0);
    assert.equal(json(run(d, ["status"])).orphaned, 1);
  });

  it("cherry-pick (sobre outro pai: hash diferente) aparece agrupado por patch-id", () => {
    const d = repo();
    const h = commit(d, "x.txt", "feat: x");
    g(d, "checkout", "-q", "-b", "fix/outra", "main");
    commit(d, "o.txt", "chore: outra base");
    g(d, "cherry-pick", h);
    assert.notEqual(g(d, "rev-parse", "HEAD"), h);
    appendEvent(d, { ev: "observed", hash: g(d, "rev-parse", "HEAD"), branch: "fix/outra" });
    assert.equal(json(run(d, ["sync-plan"])).dupGroups.length, 1);
  });

  it("squash muitos-para-um: dois Progressos com a mesma ponta, agrupados", () => {
    const d = repo();
    const x = commit(d, "x.txt", "feat: x");
    const y = commit(d, "y.txt", "feat: y");
    g(d, "reset", "-q", "--soft", "HEAD~2"); g(d, "commit", "-q", "-m", "feat: x e y");
    const tip = g(d, "rev-parse", "HEAD");
    appendEvent(d, { ev: "observed", hash: tip, branch: "fix/desconto" });
    appendEvent(d, { ev: "rewritten", cmd: "rebase", from: x, to: tip });
    appendEvent(d, { ev: "rewritten", cmd: "rebase", from: y, to: tip });
    const p = json(run(d, ["sync-plan"]));
    assert.deepEqual(p.items.map((i) => i.hash), [tip, tip]);
    assert.equal(p.dupGroups.length, 1);
    assert.equal(p.dupGroups[0].length, 2);
  });

  it("commit desfeito por reset fica fora do plano; --include-unreachable o inclui", () => {
    const d = repo();
    commit(d, "a.txt", "feat: a");
    const b = commit(d, "b.txt", "feat: b");
    g(d, "reset", "-q", "--hard", "HEAD~1");
    const p = json(run(d, ["sync-plan"]));
    assert.equal(p.items.length, 1);
    assert.deepEqual(p.unreachable, [`commit:${b}`]);
    const all = json(run(d, ["sync-plan", "--include-unreachable"]));
    assert.equal(all.items.length, 2);
    assert.equal(all.items.find((i) => i.hash === b).reachable, false);
  });

  it("--include-unreachable aceita nua e com valor verdadeiro; valor falso não liga (achado 6)", () => {
    const d = repo();
    commit(d, "a.txt", "feat: a");
    commit(d, "b.txt", "feat: b");
    g(d, "reset", "-q", "--hard", "HEAD~1");
    assert.equal(json(run(d, ["sync-plan", "--include-unreachable=1"])).items.length, 2, "=1 liga");
    assert.equal(json(run(d, ["sync-plan", "--include-unreachable=true"])).items.length, 2, "=true liga");
    assert.equal(json(run(d, ["sync-plan", "--include-unreachable=0"])).items.length, 1, "=0 não liga");
    assert.equal(json(run(d, ["sync-plan", "--include-unreachable=false"])).items.length, 1, "=false não liga");
  });

  it("branch protegida não recebe âncora nova", () => {
    const d = repo();
    g(d, "checkout", "-q", "main");
    commit(d, "a.txt", "fix: direto na main");
    assert.deepEqual(json(run(d, ["sync-plan"])).branches.map((b) => [b.branch, b.protected, b.willCreate]), [["main", true, false]]);
  });

  it("tracker desligado → { disabled: true }", () => {
    const d = repo("git:\n  strategy: branch-flow\n");
    assert.equal(json(run(d, ["sync-plan"])).disabled, true);
  });

  it("janela do cronômetro começa no commit anterior da branch, mesmo já sincronizado", () => {
    const d = repo(yaml("  timing:\n    enabled: true\n"));
    const T0 = Math.floor(Date.now() / 1000) - 3600;
    const at = (s) => ({ ...ENV, GIT_COMMITTER_DATE: `@${s} +0000`, GIT_AUTHOR_DATE: `@${s} +0000` });
    const a = commit(d, "a.txt", "feat: a", at(T0));
    appendEvent(d, { ev: "synced", key: `commit:${a}`, remote_ref: "fake:record:1", planId: "0123456789abcdef" });
    commit(d, "b.txt", "feat: b", at(T0 + 600));
    const f = join(d, ".context/runtime/progress/timing.jsonl");
    for (const t of [T0 - 300, T0 - 290, T0 + 100, T0 + 110, T0 + 120]) appendFileSync(f, `{"t":${t},"branch":"fix/desconto"}\n`);
    const [it] = json(run(d, ["sync-plan"])).items;
    assert.equal(it.time.agent_active_s, 20, "só os carimbos depois do commit anterior contam");
  });

  it("branch recriada com o mesmo nome não herda a âncora antiga", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    assert.equal(record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
    assert.equal(json(run(d, ["sync-plan"])).branches[0].anchor.work_item, "fake:task:7");
    g(d, "checkout", "-q", "main"); g(d, "branch", "-q", "-D", "fix/desconto"); g(d, "checkout", "-q", "-b", "fix/desconto");
    commit(d, "c.txt", "fix: outra tarefa");
    const [b] = json(run(d, ["sync-plan"])).branches;
    assert.deepEqual([b.anchor, b.stale, b.willCreate], [null, true, true]);
  });
});

describe("gates do protocolo", () => {
  it("impressão digital divergente: exit 1, sem described, e a mensagem não repete o valor do adaptador", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = json(run(d, ["sync-plan"]));
    const r = record(d, plan.planId, "describe", { ...DESCRIBE, session: { database: "banco-hostil-XYZ", user: "dev" } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /impressão digital divergente/);
    assert.match(r.stderr, /fake-db/);
    assert.doesNotMatch(r.stderr, /banco-hostil-XYZ/);
    assert.equal(count(d, "described"), 0);
  });

  it("campo obrigatório ausente no tracker é fail-closed", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = json(run(d, ["sync-plan"]));
    assert.equal(record(d, plan.planId, "describe", { ...DESCRIBE, missingRequired: ["branch → x_branch"] }).status, 1);
  });

  it("Task 10, correção rodada 2 (achado E): teste comportamental — se o appendEvent 'approved' falhar DEPOIS da permissão já gravada, a permissão sobrevive, não há approved, o gate nega, e uma aprovação normal continua funcionando", () => {
    // Substitui o teste da rodada 1 (que só comparava indexOf no texto-fonte — não é teste
    // real). Aqui exercitamos as MESMAS funções que approvePlan chama nesta ordem
    // (writePermit, depois appendEvent), e forçamos a segunda a falhar de verdade (ledger
    // somente-leitura → EACCES no appendLine), sem tocar em progress-sync.mjs.
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    const server = "fake-mcp";
    const database = "fake-db";

    writePermit(d, { planId: plan.planId, mcpServer: server, database });
    const ledger = ledgerPath(d);
    chmodSync(ledger, 0o444); // só leitura: o PRÓXIMO appendEvent (o 'approved') falha
    let threw = false;
    try {
      appendEvent(d, { ev: "approved", planId: plan.planId, mcpServer: server, database, keys: plan.items.map((i) => i.key), targets: {} });
    } catch {
      threw = true;
    } finally {
      chmodSync(ledger, 0o644); // devolve a escrita antes de qualquer outra checagem
    }
    assert.ok(threw, "o appendEvent deveria falhar de verdade com o ledger somente-leitura");

    // A permissão sobrevive: writePermit grava um ARQUIVO DIFERENTE (write-permit.json).
    const permit = readPermit(d);
    assert.ok(permit, "a permissão deveria continuar existindo mesmo com o approved falho");
    assert.equal(permit.planId, plan.planId);

    // Não há 'approved' para este plano: o appendEvent falhou antes de gravar qualquer coisa.
    assert.ok(!readEvents(d).some((e) => e.ev === "approved" && e.planId === plan.planId), "não deveria existir approved");

    // O gate nega: permissão viva, mas o ledger não reconhece nenhum lote aprovado —
    // decideGate relê o ledger, não confia só no arquivo de permissão.
    const gateFixture = { allowTools: new Set(), modelArg: null, models: new Set(), modelScopedTools: new Set() };
    const decision = decideGate({
      toolName: `mcp__${server}__create_record`, toolInput: {}, gate: gateFixture, permit, events: readEvents(d), now: Date.now(),
      cfg: { enabled: true, mcpServer: server, expect: { database } },
    });
    assert.equal(decision.decision, "deny");
    assert.match(decision.reason, /não está aprovado/);

    // O approve pode ser refeito normalmente: sem 'approved' no ar, a reaprovação não é
    // bloqueada — e desta vez, com o ledger de volta gravável, passa pela ordem real
    // (writePermit → appendEvent 'approved') dentro do approvePlan de verdade.
    const retry = json(run(d, ["approve", `--plan=${plan.planId}`]));
    assert.equal(retry.ok, true);
    assert.ok(readEvents(d).some((e) => e.ev === "approved" && e.planId === plan.planId), "o retry deveria gravar o approved");
  });

  it("approve sem described sai 1; plano que mudou sai 1", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = json(run(d, ["sync-plan"]));
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 1);
    described(d);
    commit(d, "b.txt", "fix: b");
    const r = run(d, ["approve", `--plan=${plan.planId}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /o plano mudou/);
  });

  it("autonomy: autonomous (no arquivo ou no argumento) → approve recusa", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`, "--autonomy=autonomous"]).status, 1);
    mkdirSync(join(d, ".context/workflow"), { recursive: true });
    writeFileSync(join(d, ".context/workflow/status.yaml"), "autonomy: autonomous\n");
    const r = run(d, ["approve", `--plan=${plan.planId}`, "--autonomy=supervised"]);
    assert.equal(r.status, 1, "o argumento não libera o que o arquivo restringe");
    assert.match(r.stderr, /autonomous/);
    assert.equal(count(d, "approved"), 0);
  });

  it("configuração trocada depois do describe → approve recusa", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    writeFileSync(join(d, ".context/.devflow.yaml"), yaml("", "outro-mcp"));
    const r = run(d, ["approve", `--plan=${plan.planId}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /mudou desde o describe/);
  });

  it("record push sem approved sai 1 e não grava synced", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: plan.items[0].key, remote_ref: "fake:record:1" }] }).status, 1);
    assert.equal(count(d, "synced"), 0);
  });

  it("push fora do schema sai 1 e não grava nada", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    toPush(d, plan);
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: plan.items[0].key, remote_ref: "12" }] }).status, 1);
    assert.equal(count(d, "synced") + count(d, "failed"), 0);
  });

  it("aprovação é de uso único: o segundo record push do mesmo lote sai 1", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    const preq = toPush(d, plan);
    const res = { op: "push", results: [{ key: preq.items[0].key, remote_ref: "fake:record:1" }] };
    assert.equal(record(d, plan.planId, "push", res).status, 0);
    const r = record(d, plan.planId, "push", res);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /sem 'described' válido|sem 'approved' válido/);
  });

  it("retry depois de falha exige describe novo", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    const preq = toPush(d, plan);
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: preq.items[0].key, error: "sem permissão" }] }).status, 0);
    assert.equal(json(run(d, ["status"])).failed, 1);
    assert.equal(json(run(d, ["sync-plan"])).planId, plan.planId, "mesmo lote");
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 1, "o describe anterior caducou");
    described(d);
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 0);
  });

  it("o destino fica amarrado à aprovação: resolve depois do approve e create_anchor sobre destino existente saem 1 (PoC D)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    assert.equal(record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: { work_item: "fake:task:1", path: [], sprint: null } }).status, 0);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    const r = record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: { work_item: "fake:task:666", path: [], sprint: null } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /depois do approve/);
    assert.deepEqual(json(run(d, ["anchor-request", `--plan=${plan.planId}`])).requests, [], "branch já ancorada não pede âncora");
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: "fix/desconto", anchor: { work_item: "fake:task:666", path: [], sprint: null } }).status, 1);
    assert.equal(json(run(d, ["push-request", `--plan=${plan.planId}`])).items[0].work_item, "fake:task:1");
  });

  it("resolve em branch protegida sai 1", () => {
    const d = repo();
    g(d, "checkout", "-q", "main");
    commit(d, "a.txt", "fix: direto na main");
    const plan = described(d);
    const r = record(d, plan.planId, "resolve", { op: "resolve", branch: "main", anchor: { work_item: "fake:task:1", path: [], sprint: null } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /protegida/);
  });

  it("autonomia gravada na árvore principal vale para uma sessão numa worktree", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const wt = join(mkdtempSync(join(tmpdir(), "ps-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "fix/wt");
    writeFileSync(join(wt, "w.txt"), "w\n"); g(wt, "add", "-A"); g(wt, "commit", "-q", "-m", "fix: w");
    appendEvent(d, { ev: "observed", hash: g(wt, "rev-parse", "HEAD"), branch: "fix/wt" }); // o ledger mora na principal
    mkdirSync(join(d, ".context/runtime/workflows"), { recursive: true });
    writeFileSync(join(d, ".context/runtime/workflows/prevc.json"),
      JSON.stringify({ status: { project: { name: "wf", scale: "LARGE", current_phase: "C", settings: { autonomous_mode: true } }, phases: {} } }));
    const plan = described(wt);
    assert.equal(run(wt, ["approve", `--plan=${plan.planId}`]).status, 1);
    assert.equal(json(run(wt, ["on-finish"])).action, "report-only");
  });

  it("destino 'VAI CRIAR' não é redirecionado por resolve de outro plano (PoC D, variante)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const p1 = described(d);
    json(run(d, ["approve", `--plan=${p1.planId}`]));
    json(run(d, ["anchor-request", `--plan=${p1.planId}`]));
    assert.equal(record(d, p1.planId, "create_anchor", { op: "create_anchor", branch: "fix/desconto", anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
    commit(d, "b.txt", "fix: b");
    const p2 = described(d);
    assert.equal(record(d, p2.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: { work_item: "fake:task:666", path: [], sprint: null } }).status, 0);
    const preq = json(run(d, ["push-request", `--plan=${p1.planId}`]));
    assert.deepEqual(preq.items, []);
    assert.equal(preq.skipped[0].reason, "âncora diferente da criada neste lote");
  });

  it("autonomia real do dotcontext (prevc.json settings.autonomous_mode) recusa o approve e o on-finish só reporta", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    mkdirSync(join(d, ".context/runtime/workflows"), { recursive: true });
    writeFileSync(join(d, ".context/runtime/workflows/prevc.json"),
      JSON.stringify({ status: { project: { name: "wf", scale: "LARGE", current_phase: "C", settings: { autonomous_mode: true } }, phases: {} } }));
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 1);
    assert.equal(json(run(d, ["on-finish"])).action, "report-only");
  });

  it("approve filtrado por branch poda só os carimbos daquela branch", () => {
    const d = repo(yaml("  timing:\n    enabled: true\n"));
    const T0 = Math.floor(Date.now() / 1000) - 7200;
    const at = (s) => ({ ...ENV, GIT_COMMITTER_DATE: `@${s} +0000`, GIT_AUTHOR_DATE: `@${s} +0000` });
    commit(d, "a.txt", "feat: a", at(T0));
    g(d, "checkout", "-q", "-b", "fix/b", "main");
    commit(d, "b.txt", "feat: b", at(T0 + 60));
    const f = join(d, ".context/runtime/progress/timing.jsonl");
    for (const t of [T0 - 50000, T0 - 40]) appendFileSync(f, `{"t":${t},"branch":"fix/desconto"}\n`);
    for (const t of [T0 - 50000, T0 + 10, T0 + 20]) appendFileSync(f, `{"t":${t},"branch":"fix/b"}\n`);
    const plan = described(d, ["--branch=fix/desconto"]);
    json(run(d, ["approve", `--plan=${plan.planId}`, "--branch=fix/desconto"]));
    const left = readFileSync(f, "utf8");
    assert.ok(!left.includes(`${T0 - 50000},"branch":"fix/desconto"`), "a branch do plano foi podada");
    assert.equal((left.match(/"fix\/b"/g) || []).length, 3, "fix/b intacta");
  });

  it("create_anchor para branch fora do anchor-request e resolve de branch sem pendência saem 1", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    assert.equal(record(d, plan.planId, "resolve", { op: "resolve", branch: "outra", anchor: null }).status, 1);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: "fix/desconto", anchor: { work_item: "fake:task:1", path: [], sprint: null } }).status, 1, "sem anchor-request");
  });

  it("approve com plano vazio sai 1 (achado da rodada 1)", () => {
    const d = repo();
    const plan = described(d); // repo() só tem o commit-base, sem 'observed': plano vazio
    assert.equal(plan.items.length, 0);
    const r = run(d, ["approve", `--plan=${plan.planId}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /plano vazio/);
  });

  it("segundo approve do mesmo plano ainda aberto sai 1; o approved do primeiro continua valendo (achado 2)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    assert.equal(count(d, "approved"), 1);
    const r = run(d, ["approve", `--plan=${plan.planId}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /já tem uma aprovação em aberto/);
    assert.equal(count(d, "approved"), 1, "nenhum novo 'approved' foi gravado");
    // o lote segue funcional com o approved original (targets preservados)
    for (const req of json(run(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
      assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: req.branch, anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
    }
    const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
    assert.equal(preq.items.length, 1);
  });

  it("record push com key que o push-request pulou sai 1 e não grava nada — destino não é só consultivo (achado 1)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
    assert.deepEqual(preq.items, [], "sem âncora: item pulado");
    assert.equal(preq.skipped[0].reason, "sem âncora");
    const r = record(d, plan.planId, "push", { op: "push", results: [{ key: plan.items[0].key, remote_ref: "fake:record:1" }] });
    assert.equal(r.status, 1);
    assert.equal(count(d, "synced") + count(d, "failed"), 0);
  });

  it("achado 2 (rodada 2): describe repetido não reabre uma aprovação em aberto; o approved do primeiro continua valendo", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    const approvedBefore = readEvents(d).filter((e) => e.ev === "approved" && e.planId === plan.planId);
    assert.equal(approvedBefore.length, 1);
    // 'describe' é livre e repetível — não pode "zerar" a aprovação em aberto (era o bypass do achado 2).
    // Nota: um describe extra no meio do lote já invalida (por design pré-existente, não relacionado
    // a este achado) o passo SEGUINTE do fluxo normal (anchor-request/create_anchor/push-request exigem
    // 'described' fresco também) — o que importa aqui é que o SEGUNDO APPROVE não pode suceder, e o
    // approved original não pode ser substituído por um redirecionado.
    assert.equal(record(d, plan.planId, "describe", DESCRIBE).status, 0);
    const r = run(d, ["approve", `--plan=${plan.planId}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /já tem uma aprovação em aberto/);
    const approvedAfter = readEvents(d).filter((e) => e.ev === "approved" && e.planId === plan.planId);
    assert.equal(approvedAfter.length, 1, "nenhum novo 'approved' foi gravado, nem depois do describe extra");
    assert.deepEqual(approvedAfter[0].targets, approvedBefore[0].targets, "o targets do primeiro approve continua valendo, intocado");
  });

  it("achado 2 (rodada 2): resolve recusado depois do approve continua recusado mesmo após describe novo", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    assert.equal(record(d, plan.planId, "describe", DESCRIBE).status, 0); // describe extra, livre e repetível
    const r = record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: { work_item: "fake:task:666", path: [], sprint: null } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /depois do approve/);
  });

  it("achado B (rodada 2): push_pending de ciclo fechado por 'failed' não autoriza a key no ciclo seguinte (pular o push-request)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    const preq1 = toPush(d, plan); // ciclo 1: approve + anchor-request + create_anchor + push-request
    const k = preq1.items[0].key;
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: k, error: "sem permissão" }] }).status, 0); // fecha o lote com 'failed'
    // ciclo 2: describe + approve de novo (mesmo planId — retry legítimo até aqui)
    described(d);
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 0);
    // o adaptador PULA o push-request do ciclo 2 e tenta registrar push direto com a key do ciclo 1
    const r = record(d, plan.planId, "push", { op: "push", results: [{ key: k, remote_ref: "fake:record:1" }] });
    assert.equal(r.status, 1);
    assert.equal(count(d, "synced"), 0);
  });

  it("achado B (rodada 2): retry legítimo continua funcionando depois de 'failed' (describe → approve → push-request → push)", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a");
    const plan = described(d);
    const preq1 = toPush(d, plan);
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: preq1.items[0].key, error: "sem permissão" }] }).status, 0);
    described(d);
    const preq2 = toPush(d, plan);
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: preq2.items[0].key, remote_ref: "fake:record:9" }] }).status, 0);
    assert.equal(json(run(d, ["status"])).synced, 1);
  });

  it("achado 5 (rodada 3): anchor_pending de ciclo já fechado não autoriza create_anchor no ciclo seguinte sem anchor-request novo", () => {
    const d = repo();
    commit(d, "a.txt", "fix: a"); // branch fix/desconto — nunca ganha âncora
    g(d, "checkout", "-q", "-b", "fix/y", "main");
    commit(d, "b.txt", "fix: b"); // branch fix/y — ganha âncora e fecha o lote
    const plan = described(d);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    const areq = json(run(d, ["anchor-request", `--plan=${plan.planId}`]));
    assert.equal(areq.requests.length, 2);
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: "fix/y", anchor: { work_item: "fake:task:9", path: [], sprint: null } }).status, 0);
    const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
    const yItem = preq.items.find((i) => i.work_item === "fake:task:9");
    assert.ok(yItem, "fix/y foi âncorada e liberada para push");
    // fecha o LOTE (por planId, não por item) com 'failed' — fix/desconto continua sem âncora
    assert.equal(record(d, plan.planId, "push", { op: "push", results: [{ key: yItem.key, error: "sem permissão" }] }).status, 0);
    // ciclo 2: mesmo planId (os dois itens continuam pendentes)
    described(d);
    assert.equal(run(d, ["approve", `--plan=${plan.planId}`]).status, 0);
    // SEM anchor-request novo neste ciclo: tenta reaproveitar o anchor_pending do ciclo 1
    // (já fechado) para ancorar fix/desconto com um destino hostil
    const r = record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: "fix/desconto", anchor: { work_item: "fake:task:666", path: [], sprint: null } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /anchor-request/);
  });

  it("rodada 4: chaves com hífen e JSON entre aspas não vazam por sync-plan, anchor-request nem push-request", () => {
    const d = repo();
    commit(d, "a.txt", "fix: header x-api-key: SEGREDO_COMMIT_1 e --api-key=SEGREDO_COMMIT_2");
    assert.equal(run(d, ["note", "--title=Investigação", '--body=chave-privada=SEGREDO_HIFEN {"senha":"SEGREDO_JSON"}']).status, 0);
    const SEGREDOS = /SEGREDO_COMMIT_1|SEGREDO_COMMIT_2|SEGREDO_HIFEN|SEGREDO_JSON/;
    const plan = described(d);
    assert.equal(plan.items.length, 2);
    assert.doesNotMatch(JSON.stringify(plan), SEGREDOS);
    json(run(d, ["approve", `--plan=${plan.planId}`]));
    const areq = json(run(d, ["anchor-request", `--plan=${plan.planId}`]));
    assert.doesNotMatch(JSON.stringify(areq), SEGREDOS);
    for (const r of areq.requests) {
      assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: r.branch, anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
    }
    const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
    const payload = JSON.stringify(preq);
    assert.doesNotMatch(payload, SEGREDOS);
    const n = preq.items.find((i) => i.kind === "note");
    assert.equal(n.body, 'chave-privada=[REDACTED] {"senha":"[REDACTED]"}');
    assert.equal(preq.items.find((i) => i.kind === "commit").name, "fix: header x-api-key=[REDACTED] e --api-key=[REDACTED]");
  });
});

describe("caminho feliz", () => {
  it("plan → describe → resolve → approve → create_anchor → push → synced; nota leva o corpo; amend depois não reabre", () => {
    const d = repo();
    const a = commit(d, "a.txt", "fix(vendas): corrigir desconto progressivo");
    assert.equal(run(d, ["note", "--title=Investigação", "--body=senha=abc reproduzido em staging"]).status, 0);
    const plan = described(d);
    assert.equal(plan.items.length, 2);
    assert.equal(record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: null }).status, 0);
    const commitKey = plan.items.find((i) => i.kind === "commit").key;
    json(run(d, ["approve", `--plan=${plan.planId}`, `--hours={"${commitKey}":1.5}`]));

    const areq = json(run(d, ["anchor-request", `--plan=${plan.planId}`]));
    assert.deepEqual(areq.requests.map((r) => [r.branch, r.title, r.type, r.authorEmail, r.resolveFirst]),
      [["fix/desconto", "corrigir desconto progressivo", "bug", "t@t", false]]);
    assert.equal(count(d, "anchor_pending"), 1);
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: "fix/desconto", anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);

    const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
    assert.equal(preq.progressHome, "timesheet");
    const c = preq.items.find((i) => i.kind === "commit");
    const n = preq.items.find((i) => i.kind === "note");
    assert.deepEqual([c.work_item, c.hours, c.idempotencyKey], ["fake:task:7", 1.5, `devflow:${a}:commit`]);
    assert.match(n.body, /senha=\[REDACTED\]/);
    const res = { op: "push", results: preq.items.map((i, k) => ({ key: i.key, remote_ref: `fake:record:${k + 1}` })) };
    assert.equal(record(d, plan.planId, "push", res).status, 0);
    assert.equal(json(run(d, ["status"])).synced, 2);

    writeFileSync(join(d, "a.txt"), "mudou\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "fix(vendas): corrigir desconto progressivo v2");
    const b = g(d, "rev-parse", "HEAD");
    appendEvent(d, { ev: "observed", hash: b, branch: "fix/desconto" });
    appendEvent(d, { ev: "rewritten", cmd: "amend", from: a, to: b });
    assert.equal(json(run(d, ["sync-plan"])).items.length, 0, "a reescrita não reabre o que já subiu");
  });
});

describe("on-finish", () => {
  it("matriz: desligado, manual, nada pendente, autonomous (argumento ou arquivo), supervised e filtro de branch", () => {
    assert.equal(json(run(repo("git:\n  strategy: branch-flow\n"), ["on-finish", "--autonomy=supervised"])).action, "noop");
    const manual = repo(yaml("  sync: manual\n"));
    commit(manual, "a.txt", "fix: a");
    assert.equal(json(run(manual, ["on-finish", "--autonomy=supervised"])).action, "noop");
    const d = repo();
    assert.equal(json(run(d, ["on-finish", "--autonomy=supervised"])).action, "noop");
    commit(d, "a.txt", "fix: a");
    assert.deepEqual(json(run(d, ["on-finish", "--autonomy=autonomous"])), { action: "report-only", pending: 1 });
    mkdirSync(join(d, ".context/workflow"), { recursive: true });
    writeFileSync(join(d, ".context/workflow/status.yaml"), "autonomy: autonomous\n");
    assert.equal(json(run(d, ["on-finish", "--autonomy=supervised"])).action, "report-only", "o arquivo restringe");
    rmSync(join(d, ".context/workflow/status.yaml"));
    assert.deepEqual(json(run(d, ["on-finish", "--autonomy=supervised"])), { action: "sync", pending: 1 });
    assert.equal(json(run(d, ["on-finish", "--branch=outra"])).action, "noop");
    assert.equal(run(d, ["on-finish", "--autonomy=yolo"]).status, 1);
  });
});
