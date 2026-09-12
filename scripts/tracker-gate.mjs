#!/usr/bin/env node
// scripts/tracker-gate.mjs — entrada do hook PreToolUse do gate de escrita (ADR-015, D11).
// Lê o payload do Claude Code no stdin. Correção — rodada 3 (achado N1, Critical): este
// script NUNCA fala com o Claude Code — só com o hook shell (hooks/tracker-write-gate), por
// uma linha-token de formato fixo ("DEVFLOW_GATE:allow" ou "DEVFLOW_GATE:deny:<razão>"). A
// rodada 2 fazia o script imprimir o JSON hookSpecificOutput com permissionDecision:"allow"
// diretamente — e o Claude Code trata um "allow" de QUALQUER hook casado pelo matcher
// (mcp__.* — TODO servidor MCP do projeto) como concessão de permissão de verdade para a
// ferramenta inteira, não como "este hook não tem opinião". Isso abria o prompt de permissão
// do usuário para Gmail, Drive, Asaas, etc., em qualquer projeto que passasse no pré-filtro
// frouxo do achado B. Só o shell decide o que (não) devolver ao Claude Code: "allow" vira
// SEMPRE stdout vazio (abstenção real — nunca uma concessão), e só "deny" vira o JSON
// hookSpecificOutput, montado pelo PRÓPRIO shell.
// Config inválida → não decide para aquele diretório (o sync já falha fechado; resíduo
// declarado). Correção — rodada 1 (achado 2): uma exceção INESPERADA (fora desse ramo
// conhecido) sai com código != 0 — é o hooks/tracker-write-gate que decide, ao ver a
// falha, negar fechado em vez de deixar passar por incapacidade de decidir.
import { readFileSync, realpathSync } from "node:fs";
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

// Correção — rodada 4 (achados 3 e 4): a razão sai daqui já escapada como corpo de string JSON,
// só em ASCII imprimível — `\uXXXX` para DEL e não-ASCII (por unidade UTF-16: um emoji vira o
// par de surrogates), e o escape do JSON.stringify para controle, `"` e `\`. O hook shell só
// VALIDA esse formato (ERE positiva em LC_ALL=C, teto de 512 bytes), sem escapar nada: isso tira
// do shell a dependência de locale, a saída de UTF-8 inválido e o laço de escape superlinear.
export function escapeReason(reason) {
  return JSON.stringify(String(reason)).slice(1, -1)
    .replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

// Correção — rodada 2 (achado A): comparar contra `pathToFileURL(process.argv[1])` sem
// realpath falha quando o caminho até este arquivo passa por symlink (--plugin-dir em
// symlink, ~/.claude via dotfiles/stow, /home como symlink de /var/home) — o Node resolve
// `import.meta.url` pelo caminho REAL, mas `process.argv[1]` só passa por resolve(); a
// guarda dava falso e o script inteiro virava um no-op (status 0, stdout vazio = allow no
// hook antigo). realpathSync nos dois lados resolve o mesmo arquivo.
let isMain = false;
try { isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { isMain = false; }

if (isMain) {
  let reason;
  try {
    reason = evaluate(JSON.parse(readFileSync(0, "utf-8")));
  } catch {
    // Exceção inesperada (stdin corrompido, erro de programação não coberto pelos catches
    // internos) — NUNCA vira allow por engano. Sai != 0: o hook shell vê e nega fechado.
    process.stderr.write("tracker-gate: erro inesperado ao decidir\n");
    process.exit(1);
  }
  // Decisão SEMPRE explícita (achado A) e SEMPRE por token privado, nunca por JSON do
  // PreToolUse (achado N1): allow também imprime, para o hook shell distinguir "decidiu
  // allow" de "não decidiu nada" (saída vazia por outro motivo — trata como falha, nega
  // fechado) — mas o hook shell é quem decide se vira um "allow" de verdade pro Claude Code
  // (nunca) ou nada (sempre, para allow).
  process.stdout.write(reason ? `DEVFLOW_GATE:deny:${escapeReason(reason)}\n` : "DEVFLOW_GATE:allow\n");
}
