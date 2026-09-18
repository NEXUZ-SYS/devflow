// tests/scripts/test-skill-node-clis.mjs
// SI-1: trava o wiring das CLIs .mjs que substituíram os `node -e` interpolados
// nas skills (adr-pending, path-resolver, orchestrator-*, devflow-yaml-merge).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIB = new URL("../../scripts/lib/", import.meta.url).pathname;
const run = (file, args, opts = {}) =>
  execFileSync("node", [join(LIB, file), ...args], { encoding: "utf8", ...opts });
// Para os casos com exit code diferente de 0 — execFileSync lançaria.
const runRaw = (file, args, input) =>
  spawnSync("node", [join(LIB, file), ...args], { input, encoding: "utf8" });

test("adr-pending: append → read → clear (via CLI)", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-adr-"));
  assert.equal(run("adr-pending.mjs", ["read-candidates"], { cwd: root }).trim(), "[]");
  run("adr-pending.mjs", ["append-candidate", "E", "", "minha decisão"], { cwd: root });
  const after = JSON.parse(run("adr-pending.mjs", ["read-candidates"], { cwd: root }));
  assert.equal(after.length, 1);
  assert.equal(after[0].phrase, "minha decisão");
  assert.equal(after[0].phase, "E");
  run("adr-pending.mjs", ["clear-pending"], { cwd: root });
  assert.equal(run("adr-pending.mjs", ["read-candidates"], { cwd: root }).trim(), "[]");
});

test("path-resolver: adr-globs aponta o canônico engineering/adrs", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-pr-"));
  mkdirSync(join(root, ".context", "engineering", "adrs"), { recursive: true });
  const out = run("path-resolver.mjs", ["adr-globs"], { cwd: root }).trim();
  assert.match(out, /\.context\/engineering\/adrs\/\*\.md/);
});

test("orchestrator-dispatch: independent-count via stdin", () => {
  const stories = JSON.stringify([{ id: "a", blocked_by: [] }, { id: "b", blocked_by: [] }, { id: "c", blocked_by: ["a"] }]);
  const out = run("orchestrator-dispatch.mjs", ["independent-count"], { input: stories }).trim();
  assert.equal(out, "2");
});

test("orchestrator-dispatch: ready, ready-gates e to-detail via stdin", () => {
  const stories = [
    { id: "g", gate: true, depth: "contrato" },
    { id: "s", depth: "esboço", blocked_by: ["g"] },
    { id: "a", depth: "contrato" },
  ];
  const ready = run("orchestrator-dispatch.mjs", ["ready"], {
    input: JSON.stringify({ stories }),
  }).trim();
  assert.deepEqual(JSON.parse(ready), ["a"]);

  const readyGates = run("orchestrator-dispatch.mjs", ["ready-gates"], {
    input: JSON.stringify({ stories }),
  }).trim();
  assert.deepEqual(JSON.parse(readyGates), ["g"]);

  const toDetail = run("orchestrator-dispatch.mjs", ["to-detail"], {
    input: JSON.stringify({ stories }),
  }).trim();
  assert.deepEqual(JSON.parse(toDetail), []);

  const toDetailAfterGate = run("orchestrator-dispatch.mjs", ["to-detail"], {
    input: JSON.stringify({ stories, doneIds: ["g"] }),
  }).trim();
  assert.deepEqual(JSON.parse(toDetailAfterGate), ["s"]);
});

test("orchestrator-dispatch: count-with-depth via stdin", () => {
  const out = run("orchestrator-dispatch.mjs", ["count-with-depth"], {
    input: JSON.stringify({ stories: [{ id: "a", depth: "contrato" }] }),
  }).trim();
  assert.equal(out, "1");

  const bad = runRaw(
    "orchestrator-dispatch.mjs",
    ["count-with-depth"],
    JSON.stringify({ stories: [{ id: "a", depth: null }] })
  );
  assert.equal(bad.status, 1);
});

// `stories` ausente/null/não-lista virava [] no normalizeStories e count-with-depth
// devolvia 0 — a trava do AO (Step 1.6 do autonomous-loop) liberava o modo paralelo
// para um plano COM profundidade, proibido pelo ADR-016. O array nu (contrato do
// independent-count) é o erro de digitação mais provável e o pior caso.
test("orchestrator-dispatch: payload sem lista de stories sai com erro (fail-closed)", () => {
  const malformed = [
    ["ausente", "{}"],
    ["null", '{"stories": null}'],
    ["objeto", '{"stories": {}}'],
    ["string", '{"stories": "S1"}'],
    ["array nu", '[{"id":"S1","depth":"esboço","gate":false,"blocked_by":[]}]'],
  ];
  for (const sub of ["count-with-depth", "ready", "ready-gates", "to-detail"]) {
    for (const [nome, input] of malformed) {
      const r = runRaw("orchestrator-dispatch.mjs", [sub], input);
      assert.notEqual(r.status, 0, `${sub} com stories ${nome} deveria falhar (saiu com 0: "${r.stdout}")`);
      assert.notEqual(r.stderr.trim(), "", `${sub} com stories ${nome} deveria escrever em stderr`);
    }
  }
});

