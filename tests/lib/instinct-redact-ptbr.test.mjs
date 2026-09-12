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
