import { test } from "node:test";
import assert from "node:assert/strict";
import { loadMap, resolveMap, gateSpec } from "../../scripts/lib/tracker-map.mjs";

const MAP = `adapter: fake
models:
  work_item: task
  timesheet: line
gate:
  modelArg: model
  allowTools:
    - search_records
    - get_record
fields:
  title:
    field: name
    required: true
  sprint:
    field: sprint_ref
  branch:
    field: x_branch
    required: true  # obrigatório neste projeto
`;

test("loadMap tipa required mesmo com comentário inline", () => {
  const m = loadMap(MAP);
  assert.equal(m.fields.branch.required, true);
  assert.equal(m.models.work_item, "task");
});

test("resolveMap: presentes resolvem, opcional ausente cai, obrigatório ausente é listado", () => {
  const m = loadMap(MAP);
  const ok = resolveMap(m, new Set(["name", "x_branch"]));
  assert.deepEqual(Object.keys(ok.resolved).sort(), ["branch", "title"]);
  assert.deepEqual(ok.dropped, ["sprint"]);
  assert.deepEqual(ok.missingRequired, []);
  assert.deepEqual(resolveMap(m, ["name"]).missingRequired, ["branch → x_branch"]);
});

test("loadMap rejeita canônico desconhecido, field ausente (o bug da fase R) e required não-booleano", () => {
  assert.throws(() => loadMap("adapter: fake\nfields:\n  cor:\n    field: color\n"), /desconhecido/);
  assert.throws(() => loadMap("adapter: fake\nfields:\n  title:\n    required: true\n"), /field/);
  assert.throws(() => loadMap("adapter: fake\nfields:\n  title:\n    field: name\n    required: sim\n"), /booleano/);
  assert.throws(() => loadMap("fields:\n  title:\n    field: name\n"), /adapter/);
});

test("loadMap valida models e gate", () => {
  assert.throws(() => loadMap("adapter: fake\nfields: {}\nmodels:\n  work_item: \"a b\"\n"), /models/);
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - \"x;y\"\n"), /allowTools/);
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  modelArg: \"a-b c\"\n"), /modelArg/);
});

// --- Task 10, correção rodada 1 (achado 3: ramo de modelo só para CRUD declarado) ---

test("loadMap recusa executor genérico em gate.modelScopedTools; aceita ferramenta CRUD", () => {
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - execute_method\n"), /execução genérica/);
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - orm_search\n"), /execução genérica/);
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - \"x;y\"\n"), /modelScopedTools/);
  assert.ok(loadMap("adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - create_record\n"));
});

test("gateSpec expõe modelScopedTools como Set; ausente vira Set vazio (o mais estrito)", () => {
  const g = gateSpec(loadMap("adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - create_record\n    - update_record\n"));
  assert.deepEqual([...g.modelScopedTools].sort(), ["create_record", "update_record"]);
  assert.deepEqual([...gateSpec(loadMap("adapter: fake\nfields: {}\n")).modelScopedTools], []);
});

test("gateSpec extrai ferramentas liberadas, argumento do modelo e modelos do tracker", () => {
  const g = gateSpec(loadMap(MAP));
  assert.deepEqual([...g.allowTools], ["search_records", "get_record"]);
  assert.equal(g.modelArg, "model");
  assert.deepEqual([...g.models].sort(), ["line", "task"]);
  assert.deepEqual([...gateSpec(loadMap("adapter: fake\nfields: {}\n")).allowTools], []);
});

// --- Correção — rodada 1 (achados da revisão de ccfae57) ---

test("achado 2: chave entre aspas (simples ou dupla) falha em vez de sumir em silêncio", () => {
  assert.throws(() => loadMap('adapter: fake\nfields:\n  branch:\n    "field": x_branch\n    required: true\n'), /aspas/);
  assert.throws(() => loadMap("adapter: fake\nfields:\n  branch:\n    field: x_branch\n    'required': true\n"), /aspas/);
});

test("achado 2: fields: duplicado falha em vez de o segundo bloco vencer em silêncio", () => {
  const dup = "adapter: fake\nfields:\n  branch:\n    field: x_branch\n    required: true\nfields:\n  branch:\n    field: x_branch2\n";
  assert.throws(() => loadMap(dup), /duplicada/);
});

test("achado 2: campo duplicado dentro do mesmo fields: falha", () => {
  const dup = "adapter: fake\nfields:\n  branch:\n    field: x_branch\n    field: x_branch2\n";
  assert.throws(() => loadMap(dup), /duplicada/);
});

test("achado de segurança: gate.allowTools só aceita ferramentas de leitura", () => {
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - create_record\n"), /leitura/);
  assert.throws(() => loadMap("adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - delete_record\n"), /leitura/);
  assert.ok(loadMap("adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - search_records\n"));
});

// --- Correção — rodada 2 (furo no achado 2 + achado 3 do re-revisor) ---

test("achado 2 (rodada 2): tab na indentação de um campo falha em vez de desincronizar do parser", () => {
  const tabbed = "adapter: fake\nfields:\n  branch:\n    field: x_branch\n\trequired: true\n";
  assert.throws(() => loadMap(tabbed), /tab/);
});

test("achado 2 (rodada 2): campo duplicado sem espaço depois do ':' falha (mesma regra de chave do parser)", () => {
  const dup = "adapter: fake\nfields:\n  branch:\n    field: x_branch\n    required: true\n    required:false\n";
  assert.throws(() => loadMap(dup), /duplicada/);
});

test("achado 2 (rodada 2): valor com ':' não é confundido com chave (só a parte antes do primeiro ':' conta)", () => {
  const text = "adapter: fake\nurl: \"http://x:8069\"\nx: 'a: b'\nfields: {}\n";
  assert.ok(loadMap(text));
});

// --- Correcao - rodada 3 (mesma classe do achado 2: outros espacos em branco nao-ASCII) ---
// Usa escapes   / \v / \f / 　 / ﻿ em vez de bytes literais no
// arquivo-fonte, para nao depender de caracteres invisiveis no source.

test("achado 2 rodada 3: espaco em branco nao-ASCII na indentacao falha (NBSP, VT, FF, ideografico)", () => {
  const base = "adapter: fake\nfields:\n  branch:\n    field: x_branch\n";
  const casos = {
    NBSP: "    ",
    "vertical tab": "\v",
    "form feed": "\f",
    ideografico: "　",
  };
  for (const [nome, ws] of Object.entries(casos)) {
    assert.throws(() => loadMap(base + ws + "required: true\n"), /tab|espa/, `deveria falhar com ${nome} na indentacao`);
  }
});

test("achado 2 rodada 3: mapa salvo com BOM continua carregando", () => {
  const text = "﻿adapter: fake\nfields:\n  branch:\n    field: x_branch\n    required: true\n";
  const m = loadMap(text);
  assert.equal(m.adapter, "fake");
  assert.equal(m.fields.branch.required, true);
});
