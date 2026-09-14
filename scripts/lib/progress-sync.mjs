// scripts/lib/progress-sync.mjs — protocolo de sync do Progresso (ADR-015).
// Núcleo vendor-neutral. Invariantes:
//  - escrita registrada exige 'approved' FRESCO do mesmo planId, amarrado a {mcpServer, database};
//  - 'approved' exige 'described' fresco; os dois caducam quando o lote fecha (synced/failed/aborted);
//  - toda escrita reconfere a configuração atual contra o que foi descrito e aprovado;
//  - a autonomia vem do arquivo de estado; o argumento só restringe;
//  - mensagens nunca interpolam valor vindo do adaptador.
import {
  appendEvent, fold, idempotencyKey, keyOf, pending, planIdOf, planState, readAnchors, readEvents, writeAnchor, BATCH_CLOSE, PLAN_RE,
} from "./progress-ledger.mjs";
import { commitsInfo, existingCommits, isAncestor, patchIds, reachableSet } from "./progress-git.mjs";
import { deriveTags, deriveType } from "./progress-classify.mjs";
import { aggregate, pruneStamps, readStamps } from "./progress-timing.mjs";
import { frameUntrusted, validateResult } from "./progress-contract.mjs";
import { effectiveAutonomy, readAutonomy } from "./workflow-autonomy.mjs";
import { redact } from "./instinct-redact.mjs";
import { clearPermit, writePermit } from "./tracker-gate.mjs";

export class SyncError extends Error {}
const fail = (m) => { throw new SyncError(m); };

const FIRST_WINDOW_MS = 12 * 3600 * 1000;
const REACH_MARGIN_MS = 2 * 24 * 3600 * 1000;
const AUTONOMY = new Set(["supervised", "assisted", "autonomous"]);
const humanTitle = (s) => String(s ?? "").replace(/^\w+(?:\([^)]*\))?!?:\s*/, "");
// Teto ANTES de redigir (achado C, rodada 2): o assunto do commit vem do `git log` de uma
// árvore que pode ser um clone hostil, sem teto de tamanho nenhum — mesmo com a regex de
// redação linear, um assunto gigante ainda custaria tempo proporcional ao tamanho. Mesmo
// teto que este arquivo já usa para outro dado não-confiável (it.error, no push).
const MAX_REDACT_INPUT = 500;
const capForRedact = (s) => String(s ?? "").slice(0, MAX_REDACT_INPUT);

// Uma leitura do ledger + git em lote: número fixo de processos, qualquer que seja o lote.
function snapshot(ctx, events = readEvents(ctx.root)) {
  const folded = fold(events);
  // Só as branches com trabalho pendente: a história já sincronizada das outras não entra.
  const live = new Set(pending(folded).map((p) => p.branch));
  const commits = [...folded.values()].filter((p) => p.kind === "commit" && live.has(p.branch));
  const exists = existingCommits(ctx.root, commits.map((p) => p.hash));
  const info = commitsInfo(ctx.root, [...exists]);
  const at = (p) => Date.parse(info.get(p.hash)?.committedAt ?? "");
  return { events, folded, commits, exists, info, at };
}

function reachableFor(ctx, snap, list) {
  const times = list.map(snap.at).filter(Number.isFinite);
  if (!times.length) return new Set();
  return reachableSet(ctx.root, new Date(Math.min(...times) - REACH_MARGIN_MS).toISOString());
}

// Janela de cada commit: do commit anterior da MESMA branch, em qualquer estado
// (synced inclusive), até ele — sem dupla contagem entre lotes.
function timingWindows(snap) {
  const byBranch = new Map();
  for (const p of snap.commits) {
    if (!p.branch || !snap.exists.has(p.hash)) continue;
    if (!byBranch.has(p.branch)) byBranch.set(p.branch, []);
    byBranch.get(p.branch).push({ key: p.key, t: snap.at(p) }); // push, não spread: O(n), não O(n²)
  }
  const out = new Map();
  for (const list of byBranch.values()) {
    list.sort((a, b) => a.t - b.t);
    list.forEach((x, i) => out.set(x.key, { fromMs: i ? list[i - 1].t : x.t - FIRST_WINDOW_MS, toMs: x.t }));
  }
  return out;
}

