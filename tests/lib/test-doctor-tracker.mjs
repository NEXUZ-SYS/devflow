// tests/lib/test-doctor-tracker.mjs — checks do tracker e git-hooks pela política D12 (ADR-015).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, truncateSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCheck } from "../../scripts/lib/doctor.mjs";
import { mcpServerNames } from "../../scripts/lib/mcp-config.mjs";

const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";
const MAP = "adapter: fake\nfields:\n  title:\n    field: name\n";
const PMARK = "#!/bin/sh\n# devflow:progress-hook\n";
const SNIP = (hook) => `# devflow:progress-hook\nf="$(git rev-parse --git-common-dir)/devflow-hooks/${hook}"; if [ -x "$f" ]; then "$f" "$@"; fi\n`;

function proj({ yaml, mcpServers = {}, hooks = [], stable = [], map = MAP, progress = true, files = [] }) {
  const d = mkdtempSync(join(tmpdir(), "dt-"));
  mkdirSync(join(d, ".context/tracker"), { recursive: true });
  mkdirSync(join(d, ".git/hooks"), { recursive: true });
  mkdirSync(join(d, ".git/devflow-hooks"), { recursive: true });
  if (progress) mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  if (yaml !== undefined) writeFileSync(join(d, ".context/.devflow.yaml"), yaml);
  if (map) writeFileSync(join(d, ".context/tracker/fake.map.yaml"), map);
  writeFileSync(join(d, ".mcp.json"), JSON.stringify({ mcpServers }));
  for (const [name, body] of hooks) writeFileSync(join(d, ".git/hooks", name), body);
  for (const [name, body] of stable) writeFileSync(join(d, ".git/devflow-hooks", name), body);
  for (const [rel, body] of files) { mkdirSync(join(d, rel, ".."), { recursive: true }); writeFileSync(join(d, rel), body); }
  return d;
}
const ctx = (cwd, { hooksPath = null, version = null, common = join(cwd, ".git") } = {}) => ({
  cwd, which: () => true,
  exec: (bin, args) => {
    if (args[0] === "--version") return version ? { status: 0, stdout: `git version ${version}\n`, stderr: "" } : { status: 1, stdout: "", stderr: "" };
    if (args.includes("--git-common-dir")) return { status: 0, stdout: `${common}\n`, stderr: "" };
    if (args.includes("core.hooksPath")) return hooksPath ? { status: 0, stdout: `${hooksPath}\n`, stderr: "" } : { status: 1, stdout: "", stderr: "" };
    return { status: 1, stdout: "", stderr: "" };
  },
});
const run = (id, c) => getCheck(id).run(c);
const BOTH = [["post-commit", PMARK], ["post-rewrite", PMARK]];

test("mcpServerNames: só nomes, marcando os fora do charset", () => {
  const d = proj({ yaml: ON, mcpServers: { MCP_interno: { url: "https://segredo.example/mcp?token=abc" }, "odoo interno": {} } });
  const out = mcpServerNames(d);
  assert.deepEqual(out, [{ name: "MCP_interno", valid: true }, { name: "odoo interno", valid: false }]);
  assert.doesNotMatch(JSON.stringify(out), /segredo|token|https/);
});

test("tracker-mcp: desligado → OK; bloco inválido → FAIL", () => {
  assert.equal(run("tracker-mcp", ctx(proj({ yaml: "git:\n  strategy: branch-flow\n" }))).status, "OK");
  assert.equal(run("tracker-mcp", ctx(proj({ yaml: "tracker:\n  enabled: true\n" }))).status, "FAIL");
});

test("tracker-mcp: servidor ausente, sem impressão digital ou sem mapa → WARN; completo → OK", () => {
  const r = run("tracker-mcp", ctx(proj({ yaml: ON, mcpServers: { outro: {} } })));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /fake-mcp/);
  // Ruling do controller (Task 13): sem o mcpServer no .mcp.json, o texto tem que
  // explicar o gate de escrita (prefixo exato mcp__<tracker.mcpServer>__) e o formato
  // dos conectores invisíveis ao doctor (claude.ai / plugin) — nunca interpolar nada
  // vindo do .mcp.json, só cfg.mcpServer (config local validada).
  assert.match(r.diagnosis, /gate/);
  assert.match(r.diagnosis, /mcp__claude_ai_/);
  const sem = ON.replace("  expect:\n    database: fake-db\n", "");
  assert.equal(run("tracker-mcp", ctx(proj({ yaml: sem, mcpServers: { "fake-mcp": {} } }))).status, "WARN");
  const semMapa = run("tracker-mcp", ctx(proj({ yaml: ON, mcpServers: { "fake-mcp": {} }, map: null })));
  assert.equal(semMapa.status, "WARN");
  assert.match(semMapa.diagnosis, /mapa/);
  assert.equal(run("tracker-mcp", ctx(proj({ yaml: ON, mcpServers: { "fake-mcp": {} } }))).status, "OK");
});

test("tracker-hook: ligado sem hooks → WARN; com os dois em .git/hooks → OK", () => {
  assert.equal(run("tracker-hook", ctx(proj({ yaml: ON }))).status, "WARN");
  assert.equal(run("tracker-hook", ctx(proj({ yaml: ON, hooks: BOTH }))).status, "OK");
});

test("tracker-hook: ligado sem o diretório do Progresso → WARN (ex.: git clean -xdf)", () => {
  const r = run("tracker-hook", ctx(proj({ yaml: ON, hooks: BOTH, progress: false })));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /diretório do Progresso/);
});

