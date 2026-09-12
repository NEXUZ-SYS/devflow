// scripts/lib/tracker-gate.mjs — gate mecânico da escrita no tracker (ADR-015, D11).
// O approve emite uma permissão curta; o hook PreToolUse (hooks/tracker-write-gate)
// nega as ferramentas de escrita do servidor do tracker sem permissão válida.
// Vendor-neutral: quais ferramentas são leitura e qual argumento carrega o modelo
// vêm do mapa do projeto (gate.allowTools, gate.modelArg, models).
import { readText, removeFile, writeAtomic } from "./progress-fs.mjs";
import { DB_RE, PLAN_RE, planState } from "./progress-ledger.mjs";

export const PERMIT_FILE = "write-permit.json";
export const PERMIT_TTL_MS = 15 * 60 * 1000;
const SERVER_RE = /^[A-Za-z0-9_-]{1,64}$/;
// Só um nome canônico pode ser liberado como "fora do tracker": espaço, maiúscula ou
// quebra de linha que o servidor normalizaria depois viram "exige permissão".
const MODEL_RE = /^[a-z_][a-z0-9_.]{0,80}$/;

export function writePermit(root, { planId, mcpServer, database }, now = Date.now()) {
  writeAtomic(root, PERMIT_FILE, `${JSON.stringify({ planId, mcpServer, database, expiresAt: now + PERMIT_TTL_MS })}\n`);
}

export function readPermit(root) {
  try {
    const p = JSON.parse(readText(root, PERMIT_FILE, 4096) ?? "null");
    const ok = p && PLAN_RE.test(String(p.planId)) && SERVER_RE.test(String(p.mcpServer))
      && DB_RE.test(String(p.database)) && Number.isFinite(p.expiresAt);
    return ok ? { planId: p.planId, mcpServer: p.mcpServer, database: p.database, expiresAt: p.expiresAt } : null;
  } catch { return null; }
}

export function clearPermit(root) {
  try { removeFile(root, PERMIT_FILE); } catch { /* diretório suspeito: não há permissão válida a limpar */ }
}

const allow = (reason) => ({ decision: "allow", reason });
const deny = (reason) => ({ decision: "deny", reason });

// Decisão pura. Nenhuma razão interpola argumento da chamada.
export function decideGate({ toolName, toolInput, cfg, gate, permit, events, now = Date.now() }) {
  const prefix = `mcp__${cfg.mcpServer}__`;
  if (!cfg.enabled || !String(toolName).startsWith(prefix)) return allow("fora do servidor do tracker");
  if (!gate) return deny("mapa do tracker ausente ou inválido — rode /devflow config §4.8 (o gate falha fechado)");
  const tool = String(toolName).slice(prefix.length);
  if (gate.allowTools.has(tool)) return allow("ferramenta liberada no mapa");
  const model = gate.modelArg ? toolInput?.[gate.modelArg] : undefined;
  // Correção — rodada 1 (achado 3): o ramo de modelo só existe para ferramentas CRUD
  // declaradas em gate.modelScopedTools. Um executor genérico (execute_method, ORM,
  // import, bulk, SQL) pode escrever em QUALQUER modelo por dentro, independente do
  // que aparece no argumento de modelo — deixá-lo escapar por aqui era a brecha.
  if (gate.modelScopedTools.has(tool) && gate.models.size > 0 && typeof model === "string" && MODEL_RE.test(model) && !gate.models.has(model)) {
    return allow("modelo fora do tracker");
  }
  if (!permit) return deny("escrita no tracker sem aprovação — rode /devflow:devflow-progress sync e aprove o lote");
  if (permit.mcpServer !== cfg.mcpServer || permit.database !== cfg.expect.database) {
    return deny("a permissão foi emitida para outro servidor ou banco");
  }
  if (!(permit.expiresAt > now)) return deny("permissão expirada — gere o plano e aprove de novo");
  if (permit.expiresAt > now + PERMIT_TTL_MS) return deny("permissão com validade impossível (forjada?) — gere o plano e aprove de novo");
  const st = planState(typeof events === "function" ? events() : events, permit.planId);
  if (!st.approved || st.approved.mcpServer !== cfg.mcpServer || st.approved.database !== cfg.expect.database) {
    return deny("o lote da permissão não está aprovado (ou já foi fechado)");
  }
  return allow("lote aprovado");
}