// Primeiro commit alcançável da branch: base da âncora (detecta branch recriada com o mesmo nome).
function firstOriginOf(ctx, snap, branch) {
  const cands = snap.commits.filter((p) => p.branch === branch && snap.exists.has(p.hash));
  const reach = reachableFor(ctx, snap, cands);
  const live = cands.filter((p) => reach.has(p.hash)).sort((x, y) => snap.at(x) - snap.at(y));
  return live[0]?.origin ?? null;
}

// Um commit representativo por branch (ou null, se a branch só tem notas).
function repOf(list) {
  const rep = new Map();
  for (const p of list) {
    if (!p?.branch) continue;
    if (!rep.has(p.branch)) rep.set(p.branch, null);
    if (p.kind === "commit" && p.hash && !rep.get(p.branch)) rep.set(p.branch, p.hash);
  }
  return rep;
}

// Âncora em cache só vale se a branch ainda é a mesma linha de história: a base
// e o commit representativo precisam ser ancestrais um do outro.
function effectiveAnchors(ctx, snap, rep) {
  const cached = readAnchors(ctx.root);
  const anchors = Object.create(null);
  const stale = new Set();
  for (const [b, hash] of rep) {
    const a = cached[b];
    if (!a) continue;
    if (a.firstOrigin && hash) {
      const from = snap.folded.get(keyOf("commit", a.firstOrigin))?.hash ?? a.firstOrigin;
      const related = snap.exists.has(from) && (isAncestor(ctx.root, from, hash) || isAncestor(ctx.root, hash, from));
      if (!related) { stale.add(b); continue; }
    }
    anchors[b] = a;
  }
  return { anchors, stale };
}

function commitItem(p, info, pids) {
  return {
    key: p.key, kind: "commit", branch: p.branch, hash: p.hash, origin: p.origin, prevc: p.prevc,
    subject: redact(capForRedact(info.subject)), body: null, author: info.author, authorEmail: info.email, committedAt: info.committedAt,
    tags: deriveTags(info.subject), type: deriveType(info.subject, p.branch), size: p.prevc?.scale ?? null,
    patchId: pids.get(p.hash) ?? null, time: null, reachable: true, anchor: null,
  };
}

function entryItem(p) {
  return {
    key: p.key, kind: p.kind, branch: p.branch, hash: null, origin: null, prevc: null,
    subject: redact(p.title), body: p.body ? redact(p.body) : null, author: null, authorEmail: null, committedAt: p.observedAt,
    tags: [], type: null, size: null, patchId: null, time: null, reachable: true, anchor: null,
  };
}

export function buildPlan(ctx, { branch, includeUnreachable = false, light = false } = {}) {
  const { root, cfg } = ctx;
  if (!cfg.enabled) return { disabled: true, items: [] };
  const snap = snapshot(ctx);
  const wanted = pending(snap.folded).filter((p) => !branch || p.branch === branch);
  for (const p of wanted) {
    if (p.kind === "commit" && !snap.exists.has(p.hash)) appendEvent(root, { ev: "orphaned", key: p.key }); // sumiu sem 'rewritten'
  }
  const live = wanted.filter((p) => p.kind !== "commit" || snap.exists.has(p.hash));
  const liveCommits = live.filter((p) => p.kind === "commit");
  const reach = reachableFor(ctx, snap, liveCommits);
  const pids = light ? new Map() : patchIds(root, liveCommits.map((p) => p.hash));
  const windows = cfg.timing.enabled ? timingWindows(snap) : new Map();
  let stamps = [];
  if (cfg.timing.enabled) { try { stamps = readStamps(root); } catch { stamps = []; } }

  const items = [];
  const unreachable = [];
  for (const p of live) {
    if (p.kind !== "commit") { items.push(entryItem(p)); continue; }
    const it = commitItem(p, snap.info.get(p.hash), pids);
    it.reachable = reach.has(p.hash);
    const w = windows.get(p.key);
    if (cfg.timing.enabled && w && p.branch) {
      it.time = aggregate(stamps, { branch: p.branch, fromMs: w.fromMs, toMs: w.toMs, idleThresholdMin: cfg.timing.idleThresholdMin });
      it.windowFromMs = w.fromMs;
    }
    if (!it.reachable) { unreachable.push(it.key); if (!includeUnreachable) continue; }
    items.push(it);
  }
  items.sort((x, y) => String(x.branch).localeCompare(String(y.branch)) || Date.parse(x.committedAt) - Date.parse(y.committedAt));

  const rep = repOf(items);
  const { anchors, stale } = effectiveAnchors(ctx, snap, rep);
  for (const it of items) it.anchor = it.branch ? anchors[it.branch] ?? null : null;
  const prot = new Set(ctx.protectedBranches ?? []);
  const branches = [...rep.keys()].map((b) => ({
    branch: b, protected: prot.has(b), stale: stale.has(b), anchor: anchors[b] ?? null,
    willCreate: !anchors[b] && !prot.has(b) && rep.get(b) !== null,
  }));
  const groups = new Map();
  for (const it of items) if (it.patchId) groups.set(it.patchId, [...(groups.get(it.patchId) ?? []), it.key]);
  // Piso da poda, POR BRANCH: a janela mais antiga ainda pendente de cada branch do plano.
  const timingFloors = Object.create(null);
  for (const it of items) {
    if (it.branch && Number.isFinite(it.windowFromMs)) timingFloors[it.branch] = Math.min(timingFloors[it.branch] ?? Infinity, it.windowFromMs);
  }
  return {
    planId: planIdOf(items), adapter: cfg.adapter, mcpServer: cfg.mcpServer, database: cfg.expect.database,
    items, branches, unreachable, dupGroups: [...groups.values()].filter((grp) => grp.length > 1), timingFloors,
  };
}

