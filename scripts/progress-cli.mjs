#!/usr/bin/env node
// scripts/progress-cli.mjs — CLI fina do Progresso (ADR-015). Núcleo vendor-neutral:
// valida argumentos, monta o contexto e delega às libs. Saída sempre JSON no stdout.
// Exit: 0 ok · 1 validação ou recusa · 2 comando desconhecido.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { contextPaths } from "./lib/context-paths.mjs";
import { readProtectedBranchesFromPath, readTrackerFromPath } from "./lib/devflow-config.mjs";
import { mcpServerNames } from "./lib/mcp-config.mjs";
import { fold, readEvents, statusOf } from "./lib/progress-ledger.mjs";
import { progressRoot, setGitTimeout, trackedRuntime, worktreeRoot } from "./lib/progress-git.mjs";
import { addEntry, enrichCommit, enrichFromWorkflow } from "./lib/progress-local.mjs";
import { abortPlan, anchorRequest, approvePlan, buildPlan, onFinish, pushRequest, recordResult } from "./lib/progress-sync.mjs";
import { setMarker, timingEnvAllows } from "./lib/progress-timing.mjs";
import { loadMap, resolveMap } from "./lib/tracker-map.mjs";

class CliError extends Error {
  constructor(msg, code = 1) { super(msg); this.code = code; }
}
const fail = (msg, code = 1) => { throw new CliError(msg, code); };

export function parseArgs(argv) {
  const a = { _: [] };
  for (const x of argv) {
    const m = /^--([A-Za-z][A-Za-z-]*)=([\s\S]*)$/.exec(x);
    if (m) a[m[1]] = m[2];
    else if (x.startsWith("--")) a[x.slice(2)] = true;
    else a._.push(x);
  }
  return a;
}

// Chamados por hooks: nunca falham e têm limite interno de tempo.
const FROM_HOOKS = new Set(["enrich-auto", "timing-mark"]);
// Exigem tracker.enabled: true.
const WRITES = new Set(["enrich", "enrich-auto", "note", "milestone", "daily", "approve", "record", "anchor-request", "push-request", "abort"]);
// Não tocam o diretório do Progresso: dispensam a checagem de runtime versionado.
const NO_LEDGER = new Set(["mcp-servers", "resolve-map"]);

function devflowYaml(worktree) {
  return join(contextPaths(worktree).root, ".devflow.yaml");
}
function configOf(worktree) {
  return readTrackerFromPath(devflowYaml(worktree));
}
function trackerOn(worktree) {
  try { return configOf(worktree).enabled === true; } catch { return false; }
}
function syncCtx(ctx) {
  return { ...ctx, cfg: configOf(ctx.worktree), protectedBranches: readProtectedBranchesFromPath(devflowYaml(ctx.worktree)) };
}
function need(a, k) {
  if (a[k] === undefined || a[k] === true || a[k] === "") fail(`--${k} obrigatório`);
  return String(a[k]);
}
function parseJson(text, name) {
  try { return JSON.parse(text); } catch { return fail(`--${name}: JSON inválido`); }
}
function readResult(a) {
  const src = need(a, "result");
  return parseJson(src === "-" ? readFileSync(0, "utf-8") : readFileSync(src, "utf-8"), "result");
}
const opt = (v) => (v === undefined || v === true ? undefined : String(v));
// --branch explicitamente vazio (--branch=) é erro de uso, não "sem filtro": opt() trata os
// dois casos do mesmo jeito, e um filtro vazio silenciosamente inclui todas as branches — achado
// I3 (rodada 1): HEAD destacado faz `git branch --show-current` sair vazio, e o valor ia direto
// para --branch= sem ninguém perceber. Sem a flag (undefined) o comportamento não muda.
function optBranch(a) {
  if (a.branch === "") fail("--branch vazio (--branch=) não filtra nada silenciosamente — omita a flag para não filtrar por branch, ou informe o valor");
  return opt(a.branch);
}
// Nua (--include-unreachable) ou com valor verdadeiro (=1, =true) liga; ausente ou valor
// falso (=0, =false) não liga (achado 6 — antes só a forma nua funcionava).
const flagOn = (v) => v === true || v === "1" || v === "true";
const filters = (a) => ({ branch: optBranch(a), includeUnreachable: flagOn(a["include-unreachable"]) });

