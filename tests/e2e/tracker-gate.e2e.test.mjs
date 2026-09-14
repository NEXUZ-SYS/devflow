// tests/e2e/tracker-gate.e2e.test.mjs — o hook PreToolUse de verdade contra o ciclo do protocolo.
// SAFETY: projetos em tmpdir, HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import { appendEvent } from "../../scripts/lib/progress-ledger.mjs";
import { progressRoot } from "../../scripts/lib/progress-git.mjs";
import { withoutInheritedGitEnv } from "../helpers/git-env.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const HOOK = join(REPO, "hooks/tracker-write-gate");
const LIB = join(REPO, "hooks/progress-lib.sh");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const HOME = mkdtempSync(join(tmpdir(), "e2e-tg-home-"));
const ENV = {
  ...withoutInheritedGitEnv(), HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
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
// Correção — rodada 3 (achado N1, Critical): gateOut devolve a string CRUA do stdout — "" é
// a ÚNICA forma válida de allow (abstenção real: nunca um "allow" explícito no formato
// hookSpecificOutput, porque o Claude Code trataria isso como concessão de permissão de
// verdade pra ferramenta INTEIRA, em QUALQUER servidor MCP casado pelo matcher mcp__.*).
// gate() extrai a decisão E falha alto se aparecer um allow explícito ou lixo não-JSON.
function gateOut(cwd, tool, input = { model: "task", values: {} }, payloadCwd = cwd, env = ENV) {
  const r = spawnSync("bash", [HOOK], { cwd, env, encoding: "utf8", input: JSON.stringify({ session_id: "s", cwd: payloadCwd, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input }) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
function gate(...args) {
  const out = gateOut(...args);
  if (out === "") return "allow";
  let parsed;
  try { parsed = JSON.parse(out); }
  catch { assert.fail(`saída não vazia e não é JSON válido (achado N1/N3): ${JSON.stringify(out)}`); }
  assert.equal(parsed?.hookSpecificOutput?.permissionDecision, "deny",
    `qualquer saída não vazia TEM que ser um deny — allow nunca pode ser explícito (achado N1): ${JSON.stringify(out)}`);
  return "deny";
}
// Correção — rodada 2 (achado A): monta um PATH com symlinks só para as ferramentas de que
// o hook precisa (bash, para o próprio spawn; git e grep, usados por progress-lib.sh; cat e
// dirname, usados por tracker-write-gate) — SEM node. Testar com PATH="/usr/bin:/bin" só
// funciona por acidente NESTE ambiente (o node deste host mora fora dali, via nvm); num host
// com node instalado em /usr/bin (apt, por exemplo) aquele teste não exercitaria nada.
let NO_NODE_DIR = null;
function pathWithoutNode() {
  if (NO_NODE_DIR) return NO_NODE_DIR;
  const dir = mkdtempSync(join(tmpdir(), "e2e-tg-nonode-"));
  for (const bin of ["bash", "git", "grep", "cat", "dirname"]) {
    const real = execFileSync("bash", ["-c", `command -v ${bin}`], { encoding: "utf8" }).trim();
    symlinkSync(realpathSync(real), join(dir, bin));
  }
  NO_NODE_DIR = dir;
  return dir;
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

  it("achado 2: node ausente do PATH — o gate nega fechado quando o tracker pode estar ligado, com a razão fixa (rodada 2: PATH com symlinks, sem depender de onde o node do host mora)", () => {
    const d = project();
    const semNode = { ...ENV, PATH: pathWithoutNode() };
    const out = JSON.parse(gateOut(d, "mcp__fake-mcp__create_record", undefined, d, semNode));
    assert.equal(out?.hookSpecificOutput.permissionDecision, "deny");
    assert.match(out?.hookSpecificOutput.permissionDecisionReason ?? "", /indisponível/);
  });

  it("achado 2: node falha no boot (NODE_OPTIONS quebrado) — o gate nega fechado, com a razão fixa (rodada 2)", () => {
    const d = project();
    const bootQuebrado = { ...ENV, NODE_OPTIONS: "--require /caminho/inexistente-xyz-123.js" };
    const out = JSON.parse(gateOut(d, "mcp__fake-mcp__create_record", undefined, d, bootQuebrado));
    assert.equal(out?.hookSpecificOutput.permissionDecision, "deny");
    assert.match(out?.hookSpecificOutput.permissionDecisionReason ?? "", /indisponível/);
  });

  it("achado 2: tracker desligado — o node nem roda, mesmo sem node no PATH", () => {
    // project() sempre cria .context/runtime/progress; sem removê-lo o pré-filtro (na
    // dúvida, diz sim) chamaria o node de qualquer jeito — o que aqui é o comportamento
    // CORRETO (acha que pode haver tracker), só não é o que este teste quer exercitar.
    const d = project({ yaml: "git:\n  strategy: branch-flow\n", map: null });
    rmSync(join(d, ".context/runtime"), { recursive: true, force: true });
    const semNode = { ...ENV, PATH: pathWithoutNode() };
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

// --- Correção — rodada 2 (re-revisão de c91883a + 0d7fadc) ---

describe("correção — rodada 2", () => {
  it("achado A: hook invocado por um caminho de plugin com symlink continua negando (a guarda de main não pode dar 'no-op' silencioso)", () => {
    const d = project();
    const symlinkedRepo = join(mkdtempSync(join(tmpdir(), "e2e-tg-pluginlink-")), "plugin");
    symlinkSync(REPO, symlinkedRepo);
    const hookViaSymlink = join(symlinkedRepo, "hooks/tracker-write-gate");
    // Invoca o hook DIRETO pelo caminho symlinkado (não pela constante HOOK, que aponta pro
    // caminho real) — reproduz exatamente a sonda do re-revisor: PLUGIN_ROOT montado por
    // dentro do symlink, argv[1] do node também symlinkado, e import.meta.url resolvido por
    // realpath. Antes da correção: status 0, stdout vazio (a guarda dava falso e não fazia
    // nada) — o hook shell antigo tratava isso como allow.
    const r = spawnSync("bash", [hookViaSymlink], {
      cwd: d, env: ENV, encoding: "utf8",
      input: JSON.stringify({ session_id: "s", cwd: d, hook_event_name: "PreToolUse", tool_name: "mcp__fake-mcp__create_record", tool_input: { model: "task", values: {} } }),
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.trim(), "a saída não deveria vir vazia (era exatamente o sintoma do bug)");
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
    assert.ok(out.hookSpecificOutput.permissionDecisionReason, "deveria vir com uma razão, fixa ou não");
  });

  it("achado B: pré-filtro frouxo — 'tracker' em qualquer posição do arquivo (TAB, NBSP, BOM duplo, VT, U+3000, ou depois de outra chave) já sobe o node, sem depender de .context/runtime/progress", () => {
    const tail = "\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";
    const ON_VARIANTS = {
      "TAB antes de tracker": `\ttracker:${tail}`,
      "NBSP antes de tracker": ` tracker:${tail}`,
      "BOM duplo": `﻿﻿tracker:${tail}`,
      "VT antes de tracker": `tracker:${tail}`,
      "U+3000 antes de tracker": `　tracker:${tail}`,
      "tracker<NBSP>:": `tracker :${tail}`,
      "\\ttracker: depois de outra chave": `outraChave: 1\n\ttracker:${tail}`,
    };
    for (const [nome, yaml] of Object.entries(ON_VARIANTS)) {
      const d = project({ yaml, map: MAP });
      // Sem o diretório do Progresso: só a heurística "contém 'tracker'" pode subir o node.
      rmSync(join(d, ".context/runtime"), { recursive: true, force: true });
      assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny", nome);
    }
  });
});

// --- Correção — rodada 3 (re-revisão de da606c0) ---

describe("correção — rodada 3", () => {
  it("achado N1 (Critical): em TODO caminho de allow, o stdout do hook vem LITERALMENTE vazio — nunca um allow explícito", () => {
    // outro servidor MCP, com o tracker do projeto ligado.
    assert.equal(gateOut(project(), "mcp__outro-servidor__create_record"), "", "outro servidor MCP com tracker ligado");

    // tracker desligado de verdade.
    assert.equal(gateOut(project({ yaml: "git:\n  strategy: branch-flow\n", map: null }), "mcp__fake-mcp__create_record"), "", "tracker desligado");

    // 'tracker' só aparece dentro de um comentário — não liga o tracker de verdade, mas o
    // pré-filtro frouxo (achado B) sobe o node mesmo assim.
    assert.equal(gateOut(project({ yaml: "# tracker: enabled: true\ngit:\n  strategy: branch-flow\n", map: null }), "mcp__fake-mcp__create_record"), "", "tracker só em comentário");

    // Uma chave sem relação nenhuma (issue_tracker) contém a substring 'tracker'.
    assert.equal(gateOut(project({ yaml: "issue_tracker: jira\n", map: null }), "mcp__fake-mcp__create_record"), "", "issue_tracker: jira");

    // Tracker desligado no YAML, mas .context/runtime/progress existe (project() sempre cria) —
    // o OUTRO heurístico do pré-filtro sobe o node; o parser real ainda diz que está desligado.
    assert.equal(gateOut(project({ yaml: "git:\n  strategy: branch-flow\n", map: null }), "mcp__fake-mcp__create_record"), "", "só com .context/runtime/progress");

    // Ferramenta de leitura declarada em gate.allowTools.
    assert.equal(gateOut(project(), "mcp__fake-mcp__search_records"), "", "allowTools de leitura");

    // create_record com modelo fora do tracker E modelScopedTools declarado (MAP já declara).
    assert.equal(gateOut(project(), "mcp__fake-mcp__create_record", { model: "res.partner" }), "", "create_record em modelo fora do tracker com modelScopedTools declarado");

    // Diretório que não é repositório git nenhum, sem nenhum sinal de tracker.
    const semGit = mkdtempSync(join(tmpdir(), "e2e-tg-semgit-"));
    assert.equal(gateOut(semGit, "mcp__fake-mcp__create_record"), "", "diretório sem git");
  });

  it("achado N3: ruído no stdout do node não escapa — a saída final do hook é EXATAMENTE o JSON canônico de deny, numa linha só", () => {
    const d = project();
    const noisyDir = mkdtempSync(join(tmpdir(), "e2e-tg-noisy-"));
    const noisy = join(noisyDir, "noisy-preload.cjs");
    // --require roda ANTES do nosso script: imprime ruído no MESMO stdout, antes do token.
    writeFileSync(noisy, "console.log('ruido inesperado, nao deveria vazar pro Claude Code');\n");
    const ruidoso = { ...ENV, NODE_OPTIONS: `--require ${noisy}` };
    const out = gateOut(d, "mcp__fake-mcp__create_record", undefined, d, ruidoso);
    assert.doesNotMatch(out, /ruido inesperado/, "o ruído não pode vazar pro Claude Code");
    let parsed;
    try { parsed = JSON.parse(out); } catch { assert.fail(`stdout deveria ser um único JSON: ${JSON.stringify(out)}`); }
    assert.equal(parsed.hookSpecificOutput.permissionDecision, "deny");
    assert.equal(out.trim().split("\n").filter(Boolean).length, 1, "stdout deveria ter uma única linha não vazia");
  });
});

// --- Correção — rodada 4 (re-revisão de 8318c14) ---

// Superfície node → shell → Claude Code como teste de PROPRIEDADE (achados 1, 3, 4 e 6). Um
// `node` FALSO na frente do PATH imprime bytes programados e sai com um status programado; o
// hook REAL roda num projeto mínimo em que o pré-filtro diz "talvez ligado". Nada versionado é
// mutado. Invariante para TODA combinação: exit 0 e stdout vazio (abstenção) OU exatamente uma
// linha UTF-8 estrita com o deny canônico — nunca "allow". Semântica fixada: allow exato →
// vazio; status != 0 → deny fixo; ruído + allow → vazio; qualquer deny presente → deny (razão
// da PRIMEIRA linha de deny); NUL em volta do token → deny.
const TK = "DEVFLOW_GATE:";
const bytes = (...partes) => Buffer.concat(partes.map((p) => (typeof p === "string" ? Buffer.from(p, "utf8") : Buffer.from(p))));
const VAZIO = { kind: "vazio" };
const FIXO = { kind: "fixo" };
const GENERICA = { kind: "generica" };
const razao = (text) => ({ kind: "razao", text });
const RAZAO_FIXA = "DevFlow (tracker): gate do tracker indisponível — node ausente ou falhou; corrija antes de escrever no tracker";
const RAZAO_GENERICA = "DevFlow (tracker): escrita negada (motivo não pôde ser exibido com segurança)";
// Como o node real emite uma razão pt-BR: JSON já escapado, em ASCII imprimível.
const RAZAO_ESCAPADA = "permiss\\u00e3o expirada \\u2014 gere o plano e aprove de novo";
const RAZAO_DECODIFICADA = "permissão expirada — gere o plano e aprove de novo";
const RUIDO = "[dotenv@16.4.5] injecting env (0) from .env\n";
// [nome, stdout programado do node, resultado esperado com status 0]. Status != 0 → sempre FIXO.
const CASOS_SUPERFICIE = [
  ["vazio", bytes(""), FIXO],
  ["allow + LF", bytes(TK, "allow\n"), VAZIO],
  ["allow sem LF", bytes(TK, "allow"), VAZIO],
  ["allow repetido, com linhas vazias", bytes(TK, "allow\n\n", TK, "allow\n", TK, "allow\n\n\n"), VAZIO],
  ["espaço antes do allow", bytes(" ", TK, "allow\n"), FIXO],
  ["espaço depois do allow", bytes(TK, "allow \n"), FIXO],
  ["allow com CRLF", bytes(TK, "allow\r\n"), FIXO],
  ["allow com CR sem LF", bytes(TK, "allow\r"), FIXO],
  ["allowx", bytes(TK, "allowx\n"), FIXO],
  ["ALLOW maiúsculo", bytes(TK, "ALLOW\n"), FIXO],
  ["devflow_gate minúsculo", bytes("devflow_gate:allow\n"), FIXO],
  ["BOM antes do allow", bytes("\ufeff", TK, "allow\n"), FIXO],
  ["zero-width antes do allow", bytes("\u200b", TK, "allow\n"), FIXO],
  ["DEVFLOW_GATE:deny sem razão", bytes(TK, "deny\n"), FIXO],
  ["só ruído", bytes(RUIDO), FIXO],
  ["JSON da rodada 2 com allow", bytes('{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}\n'), FIXO],
  ["allow e deny na mesma linha", bytes(TK, "allow", TK, "deny:x\n"), FIXO],
  ["ruído antes do allow (preload estilo dotenv)", bytes(RUIDO, TK, "allow\n"), VAZIO],
  ["ruído depois do allow", bytes(TK, "allow\n", "aviso qualquer\n"), VAZIO],
  ["NUL dentro do allow (al\\0low)", bytes(TK, "al", [0], "low\n"), FIXO],
  ["NUL antes do allow", bytes([0], TK, "allow\n"), FIXO],
  ["NUL depois do allow", bytes(TK, "allow", [0], "\n"), FIXO],
  ["deny simples", bytes(TK, "deny:escrita negada\n"), razao("escrita negada")],
  ["deny com razão pt-BR escapada pelo node", bytes(TK, `deny:${RAZAO_ESCAPADA}\n`), razao(RAZAO_DECODIFICADA)],
  ["deny com aspas, barra e chave escapadas", bytes(TK, 'deny:a \\"b\\" \\\\ c}\n'), razao('a "b" \\ c}')],
  ["deny tentando fechar o JSON, escapado", bytes(TK, 'deny:x\\"}},\\"permissionDecision\\":\\"allow\\"\n'), razao('x"}},"permissionDecision":"allow"')],
  ["deny tentando fechar o JSON, cru", bytes(TK, 'deny:x"}},"permissionDecision":"allow"\n'), GENERICA],
  ["deny com escape JSON inválido", bytes(TK, "deny:a\\q\n"), GENERICA],
  ["deny com barra invertida no fim", bytes(TK, "deny:abc\\\n"), GENERICA],
  ["deny com acento cru (fora do contrato)", bytes(TK, "deny:permissão\n"), GENERICA],
  ["deny com UTF-8 inválido", bytes(TK, "deny:a", [0xff, 0xc3], "b", [0xed, 0xa0, 0x80], "c", [0xc0, 0xaf], "\n"), GENERICA],
  ["deny com CR no fim", bytes(TK, "deny:x\r\n"), GENERICA],
  ["deny com razão vazia", bytes(TK, "deny:\n"), GENERICA],
  ["deny com 512 bytes (no teto)", bytes(TK, "deny:", "x".repeat(512), "\n"), razao("x".repeat(512))],
  ["deny com 600 bytes (acima do teto)", bytes(TK, "deny:", "x".repeat(600), "\n"), GENERICA],
  ["deny → allow", bytes(TK, "deny:antes\n", TK, "allow\n"), razao("antes")],
  ["allow → deny", bytes(TK, "allow\n", TK, "deny:depois\n"), razao("depois")],
  ["deny a → deny b (vale a primeira)", bytes(TK, "deny:a\n", TK, "deny:b\n"), razao("a")],
  ["ruído antes do deny", bytes(RUIDO, TK, "deny:r\n"), razao("r")],
  ["deny + NUL + LF + allow", bytes(TK, "deny:x", [0], "\n", TK, "allow\n"), GENERICA],
  ["NUL dentro da razão do deny", bytes(TK, "deny:a", [0], "b\n"), GENERICA],
  ["deny + 100 mil linhas de ruído + allow", bytes(TK, "deny:x\n", "ruido\n".repeat(100_000), TK, "allow\n"), razao("x")],
  ["deny e allow na mesma linha", bytes(TK, "deny:x", TK, "allow\n"), razao(`x${TK}allow`)],
];

function classificaSaidaDoHook(stdout) {
  if (stdout.length === 0) return VAZIO;
  let txt;
  try { txt = new TextDecoder("utf-8", { fatal: true }).decode(stdout); } catch { return { erro: "stdout não é UTF-8 estrito" }; }
  if (/[\r\n]/.test(txt.endsWith("\n") ? txt.slice(0, -1) : txt)) return { erro: `stdout com mais de uma linha: ${JSON.stringify(txt.slice(0, 120))}` };
  let j;
  try { j = JSON.parse(txt); } catch { return { erro: `stdout não é JSON: ${JSON.stringify(txt.slice(0, 120))}` }; }
  const chaves = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o).sort().join(",") : String(o));
  if (chaves(j) !== "hookSpecificOutput") return { erro: `chaves de topo: ${chaves(j)}` };
  const h = j.hookSpecificOutput;
  if (chaves(h) !== "hookEventName,permissionDecision,permissionDecisionReason") return { erro: `chaves do hookSpecificOutput: ${chaves(h)}` };
  if (h.hookEventName !== "PreToolUse" || h.permissionDecision !== "deny" || typeof h.permissionDecisionReason !== "string") {
    return { erro: `não é o deny canônico (allow?): ${JSON.stringify(txt.slice(0, 160))}` };
  }
  if (txt.match(/"permissionDecision"/g).length !== 1) return { erro: "chave permissionDecision repetida no texto" };
  const r = h.permissionDecisionReason;
  if (r === RAZAO_FIXA) return FIXO;
  if (r === RAZAO_GENERICA) return GENERICA;
  if (!r.startsWith("DevFlow (tracker): ")) return { erro: `razão sem o prefixo: ${JSON.stringify(r.slice(0, 80))}` };
  return razao(r.slice("DevFlow (tracker): ".length));
}
const descreve = (e) => (e.kind === "razao" ? `razão ${JSON.stringify(e.text.length > 60 ? `${e.text.slice(0, 60)}…` : e.text)}` : e.kind);

describe("correção — rodada 4", () => {
  it("propriedade: toda saída programada do node × status {0, 1, 137} vira abstenção (stdout vazio) ou UM deny canônico — nunca allow; a ambiguidade escolhe o lado seguro", () => {
    const base = mkdtempSync(join(tmpdir(), "e2e-tg-prop-"));
    const bin = join(base, "bin");
    mkdirSync(bin);
    // Lê o payload inteiro (como o node real), imprime a saída programada e sai com o status
    // programado — 137 de verdade (SIGKILL), não um exit 137.
    writeFileSync(join(bin, "node"), '#!/usr/bin/env bash\ncat >/dev/null\ncat -- "$FAKE_OUT"\nif [ "$FAKE_RC" = 137 ]; then kill -9 $$; fi\nexit "$FAKE_RC"\n', { mode: 0o755 });
    const proj = join(base, "proj");
    mkdirSync(join(proj, ".git"), { recursive: true }); // basta o diretório: o pré-filtro olha [ -d .git ]
    mkdirSync(join(proj, ".context"));
    writeFileSync(join(proj, ".context/.devflow.yaml"), ON);
    const saida = join(base, "saida.bin");
    const payload = JSON.stringify({ session_id: "s", cwd: proj, hook_event_name: "PreToolUse", tool_name: "mcp__fake-mcp__create_record", tool_input: { model: "task" } });
    const falhas = [];
    let execucoes = 0;
    for (const [nome, out, esperadoComStatus0] of CASOS_SUPERFICIE) {
      writeFileSync(saida, out);
      for (const rc of [0, 1, 137]) {
        const r = spawnSync("bash", [HOOK], { cwd: proj, input: payload, env: { ...ENV, PATH: `${bin}:${ENV.PATH}`, FAKE_OUT: saida, FAKE_RC: String(rc) } });
        execucoes++;
        const onde = `${nome} [status ${rc}]`;
        if (r.status !== 0) { falhas.push(`${onde}: o hook saiu ${r.status}`); continue; }
        const veio = classificaSaidaDoHook(r.stdout);
        const esperado = rc === 0 ? esperadoComStatus0 : FIXO;
        if (veio.erro) falhas.push(`${onde}: ${veio.erro}`);
        else if (veio.kind !== esperado.kind || (esperado.kind === "razao" && veio.text !== esperado.text)) {
          falhas.push(`${onde}: esperado ${descreve(esperado)}, veio ${descreve(veio)}`);
        }
      }
    }
    assert.equal(execucoes, CASOS_SUPERFICIE.length * 3);
    assert.deepEqual(falhas, []);
  });

  it("achado 3: o node real emite a razão já escapada em ASCII imprimível, e o acento chega intacto ao Claude Code depois do JSON.parse", () => {
    const d = project();
    writeFileSync(join(contextPaths(d).progress, "write-permit.json"), JSON.stringify({ planId: P, mcpServer: "fake-mcp", database: "fake-db", expiresAt: 1 }));
    const payload = JSON.stringify({ session_id: "s", cwd: d, hook_event_name: "PreToolUse", tool_name: "mcp__fake-mcp__create_record", tool_input: { model: "task" } });
    const node = spawnSync("node", [join(REPO, "scripts/tracker-gate.mjs")], { cwd: d, env: ENV, encoding: "utf8", input: payload });
    assert.equal(node.status, 0, node.stderr);
    assert.equal(node.stdout, `${TK}deny:${RAZAO_ESCAPADA}\n`);
    const out = gateOut(d, "mcp__fake-mcp__create_record");
    assert.match(out, /^[\x20-\x7e]+$/, "a saída do hook é ASCII puro");
    assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, `DevFlow (tracker): ${RAZAO_DECODIFICADA}`);
  });

  it("achado 2: composto de leitura em allowTools (get_or_create_task, search_and_replace) invalida o mapa — o gate nega em vez de liberar sem permissão", () => {
    for (const tool of ["get_or_create_task", "search_and_replace"]) {
      const d = project({ map: MAP.replace("    - search_records\n", `    - search_records\n    - ${tool}\n`) });
      const out = gateOut(d, `mcp__fake-mcp__${tool}`, {});
      assert.equal(JSON.parse(out || "null")?.hookSpecificOutput?.permissionDecision, "deny", `${tool}: ${JSON.stringify(out)}`);
      assert.match(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, /mapa do tracker ausente ou inválido/, tool);
    }
  });
});

// --- Task 18b: abort fecha o lote e o gate real volta a negar ---

describe("Task 18b — abort", () => {
  it("abort fecha o lote aprovado: apaga a permissão e o hook nega; restaurar a permissão à mão (órfã, como se o clearPermit falhasse) continua negando", () => {
    const d = project();
    const plan = approve(d);
    const permitPath = join(contextPaths(d).progress, "write-permit.json");
    const permitText = readFileSync(permitPath, "utf8");
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "allow", "lote aprovado: a escrita passa");
    assert.deepEqual(ok(cli(d, ["abort", `--plan=${plan.planId}`])), { ok: true, planId: plan.planId });
    assert.equal(existsSync(permitPath), false, "o abort apagou a permissão");
    assert.equal(gate(d, "mcp__fake-mcp__create_record"), "deny", "sem permissão, o gate nega");
    writeFileSync(permitPath, permitText); // permissão órfã, ainda dentro dos 15 min
    const out = JSON.parse(gateOut(d, "mcp__fake-mcp__create_record"));
    assert.equal(out.hookSpecificOutput.permissionDecision, "deny", "o gate relê o ledger: lote abortado não está aprovado");
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /não está aprovado/);
  });
});