// Lote aberto de um planId (achado 2, rodada 2): os eventos CRUS depois do último
// fechamento daquele plano — NUNCA relativo à posição de um 'described' subsequente.
// planState() (usado por requireFresh) reseta 'approved' quando um describe mais novo
// chega, o que é correto para frescor de CONFIG, mas errado como guarda de segurança:
// describe é livre e repetível, então um describe extra reabriria uma aprovação que já
// existe no lote. As funções abaixo escaneiam o array cru, ignoram qualquer describe no
// meio, e só reconhecem o fechamento de verdade: synced/failed ou aborted (Task 18b), o
// mesmo BATCH_CLOSE do planState, para as duas leituras nunca divergirem.
function lastClosedIndex(events, planId) {
  let idx = -1;
  events.forEach((e, i) => { if (e.planId === planId && BATCH_CLOSE.has(e.ev)) idx = i; });
  return idx;
}

// Índice do 'approved' vigente do lote aberto (o mais recente depois do último
// fechamento), ou -1 se não houver. Base única para todo ponto que precise saber
// "qual é o approved de AGORA" — achado 5 (rodada 3) usa isto também para o
// anchor_pending do create_anchor, não só para push_pending e para o guard do approve.
function openBatchApprovedIndex(events, planId) {
  const closedIdx = lastClosedIndex(events, planId);
  let idx = -1;
  events.forEach((e, i) => { if (i > closedIdx && e.planId === planId && e.ev === "approved") idx = i; });
  return idx;
}

// O 'approved' vigente do lote aberto (o mais recente depois do último fechamento), ou null.
function openBatchApproved(events, planId) {
  const idx = openBatchApprovedIndex(events, planId);
  return idx === -1 ? null : events[idx];
}

// As keys que o push-request MAIS RECENTE, depois do 'approved' vigente do lote aberto,
// efetivamente liberou (achado B, rodada 2: um push_pending de um ciclo já fechado por
// 'failed' não pode autorizar keys no ciclo seguinte — o adaptador pode pular o
// push-request do ciclo novo e reaproveitar um push_pending velho).
function openBatchPushAllowed(events, planId) {
  const approvedIdx = openBatchApprovedIndex(events, planId);
  let keys = null;
  events.forEach((e, i) => { if (i > approvedIdx && e.ev === "push_pending" && e.planId === planId) keys = e.keys; });
  return new Set(keys ?? []);
}

// Se existe um anchor_pending para esta branch DEPOIS do 'approved' vigente do lote aberto
// (achado 5, rodada 3): um anchor_pending de um ciclo já fechado (mesmo planId, cycle
// anterior) não pode autorizar um create_anchor sem um anchor-request novo neste ciclo.
function anchorPendingInOpenBatch(events, planId, branch) {
  const approvedIdx = openBatchApprovedIndex(events, planId);
  return events.some((e, i) => i > approvedIdx && e.ev === "anchor_pending" && e.planId === planId && e.branch === branch);
}

