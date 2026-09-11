// tests/lib/progress-core-vendor-neutral.test.mjs
// ADR-015: o núcleo nunca nomeia fornecedor, modelo ou ferramenta de tracker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "../..");
const CORE = [
  ...readdirSync(join(REPO, "scripts/lib"))
    .filter((f) => /^progress-.*\.mjs$/.test(f) || f === "tracker-map.mjs" || f === "tracker-gate.mjs")
    .map((f) => join("scripts/lib", f)),
  "scripts/progress-cli.mjs",
  "scripts/tracker-gate.mjs",
  "hooks/tracker-write-gate",
  "hooks/progress-lib.sh",
  "skills/tracker-sync/SKILL.md",
  "skills/progress-ops/SKILL.md",
].filter((p) => existsSync(join(REPO, p)));

// `mcp__${cfg.mcpServer}__` (prefixo montado da config) é permitido; `mcp__<nome literal>` não.
const FORBIDDEN = [/\bodoo\b/i, /\bnotion\b/i, /\bproject\.(task|sprint|project)\b/, /\bmcp__[A-Za-z0-9]/, /account\.analytic/];

test("o guard enxerga o núcleo (não pode passar por vazio)", () => {
  assert.ok(CORE.some((p) => p.endsWith("progress-ledger.mjs")), "progress-ledger.mjs precisa estar sob o guard");
  assert.ok(CORE.some((p) => p.endsWith("progress-fs.mjs")), "progress-fs.mjs precisa estar sob o guard");
});

for (const rel of CORE) {
  const src = readFileSync(join(REPO, rel), "utf-8");
  for (const re of FORBIDDEN) {
    test(`${rel} não contém ${re}`, () => {
      assert.ok(!re.test(src), `nome de fornecedor no núcleo: ${re} em ${rel}`);
    });
  }
}
