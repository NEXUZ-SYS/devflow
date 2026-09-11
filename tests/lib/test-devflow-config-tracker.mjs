// tracker: no parser único (ADR-011, ADR-015). Opt-in; fail-closed quando presente e inválido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readTracker, readTrackerFromPath, TRACKER_DEFAULTS, normalizeYamlLeaf,
  readProtectedBranches, readProtectedBranchesFromPath, DEFAULT_PROTECTED_BRANCHES,
} from "../../scripts/lib/devflow-config.mjs";

const VALID = `tracker:
  enabled: true
  adapter: odoo
  mcpServer: MCP_interno
  expect:
    database: odoo-17
  sync: on-finish
  timing:
    enabled: false
    idleThresholdMin: 15
`;

test("sem bloco tracker: → defaults desligados, sem lançar", () => {
  assert.deepEqual(readTracker("git:\n  strategy: branch-flow\n"), TRACKER_DEFAULTS);
});

test("bloco válido é lido com os tipos certos", () => {
  const t = readTracker(VALID);
  assert.equal(t.enabled, true);
  assert.equal(t.adapter, "odoo");
  assert.equal(t.mcpServer, "MCP_interno");
  assert.equal(t.expect.database, "odoo-17");
  assert.equal(t.sync, "on-finish");
  assert.deepEqual(t.timing, { enabled: false, idleThresholdMin: 15 });
});

test("tolera comentário inline em todos os escalares (o bug do permissions.yaml)", () => {
  const t = readTracker(VALID
    .replace("enabled: true", "enabled: true   # liga")
    .replace("mcpServer: MCP_interno", "mcpServer: MCP_interno  # .mcp.json")
    .replace("idleThresholdMin: 15", "idleThresholdMin: 15  # minutos"));
  assert.equal(t.enabled, true);
  assert.equal(t.mcpServer, "MCP_interno");
  assert.equal(t.timing.idleThresholdMin, 15);
});

test("mcpServer com espaço é rejeitado (prefixo de ferramenta ambíguo)", () => {
  assert.throws(() => readTracker(VALID.replace("MCP_interno", '"odoo interno"')), /mcpServer/);
});

test("expect.database fora do charset é rejeitado (vai para mensagens de erro)", () => {
  assert.throws(() => readTracker(VALID.replace("database: odoo-17", 'database: "odoo 17; rm"')), /expect\.database/);
});

test("ligado sem adapter ou sem mcpServer → fail-closed", () => {
  assert.throws(() => readTracker(VALID.replace("  adapter: odoo\n", "")), /adapter/);
  assert.throws(() => readTracker(VALID.replace("  mcpServer: MCP_interno\n", "")), /mcpServer/);
});

test("desligado não exige adapter nem mcpServer", () => {
  assert.equal(readTracker("tracker:\n  enabled: false\n").enabled, false);
});

test("sync fora do vocabulário é rejeitado", () => {
  assert.throws(() => readTracker(VALID.replace("sync: on-finish", "sync: always")), /sync/);
});

test("idleThresholdMin fora de 1..240 é rejeitado", () => {
  assert.throws(() => readTracker(VALID.replace("idleThresholdMin: 15", "idleThresholdMin: 0")), /idleThresholdMin/);
});

test("tracker: presente mas não é mapa → fail-closed", () => {
  assert.throws(() => readTracker("tracker: sim\n"), /tracker/);
});

test("input não-string devolve defaults", () => {
  assert.deepEqual(readTracker(null), TRACKER_DEFAULTS);
});

test("readTrackerFromPath: arquivo ausente → defaults; presente → lido", () => {
  const d = mkdtempSync(join(tmpdir(), "rt-"));
  assert.deepEqual(readTrackerFromPath(join(d, "nao-existe.yaml")), TRACKER_DEFAULTS);
  writeFileSync(join(d, "c.yaml"), VALID);
  assert.equal(readTrackerFromPath(join(d, "c.yaml")).adapter, "odoo");
});

test("normalizeYamlLeaf tira comentário e aspas e tipa", () => {
  assert.equal(normalizeYamlLeaf("true  # x"), true);
  assert.equal(normalizeYamlLeaf("'abc'"), "abc");
  assert.equal(normalizeYamlLeaf("42 # n"), 42);
  assert.equal(normalizeYamlLeaf(7), 7);
});

test("branches protegidas: lista do git:, com comentário, e default", () => {
  assert.deepEqual(readProtectedBranches("git:\n  protectedBranches: [main, develop]  # x\n"), ["main", "develop"]);
  assert.deepEqual(readProtectedBranches("git:\n  strategy: branch-flow\n"), [...DEFAULT_PROTECTED_BRANCHES]);
  assert.deepEqual(readProtectedBranches(null), [...DEFAULT_PROTECTED_BRANCHES]);
  assert.deepEqual([...DEFAULT_PROTECTED_BRANCHES], ["main", "master", "develop"]);
  const d = mkdtempSync(join(tmpdir(), "rt-"));
  assert.deepEqual(readProtectedBranchesFromPath(join(d, "nada.yaml")), [...DEFAULT_PROTECTED_BRANCHES]);
});