function requireFresh(events, planId, cfg, { approved = false } = {}) {
  if (!PLAN_RE.test(String(planId))) fail("--plan inválido");
  const st = planState(events, planId);
  if (!st.described) fail(`sem 'described' válido para o plano ${planId} — rode o describe do adaptador e registre com record --op=describe`);
  const same = (e) => e.mcpServer === cfg.mcpServer && e.database === cfg.expect.database;
  if (!same(st.described)) fail("a configuração do tracker (servidor ou banco) mudou desde o describe — refaça o describe");
  if (approved) {
    if (!st.approved) fail(`sem 'approved' válido para o plano ${planId} — nenhuma escrita no tracker é registrada sem aprovação`);
    if (!same(st.approved)) fail("a configuração do tracker mudou desde a aprovação — gere o plano e aprove de novo");
  }
  return st;
}

export function approvePlan(ctx, planId, { hours = {}, branch, includeUnreachable = false, autonomy } = {}) {
  const { root, cfg } = ctx;
  if (!cfg.enabled) fail("tracker desligado");
  if (!PLAN_RE.test(String(planId))) fail("--plan inválido");
  if (autonomy !== undefined && !AUTONOMY.has(autonomy)) fail("--autonomy deve ser supervised|assisted|autonomous");
  if (effectiveAutonomy(readAutonomy(ctx.worktree, ctx.root), autonomy) === "autonomous") {
    fail("autonomy: autonomous (prevc.json, stories.yaml ou status.yaml da worktree ou da árvore principal, ou o argumento) — o sync só reporta; nenhuma aprovação é registrada");
  }
  const plan = buildPlan(ctx, { branch, includeUnreachable, light: true });
  if (plan.planId !== planId) fail(`o plano mudou (atual ${plan.planId}) — gere o sync-plan de novo`);
  const events = readEvents(root);
  requireFresh(events, planId, cfg); // exige 'described' fresco e config batendo (frescor de CONFIG)
  // Uma aprovação em aberto (ainda não fechada por synced/failed/aborted) não pode ser substituída
  // por outra: o destino amarrado (targets) do primeiro approve tem de continuar valendo até
  // o lote fechar — reaprovar no meio do caminho é a mesma classe de achado do PoC D (achado 2).
  // Escaneia o LOTE ABERTO cru (openBatchApproved), não o `approved` de planState: um
  // 'record describe' repetível não pode reabrir o que já foi aprovado (achado 2, rodada 2).
  if (openBatchApproved(events, planId)) {
    // Achado 4 (rodada 3): a orientação "feche com record push" vira beco sem saída quando um
    // describe extra também travou anchor-request/create_anchor/push. Task 18b: a saída
    // garantida passou a ser o abort do lote, que fecha sem sincronizar e apaga a permissão;
    // depois dele, describe + approve do MESMO planId voltam a valer. Nenhum dado se perde:
    // os itens continuam pendentes no ledger.
    fail(`o plano ${planId} já tem uma aprovação em aberto — prossiga o lote atual (anchor-request → create_anchor → push-request → record push); se o lote travou (describe refeito, gate negou ou um passo falhou depois do approve), feche-o com abort --plan=${planId} e recomece pelo sync-plan`);
  }
  const keys = new Set(plan.items.map((i) => i.key));
  if (!keys.size) fail("plano vazio — nada a aprovar");
  // Task 18b: sem nenhum destino enviável (âncora presente ou tarefa a criar), o lote não é
  // aprovado. A recusa vem ANTES de qualquer gravação: nenhum 'time', nenhuma permissão de
  // escrita, nenhum 'approved'. Branch protegida sem âncora, branch só com notas (sem commit
  // representante) e item sem branch não contam como destino. `willCreate` sai do buildPlan
  // mesmo com light: true.
  if (!plan.branches.some((b) => b.anchor || b.willCreate)) {
    fail(`nada enviável: nenhuma branch do plano ${planId} tem destino no tracker (âncora existente ou tarefa a criar) — os itens continuam pendentes e nenhuma aprovação foi registrada`);
  }
  if (!hours || typeof hours !== "object" || Array.isArray(hours)) fail("--hours deve ser um objeto JSON");
  for (const [k, h] of Object.entries(hours)) {
    if (!keys.has(k)) fail("--hours tem uma key fora do plano");
    if (typeof h !== "number" || !(h >= 0 && h <= 24)) fail("--hours: use número de 0 a 24");
  }
  for (const it of plan.items) {
    appendEvent(root, { ev: "time", key: it.key, agent_active_s: it.time?.agent_active_s ?? null,
      elapsed_net_s: it.time?.elapsed_net_s ?? null, confirmed_h: Object.hasOwn(hours, it.key) ? hours[it.key] : null });
  }
  // O destino de cada branch fica amarrado à aprovação: depois dela não muda (resolve recusado,
  // create_anchor só onde era "VAI CRIAR", push só para o destino aprovado).
  const targets = Object.create(null);
  for (const b of plan.branches) targets[b.branch] = b.anchor ? b.anchor.work_item : null;
  // Correção — rodada 1 (achado 4, minor promovido): grava a permissão ANTES do evento
  // 'approved'. Uma falha do writePermit assim nunca deixa um 'approved' sem permissão no
  // ar (o que travaria o lote: o gate nega e approvePlan recusa reaprovar enquanto o lote
  // seguir aberto). Uma permissão sem 'approved' é segura — o gate relê o ledger sempre.
  writePermit(root, { planId, mcpServer: cfg.mcpServer, database: cfg.expect.database }); // D11: o hook PreToolUse lê isto
  appendEvent(root, { ev: "approved", planId, mcpServer: cfg.mcpServer, database: cfg.expect.database, keys: [...keys], targets });
  if (Object.keys(plan.timingFloors).length) { try { pruneStamps(root, plan.timingFloors); } catch { /* poda é best-effort */ } }
  return { ok: true, planId, items: keys.size };
}

