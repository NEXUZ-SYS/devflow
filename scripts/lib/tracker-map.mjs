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
// Correção — rodada 2 (achado D): sem diferenciar maiúsculas (`i` — o mapa é editado à mão;
// caixa não é fronteira de segurança nenhuma) e ampliada com os radicais que a re-revisão
// achou sem cobertura (unlink, copy, action, message_post, call, exec, invoke, rpc, apply,
// upsert, eval, script, shell), além dos que já existiam. Conferida contra as 11 ferramentas
// de leitura planejadas para o mapa de outro adaptador (authenticate, complete_authentication,
// get_session_info, list_companies, list_models, get_model_schema, get_record,
// search_records, search_count, search_read_group, name_search): zero conflitos.
const WRITE_TOOL_RE = /create|update|delete|execute|import|bulk|manage|switch|write|run|unlink|copy|action|message_post|call|exec|invoke|rpc|apply|upsert|eval|script|shell/i;
// Correção — rodada 2 (achado C): gate.modelScopedTools virou ALLOWLIST — a lista de recusa
// "parece executor" (rodada 1) era incompleta (deixava passar exec, rpc, json_rpc, invoke,
// query, eval, script, shell, batch, apply, upsert, proxy, post, message_post, e variações
// de caixa como ExecuteMethod/RunSQL/BulkUpdate) e tinha falso positivo (recusava
// callback_url, runbook, transaction, create_action_item). Só os verbos CRUD básicos,
// singular ou plural, sem variação de caixa, entram: create_record(s), update_record(s),
// delete_record(s), write_record(s), unlink_record(s).
const MODEL_SCOPED_TOOL_RE = /^(create|update|delete|write|unlink)_records?$/;
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function normalizeDeep(v) {
  if (Array.isArray(v)) return v.map(normalizeDeep);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeDeep(x)]));
  return normalizeYamlLeaf(v);
}

// Mesma regra de chave nua do parser real (scripts/lib/frontmatter.mjs,
// parseBlock: /^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/) — sem tocar nesse arquivo
// (parser único, ADR-011). Aplicada aqui já sobre a linha SEM indentação
// (o indent é medido à parte), por isso sem o `^\s*` do original. Não exige
// espaço nem fim de linha depois do ':' — "required:false" É uma chave para
// o parser, e precisa ser uma chave aqui também (achado da fase R, rodada 2).
const BARE_KEY_RE = /^([A-Za-z_][\w-]*)\s*:/;
const QUOTED_KEY_RE = /^("[^"]*"|'[^']*')\s*:/;

// Conferência sobre o TEXTO CRU, sem tocar em frontmatter.mjs (parser único,
// ADR-011). O parser de linha do frontmatter só reconhece chave "nua"
// (^[A-Za-z_]...); uma chave entre aspas não casa e a linha inteira some em
// silêncio, e chave repetida no mesmo nível simplesmente sobrescreve (achado
// da fase R). Os dois casos precisam falhar fechado antes do parse.
//
// Rodada 2: o parser mede indentação só por espaço (frontmatter.mjs:
// indentOf, /^( *)/) — uma linha indentada por TAB conta como indentação 0
// ali e "sobe" para a raiz em silêncio, dessincronizando esta checagem do
// parser real. Falha fechado em vez de arriscar esse falso-negativo. E a
// checagem de chave aqui precisa ser EXATAMENTE a do parser (BARE_KEY_RE),
// não uma mais estrita — senão uma duplicata sem espaço depois do ':'
// (ex.: "required:false") passa aqui mas ainda é vista como chave pelo
// parser, que fica com a última em silêncio.
//
// Rodada 3: a rodada 2 só barrava TAB, mas \s casa muito mais do que isso
// (NBSP, vertical tab, form feed, espaços Unicode como o ideográfico) — o
// `indentOf` do parser só conta espaço ASCII, então qualquer um desses
// caracteres reproduz o mesmo furo. Por isso linhas não vazias/comentário
// exigem prefixo de espaço 100% ASCII; qualquer outro caractere falha. BOM
// (U+FEFF) no início do ARQUIVO é válido — é removido antes de tudo, só
// para esta checagem, sem alterar o texto passado ao parseYaml.
function checkRawKeys(text) {
  const source = String(text);
  const withoutBom = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const lines = withoutBom.split(/\r?\n/);
  const stack = []; // pilha por indentação: { indent, keys: Set<chave nua> }
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln];
    if (/^ *$/.test(raw) || /^ *#/.test(raw)) continue; // vazia/comentário: só espaço ASCII antes
    const leadWs = raw.match(/^\s*/)[0];
    if (!/^ *$/.test(leadWs)) throw new Error(`mapa: indentação com tab ou espaço não-ASCII não é suportada (linha ${ln + 1})`);
    const indent = leadWs.length;
    const trimmed = raw.slice(indent);
    if (trimmed.startsWith("-")) continue; // item de lista não é chave

    // Só a parte ANTES do primeiro ':' da linha é candidata a chave — um
    // valor como url: "http://x:8069" ou x: 'a: b' não é afetado, porque o
    // casamento é ancorado no início da linha e para no primeiro ':'.
    if (QUOTED_KEY_RE.test(trimmed)) throw new Error(`mapa: chave entre aspas não é suportada (linha ${ln + 1})`);
    const km = trimmed.match(BARE_KEY_RE);
    if (!km) continue;
    const rawKey = km[1];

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
    const { allowTools, modelArg, modelScopedTools } = map.gate;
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
    if (modelScopedTools !== undefined) {
      if (!Array.isArray(modelScopedTools) || !modelScopedTools.every((t) => typeof t === "string" && MODEL_SCOPED_TOOL_RE.test(t))) {
        throw new Error("mapa: gate.modelScopedTools só aceita create_record(s)|update_record(s)|delete_record(s)|write_record(s)|unlink_record(s)");
      }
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
    // Padrão sem a lista declarada = lista vazia = o mais estrito (nenhuma ferramenta usa
    // o ramo de modelo — correção rodada 1, achado 3).
    modelScopedTools: new Set(map.gate?.modelScopedTools ?? []),
  };
}
