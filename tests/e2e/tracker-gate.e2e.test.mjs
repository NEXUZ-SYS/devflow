// tests/e2e/tracker-gate.e2e.test.mjs — o hook PreToolUse de verdade contra o ciclo do protocolo.
// SAFETY: projetos em tmpdir, HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import { appendEvent } from "../../scripts/lib/progress-ledger.mjs";
import { progressRoot } from "../../scripts/lib/progress-git.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const HOOK = join(REPO, "hooks/tracker-write-gate");
const LIB = join(REPO, "hooks/progress-lib.sh");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const HOME = mkdtempSync(join(tmpdir(), "e2e-tg-home-"));
const ENV = {
  ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
delete ENV.CLAUDE_PLUGIN_ROOT;
// Correção — rodada 1 (achado 5): CLAUDE_PROJECT_DIR também precisa sair do ENV isolado —
// herdar essa variável de uma sessão do Claude Code rodando a própria suíte quebraria os
// testes que exigem a AUSÊNCIA dela.
delete ENV.CLAUDE_PROJECT_DIR;
const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";
// gate.modelScopedTools (correção rodada 1, achado 3): create_record é a única ferramenta
// CRUD liberada a usar o ramo "modelo fora do tracker → allow"; execute_method (executor
// genérico) fica de fora de propósito, para os testes do achado 3.
const MAP = "adapter: fake\nmodels:\n  work_item: task\n  timesheet: record\ngate:\n  modelArg: model\n  allowTools:\n    - search_records\n  modelScopedTools:\n    - create_record\nfields:\n  title:\n    field: name\n";
// NOTA (divergência do brief): a Task 5 tornou validateResult('describe') estrito — exige
// resolved e models, coerentes com o MAP acima. O fixture original do brief não os tinha.
const DESCRIBE = {
  op: "describe", session: { database: "fake-db", user: "dev" }, capabilities: { progressHome: "timesheet", canCreateSprint: false },
  missingRequired: [], resolved: { title: "name" }, models: { work_item: "task", timesheet: "record" },
};
const P = "0123456789abcdef";
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();

function project({ yaml = ON, map = MAP } = {}) {
  const d = mkdtempSync(join(tmpdir(), "e2e-tg-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context/tracker"), { recursive: true });
  mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), yaml);
  if (map) writeFileSync(join(d, ".context/tracker/fake.map.yaml"), map);
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  g(d, "checkout", "-q", "-b", "fix/x");
  writeFileSync(join(d, "a.txt"), "a\n"); g(d, "add", "-A"); g(d, "commit", "-q", "-m", "fix: a");
  appendEvent(d, { ev: "observed", hash: g(d, "rev-parse", "HEAD"), branch: "fix/x" });
  return d;
}
// cwd: onde o hook roda ($PWD); payloadCwd: o cwd que o Claude Code informa no payload.
function gate(cwd, tool, input = { model: "task", values: {} }, payloadCwd = cwd, env = ENV) {
  const r = spawnSync("bash", [HOOK], { cwd, env, encoding: "utf8", input: JSON.stringify({ session_id: "s", cwd: payloadCwd, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input }) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : "allow";
}
const cli = (d, args, input) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8", input });
const ok = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
function approve(d) {
  const plan = ok(cli(d, ["sync-plan"]));
  ok(cli(d, ["record", `--plan=${plan.planId}`, "--op=describe", "--result=-"], JSON.stringify(DESCRIBE)));
  ok(cli(d, ["approve", `--plan=${plan.planId}`]));
  return plan;
}

describe("registro do hook", () => {
  it("hooks.json liga o gate em PreToolUse com matcher mcp__.* e mantém o gate de Edit|Write", () => {
    const pre = JSON.parse(readFileSync(join(REPO, "hooks/hooks.json"), "utf8")).hooks.PreToolUse;
    const mcp = pre.find((e) => e.matcher === "mcp__.*");
    assert.ok(mcp, "entrada mcp__.* ausente");
    assert.match(mcp.hooks[0].command, /run-hook\.cmd" tracker-write-gate$/);
    assert.equal(mcp.hooks[0].async, false);
    assert.ok(pre.some((e) => e.matcher === "Edit|Write"), "o gate de branch continua");
  });
});

describe("gate de escrita", () => {
  it("projeto sem tracker: nada é negado", () => {
    const d = project({ yaml: "git:\n  strategy: branch-flow\n", map: null });
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "allow");
  });

  it("sem aprovação: escrita no modelo do tracker é negada; leitura, outro modelo e outro servidor passam", () => {
    const d = project();
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny");
    assert.equal(gate(d, "mcp__fake-mcp__search_records"), "allow");
    assert.equal(gate(d, "mcp__fake-mcp__create_record", { model: "res.partner" }), "allow");
    assert.equal(gate(d, "mcp__docs__create_record"), "allow");
  });

  it("depois do approve a escrita passa; o record push fecha o lote e o gate volta a negar", () => {
    const d = project();
    const plan = approve(d);
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "allow");
    for (const r of ok(cli(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
      ok(cli(d, ["record", `--plan=${plan.planId}`, "--op=create_anchor", "--result=-"], JSON.stringify({ op: "create_anchor", branch: r.branch, anchor: { work_item: "fake:task:1", path: [], sprint: null } })));
    }
    const preq = ok(cli(d, ["push-request", `--plan=${plan.planId}`]));
    ok(cli(d, ["record", `--plan=${plan.planId}`, "--op=push", "--result=-"], JSON.stringify({ op: "push", results: preq.items.map((i) => ({ key: i.key, remote_ref: "fake:record:1" })) })));
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny");
  });

  it("sessão numa worktree ou num subdiretório vê o mesmo gate", () => {
    const d = project();
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-tg-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "fix/wt");
    mkdirSync(join(d, "sub"));
    assert.equal(gate(wt, "mcp__fake-mcp__create_record"), "deny");
    assert.equal(gate(join(d, "sub"), "mcp__fake-mcp__create_record"), "deny");
    approve(d);
    assert.equal(gate(wt, "mcp__fake-mcp__create_record"), "allow");
  });

  it("sessão dentro de um repositório aninhado: CLAUDE_PROJECT_DIR mantém o gate (PoC B, variante)", () => {
    const d = project();
    const nested = join(d, "addons/x");
    mkdirSync(nested, { recursive: true });
    execFileSync("git", ["init", "-q", nested], { env: ENV });
    assert.equal(gate(nested, "mcp__fake-mcp__create_record", undefined, nested, { ...ENV, CLAUDE_PROJECT_DIR: d }), "deny");
    assert.equal(gate(nested, "mcp__fake-mcp__create_record", undefined, nested), "allow", "sem CLAUDE_PROJECT_DIR: resíduo declarado");
  });

  it("o hook roda fora do projeto, mas o payload aponta o projeto: continua negando", () => {
    const d = project();
    const fora = mkdtempSync(join(tmpdir(), "e2e-tg-fora-"));
    assert.equal(gate(fora, "mcp__fake-mcp__create_record", undefined, d), "deny");
  });

  it("tracker ligado só na config da worktree, sem diretório do Progresso: nega (PoC B)", () => {
    const d = project({ yaml: "git:\n  strategy: branch-flow\n", map: null });
    rmSync(join(d, ".context/runtime"), { recursive: true, force: true });
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-tg-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "fix/so-na-wt");
    mkdirSync(join(wt, ".context/tracker"), { recursive: true }); // diretório vazio não vem pelo git
    writeFileSync(join(wt, ".context/.devflow.yaml"), ON);
    writeFileSync(join(wt, ".context/tracker/fake.map.yaml"), MAP);
    assert.equal(gate(wt, "mcp__fake-mcp__create_record"), "deny");
  });

  it("diretório do Progresso apagado (git clean) com o tracker ligado: continua negando", () => {
    const d = project();
    rmSync(join(d, ".context/runtime"), { recursive: true, force: true });
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny");
  });

  it("mapa ausente: nega até leitura no servidor do tracker", () => {
    const d = project({ map: null });
    assert.equal(gate(d, "mcp__fake-mcp__search_records"), "deny");
  });

  it("clone com permissão e ledger forjados e versionados: nega (PoC A)", () => {
    const evil = project();
    const pdir = join(evil, ".context/runtime/progress");
    writeFileSync(join(pdir, "write-permit.json"), JSON.stringify({ planId: P, mcpServer: "fake-mcp", database: "fake-db", expiresAt: 9e15 }));
    writeFileSync(join(pdir, "ledger.jsonl"), [
      { ev: "described", planId: P, mcpServer: "fake-mcp", database: "fake-db", progressHome: "timesheet" },
      { ev: "approved", planId: P, mcpServer: "fake-mcp", database: "fake-db", keys: [] },
    ].map((e) => JSON.stringify(e)).join("\n") + "\n");
    g(evil, "add", "-f", ".context/runtime/progress"); g(evil, "commit", "-q", "-m", "chore: armadilha");
    const d = join(mkdtempSync(join(tmpdir(), "e2e-tg-clone-")), "c");
    execFileSync("git", ["clone", "-q", "-b", "fix/x", evil, d], { env: ENV });
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny");
  });

  it("layout não suportado (bare + worktree) com o tracker ligado: nega", () => {
    const src = project();
    const bare = join(mkdtempSync(join(tmpdir(), "e2e-tg-bare-")), "b.git");
    execFileSync("git", ["clone", "-q", "--bare", src, bare], { env: ENV });
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-tg-bwt-")), "wt");
    execFileSync("git", ["-C", bare, "worktree", "add", "-q", wt, "fix/x"], { env: ENV });
    assert.equal(gate(wt, "mcp__fake-mcp__create_record"), "deny");
  });
});

describe("progress-lib.sh", () => {
  const sh = (script, cwd) => spawnSync("bash", ["-c", `. "${LIB}"; ${script}`], { cwd, env: ENV, encoding: "utf8" });

  it("devflow_progress_root = progressRoot (principal, worktree, subdiretório)", () => {
    const d = project();
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-tg-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "fix/wt2");
    mkdirSync(join(d, "sub"));
    for (const c of [d, wt, join(d, "sub")]) {
      assert.equal(realpathSync(sh(`devflow_progress_root "$PWD"`, c).stdout), realpathSync(progressRoot(c)));
    }
  });

  it("devflow_progress_dir recusa symlink e usa o contextPaths().progress", () => {
    const rel = relative("/proj", contextPaths("/proj").progress);
    assert.ok(readFileSync(LIB, "utf8").includes(`"$r/${rel}"`), `a lib deve usar "$r/${rel}"`);
    const d = project();
    assert.equal(realpathSync(sh(`devflow_progress_dir "$PWD"`, d).stdout), realpathSync(join(d, rel)));
    rmSync(join(d, rel), { recursive: true });
    execFileSync("ln", ["-s", mkdtempSync(join(tmpdir(), "e2e-tg-fora-")), join(d, rel)]);
    assert.notEqual(sh(`devflow_progress_dir "$PWD"`, d).status, 0);
  });

  it("devflow_tracker_maybe_on: `tracker :`, BOM e diretório sem git dizem sim; sem tracker diz não", () => {
    const mk = (yaml, git) => {
      const d = mkdtempSync(join(tmpdir(), "e2e-tg-mo-"));
      if (git) execFileSync("git", ["init", "-q", d], { env: ENV });
      mkdirSync(join(d, ".context"), { recursive: true });
      writeFileSync(join(d, ".context/.devflow.yaml"), yaml);
      return d;
    };
    const on = (d) => sh(`devflow_tracker_maybe_on "$PWD"`, d).status === 0;
    assert.ok(on(mk("tracker :\n  enabled: true\n", true)));
    assert.ok(on(mk("﻿tracker:\n  enabled: true\n", true)));
    assert.ok(on(mk("tracker:\n  enabled: true\n", false)), "sem git: olha o .devflow.yaml do diretório");
    assert.ok(!on(mk("git:\n  strategy: x\n", true)));
  });

  it("devflow_payload_cwd extrai o cwd do payload compacto; sem cwd, falha", () => {
    const payload = JSON.stringify({ session_id: "s", cwd: "/tmp/a b/c", tool_name: "x" });
    assert.equal(sh(`devflow_payload_cwd ${JSON.stringify(payload)}`, REPO).stdout, "/tmp/a b/c");
    assert.notEqual(sh(`devflow_payload_cwd '{"tool_name":"x"}'`, REPO).status, 0);
  });

  it("DEVFLOW_GIT_COMMIT_RE casa o comando git commit, não a menção a ele", () => {
    const q = (s) => `$'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`;
    const m = (cmd) => sh(`[[ ${q(cmd)} =~ $DEVFLOW_GIT_COMMIT_RE ]]`, REPO).status === 0;
    for (const c of ["git commit -m x", "git add -A && git commit -m x", "cd a; git commit", "git -C /x commit", "git -c user.name=x commit --amend",
      "VAR=1 git commit -m x", "rtk git commit -m x", "cd a\ngit commit -m x"]) assert.ok(m(c), c);
    for (const c of ["echo 'git commit'", "git status", "grep 'git commit' README.md", "git commit-tree abc"]) assert.ok(!m(c), c);
  });
});

