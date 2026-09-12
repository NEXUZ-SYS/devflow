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
// A validação de gate.modelScopedTools virou allowlist na rodada 2 (achado C) — ver abaixo.

// --- Task 10, correção rodada 2 (achado C: modelScopedTools vira ALLOWLIST) ---
// A lista de recusa "parece executor" da rodada 1 era incompleta (deixava passar exec, rpc,
// json_rpc, invoke, query, eval, script, shell, batch, apply, upsert, proxy, post,
// message_post, e variações de caixa como ExecuteMethod/RunSQL/BulkUpdate) e tinha falso
// positivo (recusava callback_url, runbook, transaction, create_action_item). Substituída por
// uma allowlist fechada: só os verbos CRUD básicos, singular ou plural, sem variação de caixa.
test("achado C: gate.modelScopedTools é allowlist fechada — só create|update|delete|write|unlink_record(s)", () => {
  for (const nome of ["execute_method", "ExecuteMethod", "rpc", "bulk_update", "import_data", "orm_search", "\"x;y\""]) {
    assert.throws(() => loadMap(`adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - ${nome}\n`), /modelScopedTools/, nome);
  }
  for (const nome of ["create_record", "update_record", "delete_record", "write_record", "unlink_records"]) {
    assert.ok(loadMap(`adapter: fake\nfields: {}\ngate:\n  modelScopedTools:\n    - ${nome}\n`), nome);
  }
});

// --- Task 10, correção rodada 2 (achado D): WRITE_TOOL_RE ganhou caixa + radicais ---
// Substituída na rodada 3 (achado N2) por uma allowlist fechada — ver abaixo. A lista de
// recusa (blacklist), mesmo ampliada e case-insensitive, continuava estruturalmente
// incompletável: a re-revisão achou 41 de 41 nomes de escrita reais que passavam.

// --- Task 10, correção rodada 3 (achado N2): gate.allowTools vira ALLOWLIST fechada ---
// A blacklist (WRITE_TOOL_RE, rodadas 1 e 2) nunca fecha: toda ferramenta de escrita real
// testada contra ela passava (approve_report_template, send_message, asaas_payment_refund,
// queue_jobs_remove, post_invoice, confirm_order, button_validate, register_payment,
// reconcile, set_state, mark_done) — e ainda tinha falso positivo em leituras (substring
// "action" pegava transaction, "script" pegava subscription/description, "eval" pegava
// evaluation, "exec" pegava execution, "run" pegava runtime). Substituída por allowlist:
// só minúsculas get|list|search|read|fetch|count|describe_<algo>, ou authenticate,
// complete_authentication, name_search (nomes de sessão fora do padrão verbo_objeto).
test("achado N2: gate.allowTools vira allowlist fechada — recusa ferramentas de escrita reais e CreateRecord; aceita as 11 leituras planejadas para a Task 17", () => {
  for (const nome of ["approve_report_template", "send_message", "button_validate", "reconcile", "mark_done", "CreateRecord"]) {
    assert.throws(() => loadMap(`adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - ${nome}\n`), /leitura/, nome);
  }
  const leitura = ["authenticate", "complete_authentication", "get_session_info", "list_companies", "list_models",
    "get_model_schema", "get_record", "search_records", "search_count", "search_read_group", "name_search"];
  const m = loadMap(`adapter: fake\nfields: {}\ngate:\n  allowTools:\n${leitura.map((t) => `    - ${t}`).join("\n")}\n`);
  assert.deepEqual(gateSpec(m).allowTools, new Set(leitura));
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

// --- Task 10, correção rodada 4 (achado 2): segunda camada na allowlist de leitura ---
// O prefixo de leitura sozinho aceitava compostos (get_or_create_task, search_and_replace), que o
// gate liberava sem permissão. O nome agora é quebrado em segmentos por "_", e um segmento que
// seja verbo de escrita ou conectivo recusa o mapa. Vale o segmento inteiro, não a substring.
test("achado 2 (rodada 4): gate.allowTools recusa compostos de leitura (verbo de escrita ou conectivo em qualquer segmento); as 11 leituras continuam aceitas", () => {
  const um = (t) => `adapter: fake\nfields: {}\ngate:\n  allowTools:\n    - ${t}\n`;
  const compostos = ["get_or_create_task", "read_and_mark_done", "list_and_delete", "search_and_replace",
    "fetch_and_apply", "count_and_reset", "describe_and_update", "get_and_set_state"];
  for (const nome of [...compostos, "get_create_task", "search_then_archive", "list_revoke_tokens"]) {
    assert.throws(() => loadMap(um(nome)), /mapa: gate\.allowTools só aceita ferramentas de leitura/, nome);
  }
  const leitura = ["search_records", "search_count", "search_read_group", "get_record", "get_model_schema", "list_models",
    "list_companies", "get_session_info", "name_search", "authenticate", "complete_authentication"];
  for (const t of leitura) assert.doesNotThrow(() => loadMap(um(t)), t);
  const m = loadMap(`adapter: fake\nfields: {}\ngate:\n  allowTools:\n${leitura.map((t) => `    - ${t}`).join("\n")}\n`);
  assert.deepEqual(gateSpec(m).allowTools, new Set(leitura));
  // Segmento inteiro: "add", "set", "or" e "and" dentro de uma palavra não recusam.
  for (const t of ["get_address", "list_settings", "search_orders", "get_candidates"]) assert.doesNotThrow(() => loadMap(um(t)), t);
});