export const HANDLERS = {
  enrich: (ctx, a) => ({ ok: true, event: enrichCommit(ctx, { hash: a.hash, workflow: a.workflow, phase: a.phase, contract: a.contract, scale: a.scale }) }),
  "enrich-auto": (ctx) => enrichFromWorkflow(ctx),
  note: (ctx, a) => ({ ok: true, key: addEntry(ctx, "note", a) }),
  milestone: (ctx, a) => ({ ok: true, key: addEntry(ctx, "milestone", a) }),
  daily: (ctx, a) => ({ ok: true, key: addEntry(ctx, "daily", a) }),
  status: (ctx) => statusOf(fold(readEvents(ctx.root))),
  "sync-plan": (ctx, a) => buildPlan(syncCtx(ctx), filters(a)),
  approve: (ctx, a) => approvePlan(syncCtx(ctx), need(a, "plan"), {
    ...filters(a), autonomy: opt(a.autonomy), hours: a.hours === undefined ? {} : parseJson(String(a.hours), "hours"),
  }),
  record: (ctx, a) => recordResult(syncCtx(ctx), need(a, "plan"), need(a, "op"), readResult(a)),
  "anchor-request": (ctx, a) => anchorRequest(syncCtx(ctx), need(a, "plan")),
  "push-request": (ctx, a) => pushRequest(syncCtx(ctx), need(a, "plan")),
  // Fecha o lote aberto sem sincronizar (Task 18b): exige lote aberto com 'approved' e apaga a permissão.
  abort: (ctx, a) => abortPlan(syncCtx(ctx), need(a, "plan")),
  "on-finish": (ctx, a) => onFinish(syncCtx(ctx), { autonomy: opt(a.autonomy), branch: optBranch(a) }),
  // Roda também com o tracker desligado: é o caminho que DESLIGA o marcador.
  "timing-mark": (ctx) => {
    let on = false;
    try {
      const t = configOf(ctx.worktree);
      on = t.enabled === true && t.timing.enabled === true && timingEnvAllows(process.env);
    } catch { on = false; }
    setMarker(ctx.root, on);
    return { ok: true, timing: on };
  },
  // Só nomes: URL, headers e env do .mcp.json podem carregar credencial e nunca são impressos.
  "mcp-servers": (ctx) => ({ servers: mcpServerNames(ctx.worktree) }),
  // Usado pela skill adaptadora no describe: o mapa do projeto contra os campos do schema ao vivo.
  "resolve-map": (ctx, a) => {
    const map = loadMap(readFileSync(need(a, "map"), "utf-8"));
    const src = need(a, "fields");
    const fields = parseJson(src === "-" ? readFileSync(0, "utf-8") : readFileSync(src, "utf-8"), "fields");
    if (!Array.isArray(fields) || !fields.every((f) => typeof f === "string")) fail("--fields deve ser uma lista JSON de nomes de campo");
    const r = resolveMap(map, new Set(fields));
    return { ...r, fields: Object.fromEntries(Object.entries(r.resolved).map(([k, s]) => [k, s.field])) };
  },
};

export async function main(argv) {
  const [cmd, ...rest] = argv;
  const a = parseArgs(rest);
  if (!Object.hasOwn(HANDLERS, cmd ?? "")) fail(`uso: progress-cli <${Object.keys(HANDLERS).join("|")}> [--project=<dir>] …`, 2);
  if (FROM_HOOKS.has(cmd)) setGitTimeout(1500);
  const given = resolve(String(a.project ?? process.cwd()));
  const worktree = worktreeRoot(given) ?? given;
  const ctx = { worktree, root: progressRoot(worktree) };
  if (!NO_LEDGER.has(cmd) && !ctx.root) {
    if (FROM_HOOKS.has(cmd)) return { ok: false, reason: "layout não suportado" };
    fail("layout de repositório não suportado (bare + worktree, submódulo, --separate-git-dir) ou git < 2.31 — o Progresso exige a árvore principal com .git");
  }
  if (!NO_LEDGER.has(cmd) && trackedRuntime(ctx.root)) {
    if (FROM_HOOKS.has(cmd)) return { ok: false, reason: "estado de runtime versionado" };
    fail("estado de runtime versionado em .context/runtime/progress — clone não confiável; nada foi lido nem escrito");
  }
  if (WRITES.has(cmd) && !trackerOn(worktree)) {
    if (FROM_HOOKS.has(cmd)) return { ok: false, reason: "tracker desligado" };
    fail("tracker desligado (tracker.enabled não é true no .devflow.yaml)");
  }
  return HANDLERS[cmd](ctx, a);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  main(argv)
    .then((r) => { process.stdout.write(`${JSON.stringify(r, null, 2)}\n`); })
    .catch((e) => {
      process.stderr.write(`progress: ${e?.message ?? e}\n`);
      process.exit(e instanceof CliError ? e.code : 1);
    });
}
