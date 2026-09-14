// scripts/lib/progress-ledger.mjs — ledger append-only de Progresso (ADR-015).
// Núcleo vendor-neutral. Uma linha JSON por evento; um Progresso é o fold dos
// eventos da mesma chave. O arquivo pode chegar forjado por clone, então todo
// evento é revalidado AO LER, com o mesmo schema da escrita.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { contextPaths } from "./context-paths.mjs";
import { appendLine, readText, writeAtomic } from "./progress-fs.mjs";

export const LEDGER_FILE = "ledger.jsonl";
const ANCHORS_FILE = "anchors.json";
const MAX_LEDGER_BYTES = 16 * 1024 * 1024;
const MAX_ANCHORS_BYTES = 1024 * 1024;

export const HASH_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const BRANCH_RE = /^(?!-)[A-Za-z0-9._/+-]{1,200}$/;
export const PLAN_RE = /^[0-9a-f]{16}$/;
export const KEY_RE = /^(?:commit:(?:[0-9a-f]{40}|[0-9a-f]{64})|(?:note|milestone|daily):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export const URI_RE = /^[a-z][a-z0-9-]*:[A-Za-z0-9._-]{1,80}:[A-Za-z0-9._-]{1,80}$/;
export const DB_RE = /^[A-Za-z0-9._-]{1,120}$/;
export const SCALES = new Set(["QUICK", "SMALL", "MEDIUM", "LARGE"]);
export const PHASES = new Set(["P", "R", "E", "V", "C"]);

const SERVER_RE = /^[A-Za-z0-9_-]{1,64}$/;
const WORKFLOW_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CONTRACT_RE = /^[A-Za-z0-9-]{1,64}$/;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_.]{0,80}$/;
const HOMES = new Set(["timesheet", "chatter"]);

// `RegExp.test` converte o argumento em string antes de casar (undefined→"undefined",
// null→"null", [x]→String(x)): sem checar o tipo ANTES, um campo ausente ou um array de
// um elemento pode colar num regex feito só de letras. Todo campo passa por aqui primeiro.
const str = (re) => (v) => typeof v === "string" && re.test(v);

const text = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const optBranch = (v) => v == null || str(BRANCH_RE)(v);
const optSeconds = (v) => v == null || (Number.isFinite(v) && v >= 0 && v <= 1e7);
const nameMap = (v) => v == null || (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 40
  && Object.entries(v).every(([k, x]) => NAME_RE.test(k) && typeof x === "string" && NAME_RE.test(x)));

// Entradas manuais (note/milestone/daily) são texto em prosa exibido depois — o ledger é dado
// não-confiável quando chega por clone (forjado à mão), e esta função revalida tanto na
// escrita quanto na leitura. Título não aceita nenhum controle C0 (0x00-0x1F) nem DEL (0x7F) —
// inclusive \r e ESC, base de sequência ANSI. Corpo aceita \n e \t (legítimos numa nota em
// prosa) e recusa o resto, \r incluído.
const TITLE_CTRL_RE = /[\x00-\x1f\x7f]/;
const BODY_CTRL_RE = /[\x00-\x08\x0b-\x1f\x7f]/;
const entry = (e) => str(ID_RE)(e.id) && text(e.title, 200) && !TITLE_CTRL_RE.test(e.title)
  && (e.body == null || (typeof e.body === "string" && e.body.length <= 4000 && !BODY_CTRL_RE.test(e.body)))
  && optBranch(e.branch);

// Destino aprovado por branch: URI da tarefa já ancorada, ou null (será criada no lote).
// `b` já é string (chave de objeto); `w` precisa do tipo checado antes do regex.
const targetsOk = (t) => t == null || (typeof t === "object" && !Array.isArray(t) && Object.keys(t).length <= 100
  && Object.entries(t).every(([b, w]) => BRANCH_RE.test(b) && (w === null || str(URI_RE)(w))));

