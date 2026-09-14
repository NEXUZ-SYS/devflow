// scripts/lib/mcp-config.mjs — leitura do .mcp.json compartilhada (doctor e progress-cli).
// Nunca devolve URL, header ou env para impressão: quem mostra ao usuário usa mcpServerNames.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function readMcp(cwd) {
  const path = join(cwd, ".mcp.json");
  if (!existsSync(path)) return { present: false };
  let raw;
  try {
    raw = readFileSync(path, "utf-8");
  } catch {
    return { present: false };
  }
  try {
    return { present: true, json: JSON.parse(raw), raw };
  } catch (e) {
    return { present: true, parseError: e.message, raw };
  }
}

export function mcpServerNames(cwd) {
  const m = readMcp(cwd);
  if (!m.present) return [];
  if (m.parseError) throw new Error(".mcp.json não parseia");
  const servers = m.json && typeof m.json.mcpServers === "object" && m.json.mcpServers ? m.json.mcpServers : {};
  return Object.keys(servers).map((name) => ({ name, valid: /^[A-Za-z0-9_-]+$/.test(name) }));
}
