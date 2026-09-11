// scripts/lib/tracker-map.mjs — mapa canônico → campos do tracker (ADR-015).
// Genérico: o adaptador informa os campos que existem no schema ao vivo. O mapa
// também declara a política do gate de escrita (Task 10): ferramentas liberadas,
// argumento que carrega o modelo e os modelos que o tracker escreve.
import { parseYaml } from "./frontmatter.mjs";
import { normalizeYamlLeaf } from "./devflow-config.mjs";
import { CANON } from "./progress-contract.mjs";

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_.]{0,80}$/;
const TOOL_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ARG_RE = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
// Mesma regex que o teste da Task 17 usa para dizer "não é ferramenta de
// leitura" — não inventar outra. Qualquer nome de ferramenta que pareça de
// escrita fica de fora de gate.allowTools (alerta de segurança da fase R: o
// mapa é versionado, e um mapa editado liberava escrita sem passar pela
// aprovação do gate da Task 10).
const WRITE_TOOL_RE = /create|update|delete|execute|import|bulk|manage|switch|write|run/;
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function normalizeDeep(v) {
  if (Array.isArray(v)) return v.map(normalizeDeep);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeDeep(x)]));
  return normalizeYamlLeaf(v);
}

// Conferência sobre o TEXTO CRU, sem tocar em frontmatter.mjs (parser único,
// ADR-011). O parser de linha do frontmatter só reconhece chave "nua"
// (^[A-Za-z_]...); uma chave entre aspas não casa e a linha inteira some em
// silêncio, e chave repetida no mesmo nível simplesmente sobrescreve (achado
// da fase R). Os dois casos precisam falhar fechado antes do parse.
function checkRawKeys(text) {
  const lines = String(text).split(/\r?\n/);
  const stack = []; // pilha por indentação: { indent, keys: Set<chave nua> }
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln];
    if (raw.trim() === "" || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^ */)[0].length;
    const trimmed = raw.slice(indent);
    if (trimmed.startsWith("-")) continue; // item de lista não é chave
    const km = trimmed.match(/^("[^"]*"|'[^']*'|[^\s:'"][^:]*?)\s*:(\s|$)/);
    if (!km) continue;
    const rawKey = km[1];
    if (rawKey.startsWith('"') || rawKey.startsWith("'")) {
      throw new Error(`mapa: chave entre aspas não é suportada (linha ${ln + 1})`);
    }
    while (stack.length && stack[stack.length - 1].indent > indent) stack.pop();
    if (!stack.length || stack[stack.length - 1].indent < indent) stack.push({ indent, keys: new Set() });
    const top = stack[stack.length - 1];
    if (top.keys.has(rawKey)) throw new Error(`mapa: chave duplicada no mesmo nível (linha ${ln + 1})`);
    top.keys.add(rawKey);
  }
}

export function loadMap(text) {
  const source = String(text ?? "");
  checkRawKeys(source);
  const map = normalizeDeep(parseYaml(source) || {});
  if (!map.adapter || !/^[A-Za-z0-9_-]+$/.test(String(map.adapter))) throw new Error("mapa: adapter ausente ou inválido");
  if (!isObj(map.fields)) throw new Error("mapa: fields deve ser um mapa");
  for (const [canon, spec] of Object.entries(map.fields)) {
    if (!CANON.has(canon)) throw new Error(`mapa: campo canônico desconhecido '${canon}'`);
    if (!isObj(spec) || typeof spec.field !== "string" || !FIELD_RE.test(spec.field)) {
      throw new Error(`mapa: fields.${canon}.field ausente ou inválido`);
    }
    if (spec.required !== undefined && typeof spec.required !== "boolean") {
      throw new Error(`mapa: fields.${canon}.required deve ser booleano`);
    }
  }
  if (map.models !== undefined && (!isObj(map.models) || !Object.values(map.models).every((m) => typeof m === "string" && FIELD_RE.test(m)))) {
    throw new Error("mapa: models deve mapear papel → nome de modelo");
  }
  if (map.gate !== undefined) {
    if (!isObj(map.gate)) throw new Error("mapa: gate deve ser um mapa");
    const { allowTools, modelArg } = map.gate;
    if (allowTools !== undefined) {
      if (!Array.isArray(allowTools) || !allowTools.every((t) => typeof t === "string" && TOOL_RE.test(t))) {
        throw new Error("mapa: gate.allowTools deve ser lista de nomes de ferramenta");
      }
      if (allowTools.some((t) => WRITE_TOOL_RE.test(t))) {
        throw new Error("mapa: gate.allowTools só aceita ferramentas de leitura");
      }
    }
    if (modelArg !== undefined && (typeof modelArg !== "string" || !ARG_RE.test(modelArg))) {
      throw new Error("mapa: gate.modelArg deve ser um nome de argumento");
    }
  }
  return map;
}

export function resolveMap(map, available) {
  const have = available instanceof Set ? available : new Set(available);
  const resolved = {};
  const missingRequired = [];
  const dropped = [];
  for (const [canon, spec] of Object.entries(map.fields)) {
    if (have.has(spec.field)) resolved[canon] = spec;
    else if (spec.required === true) missingRequired.push(`${canon} → ${spec.field}`);
    else dropped.push(canon);
  }
  return { resolved, missingRequired, dropped };
}

export function gateSpec(map) {
  return {
    allowTools: new Set(map.gate?.allowTools ?? []),
    modelArg: map.gate?.modelArg ?? null,
    models: new Set(Object.values(map.models ?? {})),
  };
}
