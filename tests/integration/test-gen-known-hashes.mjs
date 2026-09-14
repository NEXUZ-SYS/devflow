// Run: node --test tests/integration/test-gen-known-hashes.mjs
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { distributableFiles, genFromWorkingTree, trackerFiles, indexedFiles } from "../../scripts/lib/gen-known-hashes.mjs";
import { hashFile } from "../../scripts/lib/provenance-sync.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const PROFILE_SKILL = join(REPO, "assets", "skills", "profiles", "odoo", "odoo-development", "SKILL.md");

describe("gen-known-hashes", () => {
  it("distributableFiles inclui skills, standards de profile E std raiz; exclui agents", () => {
    const f = distributableFiles(REPO);
    assert.ok(f.some((x) => x.startsWith("skills/")), "skills/");
    assert.ok(f.some((x) => x.startsWith(join("assets", "standards", "profiles"))), "profiles");
    assert.ok(!f.some((x) => x.startsWith("agents/")), "agents fora");
    // Os std da RAIZ passaram a ser MATERIALIZADOS no projeto, então o registry
    // precisa reconhecê-los. A exclusão anterior era correta enquanto eles eram
    // apenas live-loaded; a materialização inverteu a premissa deliberadamente.
    assert.ok(f.some((x) => /^assets[/\\]standards[/\\]std-.*\.md$/.test(x)), "std raiz DENTRO");
    assert.ok(f.some((x) => /^assets[/\\]standards[/\\]machine[/\\]std-.*\.js$/.test(x)), "linter bundlado dentro");
  });

  it("genFromWorkingTree é Set e contém hash de uma skill atual", () => {
    const set = genFromWorkingTree(REPO);
    assert.ok(set instanceof Set);
    assert.ok(set.has(hashFile(join(REPO, "skills", "commit-message", "SKILL.md"))));
  });
});

/**
 * Relocação das skills de perfil e o registry (ADR-008 v1.1.0).
 *
 * O hash é sha256(conteúdo) — o path NUNCA entra. Logo mover um arquivo não
 * pode alterar o conjunto de hashes, DESDE QUE a nova raiz seja varrida. Se
 * este invariante quebrar, é porque o conteúdo mudou junto com o move, que é
 * exatamente o que se quer detectar em separado.
 */
describe("relocação das skills de perfil e o registry", () => {
  it("assets/skills/profiles/** entra na varredura de distribuíveis", () => {
    const files = distributableFiles(REPO);
    const relocadas = files.filter((f) => f.startsWith(join("assets", "skills", "profiles")));
    assert.ok(relocadas.length > 0, "skills de perfil precisam ser indexadas");
    assert.ok(
      relocadas.some((f) => f.endsWith(join("odoo-development", "SKILL.md"))),
      "odoo-development/SKILL.md deve estar no registry",
    );
  });

  it("nenhuma skill de framework sobrou sob skills/", () => {
    const files = distributableFiles(REPO);
    const vazando = files.filter((f) => /^skills[/\\](odoo-|frontend-specialist-odoo|nxz-)/.test(f));
    assert.deepEqual(vazando, [], `skills de framework ainda em skills/: ${vazando.join(", ")}`);
  });

  it("o hash do conteúdo relocado é preservado (path-agnóstico)", () => {
    const set = genFromWorkingTree(REPO);
    const h = hashFile(PROFILE_SKILL);
    assert.ok(h, `a skill relocada precisa existir em ${PROFILE_SKILL}`);
    assert.ok(set.has(h), "o hash do conteúdo movido continua no registry");
  });

  it("as 20 skills relocadas estão todas indexadas", () => {
    const files = distributableFiles(REPO);
    const sob = (p) => files.filter((f) => f.startsWith(join("assets", "skills", "profiles", p))).length;
    assert.equal(sob("odoo"), 16, "odoo: 3 skills (SKILL.md + references)");
    assert.equal(sob("nxz"), 4, "nxz: odoo-nxz-overlay (SKILL.md + 3 references)");
  });
});

describe("família do tracker (ADR-015)", () => {
  it("assets/tracker/** entra em indexedFiles, e só .yaml/.sh", () => {
    const f = trackerFiles(REPO);
    assert.ok(f.some((x) => x.endsWith(join("hooks", "devflow-progress-hook.sh"))), "o shim é indexado");
    assert.ok(f.every((x) => x.endsWith(".yaml") || x.endsWith(".sh")));
    const all = indexedFiles(REPO);
    assert.ok(f.every((x) => all.includes(x)), "a família entra em indexedFiles");
  });

  it("o hash do shim entra no set gerado", () => {
    const shim = join(REPO, "assets", "tracker", "hooks", "devflow-progress-hook.sh");
    assert.ok(genFromWorkingTree(REPO).has(hashFile(shim)));
  });
});
