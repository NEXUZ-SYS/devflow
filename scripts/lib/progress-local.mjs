// scripts/lib/progress-local.mjs — operações locais do Progresso (ADR-015): enriquecimento
// e entradas manuais. ctx = { root (ledger, árvore principal), worktree (raiz corrente) }.
import { randomUUID } from "node:crypto";
import { appendEvent, readEvents, PHASES, SCALES } from "./progress-ledger.mjs";
import { commitsInfo, currentBranch, headHash, resolveCommit } from "./progress-git.mjs";
import { readWorkflowState } from "./workflow-resume.mjs";

const WORKFLOW_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CONTRACT_RE = /^[A-Za-z0-9-]{1,64}$/;
const RECENT_S = 120;

export class InputError extends Error {}
const bad = (m) => { throw new InputError(m); };

export function enrichCommit(ctx, { hash, workflow, phase, contract, scale }) {
  const full = resolveCommit(ctx.worktree, hash);
  if (!full) bad("--hash não é um commit deste repositório");
  if (!PHASES.has(phase)) bad("--phase deve ser uma de P|R|E|V|C");
  // typeof ANTES do regex: uma flag nua (`--workflow` sem "=") chega aqui como boolean `true`,
  // e "true" bateria com WORKFLOW_RE — só o typeof pega isso, não o padrão.
  if (typeof workflow !== "string" || !WORKFLOW_RE.test(workflow)) bad("--workflow inválido");
  if (contract != null && (typeof contract !== "string" || !CONTRACT_RE.test(contract))) bad("--contract inválido");
  const up = scale == null ? null : String(scale).toUpperCase();
  if (up !== null && !SCALES.has(up)) bad("--scale fora de QUICK|SMALL|MEDIUM|LARGE");
  return appendEvent(ctx.root, { ev: "enrich", hash: full, branch: currentBranch(ctx.worktree), workflow, phase, contract: contract ?? null, scale: up });
}

export function addEntry(ctx, kind, { title, body }) {
  // typeof ANTES do trim: sem isso, `--title` nua (boolean `true`) vira o texto "true" e
  // engole silenciosamente o que o usuário quis dizer.
  if (typeof title !== "string") bad("--title obrigatório (até 200 caracteres)");
  const t = title.trim();
  if (!t || t.length > 200) bad("--title obrigatório (até 200 caracteres)");
  if (body !== undefined && typeof body !== "string") bad("--body inválido");
  const b = body === undefined ? null : body;
  if (b !== null && b.length > 4000) bad("--body tem no máximo 4000 caracteres");
  const id = randomUUID();
  appendEvent(ctx.root, { ev: kind, id, title: t, body: b, branch: currentBranch(ctx.worktree) });
  return `${kind}:${id}`;
}

// Chamado pelo post-tool-use depois de um Bash com git commit. Nunca lança.
export function enrichFromWorkflow(ctx, now = Date.now()) {
  try {
    const hash = headHash(ctx.worktree);
    if (!hash) return { ok: false, reason: "sem HEAD" };
    const events = readEvents(ctx.root);
    if (!events.some((e) => e.ev === "observed" && e.hash === hash)) return { ok: false, reason: "HEAD não observado pelo git hook" };
    if (events.some((e) => e.ev === "enrich" && e.hash === hash)) return { ok: false, reason: "já enriquecido" };
    const info = commitsInfo(ctx.worktree, [hash]).get(hash);
    if (!info || now - Date.parse(info.committedAt) > RECENT_S * 1000) return { ok: false, reason: "HEAD não é recente" };
    const st = readWorkflowState(ctx.worktree);
    if (!st) return { ok: false, reason: "sem workflow PREVC" };
    // typeof ANTES do regex: o prevc.json é dado não-confiável (ADR-014) — um `name` numérico
    // ou objeto bateria com String(...) e passaria a allowlist com o tipo errado.
    if (typeof st.name !== "string" || !WORKFLOW_RE.test(st.name) || !PHASES.has(st.phase)) return { ok: false, reason: "workflow fora da allowlist" };
    const up = String(st.scale ?? "").toUpperCase();
    appendEvent(ctx.root, { ev: "enrich", hash, branch: currentBranch(ctx.worktree), workflow: st.name, phase: st.phase, contract: null, scale: SCALES.has(up) ? up : null });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e?.constructor?.name ?? "erro" };
  }
}
