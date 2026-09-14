/**
 * gen-known-hashes — gera o registry de hashes históricos (maintainer-side).
 *
 * Cobre só artefatos VERBATIM (skills/** + assets/standards/profiles/**), ao longo
 * do HISTÓRICO DE COMMITS (git tags não servem — releases são commits). Usado pela
 * migração do provenance-sync: "esse arquivo é output de alguma versão passada?".
 *
 *   node gen-known-hashes.mjs           # backfill completo (working tree + histórico)
 *   node gen-known-hashes.mjs --append  # mescla com o registry existente (dedup)
 */
import { readdirSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { retargetLinter } from "./standards-materialize.mjs";

function walk(root, sub, out) {
  let entries;
  try { entries = readdirSync(join(root, sub), { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const rel = sub ? join(sub, e.name) : e.name;
    if (e.isDirectory()) walk(root, rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

// Artefatos VERBATIM (.md + .js). Sem agents nem std raiz. Tres raizes:
//   skills/**                      -> skills base do bridge (namespace global)
//   assets/skills/profiles/**      -> skills de perfil (ADR-008 v1.1.0)
//   assets/standards/profiles/**   -> standards de perfil
// O hash e de CONTEUDO, path-agnostico: relocar um arquivo entre estas raizes
// nao altera o conjunto de hashes, desde que a raiz nova seja varrida aqui.
export function distributableFiles(pluginRoot) {
  const out = [];
  walk(pluginRoot, "skills", out);
  walk(pluginRoot, join("assets", "skills", "profiles"), out);
  walk(pluginRoot, join("assets", "standards", "profiles"), out);
  // 3a raiz: os std da RAIZ passaram a ser MATERIALIZADOS no projeto (.md +
  // machine/*.js), entao o registry precisa reconhece-los. O walk desta raiz
  // ja engloba profiles/ — o Set abaixo remove a sobreposicao.
  walk(pluginRoot, join("assets", "standards"), out);
  return [...new Set(out)].filter((f) => f.endsWith(".md") || f.endsWith(".js"));
}

// Artefatos de scaffold de CI (ADR-012): assets/release-scaffold/** (.yml + .sh + .mjs).
//
// Walk SEPARADO, com seu próprio conjunto de extensões. Ampliar o filtro de
// distributableFiles() para .yml/.mjs arrastaria os scripts de skills/** (hoje
// 13 arquivos .mjs) para dentro do registry compartilhado.
export function scaffoldFiles(pluginRoot) {
  const out = [];
  walk(pluginRoot, join("assets", "release-scaffold"), out);
  return out.filter((f) => f.endsWith(".yml") || f.endsWith(".sh") || f.endsWith(".mjs"));
}

// Artefatos do tracker (ADR-015): assets/tracker/** (.yaml do mapa + .sh do shim).
// Walk separado pelo mesmo motivo de scaffoldFiles: ampliar o filtro de
// distributableFiles() arrastaria os scripts de skills/** para o registry.
export function trackerFiles(pluginRoot) {
  const out = [];
  walk(pluginRoot, join("assets", "tracker"), out);
  return out.filter((f) => f.endsWith(".yaml") || f.endsWith(".sh"));
}

// União das famílias — é isto que entra no known-hashes.json.
export function indexedFiles(pluginRoot) {
  return [...distributableFiles(pluginRoot), ...scaffoldFiles(pluginRoot), ...trackerFiles(pluginRoot)];
}

export function genFromWorkingTree(pluginRoot) {
  const set = new Set();
  for (const rel of indexedFiles(pluginRoot)) {
    try { set.add(createHash("sha256").update(readFileSync(join(pluginRoot, rel))).digest("hex")); }
    catch { /* skip */ }

    // Variante MATERIALIZADA: o projeto guarda o std-*.md da raiz com o
    // `enforcement.linter` retargetado, nao o conteudo cru. Sem este hash, todo
    // projeto materializado por uma versao anterior seria classificado "edited"
    // e nunca mais atualizaria. Para os 6 warn-only o retarget e no-op e o Set
    // deduplica — dai o acrescimo ser 66, nao 72.
    const m = rel.match(/^assets[/\\]standards[/\\](std-[a-z0-9-]+)\.md$/);
    if (m) {
      try {
        const transformed = retargetLinter(readFileSync(join(pluginRoot, rel), "utf-8"), m[1]);
        set.add(createHash("sha256").update(Buffer.from(transformed, "utf-8")).digest("hex"));
      } catch { /* skip */ }
    }
  }
  return set;
}

function commitsTouching(pluginRoot, relPath) {
  try {
    return execFileSync("git", ["log", "--pretty=%H", "--", relPath], { cwd: pluginRoot, encoding: "utf-8" })
      .split("\n").map((s) => s.trim()).filter(Boolean);
  } catch { return null; } // null = git indisponível/shallow
}

function blobHashAt(pluginRoot, sha, relPath) {
  try { return createHash("sha256").update(execFileSync("git", ["show", `${sha}:${relPath}`], { cwd: pluginRoot })).digest("hex"); }
  catch { return null; }
}

export function genBackfill(pluginRoot) {
  const set = genFromWorkingTree(pluginRoot);
  let warned = false;
  for (const rel of indexedFiles(pluginRoot)) {
    const commits = commitsTouching(pluginRoot, rel);
    if (commits === null) {
      if (!warned) { console.error("WARN: git indisponível/shallow — registry só do working tree"); warned = true; }
      continue;
    }
    for (const sha of commits) {
      const h = blobHashAt(pluginRoot, sha, rel);
      if (h) set.add(h);
    }
  }
  return set;
}

function registryPath(pluginRoot) { return join(pluginRoot, "assets", "provenance", "known-hashes.json"); }

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const append = process.argv.includes("--append");
  const set = append ? genFromWorkingTree(pluginRoot) : genBackfill(pluginRoot);
  const p = registryPath(pluginRoot);
  if (append && existsSync(p)) {
    try { (JSON.parse(readFileSync(p, "utf-8")).hashes || []).forEach((h) => set.add(h)); } catch { /* */ }
  }
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ schema: 1, hashes: [...set].sort() }, null, 2) + "\n");
  console.log(`known-hashes.json: ${set.size} hashes (${append ? "append" : "backfill"})`);
}
