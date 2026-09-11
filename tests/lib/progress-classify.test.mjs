import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConventional, deriveTags, deriveType, CANONICAL_TYPES, SCALES } from "../../scripts/lib/progress-classify.mjs";

test("conventional commit com escopo e breaking", () => {
  assert.deepEqual(parseConventional("feat(auth)!: troca o token"), { type: "feat", breaking: true });
  assert.deepEqual(parseConventional("fix: ajuste"), { type: "fix", breaking: false });
  assert.equal(parseConventional("atualiza coisas"), null);
});

test("tags derivadas", () => {
  assert.deepEqual(deriveTags("feat(x): a"), ["feature"]);
  assert.deepEqual(deriveTags("fix: a"), ["bug-fix"]);
  assert.deepEqual(deriveTags("perf!: a"), ["performance", "breaking"]);
  assert.deepEqual(deriveTags("mensagem livre"), []);
});

test("tipo canônico; branch hotfix/* vence o subject", () => {
  assert.equal(deriveType("feat: a", "feat/x"), "feature");
  assert.equal(deriveType("fix: a", "fix/x"), "bug");
  assert.equal(deriveType("refactor: a", "x"), "improvement");
  assert.equal(deriveType("docs: a", "x"), "documentation");
  assert.equal(deriveType("fix: a", "hotfix/pagamento"), "hotfix");
  assert.equal(deriveType("chore: a", "x"), null);
  assert.equal(deriveType("sem padrão", "x"), null);
});

test("vocabulários fechados", () => {
  assert.deepEqual([...CANONICAL_TYPES].sort(), ["bug", "documentation", "feature", "hotfix", "improvement"]);
  assert.deepEqual([...SCALES], ["QUICK", "SMALL", "MEDIUM", "LARGE"]);
});
