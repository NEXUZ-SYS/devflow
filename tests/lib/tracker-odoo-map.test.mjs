// tests/lib/tracker-odoo-map.test.mjs — mapa default do Odoo 17 contra o schema real (ADR-015).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { loadMap, resolveMap, gateSpec } from "../../scripts/lib/tracker-map.mjs";
import { trackerFiles } from "../../scripts/lib/gen-known-hashes.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const MAP_PATH = join(REPO, "assets/tracker/odoo.map.yaml");
const FIX = join(REPO, "tests/fixtures/tracker/odoo17-project-task-fields.json");
const TEXT = readFileSync(MAP_PATH, "utf-8");
const REAL = new Set(JSON.parse(readFileSync(FIX, "utf-8")).fields);
const CUSTOM = ["sprint_id", "pr_uri", "is_process_task", "task_type", "complexity", "story_points", "severity"];
const VANILLA = new Set([...REAL].filter((f) => !CUSTOM.includes(f)));

test("o mapa default carrega e usa só o vocabulário canônico", () => {
  const m = loadMap(TEXT);
  assert.equal(m.adapter, "odoo");
  assert.equal(m.models.work_item, "project.task");
  assert.deepEqual(Object.keys(m.fields).sort(), ["assignees", "branch", "path", "pr", "project", "size", "sprint", "state", "title", "type"]);
});

test("Odoo interno de hoje (sem x_devflow_branch): nada obrigatório falta; branch cai", () => {
  const r = resolveMap(loadMap(TEXT), REAL);
  assert.deepEqual(r.missingRequired, []);
  assert.deepEqual(r.dropped, ["branch"]);
  assert.equal(r.resolved.sprint.field, "sprint_id");
});

test("Odoo padrão: os obrigatórios resolvem; os campos de módulo e Studio caem", () => {
  const r = resolveMap(loadMap(TEXT), VANILLA);
  assert.deepEqual(r.missingRequired, []);
  assert.deepEqual(r.dropped.sort(), ["branch", "pr", "size", "sprint", "type"]);
});

test("override do projeto com branch obrigatório falha fechado até o campo existir", () => {
  const override = TEXT.replace("  branch:\n    field: x_devflow_branch\n", "  branch:\n    field: x_devflow_branch\n    required: true\n");
  assert.notEqual(override, TEXT, "o trecho do branch precisa existir no mapa default");
  assert.deepEqual(resolveMap(loadMap(override), REAL).missingRequired, ["branch → x_devflow_branch"]);
  assert.deepEqual(resolveMap(loadMap(override), new Set([...REAL, "x_devflow_branch"])).missingRequired, []);
});

test("valores traduzem o vocabulário canônico para o do Odoo", () => {
  const m = loadMap(TEXT);
  assert.equal(m.fields.state.values.created, "01_in_progress");
  assert.equal(m.fields.state.values.done, "1_done");
  assert.equal(m.fields.size.values.LARGE, "GG");
  assert.equal(m.fields.type.values.bug, "bug");
  assert.equal(m.progress.key, "ref");
});

test("política do gate: só leitura liberada; modelo pelo argumento model; os modelos do tracker, inclusive o chatter", () => {
  const g = gateSpec(loadMap(TEXT));
  assert.equal(g.modelArg, "model");
  assert.deepEqual([...g.models].sort(), ["account.analytic.line", "mail.message", "project.sprint", "project.task"]);
  assert.ok(g.allowTools.has("search_records"));
  for (const t of g.allowTools) assert.doesNotMatch(t, /create|update|delete|execute|import|bulk|manage|switch|write|run/, `${t} não é leitura`);
  // Ruling do controller (checkpoint 2): o mapa default NÃO declara gate.modelScopedTools —
  // create/update/delete continuam fora do allowlist de leitura e, sem a lista de
  // modelScopedTools, QUALQUER outra ferramenta do servidor (em qualquer modelo) só passa
  // com o lote aprovado enquanto o tracker estiver ligado. gateSpec() devolve Set vazio
  // como padrão quando gate.modelScopedTools está ausente (scripts/lib/tracker-map.mjs:180).
  assert.equal(g.modelScopedTools.size, 0);
});

test("progress-cli resolve-map devolve o mesmo resultado, com fields no formato do describe", () => {
  const r = spawnSync("node", [join(REPO, "scripts/progress-cli.mjs"), "resolve-map", `--map=${MAP_PATH}`, "--fields=-"],
    { encoding: "utf-8", input: JSON.stringify([...REAL]) });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.dropped, ["branch"]);
  assert.equal(out.fields.sprint, "sprint_id");
});

test("o mapa entra na família de hashes", () => {
  assert.ok(trackerFiles(REPO).some((f) => f.endsWith("odoo.map.yaml")));
});
