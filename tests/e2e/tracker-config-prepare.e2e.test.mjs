// tests/e2e/tracker-config-prepare.e2e.test.mjs — executa de verdade os blocos bash da §4.8
// (preparo e hooks), exatamente como estão na skill. SAFETY: tmpdir, HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { withoutInheritedGitEnv } from "../helpers/git-env.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const SKILL = readFileSync(join(REPO, "skills/config/SKILL.md"), "utf8");
const HOME = mkdtempSync(join(tmpdir(), "e2e-cfg-home-"));
const ENV = {
  ...withoutInheritedGitEnv(), HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  CLAUDE_PLUGIN_ROOT: REPO,
};
const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();

// Primeiro bloco ```bash depois do marcador, sem a indentação da lista.
function block(marker, adapter = "fake") {
  const i = SKILL.indexOf(marker);
  assert.ok(i > 0, `marcador ${marker} ausente na §4.8`);
  const open = SKILL.indexOf("```bash\n", i);
  const close = SKILL.indexOf("```", open + 8);
  const indent = SKILL.slice(SKILL.lastIndexOf("\n", open) + 1, open);
  return SKILL.slice(open + 8, close).split("\n")
    .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l)).join("\n")
    .replaceAll("<adapter>", adapter);
}
function repo({ hooksPath } = {}) {
  const d = mkdtempSync(join(tmpdir(), "e2e-cfg-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  if (hooksPath) g(d, "config", "core.hooksPath", hooksPath);
  writeFileSync(join(d, "base.txt"), "base\n"); g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  return d;
}
const bash = (d, script) => spawnSync("bash", ["-c", script], { cwd: d, env: ENV, encoding: "utf8" });

describe("§4.8 executada de verdade", () => {
  it("preparo: diretórios, .gitignore sem duplicar e mapa copiado sem sobrescrever o do projeto", () => {
    const d = repo();
    assert.equal(bash(d, block("<!-- tracker-prepare -->")).status, 0);
    assert.ok(existsSync(join(d, ".context/runtime/progress")));
    assert.ok(existsSync(join(d, ".context/tracker/fake.map.yaml")), "mapa do adaptador copiado");
    writeFileSync(join(d, ".context/tracker/fake.map.yaml"), "adapter: fake\nfields: {}\n# do projeto\n");
    assert.equal(bash(d, block("<!-- tracker-prepare -->")).status, 0);
    assert.match(readFileSync(join(d, ".context/tracker/fake.map.yaml"), "utf8"), /# do projeto/, "o mapa do projeto não é sobrescrito");
    assert.equal(readFileSync(join(d, ".gitignore"), "utf8").split("\n").filter((l) => l === ".context/runtime/").length, 1);
  });

  it("preparo rodado numa worktree cria o diretório na árvore principal e o mapa na worktree", () => {
    const d = repo();
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-cfg-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "feat/wt");
    assert.equal(bash(wt, block("<!-- tracker-prepare -->")).status, 0);
    assert.ok(existsSync(join(d, ".context/runtime/progress")), "diretório na árvore principal");
    assert.ok(!existsSync(join(wt, ".context/runtime/progress")));
    assert.ok(existsSync(join(wt, ".context/tracker/fake.map.yaml")), "mapa versionado na worktree");
    assert.match(readFileSync(join(d, ".git/info/exclude"), "utf8"), /^\.context\/runtime\/$/m);
  });

  it("preparo não cola a linha num .gitignore sem quebra de linha no fim", () => {
    const d = repo();
    writeFileSync(join(d, ".gitignore"), "node_modules");
    assert.equal(bash(d, block("<!-- tracker-prepare -->")).status, 0);
    assert.deepEqual(readFileSync(join(d, ".gitignore"), "utf8").split("\n").filter(Boolean), ["node_modules", ".context/runtime/"]);
  });

  it("hooks: instala post-commit e post-rewrite, liga o marcador e o commit entra no ledger", () => {
    const d = repo();
    bash(d, block("<!-- tracker-prepare -->"));
    writeFileSync(join(d, ".context/.devflow.yaml"), ON);
    const r = bash(d, block("<!-- tracker-hooks -->"));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /"timing":/);
    assert.match(readFileSync(join(d, ".git/hooks/post-commit"), "utf8"), /devflow:progress-hook/);
    writeFileSync(join(d, "a.txt"), "a\n"); g(d, "add", "a.txt"); g(d, "commit", "-q", "-m", "feat: a");
    assert.match(readFileSync(join(d, ".context/runtime/progress/ledger.jsonl"), "utf8"), /"ev":"observed"/);
  });

  it("hooks com core.hooksPath: o bloco termina, nada é escrito e o trecho é impresso", () => {
    const d = repo({ hooksPath: ".husky/_" });
    bash(d, block("<!-- tracker-prepare -->"));
    writeFileSync(join(d, ".context/.devflow.yaml"), ON);
    const r = bash(d, block("<!-- tracker-hooks -->"));
    assert.equal(r.status, 0);
    assert.match(r.stdout, /install post-commit: exit 3/);
    assert.match(r.stderr, /devflow-hooks\/post-commit/);
    assert.equal(existsSync(join(d, ".husky")), false);
  });

  // Ruling do controller (contenção ADR-014): estado sob .context/runtime/progress vindo de
  // clone não é confiável. Se .context/runtime for symlink, o preparo tem que recusar ANTES
  // de qualquer mkdir/add_line/cp — nunca escrever fora do repo através do link.
  it("preparo recusa .context/runtime symlink: nada é escrito, nem fora nem dentro do repo", () => {
    const d = repo();
    mkdirSync(join(d, ".context"), { recursive: true });
    const outside = mkdtempSync(join(tmpdir(), "e2e-cfg-outside-"));
    symlinkSync(outside, join(d, ".context/runtime"));
    const r = bash(d, block("<!-- tracker-prepare -->"));
    assert.notEqual(r.status, 0, "o preparo precisa recusar symlink em .context/runtime");
    assert.ok(!existsSync(join(outside, "progress")), "o diretório de fora continua sem progress");
    assert.ok(!existsSync(join(d, ".gitignore")) || !readFileSync(join(d, ".gitignore"), "utf8").includes(".context/runtime/"),
      "o .gitignore do projeto não ganhou a linha");
  });
});
