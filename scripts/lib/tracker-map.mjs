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
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function normalizeDeep(v) {
  if (Array.isArray(v)) return v.map(normalizeDeep);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeDeep(x)]));
  return normalizeYamlLeaf(v);
}

export function loadMap(text) {
  const map = normalizeDeep(parseYaml(String(text ?? "")) || {});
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
    if (allowTools !== undefined && (!Array.isArray(allowTools) || !allowTools.every((t) => typeof t === "string" && TOOL_RE.test(t)))) {
      throw new Error("mapa: gate.allowTools deve ser lista de nomes de ferramenta");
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