// Task 18b: fecha um lote aberto SEM sincronizar. É a saída do lote travado: um describe
// refeito invalida o 'approved' (planState) e o approve recusa reaprovar enquanto o lote
// segue aberto (openBatchApproved). Não exige autonomia supervised, porque só reduz privilégio.
// Ordem: o evento ANTES de apagar a permissão.
//  - appendEvent falhou: nada é apagado, o lote segue aberto e a permissão do approve continua
//    valendo para ele (estado de antes, consistente); o erro sai com exit ≠ 0.
//  - clearPermit não conseguiu remover (ele engole o erro): a permissão órfã é inofensiva,
//    porque o gate relê o ledger e o planState trata 'aborted' como fechamento — sem 'approved'
//    vigente, nega.
export function abortPlan(ctx, planId) {
  const { root, cfg } = ctx;
  if (!cfg.enabled) fail("tracker desligado");
  if (!PLAN_RE.test(String(planId))) fail("--plan inválido");
  if (!openBatchApproved(readEvents(root), planId)) {
    fail(`o plano ${planId} não tem lote aberto com aprovação — nada a abortar`);
  }
  appendEvent(root, { ev: "aborted", planId });
  clearPermit(root); // o lote fechou: a próxima escrita exige describe e approve novos
  return { ok: true, planId };
}

