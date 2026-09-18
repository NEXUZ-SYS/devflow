// Helpers puros para o despacho paralelo via AO. Consome a lib de ondas.
import { computeWaves, readyStories, readyGates, storiesToDetail, validateStoriesDepth } from "./orchestrator-waves.mjs";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Normaliza stories do stories.yaml para o formato das libs de ondas (blocked_by → depends_on). */
export function normalizeStories(stories) {
  return (stories || []).map((s) => ({
    ...s,
    depends_on: s.depends_on || s.blocked_by || [],
  }));
}

/** Sanitiza um nome para chave YAML / id de sessão (kebab seguro).
 * Remove hífen, ponto e underscore das bordas para não gerar chave YAML inválida. */
export function sanitizeProjectId(name) {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
  return slug || "projeto";
}

/** Cap de largura de onda da config; Infinity se ausente/<=0. */
export function maxWidthFrom(config) {
  const w = config && config.orchestrator && config.orchestrator.maxWaveWidth;
  return typeof w === "number" && w > 0 ? w : Infinity;
}

/** Nº de stories na primeira onda (independentes) — entrada da heurística shouldParallelize. */
export function independentCount(stories) {
  const norm = normalizeStories(stories);
  if (norm.length === 0) return 0;
  return computeWaves(norm)[0].length;
}

/** Nº de stories que já carregam `depth` (mesma falha fechada de readyStories/readyGates/storiesToDetail). */
export function countWithDepth(stories) {
  validateStoriesDepth(stories);
  return stories.filter((s) => Object.prototype.hasOwnProperty.call(s, "depth")).length;
}

// CLI: echo "$JSON" | node orchestrator-dispatch.mjs <subcomando>
// Dados via stdin (não interpolados num `node -e` — SI-1).
//   independent-count  ← array de stories → stdout número
//   ready              ← { stories, doneIds?, inFlightIds?, maxWidth? } → stdout array JSON de ids
//   ready-gates        ← { stories, doneIds?, inFlightIds? } → stdout array JSON de ids
//   to-detail          ← { stories, doneIds? } → stdout array JSON de ids
//   count-with-depth   ← { stories } → stdout número
const STDIN_MAX_BYTES = 256 * 1024; // 256 KiB
const USAGE = "uso: orchestrator-dispatch.mjs <independent-count|ready|ready-gates|to-detail|count-with-depth>";

function readStdinBuffer() {
  try {
    return readFileSync(0);
  } catch {
    return Buffer.alloc(0);
  }
}

function readPayloadOrExit() {
  const buf = readStdinBuffer();
  if (buf.length > STDIN_MAX_BYTES) {
    process.stderr.write("stdin excede o limite de 256 KiB\n");
    process.exit(1);
  }
  let payload;
  try {
    payload = JSON.parse(buf.toString("utf-8") || "{}");
  } catch (err) {
    process.stderr.write(`JSON inválido: ${err.message}\n`);
    process.exit(1);
  }
  return payload;
}

function runCli() {
  const [cmd] = process.argv.slice(2);

  if (cmd === "independent-count") {
    let stories = [];
    try { stories = JSON.parse(readStdinBuffer().toString("utf-8") || "[]"); } catch { stories = []; }
    process.stdout.write(String(independentCount(stories)));
    return;
  }

  if (cmd === "ready" || cmd === "ready-gates" || cmd === "to-detail" || cmd === "count-with-depth") {
    const payload = readPayloadOrExit();
    try {
      // Fail-closed ANTES do normalizeStories (que trata ausente/null/não-lista como []):
      // `count-with-depth` devolvendo 0 por payload malformado faria a trava do AO
      // (Step 1.6 do autonomous-loop) liberar o modo paralelo para um plano COM
      // profundidade — proibido pelo ADR-016. O array nu é contrato só do
      // `independent-count`, e aqui é o erro de digitação mais provável.
      if (!payload || typeof payload !== "object" || !Array.isArray(payload.stories)) {
        throw new Error(
          `${cmd}: payload inválido — esperado {"stories": [...]} ` +
            `(array nu de stories é contrato só do independent-count)`
        );
      }
      const stories = normalizeStories(payload.stories);
      const doneIds = payload.doneIds || [];
      const inFlightIds = payload.inFlightIds || [];
      let result;
      if (cmd === "ready") {
        const maxWidth = typeof payload.maxWidth === "number" ? payload.maxWidth : Infinity;
        result = readyStories(stories, doneIds, inFlightIds, maxWidth);
      } else if (cmd === "ready-gates") {
        result = readyGates(stories, doneIds, inFlightIds);
      } else if (cmd === "to-detail") {
        result = storiesToDetail(stories, doneIds);
      } else {
        result = countWithDepth(stories);
      }
      process.stdout.write(typeof result === "number" ? String(result) : JSON.stringify(result));
    } catch (err) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    return;
  }

  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

// Detecção de execução direta robusta a symlink e a espaço no caminho
// (comparar via file:// bruto falha nos dois casos).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  runCli();
}
