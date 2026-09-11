// scripts/lib/progress-timing.mjs — agregação dos carimbos de atividade (ADR-005: opt-in).
// agent_active_s é OBSERVADO (rajadas de ferramenta); elapsed_net_s é ESTIMADO (limiar de ociosidade).
import { ContainmentError, SizeLimitError, readText, removeFile, writeAtomic } from "./progress-fs.mjs";
import { BRANCH_RE } from "./progress-ledger.mjs";

export const ACTIVE_GAP_S = 60;
export const TIMING_FILE = "timing.jsonl";
export const TIMING_MARKER = "timing.on";
const MAX_TIMING_BYTES = 8 * 1024 * 1024;

// ADR-005: o YAML é o piso do opt-in; o env só restringe.
export function timingEnvAllows(env = process.env) {
  return env.DEVFLOW_PROGRESS_TIMING !== "0" && env.DEVFLOW_INSTINCT_PROFILE !== "off";
}

export function readStamps(root) {
  const raw = readText(root, TIMING_FILE, MAX_TIMING_BYTES);
  if (raw == null) return [];
  const out = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const t = Number.isFinite(j?.t) ? j.t * 1000 : Date.parse(j?.ts);
    if (!Number.isFinite(t)) continue;
    out.push({ t, branch: typeof j.branch === "string" && BRANCH_RE.test(j.branch) ? j.branch : null });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function aggregate(stamps, { branch, fromMs, toMs, idleThresholdMin }) {
  const idleS = idleThresholdMin * 60;
  const pts = stamps.filter((s) => s.branch === branch && s.t > fromMs && s.t <= toMs).map((s) => s.t);
  let active = 0;
  let net = 0;
  for (let i = 1; i < pts.length; i++) {
    const gap = (pts[i] - pts[i - 1]) / 1000;
    if (gap < ACTIVE_GAP_S) active += gap;
    if (gap < idleS) net += gap;
  }
  return { agent_active_s: Math.round(active), elapsed_net_s: Math.round(net) };
}

export function setMarker(root, on) {
  if (on) writeAtomic(root, TIMING_MARKER, "");
  else removeFile(root, TIMING_MARKER);
  return on;
}

// Chamada pelo approve: descarta, POR BRANCH, os carimbos anteriores à janela mais antiga
// ainda pendente daquela branch. Carimbos de outras branches (frotas em worktrees) ficam.
// Arquivo acima do teto já não é lido (readStamps lança): trunca, para o cronômetro voltar
// a funcionar, e devolve -1. Symlink ou fuga da raiz continuam falhando fechado.
export function pruneStamps(root, floors) {
  let all;
  try { all = readStamps(root); }
  catch (e) {
    if (e instanceof ContainmentError) throw e;
    if (e instanceof SizeLimitError) {
      writeAtomic(root, TIMING_FILE, "");
      return -1;
    }
    throw e;
  }
  const drop = (s) => s.branch !== null && Object.hasOwn(floors, s.branch) && s.t < floors[s.branch];
  const keep = all.filter((s) => !drop(s));
  if (keep.length === all.length) return 0;
  const lines = keep.map((s) => JSON.stringify({ t: Math.floor(s.t / 1000), branch: s.branch }));
  writeAtomic(root, TIMING_FILE, lines.length ? `${lines.join("\n")}\n` : "");
  return all.length - keep.length;
}