export function recordResult(ctx, planId, op, result) {
  const { root, cfg } = ctx;
  if (!PLAN_RE.test(String(planId))) fail("--plan inválido");
  const events = readEvents(root);
  if (op === "describe") {
    validateResult("describe", result);
    const expected = cfg.expect.database;
    if (!expected) fail("tracker.expect.database ausente — rode /devflow config §4.8 para gravar a impressão digital");
    if (result.session.database !== expected) {
      fail(`impressão digital divergente: o banco da sessão não é o esperado ('${expected}') — nada foi escrito`);
    }
    // Não repete os nomes vindos do adaptador: quem quer saber quais roda o resolve-map localmente.
    if (result.missingRequired.length) {
      fail(`${result.missingRequired.length} campo(s) obrigatório(s) do mapa não existe(m) no tracker — rode resolve-map com o mapa do projeto para ver quais`);
    }
    appendEvent(root, { ev: "described", planId, mcpServer: cfg.mcpServer, database: expected,
      progressHome: result.capabilities.progressHome, resolved: result.resolved ?? null, models: result.models ?? null });
    return { ok: true, session: frameUntrusted("describe", { user: result.session.user, database: result.session.database, models: result.models ?? null, resolved: result.resolved ?? null }) };
  }
  if (op === "resolve") {
    requireFresh(events, planId, cfg); // exige 'described' fresco e config batendo
    // Escaneia o lote aberto cru (achado 2, rodada 2): um 'record describe' repetível
    // não pode reabrir o invariante "resolve depois do approve" (bypass do PoC D).
    if (openBatchApproved(events, planId)) {
      fail("resolve depois do approve não é aceito — o destino aprovado não muda; gere um plano novo");
    }
    validateResult("resolve", result);
    if ((ctx.protectedBranches ?? []).includes(result.branch)) fail("resolve em branch protegida — âncora só em branch de trabalho");
    const snap = snapshot(ctx, events);
    if (!pending(snap.folded).some((p) => p.branch === result.branch)) fail("o resolve devolveu uma branch sem Progresso pendente");
    if (result.anchor) writeAnchor(root, result.branch, { ...result.anchor, firstOrigin: firstOriginOf(ctx, snap, result.branch) });
    return { ok: true, found: Boolean(result.anchor) };
  }
  const st = requireFresh(events, planId, cfg, { approved: true });
  if (op === "create_anchor") {
    validateResult("create_anchor", result);
    const targets = st.approved.targets ?? {};
    if (!Object.hasOwn(targets, result.branch) || targets[result.branch] !== null) {
      fail("create_anchor fora do aprovado: a branch já tinha destino, ou não estava no lote");
    }
    // Escopado ao lote aberto (achado 5, rodada 3): um anchor_pending de um ciclo já
    // fechado do MESMO planId não pode autorizar sem um anchor-request novo neste ciclo.
    if (!anchorPendingInOpenBatch(events, planId, result.branch)) {
      fail("create_anchor para uma branch que não está no anchor-request deste plano");
    }
    writeAnchor(root, result.branch, { ...result.anchor, firstOrigin: firstOriginOf(ctx, snapshot(ctx, events), result.branch) });
    // O push deste lote só aceita exatamente a tarefa criada aqui (um resolve de outro plano não redireciona).
    appendEvent(root, { ev: "anchor_created", planId, branch: result.branch, work_item: result.anchor.work_item });
    return { ok: true };
  }
  if (op === "push") {
    validateResult("push", result, { planKeys: new Set(st.approved.keys) }); // valida TUDO antes de gravar
    // A amarração de destino não é só consultiva (achado 1): só uma key que o push-request
    // efetivamente liberou (não pulou) pode ser registrada aqui. A decisão fica CONGELADA no
    // push_pending mais recente do lote — não recalculamos pushRequest aqui, porque a essa
    // altura o adaptador já pode ter escrito no tracker; recusar o registro criaria duplicata
    // na sincronização seguinte (a escrita externa já aconteceu, só o REGISTRO seria perdido).
    // Escopado ao lote aberto e ao 'approved' vigente (achado B, rodada 2): um push_pending
    // de um ciclo já fechado por 'failed' não pode autorizar keys do ciclo seguinte — o
    // adaptador pode pular o push-request do ciclo novo e reaproveitar um push_pending velho.
    const allowed = openBatchPushAllowed(events, planId);
    for (const it of result.results) {
      if (!allowed.has(it.key)) {
        fail("results contém uma key que o push-request não liberou (destino divergente, âncora não criada, ou sem push-request para este plano) — rode push-request de novo");
      }
    }
    let synced = 0;
    let failed = 0;
    for (const it of result.results) {
      if (it.remote_ref !== undefined) { appendEvent(root, { ev: "synced", key: it.key, remote_ref: it.remote_ref, planId }); synced += 1; }
      else { appendEvent(root, { ev: "failed", key: it.key, error: String(it.error).slice(0, 500), planId }); failed += 1; }
    }
    clearPermit(root); // o lote fechou: a próxima escrita exige describe e approve novos
    return { ok: true, synced, failed };
  }
  return fail("--op deve ser describe|resolve|create_anchor|push");
}