const SCHEMA = {
  observed: (e) => str(HASH_RE)(e.hash) && optBranch(e.branch),
  rewritten: (e) => str(HASH_RE)(e.from) && str(HASH_RE)(e.to) && (e.cmd == null || ["amend", "rebase", "other"].includes(e.cmd)),
  enrich: (e) => str(HASH_RE)(e.hash) && optBranch(e.branch) && str(WORKFLOW_RE)(e.workflow) && PHASES.has(e.phase)
    && (e.scale == null || SCALES.has(e.scale)) && (e.contract == null || str(CONTRACT_RE)(e.contract)),
  note: entry,
  milestone: entry,
  daily: entry,
  time: (e) => str(KEY_RE)(e.key) && optSeconds(e.agent_active_s) && optSeconds(e.elapsed_net_s)
    && (e.confirmed_h == null || (Number.isFinite(e.confirmed_h) && e.confirmed_h >= 0 && e.confirmed_h <= 24)),
  described: (e) => str(PLAN_RE)(e.planId) && str(SERVER_RE)(e.mcpServer) && str(DB_RE)(e.database)
    && HOMES.has(e.progressHome) && nameMap(e.resolved) && nameMap(e.models),
  approved: (e) => str(PLAN_RE)(e.planId) && str(SERVER_RE)(e.mcpServer) && str(DB_RE)(e.database)
    && Array.isArray(e.keys) && e.keys.length <= 500 && e.keys.every(str(KEY_RE)) && targetsOk(e.targets),
  anchor_pending: (e) => str(PLAN_RE)(e.planId) && str(BRANCH_RE)(e.branch),
  anchor_created: (e) => str(PLAN_RE)(e.planId) && str(BRANCH_RE)(e.branch) && str(URI_RE)(e.work_item),
  // Simétrico ao 'approved': congela, no momento do push-request, exatamente as keys que
  // NÃO foram puladas — a amarração de destino deixa de ser só consultiva (achado 1, rodada 1).
  push_pending: (e) => str(PLAN_RE)(e.planId) && Array.isArray(e.keys) && e.keys.length <= 500 && e.keys.every(str(KEY_RE)),
  synced: (e) => str(KEY_RE)(e.key) && str(URI_RE)(e.remote_ref) && str(PLAN_RE)(e.planId),
  failed: (e) => str(KEY_RE)(e.key) && text(e.error, 500) && str(PLAN_RE)(e.planId),
  // Task 18b: fecha o lote de um planId SEM sincronizar — os itens continuam pendentes.
  aborted: (e) => str(PLAN_RE)(e.planId),
  orphaned: (e) => str(KEY_RE)(e.key),
};
export const EVENT_KINDS = new Set(Object.keys(SCHEMA));

// Eventos que FECHAM o lote de um planId. Fonte única para o frescor (planState) e para o
// lote aberto do protocolo (progress-sync): as duas leituras não podem divergir, senão um
// lote abortado seguiria "aberto" para uma e fechado para a outra.
export const BATCH_CLOSE = new Set(["synced", "failed", "aborted"]);

// Campos que cada `ev` conhece — exatamente os que o SCHEMA acima referencia — mais
// `ev`/`ts` (universais). Fecha o objeto de evento: nada além disso sobrevive.
const FIELDS = {
  observed: ["hash", "branch"],
  rewritten: ["from", "to", "cmd"],
  enrich: ["hash", "branch", "workflow", "phase", "scale", "contract"],
  note: ["id", "title", "body", "branch"],
  milestone: ["id", "title", "body", "branch"],
  daily: ["id", "title", "body", "branch"],
  time: ["key", "agent_active_s", "elapsed_net_s", "confirmed_h"],
  described: ["planId", "mcpServer", "database", "progressHome", "resolved", "models"],
  approved: ["planId", "mcpServer", "database", "keys", "targets"],
  anchor_pending: ["planId", "branch"],
  anchor_created: ["planId", "branch", "work_item"],
  push_pending: ["planId", "keys"],
  synced: ["key", "remote_ref", "planId"],
  failed: ["key", "error", "planId"],
  aborted: ["planId"],
  orphaned: ["key"],
};

export function validateEvent(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  if (typeof e.ev !== "string" || !Object.hasOwn(SCHEMA, e.ev)) return false;
  if (e.ts != null && !text(e.ts, 40)) return false;
  try { return SCHEMA[e.ev](e) === true; } catch { return false; }
}

