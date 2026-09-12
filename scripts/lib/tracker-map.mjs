// scripts/lib/tracker-map.mjs — mapa canônico → campos do tracker (ADR-015).
// Genérico: o adaptador informa os campos que existem no schema ao vivo. O mapa
// também declara a política do gate de escrita (Task 10): ferramentas liberadas,
// argumento que carrega o modelo e os modelos que o tracker escreve.
import { parseYaml } from "./frontmatter.mjs";
import { normalizeYamlLeaf } from "./devflow-config.mjs";
import { CANON } from "./progress-contract.mjs";

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_.]{0,80}$/;
const ARG_RE = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
// Correção — rodada 3 (achado N2): gate.allowTools virou ALLOWLIST — a lista de recusa
// "parece escrita" (rodadas 1 e 2) era estruturalmente incompletável: toda vez que a
// re-revisão testava contra ferramentas de servidores MCP reais, achava nomes de escrita
// que não casavam nenhum radical (approve_report_template, send_message,
// asaas_payment_refund, queue_jobs_remove, post_invoice, confirm_order, button_validate,
// register_payment, reconcile, set_state, mark_done) — 41 de 41 nomes de escrita testados
// passavam. Substituída por uma allowlist fechada, mesma filosofia do modelScopedTools:
// só minúsculas que casem get|list|search|read|fetch|count|describe_<algo>, ou um pequeno
// conjunto explícito (authenticate, complete_authentication, name_search — nomes de sessão
// que não seguem o padrão verbo_objeto mas são inequivocamente leitura). Efeito aceito: um
// prefixo de fornecedor (ex.: asaas_invoice_list) passa a ser recusado — falha fechado.
const ALLOW_TOOL_RE = /^(get|list|search|read|fetch|count|describe)_[a-z0-9_]+$/;
const ALLOW_TOOL_EXTRA = new Set(["authenticate", "complete_authentication", "name_search"]);
// Correção — rodada 4 (achado 2): o prefixo de leitura sozinho aceitava compostos como
// get_or_create_task e search_and_replace, e o gate liberava a ferramenta inteira sem
// permissão. Segunda camada: o nome é quebrado em segmentos por "_", e um segmento que seja
// verbo de escrita ou conectivo recusa o mapa. Vale o segmento inteiro (get_address,
// list_settings e search_orders passam). Falso positivo é aceito porque falha fechado: um
// nome como get_workflow_run ou get_merge_request sai do allowTools e volta a exigir aprovação.
const WRITE_SEGMENTS = new Set([
  // conectivos
  "and", "or", "then",
  // verbos de escrita (lista mínima decidida na rodada 4)
  "create", "update", "delete", "set", "mark", "reset", "replace", "apply", "remove", "write", "unlink",
  "archive", "approve", "send", "post", "put", "patch", "cancel", "confirm", "validate", "execute", "run",
  "import", "upload", "move", "merge", "assign", "done", "add", "insert", "upsert", "save", "modify",
  "edit", "toggle", "trash", "restore", "refund", "authorize", "schedule",
  // lacunas acrescentadas na rodada 4: verbos de escrita que quase nunca são substantivo num nome de leitura
  "publish", "submit", "revoke", "purge", "destroy", "erase", "wipe", "discard", "drop", "kill",
  "invoke", "exec", "reconcile", "reprocess", "rename", "notify", "unarchive", "enable", "disable",
  "activate", "deactivate", "unlock", "attach", "detach", "switch",
]);
const isReadTool = (t) => typeof t === "string" && (ALLOW_TOOL_RE.test(t) || ALLOW_TOOL_EXTRA.has(t))
  && !t.split("_").some((s) => WRITE_SEGMENTS.has(s));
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
      if (!Array.isArray(allowTools) || !allowTools.every((t) => isReadTool(t))) {
        throw new Error("mapa: gate.allowTools só aceita ferramentas de leitura (get|list|search|read|fetch|count|describe_<algo>, authenticate, complete_authentication ou name_search), sem verbo de escrita nem conectivo em nenhum segmento");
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