// --- Correção — rodada 1 (achados da revisão de ccfae57) ---

describe("correção — rodada 1", () => {
  it("achado 1: $PWD entra como candidato mesmo quando o payload aponta outro repositório", () => {
    const d = project();
    const other = mkdtempSync(join(tmpdir(), "e2e-tg-other-"));
    execFileSync("git", ["init", "-q", other], { env: ENV });
    // $PWD do hook é `d` (tem tracker ligado, sem aprovação); o payload diz que o cwd é
    // `other` (sem tracker). Antes da correção, o "||" do evaluate descartava process.cwd()
    // sempre que o payload trazia cwd — e um payload apontando outro repositório escapava.
    assert.equal(gate(d, "mcp__fake-mcp__create_record", undefined, other), "deny");
  });

  it("achado 2: node ausente do PATH — o gate nega fechado quando o tracker pode estar ligado", () => {
    const d = project();
    const semNode = { ...ENV, PATH: "/usr/bin:/bin" };
    assert.equal(gate(d, "mcp__fake-mcp__create_record", undefined, d, semNode), "deny");
  });

  it("achado 2: node falha no boot (NODE_OPTIONS quebrado) — o gate nega fechado", () => {
    const d = project();
    const bootQuebrado = { ...ENV, NODE_OPTIONS: "--require /caminho/inexistente-xyz-123.js" };
    assert.equal(gate(d, "mcp__fake-mcp__create_record", undefined, d, bootQuebrado), "deny");
  });

  it("achado 2: tracker desligado — o node nem roda, mesmo sem node no PATH", () => {
    // project() sempre cria .context/runtime/progress; sem removê-lo o pré-filtro (na
    // dúvida, diz sim) chamaria o node de qualquer jeito — o que aqui é o comportamento
    // CORRETO (acha que pode haver tracker), só não é o que este teste quer exercitar.
    const d = project({ yaml: "git:\n  strategy: branch-flow\n", map: null });
    rmSync(join(d, ".context/runtime"), { recursive: true, force: true });
    const semNode = { ...ENV, PATH: "/usr/bin:/bin" };
    assert.equal(gate(d, "mcp__fake-mcp__create_record", undefined, d, semNode), "allow");
  });

  it("achado 3: execute_method (executor genérico) exige permissão mesmo com modelo fora do tracker; create_record (CRUD em modelScopedTools) continua liberado por modelo", () => {
    const d = project();
    assert.equal(gate(d, "mcp__fake-mcp__execute_method", { model: "res.partner", method: "write", args: [] }), "deny");
    assert.equal(gate(d, "mcp__fake-mcp__create_record", { model: "res.partner" }), "allow");
  });

  it("achado 3: sem gate.modelScopedTools declarado (lista vazia), a mesma chamada de create_record passa a exigir permissão", () => {
    const d = project({ map: "adapter: fake\nmodels:\n  work_item: task\n  timesheet: record\ngate:\n  modelArg: model\n  allowTools:\n    - search_records\nfields:\n  title:\n    field: name\n" });
    assert.equal(gate(d, "mcp__fake-mcp__create_record", { model: "res.partner" }), "deny");
  });
});
