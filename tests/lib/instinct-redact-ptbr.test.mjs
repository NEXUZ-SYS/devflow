// tests/lib/instinct-redact-ptbr.test.mjs — redação antes de enviar ao tracker (ADR-015).
import { test } from "node:test";
import assert from "node:assert/strict";
import { redact } from "../../scripts/lib/instinct-redact.mjs";

test("chaves em português são redigidas", () => {
  assert.equal(redact("senha=abc123"), "senha=[REDACTED]");
  assert.equal(redact("chave_api: xyz"), "chave_api=[REDACTED]");
  assert.equal(redact("segredo = s3cr3t"), "segredo=[REDACTED]");
  assert.equal(redact("usuario=joao"), "usuario=[REDACTED]");
});

test("texto comum passa intacto", () => {
  assert.equal(redact("feat(vendas): corrige desconto progressivo"), "feat(vendas): corrige desconto progressivo");
});

// Achado 4 (rodada 1 de correção): "chave" só conta como segredo quando composta
// (chave_api, chave_secreta, api_chave, chave_privada, chave_de_acesso, …) — a
// palavra "chave" sozinha aparece em contextos legítimos (chave estrangeira/primária
// de banco de dados) e não pode virar ruído no nome da tarefa enviado ao ERP.
test("'chave' bare não é redigida — só composta conta como segredo (achado 4)", () => {
  assert.equal(redact("chave: estrangeira"), "chave: estrangeira");
  assert.equal(redact("chave primária: id"), "chave primária: id");
});

test("compostos de 'chave' continuam redigidos nos dois sentidos", () => {
  assert.equal(redact("chave_secreta=xyz"), "chave_secreta=[REDACTED]");
  assert.equal(redact("api_chave: xyz"), "api_chave=[REDACTED]");
  assert.equal(redact("chave_privada=xyz"), "chave_privada=[REDACTED]");
  assert.equal(redact("chave_de_acesso=xyz"), "chave_de_acesso=[REDACTED]");
});

// Achado C (rodada 2 de correção): a regex antiga (chave composta com quantificador
// aninhado) tinha custo ~cúbico — 4000 caracteres chegou a 29s. A reescrita para captura
// linear + decisão em JS precisa continuar rápida sob texto adversarial.
test("redação de texto adversarial (4000 '_') não tem custo quadrático/cúbico — achado C (ReDoS)", () => {
  const s = "_".repeat(4000);
  const t0 = performance.now();
  redact(s);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `redact(4000 chars) levou ${elapsed.toFixed(1)}ms, esperava < 100ms`);
});