export function anchorRequest(ctx, planId) {
  const events = readEvents(ctx.root);
  const st = requireFresh(events, planId, ctx.cfg, { approved: true });
  const snap = snapshot(ctx, events);
  const approved = st.approved.keys.map((k) => snap.folded.get(k)).filter(Boolean);
  const rep = repOf(approved.filter((p) => p.kind !== "commit" || snap.exists.has(p.hash)));
  const { anchors } = effectiveAnchors(ctx, snap, rep);
  const prot = new Set(ctx.protectedBranches ?? []);
  const requests = [];
  for (const [b, hash] of rep) {
    if (!hash || anchors[b] || prot.has(b)) continue; // âncora só para commit em branch não protegida
    const first = approved.filter((p) => p.kind === "commit" && p.branch === b && snap.exists.has(p.hash))
      .sort((x, y) => snap.at(x) - snap.at(y))[0];
    const info = snap.info.get(first.hash);
    requests.push({
      branch: b, title: redact(humanTitle(capForRedact(info.subject))), type: deriveType(info.subject, b), size: first.prevc?.scale ?? null,
      authorEmail: info.email, resolveFirst: events.some((e) => e.ev === "anchor_pending" && e.branch === b),
    });
    appendEvent(ctx.root, { ev: "anchor_pending", planId, branch: b });
  }
  return { op: "create_anchor", requests };
}

export function pushRequest(ctx, planId) {
  const events = readEvents(ctx.root);
  const st = requireFresh(events, planId, ctx.cfg, { approved: true });
  const snap = snapshot(ctx, events);
  const approved = st.approved.keys.map((k) => snap.folded.get(k)).filter(Boolean);
  const { anchors } = effectiveAnchors(ctx, snap, repOf(approved.filter((p) => p.kind !== "commit" || snap.exists.has(p.hash))));
  const items = [];
  const skipped = [];
  const targets = st.approved.targets ?? {};
  for (const p of approved) {
    if (p.sync.state === "synced") continue;
    const anchor = p.branch ? anchors[p.branch] : null;
    if (!anchor) { skipped.push({ key: p.key, reason: "sem âncora" }); continue; }
    const want = Object.hasOwn(targets, p.branch) ? targets[p.branch] : undefined;
    if (want === undefined || (want !== null && anchor.work_item !== want)) {
      skipped.push({ key: p.key, reason: "destino divergente do aprovado" }); continue;
    }
    if (want === null) {
      const made = [...events].reverse().find((e) => e.ev === "anchor_created" && e.planId === planId && e.branch === p.branch);
      if (!made) { skipped.push({ key: p.key, reason: "âncora não criada neste lote" }); continue; }
      if (made.work_item !== anchor.work_item) { skipped.push({ key: p.key, reason: "âncora diferente da criada neste lote" }); continue; }
    }
    if (p.kind === "commit" && !snap.exists.has(p.hash)) { skipped.push({ key: p.key, reason: "commit sumiu" }); continue; }
    const info = p.kind === "commit" ? snap.info.get(p.hash) : null;
    items.push({
      key: p.key, kind: p.kind, idempotencyKey: idempotencyKey(p), work_item: anchor.work_item,
      name: redact(info ? capForRedact(info.subject) : p.title), body: info ? null : (p.body ? redact(p.body) : null),
      hours: p.time?.confirmed_h ?? null, date: String(info ? info.committedAt : p.observedAt ?? "").slice(0, 10),
    });
  }
  // Congela AQUI (achado 1) exatamente as keys liberadas — a fronteira de gravação em
  // 'record push' consulta este snapshot, nunca recalcula 'skipped' outra vez.
  appendEvent(ctx.root, { ev: "push_pending", planId, keys: items.map((i) => i.key) });
  return { op: "push", progressHome: st.described.progressHome, items, skipped };
}

export function onFinish(ctx, { autonomy, branch } = {}) {
  if (autonomy !== undefined && !AUTONOMY.has(autonomy)) fail("--autonomy deve ser supervised|assisted|autonomous");
  const { cfg } = ctx;
  if (!cfg.enabled) return { action: "noop", reason: "tracker desligado" };
  if (cfg.sync !== "on-finish") return { action: "noop", reason: "sync: manual" };
  const n = pending(fold(readEvents(ctx.root))).filter((p) => !branch || p.branch === branch).length;
  if (n === 0) return { action: "noop", reason: "nada pendente" };
  if (effectiveAutonomy(readAutonomy(ctx.worktree, ctx.root), autonomy) === "autonomous") return { action: "report-only", pending: n };
  return { action: "sync", pending: n };
}
