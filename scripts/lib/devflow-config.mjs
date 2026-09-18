// devflow-config.mjs — parser ÚNICO de .context/.devflow.yaml (ADR-011).
// Zero dependências. Replica a semântica autoritativa do hooks/post-tool-use
// (parse_auto_finish + read_yaml_field), com fallback explícito e idêntico —
// e SEM os bugs do parser antigo (comentário inline, chave-substring, escopo).
//
// Uso (CLI):
//   node scripts/lib/devflow-config.mjs read-autofinish <path>  → disabled | all | {"bump":..,"commit":..,"push":..,"merge":..}
//   node scripts/lib/devflow-config.mjs read-versioning <path>  → local | pipeline | none
//   node scripts/lib/devflow-config.mjs read-planning-depth <path>  → adaptive | full
// Qualquer erro de leitura/parse/arquivo-grande imprime o fallback seguro.

import { readFileSync, statSync, existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseYaml } from "./frontmatter.mjs";

const MAX_BYTES = 256 * 1024; // cap anti-ReDoS / arquivo absurdo → fallback

function normalizeNewlines(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

// Remove comentário inline: primeiro espaço + '#' até o fim.
function stripInlineComment(v) {
  return String(v).replace(/\s+#.*$/, "").trim();
}

function leadingWidth(line) {
  const m = line.match(/^(\s*)/);
  return m ? m[1].length : 0;
}

// Retorna apenas as linhas DENTRO do bloco top-level `git:` (fecha na 1ª linha
// não-indentada não-vazia). Espelha o fallback do read_yaml_field do hook.
// Coleta as linhas de um bloco de topo (`<name>:` sem valor) até o dedent.
// Genérica desde 2026-07-23: `readField` cobria só `git:`, o que empurrava os
// consumidores de campos aninhados (grounding:, instincts:, …) a escrever
// parser ad-hoc — a violação do ADR-011 era lacuna de API, não indisciplina.
function namedBlock(text, name) {
  const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const head = new RegExp("^" + esc + ":\\s*$");
  const lines = normalizeNewlines(text).split("\n");
  const block = [];
  let inBlock = false;
  for (const line of lines) {
    if (!inBlock) {
      if (head.test(line)) inBlock = true;
      continue;
    }
    if (line.trim() !== "" && !/^\s/.test(line)) break; // dedent → fim do bloco
    block.push(line);
  }
  return block;
}

// Atalho retrocompatível: os call-sites internos seguem inalterados.
function gitBlock(text) {
  return namedBlock(text, "git");
}

// Localiza uma chave escalar dentro do bloco, ANCORADA por `:` (não substring).
// `autoFinishMode:` NÃO casa com `autoFinish`.
function findScalar(block, field) {
  const esc = String(field).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // API genérica (readField): escapar metacaracteres
  const re = new RegExp("^(\\s*)" + esc + ":\\s*(.*)$");
  for (let i = 0; i < block.length; i++) {
    const m = block[i].match(re);
    if (m) return { indent: m[1].length, raw: stripInlineComment(m[2]), idx: i };
  }
  return null;
}

// Coleta as 4 sub-flags de um `autoFinish:` sem valor (objeto granular).
// Para na 1ª linha de indentação <= a do pai (irmão) ou fim do bloco.
function collectGranular(block, startIdx, parentIndent) {
  const keys = { bump: false, commit: false, push: false, merge: false };
  let found = 0;
  for (let i = startIdx + 1; i < block.length; i++) {
    const line = block[i];
    if (line.trim() === "") continue;
    if (leadingWidth(line) <= parentIndent) break; // irmão/dedent
    const m = line.match(/^\s*(bump|commit|push|merge):\s*(.*)$/);
    if (m) {
      keys[m[1]] = stripInlineComment(m[2]) === "true";
      found++;
    }
  }
  return found > 0 ? keys : "disabled";
}

// disabled | all | { bump, commit, push, merge }
export function readAutoFinish(src) {
  try {
    const block = gitBlock(src);
    const f = findScalar(block, "autoFinish");
    if (!f) return "disabled";
    if (f.raw === "true") return "all";
    if (f.raw === "false") return "disabled";
    if (f.raw === "") return collectGranular(block, f.idx, f.indent);
    return "disabled"; // qualquer outro escalar (espelha o `else` do Python)
  } catch {
    return "disabled";
  }
}

// Leitura genérica de um campo escalar do bloco git: (ex.: prCli, strategy).
// Retorna a string (comentário inline já removido) ou null se ausente.
export function readField(src, name) {
  try {
    const f = findScalar(gitBlock(src), name);
    return f ? f.raw : null;
  } catch {
    return null;
  }
}

// Lê um escalar de QUALQUER bloco de topo. Herda de `findScalar` a remoção de
// comentário inline e a ancoragem por `:` (prefixo não casa: `modeExtra` != `mode`).
export function readBlockField(src, block, field) {
  try {
    const f = findScalar(namedBlock(src, block), field);
    return f ? f.raw : null;
  } catch {
    return null;
  }
}

// local | pipeline | none  (default local — preserva o check != pipeline && != none do hook)
export function readVersioning(src) {
  try {
    const f = findScalar(gitBlock(src), "versioning");
    if (!f) return "local";
    if (f.raw === "pipeline") return "pipeline";
    if (f.raw === "none") return "none";
    return "local";
  } catch {
    return "local";
  }
}

function readTextOrNull(path) {
  try {
    if (statSync(path).size > MAX_BYTES) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

// ── Contrato verify: (pipeline de sinal verificável, ADR-013) ──────────────
// Lido pelo parser único (ADR-011); delega o parse a frontmatter.mjs. NÃO toca
// em readAutoFinish/readVersioning (paridade bit-exata com o fallback do hook).

export const VERIFY_ALLOWLIST = new Set(["node","npm","pnpm","python","python3","pytest","make","bash","sh"]);
const VERIFY_SIGNALS = new Set(["unit","integration","e2e","lint"]);

// R-C1: rejeita execução de código inline varrendo TODOS os tokens do argv (não só argv[1]),
// sensível ao interpretador. Fecha os vetores provados pela revisão: node -e/--eval/-p/--print/-pe
// (e formas =...), bash/sh -c e bundles -lc/-ic/-xc, python -c. Exportada para reuso no config-guard.
export function assertNoInlineCode(name, argv) {
  const bin = argv[0];
  for (const tok of argv.slice(1)) {
    // bash/sh: qualquer bundle de dash-único contendo 'c' → -c/-lc/-ic/-xc/…
    if ((bin === "bash" || bin === "sh") && /^-[a-z]*c/i.test(tok))
      throw new Error(`verify.${name}: '${tok}' executa comando inline (shell -c/-lc/-ic/-xc proibido)`);
    if (bin === "node") {
      // -e/--eval/-p/--print/-pe (e formas =…) avaliam código inline.
      if (/^(-e|--eval|-p|--print|-pe)(=.*)?$/.test(tok))
        throw new Error(`verify.${name}: '${tok}' avalia código inline (node -e/--eval/-p/--print/-pe proibido)`);
      // V1: --import/--loader/--experimental-loader aceitam data:/http: (código externo inline via ESM).
      // Um runner de teste usa caminho de script, não loaders; um caso legítimo usa wrapper ["bash", …].
      if (/^(--import|--loader|--experimental-loader)(=.*)?$/.test(tok))
        throw new Error(`verify.${name}: '${tok}' pode injetar código externo (node --import/--loader proibido; use um wrapper de script)`);
    }
    // V2: python -c colado (-cCODE) e em cluster (-Ic/-Ec) — não só a forma separada /^-c$/.
    if ((bin === "python" || bin === "python3") && /^-[A-Za-z]*c/.test(tok))
      throw new Error(`verify.${name}: '${tok}' avalia código inline (python -c/-cCODE/-Ic proibido)`);
  }
}

// Lê e valida o bloco verify:. Vocabulário fechado unit|integration|e2e|lint.
// Comandos são argv arrays; argv[0] em allowlist; nenhum token é código inline.
// Sem bloco → { signals:{}, onTaskComplete:[] } (D9: ausência não lança).
// R-C6: distingue "sem verify:" (ausência legítima) de "verify: presente mas parse falhou"
// (fail-closed) — o downgrade silencioso para warn-only é o teatro que a feature mata.
export function readVerify(src) {
  const text = String(src);
  // V3: casar toda grafia que o parser subset honra como a chave `verify` (inclui "verify :" com
  // espaço/tab antes do ':'), senão um parse-falho nessa grafia cairia em warn-only silencioso.
  const hasVerifyText = /^verify\s*:(\s|$)/m.test(text);
  let data;
  try { data = parseYaml(text) || {}; }
  catch (e) {
    if (hasVerifyText) throw new Error(`verify: presente mas o .devflow.yaml não parseia (${e.message}) — fail-closed`);
    data = {};
  }
  const v = data.verify;
  if (v == null) {
    if (hasVerifyText) throw new Error("verify: presente no texto mas não parseou como mapa — fail-closed");
    return { signals: {}, onTaskComplete: [] };
  }
  if (typeof v !== "object" || Array.isArray(v)) throw new Error("verify: deve ser um mapa");

  const signals = {};
  for (const [key, val] of Object.entries(v)) {
    if (key === "onTaskComplete") continue;
    if (!VERIFY_SIGNALS.has(key)) throw new Error(`sinal desconhecido '${key}' (vocabulário: unit, integration, e2e, lint)`);
    if (!Array.isArray(val)) throw new Error(`verify.${key}: deve ser um array argv (string não é permitida)`);
    if (val.length === 0) throw new Error(`verify.${key}: comando vazio`);
    if (val.some(x => typeof x !== "string")) throw new Error(`verify.${key}: todos os itens do argv devem ser strings`);
    if (!VERIFY_ALLOWLIST.has(val[0])) throw new Error(`verify.${key}: argv[0] '${val[0]}' fora da allowlist`);
    assertNoInlineCode(key, val);
    signals[key] = val;
  }

  let onTaskComplete = v.onTaskComplete ?? [];
  if (!Array.isArray(onTaskComplete)) throw new Error("verify.onTaskComplete: deve ser um array");
  for (const s of onTaskComplete) {
    if (!(s in signals)) throw new Error(`verify.onTaskComplete: '${s}' não é um sinal declarado`);
  }
  return { signals, onTaskComplete };
}

export function readVerifyFromPath(path) {
  const text = readTextOrNull(path);
  return text == null ? { signals: {}, onTaskComplete: [] } : readVerify(text);
}

function main(argv) {
  const cmd = argv[0];
  if (cmd === "read-autofinish") {
    const text = readTextOrNull(argv[1]);
    const r = text == null ? "disabled" : readAutoFinish(text);
    process.stdout.write((typeof r === "string" ? r : JSON.stringify(r)) + "\n");
  } else if (cmd === "read-versioning") {
    const text = readTextOrNull(argv[1]);
    process.stdout.write((text == null ? "local" : readVersioning(text)) + "\n");
  } else if (cmd === "read-field") {
    const name = argv[1];
    const text = readTextOrNull(argv[2]);
    if (!name) { console.error("uso: devflow-config read-field <campo> <path>"); process.exit(2); }
    process.stdout.write((text == null ? "" : (readField(text, name) ?? "")) + "\n");
  } else if (cmd === "read-block-field") {
    const block = argv[1];
    const name = argv[2];
    const text = readTextOrNull(argv[3]);
    if (!block || !name) { console.error("uso: devflow-config read-block-field <bloco> <campo> <path>"); process.exit(2); }
    process.stdout.write((text == null ? "" : (readBlockField(text, block, name) ?? "")) + "\n");
  } else if (cmd === "read-verify") {
    // Fail-closed: se o verify: estiver presente mas inválido/inseguro, sai !=0.
    const text = readTextOrNull(argv[1]);
    try {
      const r = text == null ? { signals: {}, onTaskComplete: [] } : readVerify(text);
      process.stdout.write(JSON.stringify(r) + "\n");
    } catch (e) {
      console.error(String(e.message || e));
      process.exit(1);
    }
  } else if (cmd === "read-planning-depth") {
    const text = readTextOrNull(argv[1]);
    const r = text == null ? { depth: "adaptive", unknownValue: null } : readPlanningDepth(text);
    if (r.unknownValue != null) {
      console.error(`aviso: planning.depth "${r.unknownValue}" desconhecido; usando full`);
    }
    process.stdout.write(r.depth + "\n");
  } else {
    console.error("uso: devflow-config <read-autofinish|read-versioning|read-field <campo>|read-block-field <bloco> <campo>|read-verify|read-planning-depth> <path>");
    process.exit(2);
  }
}

// Detecção de execução direta robusta a symlink e a espaço no caminho
// (comparar via file:// bruto falha nos dois casos, e a falha é SILENCIOSA:
// o CLI simplesmente não roda e sai com 0).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  main(process.argv.slice(2));
}

/**
 * Le o bloco `frameworks:` do .devflow.yaml -> Map<framework, serie>.
 *
 * Os leitores existentes (readField/readBlockField) cobrem 1-2 niveis;
 * `frameworks.<fw>.version` tem 3. Este leitor mora AQUI, e nao no consumidor,
 * porque o ADR-011 exige parser unico de .devflow.yaml.
 *
 * Persiste-se so o eixo SERIE: versoes do eixo composicao saem do package.json
 * na hora, e persistir daria estado velho no dia seguinte a um `npm upgrade`.
 */
export function readFrameworkVersions(src) {
  const out = new Map();
  if (typeof src !== "string") return out;
  const lines = src.split("\n");
  const start = lines.findIndex((l) => /^frameworks\s*:\s*$/.test(l));
  if (start === -1) return out;

  let current = null;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break;                       // desindentou: fim do bloco

    const stripped = line.replace(/\s+#.*$/, "");  // comentario inline
    const fw = stripped.match(/^\s{2}([A-Za-z0-9_-]+)\s*:\s*$/);
    if (fw) { current = fw[1]; continue; }

    const ver = stripped.match(/^\s{4}version\s*:\s*["']?([^"'\s]+)["']?\s*$/);
    if (ver && current) out.set(current, ver[1]);
  }
  return out;
}

/**
 * Le do path dado. Espelha readVerifyFromPath: quem resolve o caminho e o
 * chamador — assim este modulo nao precisa de node:path e a invariante de
 * pureza (tests/lib/devflow-config-pure.test.mjs) fica intacta.
 * Nunca lanca.
 */
export function readFrameworkVersionsFromPath(path) {
  if (!path || !existsSync(path)) return new Map();
  try { return readFrameworkVersions(readFileSync(path, "utf-8")); }
  catch { return new Map(); }
}

/**
 * `standards.materialize` — default LIGADO. So `false` explicito desliga.
 *
 * Reusa readBlockField (ADR-011: parser unico, sem re-parse ad-hoc). Nao
 * importa node:path — a invariante de pureza do modulo e travada por
 * tests/lib/devflow-config-pure.test.mjs.
 */
export function readStandardsMaterialize(src) {
  const v = readBlockField(src, "standards", "materialize");
  return String(v).trim() !== "false";
}

/**
 * `planning.depth` — default 'adaptive'. Só 'full' explícito muda o modo;
 * qualquer outro valor não-vazio é desconhecido e cai em 'full' (fail-safe:
 * o modo mais profundo), com `unknownValue` para o chamador avisar.
 *
 * Reusa readBlockField (ADR-011: parser único, sem re-parse ad-hoc). O
 * findScalar por trás já remove comentário inline; aqui só falta tirar UM
 * par de aspas (simples ou duplas) em volta do valor — YAML subset, não
 * temos um parser de escalares completo.
 */
export function readPlanningDepth(src) {
  const raw = readBlockField(src, "planning", "depth");
  if (raw == null) return { depth: "adaptive", unknownValue: null };
  const m = raw.match(/^(["'])(.*)\1$/);
  const value = (m ? m[2] : raw).trim();
  if (value === "") return { depth: "adaptive", unknownValue: null };
  if (value === "adaptive") return { depth: "adaptive", unknownValue: null };
  if (value === "full") return { depth: "full", unknownValue: null };
  return { depth: "full", unknownValue: value };
}