export function ledgerPath(root) {
  return join(contextPaths(root).progress, LEDGER_FILE);
}

// Devolve só `ev`, `ts` e os campos que FIELDS[ev] conhece: campo desconhecido (injetado
// por clone) é descartado aqui, sem invalidar o evento — mantém compatibilidade futura.
function project(e) {
  const out = { ev: e.ev };
  if (e.ts != null) out.ts = e.ts;
  for (const k of FIELDS[e.ev] ?? []) if (Object.hasOwn(e, k)) out[k] = e[k];
  return out;
}

export function appendEvent(root, event) {
  const ev = { ts: new Date().toISOString(), ...event };
  const kind = event?.ev;
  const allowed = typeof kind === "string" ? new Set(["ev", "ts", ...(FIELDS[kind] ?? [])]) : null;
  const fieldsOk = Boolean(allowed) && Object.keys(ev).every((k) => allowed.has(k));
  if (!fieldsOk || !validateEvent(ev)) {
    throw new Error(`evento inválido: '${EVENT_KINDS.has(kind) ? kind : "desconhecido"}'`);
  }
  appendLine(root, LEDGER_FILE, JSON.stringify(ev)); // O_APPEND: cada linha vai para o fim, sem lock
  return ev;
}

export function readEvents(root) {
  const raw = readText(root, LEDGER_FILE, MAX_LEDGER_BYTES);
  if (raw == null) return [];
  const out = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (validateEvent(e)) out.push(project(e));
  }
  return out;
}

export function keyOf(kind, id) { return `${kind}:${id}`; }

// to → from e from → to; a raiz é o primeiro hash observado, a ponta é o atual.
// Squash (A→C, B→C): cada origem segue sendo um Progresso, com a mesma ponta.
function rewriteMaps(events) {
  const back = new Map();
  const fwd = new Map();
  for (const e of events) if (e.ev === "rewritten") { back.set(e.to, e.from); fwd.set(e.from, e.to); }
  const walk = (m) => (h) => { let x = h; for (let i = 0; i < 1000 && m.has(x); i++) x = m.get(x); return x; };
  return { root: walk(back), tip: walk(fwd) };
}

function blank(key, kind, extra) {
  return { key, kind, origin: null, hash: null, branch: null, observedAt: null, prevc: null, time: null,
    sync: { state: "pending", remote_ref: null, attempts: 0 }, ...extra };
}

export function fold(events) {
  const { root, tip } = rewriteMaps(events);
  const by = new Map();
  const upsert = (key, init) => { if (!by.has(key)) by.set(key, init()); return by.get(key); };
  const commitOf = (e) => {
    const origin = root(e.hash);
    const key = keyOf("commit", origin);
    const p = upsert(key, () => blank(key, "commit", { origin, hash: origin, observedAt: e.ts ?? null }));
    if (!p.branch && e.branch && e.branch !== "HEAD") p.branch = e.branch;
    return p;
  };
  for (const e of events) {
    switch (e.ev) {
      case "observed": commitOf(e); break;
      case "enrich":
        commitOf(e).prevc = { workflow: e.workflow ?? null, phase: e.phase ?? null, contract: e.contract ?? null, scale: e.scale ?? null };
        break;
      case "note": case "milestone": case "daily": {
        const key = keyOf(e.ev, e.id);
        upsert(key, () => blank(key, e.ev, { branch: e.branch ?? null, observedAt: e.ts ?? null, title: e.title, body: e.body ?? null }));
        break;
      }
      case "time": {
        const p = by.get(e.key);
        if (p) p.time = { agent_active_s: e.agent_active_s ?? null, elapsed_net_s: e.elapsed_net_s ?? null, confirmed_h: e.confirmed_h ?? null };
        break;
      }
      case "synced": {
        const p = by.get(e.key);
        if (p) p.sync = { state: "synced", remote_ref: e.remote_ref, attempts: p.sync.attempts + 1 };
        break;
      }
      case "failed": {
        const p = by.get(e.key);
        if (p && p.sync.state !== "synced") p.sync = { state: "failed", remote_ref: null, attempts: p.sync.attempts + 1, error: e.error ?? null };
        break;
      }
      case "orphaned": {
        const p = by.get(e.key);
        if (p && p.sync.state !== "synced") p.sync = { ...p.sync, state: "orphaned" };
        break;
      }
      // rewritten, described, approved, anchor_pending/created, push_pending e aborted são lidos
      // pelo protocolo. 'aborted' fecha o lote sem mexer no estado dos itens: seguem pendentes.
      default: break;
    }
  }
  for (const p of by.values()) if (p.kind === "commit") p.hash = tip(p.origin);
  return by;
}

