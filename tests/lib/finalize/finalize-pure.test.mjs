// tests/lib/finalize/finalize-pure.test.mjs
// Segurança: código que chama git usa só execFileSync (argv), nunca
// shell:true/eval/rede.
//
// O escopo NÃO é mais só scripts/lib/finalize/ — a disciplina vale para todo
// módulo que monta comandos git. Verificado empiricamente antes desta mudança:
// `bash tests/run-lint.sh` saía VERDE com `execSync("git status")` injetado em
// scripts/lib/context-hygiene.mjs, porque o guard não alcançava o arquivo e o
// runner de lint nem executava este teste. Controle que só existe na prosa não
// é controle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../../", import.meta.url));

// dir: varrido por inteiro. only: apenas os arquivos nomeados daquele dir.
const TARGETS = [
  { dir: join(root, "scripts/lib/finalize/") },
  // Correção — rodada 1 (achado m4): a lista nomeia TODAS as libs progress-*/tracker-*
  // que existem em scripts/lib/ (10), não só as 2 que algum teste anterior citava —
  // ver o teste de trava logo abaixo, que reprova se uma faltar.
  { dir: join(root, "scripts/lib/"), only: [
    "context-hygiene.mjs", "progress-classify.mjs", "progress-contract.mjs", "progress-fs.mjs",
    "progress-git.mjs", "progress-ledger.mjs", "progress-local.mjs", "progress-sync.mjs",
    "progress-timing.mjs", "tracker-gate.mjs", "tracker-map.mjs",
  ] },
  { dir: join(root, "scripts/"), only: ["context-hygiene.mjs", "progress-cli.mjs", "tracker-fake.mjs", "tracker-gate.mjs"] },
];

const FORBIDDEN = [
  /\beval\s*\(/,
  /new\s+Function\s*\(/,
  /shell\s*:\s*true/,
  /\bexecSync\s*\(/,
  /\bfetch\s*\(/,
  /\bimport\s*\(/,
];

const guarded = [];
for (const t of TARGETS) {
  const names = t.only ?? readdirSync(t.dir).filter((f) => f.endsWith(".mjs"));
  for (const f of names) guarded.push({ label: f, path: join(t.dir, f) });
}

for (const { label, path } of guarded) {
  const src = readFileSync(path, "utf8");
  for (const re of FORBIDDEN) {
    test(`${label} não contém ${re}`, () => {
      assert.ok(!re.test(src), `padrão proibido em ${path}: ${re}`);
    });
  }
}

// Trava o alcance do próprio guard: se alguém restringir TARGETS de volta a
// finalize/, este teste reprova. Sem ele o guard poderia voltar a não cobrir
// nada sem ninguém perceber — foi exatamente assim que o gap nasceu.
test("o guard cobre os módulos de higiene de contexto", () => {
  const paths = guarded.map((g) => g.path);
  assert.ok(
    paths.some((p) => p.endsWith("scripts/lib/context-hygiene.mjs")),
    "lib/context-hygiene.mjs precisa estar sob o guard",
  );
  assert.ok(
    paths.some((p) => p.endsWith("scripts/context-hygiene.mjs")),
    "scripts/context-hygiene.mjs precisa estar sob o guard",
  );
});

test("o guard cobre os fatos do git do Progresso", () => {
  assert.ok(guarded.some((g) => g.path.endsWith("scripts/lib/progress-git.mjs")), "progress-git.mjs precisa estar sob o guard");
});

// Correção — rodada 1 (achado m4): trava o CONJUNTO. `only` nomeia arquivos à mão —
// uma lib nova progress-*/tracker-*.mjs criada em scripts/lib/ ou scripts/ não entra
// sozinha nessa lista, e ficaria fora do guard sem ninguém perceber (mesma classe do
// gap que abriu este arquivo: um controle que só existe até alguém esquecer de
// atualizar uma lista). Varre os dois diretórios de verdade (readdirSync, não TARGETS)
// e reprova, nomeando o arquivo, se algum progress-*/tracker-*.mjs não estiver no
// conjunto guardado.
// Correção — rodada 2 (achado m2/3): a exceção de *.test.mjs abria uma brecha — um
// scripts/lib/progress-evil.test.mjs (nada impede um teste de existir ali) ficaria
// fora do guard sem a trava reprovar. Removida: TODO progress-*/tracker-*.mjs conta,
// teste ou não. Hoje não existe nenhum progress-*/tracker-* de teste nesses diretórios.
test("trava: todo progress-*/tracker-*.mjs de scripts/ e scripts/lib/ está sob o guard", () => {
  const guardedPaths = new Set(guarded.map((g) => g.path));
  const PATTERN = /^(progress|tracker)-.*\.mjs$/;
  for (const dir of [join(root, "scripts/lib/"), join(root, "scripts/")]) {
    for (const f of readdirSync(dir)) {
      if (!PATTERN.test(f)) continue;
      const p = join(dir, f);
      assert.ok(guardedPaths.has(p), `${p} é progress-*/tracker-*.mjs mas não está sob o guard do finalize-pure`);
    }
  }
});
