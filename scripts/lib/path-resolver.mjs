// scripts/lib/path-resolver.mjs — DDC-aware ADR path resolver.
//
// Resolves the canonical ADR save path (.context/engineering/adrs/) AND all
// known legacy paths (.context/adrs, .context/docs/adrs) for transitional
// dual-read support during v1.0.x and v1.1.x.  v1.2 removes legacy support —
// projects must migrate before then.
//
// Uses context-paths.mjs as the single source of truth for the canonical path
// and the legacy fallback list.
//
// All scripts that scan ADRs (adr-update-index, adr-audit, adr-evolve) and
// hooks/session-start MUST use this helper instead of hardcoded paths.

import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { contextPaths, resolveReadPaths } from "./context-paths.mjs";

export function resolveAdrPath(projectRoot) {
  const write = contextPaths(projectRoot).adrs;  // .context/engineering/adrs
  const readPaths = resolveReadPaths(projectRoot, "adrs");  // canonical first, then existing legacies
  const canonicalExists = existsSync(write);
  const hasLegacy = readPaths.some(p => p !== write && existsSync(p));
  return {
    write,
    readPaths,
    isLegacy: !canonicalExists && hasLegacy,
  };
}

// CLI: node path-resolver.mjs adr-globs → imprime "<dir>/*.md ..." dos readPaths
// de ADR (canonical primeiro). Consumido por skills sem `node -e` (SI-1).
// Subcomando ausente ou desconhecido sai com 2 (fail-closed: um digitado errado
// não pode virar silêncio + exit 0, que esconderia o subcomando inexistente).
// Detecção de execução direta robusta a symlink e a espaço no caminho
// (comparar via file:// bruto falha nos dois casos, e a falha é SILENCIOSA:
// o CLI simplesmente não roda e sai com 0).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const [cmd] = process.argv.slice(2);
  if (cmd === "adr-globs") {
    const { readPaths } = resolveAdrPath(process.cwd());
    process.stdout.write(readPaths.map(d => d + "/*.md").join(" "));
  } else {
    console.error("uso: path-resolver.mjs adr-globs");
    process.exit(2);
  }
}
