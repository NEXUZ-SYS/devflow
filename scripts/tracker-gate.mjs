#!/usr/bin/env node
// scripts/tracker-gate.mjs — entrada do hook PreToolUse do gate de escrita (ADR-015, D11).
// Lê o payload do Claude Code no stdin; imprime o deny no formato do PreToolUse, ou nada.
// Config inválida → não decide para aquele diretório (o sync já falha fechado; resíduo
// declarado). Correção — rodada 1 (achado 2): uma exceção INESPERADA (fora desse ramo
// conhecido) sai com código != 0 — é o hooks/tracker-write-gate que decide, ao ver a
// falha, negar fechado em vez de deixar passar por incapacidade de decidir.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { contextPaths } from "./lib/context-paths.mjs";
import { readTrackerFromPath } from "./lib/devflow-config.mjs";
import { readEvents } from "./lib/progress-ledger.mjs";
import { progressRoot, trackedRuntime, worktreeRoot } from "./lib/progress-git.mjs";
import { gateSpec, loadMap } from "./lib/tracker-map.mjs";
import { decideGate, readPermit } from "./lib/tracker-gate.mjs";

// Nega se QUALQUER candidato ($PWD do hook, cwd do payload e CLAUDE_PROJECT_DIR) negar: uma
// sessão dentro de um repositório aninhado (um addon com git próprio, sem config do tracker)
// não escapa do gate. Correção — rodada 1 (achado 1): $PWD (process.cwd()) é candidato SEMPRE,
// junto do cwd do payload — antes um "||" descartava process.cwd() sempre que o payload trazia
// cwd (o caso normal), e um payload apontando outro repositório escapava do diretório real.
export function evaluate(payload, now = Date.now(), env = process.env) {
  const dirs = [payload?.cwd, process.cwd(), env.CLAUDE_PROJECT_DIR].filter(Boolean).map((d) => resolve(String(d)));
  for (const dir of new Set(dirs)) {
    const reason = evaluateAt(dir, payload, now);
    if (reason) return reason;
  }
  return null;
}

function evaluateAt(cwd, payload, now) {
  const top = worktreeRoot(cwd) ?? cwd;
  let cfg;
  try { cfg = readTrackerFromPath(join(contextPaths(top).root, ".devflow.yaml")); } catch { return null; }
  const toolName = String(payload?.tool_name ?? "");
  if (!cfg.enabled || !toolName.startsWith(`mcp__${cfg.mcpServer}__`)) return null;
  const root = progressRoot(top);
  if (!root) return "layout de repositório não suportado (ou git < 2.31) — o gate nega o servidor do tracker";
  if (trackedRuntime(root)) return "estado de runtime versionado (clone não confiável) — escrita no tracker negada";
  let gate = null;
  try { gate = gateSpec(loadMap(readFileSync(join(contextPaths(top).tracker, `${cfg.adapter}.map.yaml`), "utf-8"))); }
  catch { gate = null; }
  // O ledger só é lido quando a decisão depende dele (permissão válida nas outras checagens):
  // ferramenta liberada, modelo fora do tracker e permissão ausente decidem sem ler os eventos.
  const events = () => { try { return readEvents(root); } catch { return []; } };
  const d = decideGate({ toolName, toolInput: payload?.tool_input ?? {}, cfg, gate, permit: readPermit(root), events, now });
  return d.decision === "deny" ? d.reason : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let reason;
  try {
    reason = evaluate(JSON.parse(readFileSync(0, "utf-8")));
  } catch {
    // Exceção inesperada (stdin corrompido, erro de programação não coberto pelos catches
    // internos) — NUNCA vira allow por engano. Sai != 0: o hook shell vê e nega fechado.
    process.stderr.write("tracker-gate: erro inesperado ao decidir\n");
    process.exit(1);
  }
  if (reason) {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `DevFlow (tracker): ${reason}`,
    } })}\n`);
  }
}
