// scripts/lib/workflow-autonomy.mjs — autonomia do workflow PREVC, lida do estado REAL.
// Três fontes, porque o DevFlow grava em lugares diferentes conforme o modo:
//  - .context/runtime/workflows/prevc.json → status.project.settings.autonomous_mode (Full, workflow-init);
//  - .context/workflow/stories.yaml → autonomy / stats.current_autonomy (Lite e autonomous-loop);
//  - .context/workflow/status.yaml → autonomy (fonte histórica do hook e do release-scaffold).
// Vale o valor MAIS autônomo: para o tracker, autônomo = só reporta; para o release-scaffold
// (D7a), autônomo/assistido = recusa. As fontes são graváveis e não-confiáveis: servem para
// RESTRINGIR, nunca para liberar. Extraída do release-scaffold (ADR-015).
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { statContained, STATE_REL } from "./workflow-resume.mjs";

const MAX_BYTES = 64 * 1024;
const normalize = (t) => String(t).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
const clean = (v) => v.replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "").toLowerCase();

function readSmall(p) {
  try {
    const st = lstatSync(p);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_BYTES) return null;
    return readFileSync(p, "utf8");
  } catch { return null; }
}

function yamlValues(text, key) {
  const out = [];
  const re = new RegExp(`^\\s*${key}\\s*:\\s*(.*)$`);
  for (const line of normalize(text ?? "").split("\n")) {
    const m = line.match(re);
    if (m) { const v = clean(m[1]); if (v) out.push(v); }
  }
  return out;
}

// prevc.json com a mesma contenção da retomada de sessão (ADR-014).
function prevcAutonomous(cwd) {
  const c = statContained(cwd, STATE_REL);
  if (!c) return false;
  try {
    const j = JSON.parse(readFileSync(c.abs, "utf8"));
    return (j?.status ?? j)?.project?.settings?.autonomous_mode === true;
  } catch { return false; }
}

// Aceita várias raízes: o dotcontext grava o prevc.json na raiz onde o servidor MCP subiu
// (em geral a árvore principal), então uma worktree precisa olhar a própria raiz E a principal.
export function readAutonomy(...cwds) {
  const found = [];
  for (const cwd of new Set(cwds.filter(Boolean))) {
    found.push(...yamlValues(readSmall(join(cwd, ".context", "workflow", "status.yaml")), "autonomy").slice(0, 1));
    found.push(...yamlValues(readSmall(join(cwd, ".context", "workflow", "stories.yaml")), "(?:current_)?autonomy"));
    if (prevcAutonomous(cwd)) found.push("autonomous");
  }
  if (found.includes("autonomous")) return "autonomous";
  return found.find((v) => v !== "supervised") ?? "supervised";
}

// Para o tracker, "autonomous" é o modo MAIS restritivo (só reporta). O argumento da
// CLI só restringe: NUNCA pode afrouxar o que o arquivo já disse, em nenhuma combinação
// (achado 5, rodada 1 de correção — a versão anterior deixava um `--autonomy=supervised`
// destravar um arquivo `assisted`). Ordem de restrição: supervised < assisted < autonomous;
// o efetivo é sempre o mais restritivo dos dois lados.
const RESTRICT_ORDER = ["supervised", "assisted", "autonomous"];
const restrictRank = (v) => Math.max(RESTRICT_ORDER.indexOf(v), 0);
export function effectiveAutonomy(fromFile, flag) {
  if (flag === undefined) return fromFile;
  return restrictRank(flag) > restrictRank(fromFile) ? flag : fromFile;
}

// D7a do release-scaffold (extração ADR-015): fonte HISTÓRICA e ÚNICA — só status.yaml,
// nunca prevc.json/stories.yaml (essas são fontes do protocolo de sync, não deste guard).
// Ampliar as fontes aqui bloquearia o scaffold num projeto em modo Full/Lite do PREVC sem
// nenhuma relação com a autonomia do tracker (achado 3, rodada 1 de correção). Mantém a
// mesma tolerância a symlink e tamanho de readAutonomy (reusa readSmall).
export function readAutonomyFromStatusYaml(cwd) {
  const found = yamlValues(readSmall(join(cwd, ".context", "workflow", "status.yaml")), "autonomy").slice(0, 1);
  return found[0] ?? "supervised";
}