test("tracker-hook: core.hooksPath (husky) com trecho colado e cópia estável → OK; sem a cópia → WARN", () => {
  const files = [[".husky/post-commit", SNIP("post-commit")], [".husky/post-rewrite", SNIP("post-rewrite")]];
  assert.equal(run("tracker-hook", ctx(proj({ yaml: ON, files, stable: BOTH }), { hooksPath: ".husky/_" })).status, "OK");
  const r = run("tracker-hook", ctx(proj({ yaml: ON, files }), { hooksPath: ".husky/_" }));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /cópia estável/);
});

test("tracker-hook: hook em .git/hooks não conta quando há core.hooksPath (o git não o lê)", () => {
  assert.equal(run("tracker-hook", ctx(proj({ yaml: ON, hooks: BOTH }), { hooksPath: ".githooks" })).status, "WARN");
});

test("tracker-hook: ledger acima de 12 MiB → WARN", () => {
  const d = proj({ yaml: ON, hooks: BOTH });
  const ledger = join(d, ".context/runtime/progress/ledger.jsonl");
  writeFileSync(ledger, "");
  truncateSync(ledger, 13 * 1024 * 1024);
  const r = run("tracker-hook", ctx(d));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /MiB/);
});

test("tracker-hook: git anterior à 2.31 e layout sem */.git → WARN", () => {
  const r = run("tracker-hook", ctx(proj({ yaml: ON, hooks: BOTH }), { version: "2.30.2" }));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /2\.31/);
  const d = proj({ yaml: ON, hooks: BOTH });
  const l = run("tracker-hook", ctx(d, { version: "2.43.0", common: join(d, "b.git") }));
  assert.equal(l.status, "WARN");
  assert.match(l.diagnosis, /layout/);
});

test("tracker-hook: timing.jsonl acima de 8 MiB → WARN", () => {
  const d = proj({ yaml: ON, hooks: BOTH });
  const t = join(d, ".context/runtime/progress/timing.jsonl");
  writeFileSync(t, "");
  truncateSync(t, 9 * 1024 * 1024);
  const r = run("tracker-hook", ctx(d));
  assert.equal(r.status, "WARN");
  assert.match(r.diagnosis, /timing\.jsonl/);
});

test("tracker-hook: desligado com hook instalado → WARN; sem nada → OK", () => {
  assert.equal(run("tracker-hook", ctx(proj({ yaml: "git:\n  x: 1\n", hooks: [["post-commit", PMARK]] }))).status, "WARN");
  assert.equal(run("tracker-hook", ctx(proj({ yaml: "git:\n  x: 1\n" }))).status, "OK");
});

test("git-hooks: exige o marcador do auto-mine e reconhece o trecho sob core.hooksPath", () => {
  const Y = "mempalace:\n  autoMine: post-merge\n";
  assert.equal(run("git-hooks", ctx(proj({ yaml: Y, hooks: [["post-merge", "#!/bin/sh\n# devflow:mempalace-automine\n"]] }))).status, "OK");
  assert.equal(run("git-hooks", ctx(proj({ yaml: Y, hooks: [["post-merge", "#!/bin/sh\necho alheio\n"]] }))).status, "WARN", "hook alheio não é o auto-mine");
  const snip = '# devflow:mempalace-automine\nf="$(git rev-parse --git-common-dir)/devflow-hooks/post-merge"; if [ -x "$f" ]; then "$f" "$@"; fi\n';
  const d = proj({ yaml: Y, files: [[".husky/post-merge", snip]], stable: [["post-merge", "# devflow:mempalace-automine\n"]] });
  assert.equal(run("git-hooks", ctx(d, { hooksPath: ".husky/_" })).status, "OK");
});

test("sem ctx.exec o git-hooks mantém o comportamento antigo (.git/hooks)", () => {
  const d = proj({ yaml: "mempalace:\n  autoMine: post-merge\n" });
  assert.equal(getCheck("git-hooks").run({ cwd: d, which: () => true }).status, "WARN");
});

// ── Correção — rodada 1 (I1): contenção do ADR-014 ──────────────────
test("tracker-hook: diretório do Progresso é symlink → WARN de estado recusado, não de tamanho (ADR-014)", () => {
  const outside = mkdtempSync(join(tmpdir(), "dt-outside-"));
  try {
    const ledger = join(outside, "ledger.jsonl");
    writeFileSync(ledger, "");
    truncateSync(ledger, 13 * 1024 * 1024); // acima do limiar de 12 MiB — não pode ser isso a disparar o WARN
    const d = proj({ yaml: ON, hooks: BOTH, progress: false });
    mkdirSync(join(d, ".context/runtime"), { recursive: true });
    symlinkSync(outside, join(d, ".context/runtime/progress"), "dir");
    const r = run("tracker-hook", ctx(d));
    assert.equal(r.status, "WARN");
    assert.doesNotMatch(r.diagnosis, /MiB/);
    assert.match(r.diagnosis, /recusad/);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

// ── Correção — rodada 1 (I2): erro do bloco tracker: não vira "desligado" ──
test("tracker-hook: bloco tracker: inválido não avalia hooks nem sugere desinstalar", () => {
  const bad = "tracker:\n  enabled: true\n  sync: onfinish\n";
  const d = proj({ yaml: bad, hooks: BOTH });
  const r = run("tracker-hook", ctx(d));
  assert.equal(r.status, "WARN");
  assert.equal(r.repair, "");
  assert.doesNotMatch(r.diagnosis, /desinstal/i);
});