test("orchestrator-dispatch: independent-count continua aceitando array nu", () => {
  const out = run("orchestrator-dispatch.mjs", ["independent-count"], {
    input: '[{"id":"S1","blocked_by":[]}]',
  }).trim();
  assert.equal(out, "1");
});

test("orchestrator-dispatch: detecção de execução direta via realpath (symlink)", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-dispatch-symlink-"));
  const link = join(root, "orchestrator-dispatch.mjs");
  symlinkSync(join(LIB, "orchestrator-dispatch.mjs"), link);
  // Não usa runRaw (que faz join(LIB, file)) — o symlink vive fora de LIB.
  const result = spawnSync("node", [link, "bogus"], { encoding: "utf8" });
  assert.equal(result.status, 2);
});

// Mesmo guard do orchestrator-dispatch: comparar `file://${process.argv[1]}` com
// import.meta.url falha com symlink (e com caractere que o pathToFileURL escapa),
// e a falha é SILENCIOSA — o CLI simplesmente não roda e sai com 0.
test("path-resolver: detecção de execução direta via realpath (symlink)", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-path-resolver-symlink-"));
  const link = join(root, "path-resolver.mjs");
  symlinkSync(join(LIB, "path-resolver.mjs"), link);

  const bogus = spawnSync("node", [link, "bogus"], { encoding: "utf8", cwd: root });
  assert.equal(bogus.status, 2, `subcomando falso via symlink deveria sair com 2 (saiu com ${bogus.status})`);

  const ok = spawnSync("node", [link, "adr-globs"], { encoding: "utf8", cwd: root });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /adrs\/\*\.md/, "adr-globs via symlink não produziu saída");
});

test("devflow-config: detecção de execução direta via realpath (symlink)", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-devflow-config-symlink-"));
  const link = join(root, "devflow-config.mjs");
  symlinkSync(join(LIB, "devflow-config.mjs"), link);

  const bogus = spawnSync("node", [link, "bogus"], { encoding: "utf8", cwd: root });
  assert.equal(bogus.status, 2, `subcomando falso via symlink deveria sair com 2 (saiu com ${bogus.status})`);

  const ok = spawnSync("node", [link, "read-planning-depth", join(root, "ausente.yaml")], {
    encoding: "utf8",
    cwd: root,
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), "adaptive", "read-planning-depth via symlink não produziu saída");
});

test("orchestrator-dispatch: erros de execução saem com exit 1", () => {
  const invalidDepth = runRaw(
    "orchestrator-dispatch.mjs",
    ["ready"],
    JSON.stringify({ stories: [{ id: "a", depth: "raso" }] })
  );
  assert.equal(invalidDepth.status, 1);
  assert.match(invalidDepth.stderr, /depth inválido/);

  const oversized = "x".repeat(300 * 1024);
  const tooLarge = runRaw("orchestrator-dispatch.mjs", ["ready"], oversized);
  assert.equal(tooLarge.status, 1);
});

test("orchestrator-dispatch: subcomando desconhecido ou ausente sai com exit 2", () => {
  const unknown = runRaw("orchestrator-dispatch.mjs", ["bogus"], "");
  assert.equal(unknown.status, 2);

  const missing = runRaw("orchestrator-dispatch.mjs", [], "");
  assert.equal(missing.status, 2);
});

test("orchestrator-config: block-disabled / block-mode / should-parallelize / check-user-scope", () => {
  assert.match(run("orchestrator-config.mjs", ["block-disabled"]), /orchestrator:/);
  assert.match(run("orchestrator-config.mjs", ["block-mode", "auto"]), /mode:\s*auto|auto/);
  const cfg = JSON.stringify({ orchestrator: { enabled: true, mode: "auto", trigger: { scales: ["LARGE"], minIndependentStories: 2 } } });
  assert.equal(run("orchestrator-config.mjs", ["should-parallelize", "LARGE", "3", "true"], { input: cfg }).trim(), "parallel");
  const plist = "devflow@NEXUZ-SYS\n  Scope: user\nsuperpowers@official\n  Scope: user\n";
  assert.equal(run("orchestrator-config.mjs", ["check-user-scope", "devflow@NEXUZ-SYS", "superpowers@"], { input: plist }).trim(), "USER_SCOPE_OK");
});

test("devflow-yaml-merge: top-level-keys", () => {
  const root = mkdtempSync(join(tmpdir(), "cli-yaml-"));
  const f = join(root, "c.yaml");
  writeFileSync(f, "git:\n  strategy: x\nmempalace:\n  budget: 1\n");
  assert.equal(run("devflow-yaml-merge.mjs", ["top-level-keys", f]).trim(), "git mempalace");
});