export function pending(folded) {
  return [...folded.values()].filter((p) => p.sync.state === "pending" || p.sync.state === "failed");
}

export function statusOf(folded) {
  const count = { pending: 0, failed: 0, synced: 0, orphaned: 0 };
  const byBranch = Object.create(null);
  for (const p of folded.values()) {
    count[p.sync.state] += 1;
    const b = p.branch ?? "(sem branch)";
    byBranch[b] ??= { pending: 0, synced: 0 };
    if (p.sync.state === "synced") byBranch[b].synced += 1;
    else if (p.sync.state !== "orphaned") byBranch[b].pending += 1;
  }
  return { ...count, byBranch };
}

export function idempotencyKey(p) {
  const id = p.kind === "commit" ? p.origin : p.key.slice(p.kind.length + 1);
  return `devflow:${id}:${p.kind}`;
}

export function planIdOf(items) {
  const basis = items.map((i) => `${i.key}@${i.hash ?? ""}`).sort().join("\n");
  return createHash("sha256").update(basis).digest("hex").slice(0, 16);
}

// Frescor do plano, pela ORDEM do ledger (não pelo relógio): described e approved só
// valem depois do último fechamento (BATCH_CLOSE: synced/failed/aborted) do mesmo plano,
// e approved só depois do described mais recente. Aprovação de uso único.
export function planState(events, planId) {
  let closed = -1;
  let described = null;
  let approved = null;
  events.forEach((e, i) => {
    if (e.planId !== planId) return;
    if (BATCH_CLOSE.has(e.ev)) closed = i;
    else if (e.ev === "described") described = { i, e };
    else if (e.ev === "approved") approved = { i, e };
  });
  const d = described && described.i > closed ? described : null;
  const a = approved && d && approved.i > d.i ? approved.e : null;
  return { described: d ? d.e : null, approved: a, closed: closed >= 0 };
}

const anchorOk = (a) => Boolean(a) && typeof a === "object" && !Array.isArray(a) && str(URI_RE)(a.work_item)
  && Array.isArray(a.path) && a.path.length <= 20 && a.path.every(str(URI_RE))
  && (a.sprint == null || str(URI_RE)(a.sprint))
  && (a.firstOrigin == null || str(HASH_RE)(a.firstOrigin));

export function readAnchors(root) {
  const raw = readText(root, ANCHORS_FILE, MAX_ANCHORS_BYTES); // ContainmentError propaga: fail-closed
  const out = Object.create(null);
  if (raw == null) return out;
  let j;
  try { j = JSON.parse(raw); } catch { return out; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return out;
  for (const [b, a] of Object.entries(j)) {
    if (BRANCH_RE.test(b) && anchorOk(a)) {
      out[b] = { work_item: a.work_item, path: [...a.path], sprint: a.sprint ?? null, firstOrigin: a.firstOrigin ?? null };
    }
  }
  return out;
}

export function writeAnchor(root, branch, anchor) {
  if (!BRANCH_RE.test(String(branch)) || !anchorOk(anchor)) throw new Error("âncora inválida");
  const all = { ...readAnchors(root), [branch]: { work_item: anchor.work_item, path: [...anchor.path], sprint: anchor.sprint ?? null, firstOrigin: anchor.firstOrigin ?? null } };
  writeAtomic(root, ANCHORS_FILE, `${JSON.stringify(all, null, 2)}\n`);
}
