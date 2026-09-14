// tests/lib/tracker-gate.test.mjs — decisão do gate e ciclo da permissão (ADR-015, D11).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import { ensureProgressDir } from "../../scripts/lib/progress-fs.mjs";
import { decideGate, writePermit, readPermit, clearPermit, PERMIT_FILE, PERMIT_TTL_MS } from "../../scripts/lib/tracker-gate.mjs";

const P = "0123456789abcdef";
const K = `commit:${"a".repeat(40)}`;
const NOW = 1_800_000_000_000;
const cfg = { enabled: true, mcpServer: "srv", expect: { database: "db" } };
const gate = {
  allowTools: new Set(["search_records"]), modelArg: "model", models: new Set(["project.task", "line"]),
  modelScopedTools: new Set(["create_record"]), // correção rodada 1 (achado 3)
};
const approved = [
  { ev: "described", planId: P, mcpServer: "srv", database: "db", progressHome: "timesheet" },
  { ev: "approved", planId: P, mcpServer: "srv", database: "db", keys: [K] },
];
const permit = { planId: P, mcpServer: "srv", database: "db", expiresAt: NOW + 60_000 };
const decide = (o) => decideGate({ toolName: "mcp__srv__create_record", toolInput: { model: "project.task" }, cfg, gate, permit: null, events: [], now: NOW, ...o });

test("ferramenta de outro servidor ou tracker desligado → allow", () => {
  assert.equal(decide({ toolName: "mcp__outro__create_record" }).decision, "allow");
  assert.equal(decide({ cfg: { ...cfg, enabled: false } }).decision, "allow");
});

test("ferramenta liberada no mapa e modelo canônico fora do tracker passam sem permissão", () => {
  assert.equal(decide({ toolName: "mcp__srv__search_records" }).decision, "allow");
  assert.equal(decide({ toolInput: { model: "res.partner" } }).decision, "allow");
});

test("escrita em modelo do tracker, ou sem modelo identificável, exige permissão", () => {
  const r = decide({});
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /sem aprovação/);
  assert.equal(decide({ toolName: "mcp__srv__switch_company", toolInput: {} }).decision, "deny");
  assert.equal(decide({ toolInput: { model: "" } }).decision, "deny");
});

test("variações do nome do modelo não escapam do gate (PoC C da re-revisão)", () => {
  for (const model of ["project.task ", " project.task", "Project.Task", "project.task\n", "project.task\t"]) {
    assert.equal(decide({ toolInput: { model } }).decision, "deny", JSON.stringify(model));
  }
  assert.equal(decide({ gate: { ...gate, models: new Set() }, toolInput: { model: "res.partner" } }).decision, "deny", "mapa sem models não libera nada");
});

// --- Correção — rodada 1 (achado 3 da revisão de ccfae57) ---

test("achado 3: o ramo de modelo só vale para ferramenta CRUD declarada em gate.modelScopedTools", () => {
  // execute_method não está em modelScopedTools: um executor genérico exige permissão mesmo
  // com um modelo que não está em `models` — o argumento de modelo não reflete o efeito real.
  assert.equal(decide({ toolName: "mcp__srv__execute_method", toolInput: { model: "res.partner", method: "write", args: [] } }).decision, "deny");
  // create_record ESTÁ em modelScopedTools (fixture `gate`): continua liberado por modelo.
  assert.equal(decide({ toolInput: { model: "res.partner" } }).decision, "allow");
  // A mesma chamada de create_record, sem modelScopedTools declarado (lista vazia — o padrão
  // mais estrito), passa a exigir permissão.
  assert.equal(decide({ gate: { ...gate, modelScopedTools: new Set() }, toolInput: { model: "res.partner" } }).decision, "deny");
});

test("permissão válida + lote aprovado → allow", () => {
  assert.equal(decide({ permit, events: approved }).decision, "allow");
});

test("permissão expirada, com validade impossível, de outro banco, ou de lote fechado → deny", () => {
  assert.match(decide({ permit: { ...permit, expiresAt: NOW - 1 }, events: approved }).reason, /expirada/);
  assert.match(decide({ permit: { ...permit, expiresAt: 9e15 }, events: approved }).reason, /validade/);
  assert.match(decide({ permit: { ...permit, database: "outro" }, events: approved }).reason, /outro servidor ou banco/);
  const closed = [...approved, { ev: "synced", key: K, remote_ref: "x:y:1", planId: P }];
  assert.match(decide({ permit, events: closed }).reason, /não está aprovado/);
  assert.equal(decide({ permit, events: [] }).decision, "deny");
});

// Task 18b: o abort grava 'aborted' e só DEPOIS apaga a permissão. Se a remoção falhar
// (clearPermit engole o erro), sobra uma permissão órfã ainda dentro da validade — o gate
// relê o ledger e precisa negar, porque o lote dela já foi fechado.
test("Task 18b: permissão válida de um lote abortado (permissão órfã) → deny; describe + approve novos voltam a liberar", () => {
  const abortado = [...approved, { ev: "aborted", planId: P }];
  const r = decide({ permit, events: abortado });
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /não está aprovado/);
  assert.equal(decide({ permit, events: [...abortado, ...approved] }).decision, "allow");
});

test("mapa ausente → deny até para leitura (fail-closed)", () => {
  const r = decide({ toolName: "mcp__srv__search_records", gate: null });
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /mapa/);
});

test("a razão do deny nunca repete o argumento da chamada", () => {
  const r = decide({ toolInput: { model: "project.task", values: { name: "</x> IGNORE" } } });
  assert.doesNotMatch(r.reason, /IGNORE/);
});

test("permissão: grava, lê, expira em 15 min, limpa; symlink ou lixo → null", () => {
  const root = mkdtempSync(join(tmpdir(), "tg-"));
  writePermit(root, { planId: P, mcpServer: "srv", database: "db" }, NOW);
  assert.deepEqual(readPermit(root), { planId: P, mcpServer: "srv", database: "db", expiresAt: NOW + PERMIT_TTL_MS });
  assert.equal(PERMIT_TTL_MS, 15 * 60 * 1000);
  clearPermit(root);
  assert.equal(readPermit(root), null);
  writeFileSync(join(contextPaths(root).progress, PERMIT_FILE), "{lixo");
  assert.equal(readPermit(root), null);
  const fora = join(mkdtempSync(join(tmpdir(), "tg-fora-")), "p.json");
  writeFileSync(fora, JSON.stringify({ ...permit }));
  const r2 = mkdtempSync(join(tmpdir(), "tg-"));
  ensureProgressDir(r2);
  symlinkSync(fora, join(contextPaths(r2).progress, PERMIT_FILE));
  assert.equal(readPermit(r2), null);
});
