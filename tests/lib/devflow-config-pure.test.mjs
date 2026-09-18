// tests/lib/devflow-config-pure.test.mjs
// ADR-011 / segurança: o parser de config é PURO — sem eval/exec/rede/env.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = readFileSync(
  fileURLToPath(new URL("../../scripts/lib/devflow-config.mjs", import.meta.url)),
  "utf8",
);

const FORBIDDEN = [
  /\beval\s*\(/,
  /new\s+Function\s*\(/,
  /child_process/,
  /\bexecSync\b/, /\bspawnSync\b/, /\bspawn\s*\(/,
  /\bfetch\s*\(/,
  /\bnode:vm\b/, /\brequire\s*\(/,
  /\bimport\s*\(/,          // import() dinâmico
  /process\.env/,
];

for (const re of FORBIDDEN) {
  test(`source não contém ${re}`, () => {
    assert.ok(!re.test(src), `padrão proibido encontrado: ${re}`);
  });
}

test("só importa builtins puros e o parser interno frontmatter.mjs (zero-dep, sem deps externas)", () => {
  // A invariante é: sem deps de terceiros e sem superfície de eval/exec/rede/env
  // (as regras FORBIDDEN acima cobrem o resto). frontmatter.mjs é o parser YAML
  // interno, puro e zero-dep, reusado por readVerify (ADR-013 refina ADR-011).
  // `node:url` entra pelo guard de execução direta (pathToFileURL + realpathSync):
  // é builtin, puro e não abre superfície nenhuma — "zero dependências" é sobre
  // pacotes npm.
  const ALLOWED = new Set(["node:fs", "node:url", "./frontmatter.mjs"]);
  const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  for (const imp of imports) {
    assert.ok(ALLOWED.has(imp), `import inesperado: ${imp}`);
  }
});

test("nenhum import de pacote npm (specifier nu)", () => {
  // Trava o que o allowlist acima quer dizer: qualquer specifier que não seja
  // `node:*` nem relativo é dependência de terceiro.
  const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  for (const imp of imports) {
    assert.ok(
      imp.startsWith("node:") || imp.startsWith("./") || imp.startsWith("../"),
      `dependência de terceiro: ${imp}`,
    );
  }
});
