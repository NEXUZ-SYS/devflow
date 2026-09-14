// scripts/lib/doctor.mjs
// Context-health check registry for /devflow:devflow-doctor.
//
// Each check is { id, title, severity, destructive, run(ctx) } where run returns
// { status: OK|WARN|FAIL, diagnosis, repair }. `repair` is a human-runnable
// command/instruction string (empty = nothing to do). All external I/O (PATH
// resolution, subprocess) is taken from `ctx` so checks are fully unit-testable
// and never touch real resources unless the CLI wrapper injects real impls.
//
// ctx = {
//   cwd,                       // project root
//   which(bin) -> boolean,     // is `bin` resolvable on PATH
//   exec(bin, args) -> { status, stdout, stderr },
//   today,                     // YYYY-MM-DD (for future date-aware checks)
// }

import { readFileSync, existsSync, readdirSync, lstatSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { loadPermissions, detectLegacySchema } from "./permissions-evaluator.mjs";
import { resolveReadPaths, contextPaths } from "./context-paths.mjs";
import { readVerifyFromPath, readBlockField, readTracker } from "./devflow-config.mjs";
import { readMcp } from "./mcp-config.mjs";
import { loadMap } from "./tracker-map.mjs";
import { progressDir, ContainmentError } from "./progress-fs.mjs";
import { readPluginEnv, isInstalled, highestInstalled, highestInstalledEntry } from "./plugin-env.mjs";
import { parseVersion } from "./version-guard.mjs";

// ── Checks ──────────────────────────────────────────────────────────

const mcpConfigValid = {
  id: "mcp-config-valid",
  title: "MCP config (.mcp.json) válido e com comandos resolvíveis",
  severity: "critical",
  destructive: false,
  run(ctx) {
    const mcp = readMcp(ctx.cwd);
    if (!mcp.present) {
      return { status: "OK", diagnosis: "Sem .mcp.json no projeto (nada a validar).", repair: "" };
    }
    if (mcp.parseError) {
      return {
        status: "FAIL",
        diagnosis: `.mcp.json não é JSON válido: ${mcp.parseError}`,
        repair: "Corrija a sintaxe JSON do .mcp.json.",
      };
    }
    const servers = mcp.json.mcpServers || {};
    // Nested mcpServers key (a real misconfiguration that silently hides servers).
    if (Object.prototype.hasOwnProperty.call(servers, "mcpServers")) {
      return {
        status: "FAIL",
        diagnosis: "Há um bloco 'mcpServers' aninhado dentro de mcpServers — os servidores internos não são registrados.",
        repair: "Mova os servidores aninhados para o nível raiz de mcpServers.",
      };
    }
    // Each stdio server's command must resolve on PATH (the python→mempalace-mcp bug).
    const unresolved = [];
    for (const [name, def] of Object.entries(servers)) {
      if (!def || typeof def !== "object") continue;
      if (def.type === "http" || def.type === "sse" || def.url) continue; // remote: no command
      const cmd = def.command;
      if (cmd && !ctx.which(cmd)) unresolved.push({ name, cmd });
    }
    if (unresolved.length) {
      const list = unresolved.map(u => `${u.name} → "${u.cmd}"`).join(", ");
      const hint = unresolved.some(u => u.cmd === "python")
        ? ' (ex.: troque "python -m mempalace.mcp_server" pelo console script "mempalace-mcp")'
        : "";
      return {
        status: "FAIL",
        diagnosis: `Comando(s) de MCP não resolvem no PATH: ${list}.`,
        repair: `Aponte o command para um executável existente no PATH${hint}.`,
      };
    }
    return { status: "OK", diagnosis: "Todos os servidores MCP estão bem configurados.", repair: "" };
  },
};

const mcpConnectivity = {
  id: "mcp-connectivity",
  title: "Servidores MCP conectados",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const mcp = readMcp(ctx.cwd);
    if (!mcp.present || mcp.parseError) {
      return { status: "OK", diagnosis: "Sem config MCP válida para checar conectividade.", repair: "" };
    }
    if (!ctx.which("claude")) {
      return { status: "OK", diagnosis: "CLI 'claude' indisponível — checagem de conectividade pulada.", repair: "" };
    }
    const res = ctx.exec("claude", ["mcp", "list"]);
    if (res.status !== 0) {
      return { status: "WARN", diagnosis: "Não foi possível listar os MCP (claude mcp list falhou).", repair: "Rode 'claude mcp list' e verifique." };
    }
    // Best-effort: look for failed/disconnected markers in the listing.
    const failed = res.stdout
      .split("\n")
      .filter(l => /fail|disconnect|✘|error/i.test(l))
      .map(l => l.trim())
      .filter(Boolean);
    if (failed.length) {
      return {
        status: "WARN",
        diagnosis: `MCP possivelmente desconectado(s):\n  ${failed.join("\n  ")}`,
        repair: "Reconecte no menu /mcp ou verifique o command/url do servidor.",
      };
    }
    return { status: "OK", diagnosis: "Servidores MCP conectados.", repair: "" };
  },
};

const mempalaceHealth = {
  id: "mempalace-health",
  title: "Saúde do MemPalace (wings órfãs, drift de índice)",
  severity: "warn",
  destructive: false,
  run(ctx) {
    if (!ctx.which("mempalace")) {
      return { status: "OK", diagnosis: "MemPalace não instalado — nada a checar.", repair: "" };
    }
    const res = ctx.exec("mempalace", ["status"]);
    const out = `${res.stdout || ""}\n${res.stderr || ""}`;
    // HNSW drift / corruption is the most serious — surfaces in status output.
    if (/quarantin|corrupt|integrity check failed|drift/i.test(out)) {
      return {
        status: "FAIL",
        diagnosis: "Índice do MemPalace com drift/corrupção (segmento em quarentena).",
        repair: "mempalace repair",
      };
    }
    // Orphan wings from tmpdir mining (repo.* pattern).
    const orphans = [...out.matchAll(/WING:\s*(repo\.[A-Za-z0-9]+)/g)].map(m => m[1]);
    if (orphans.length) {
      return {
        status: "WARN",
        diagnosis: `Wings órfãs (lixo de mineração tmp): ${orphans.join(", ")}.`,
        repair: "Remova os drawers dessas wings (via tools MCP mempalace_delete_drawer) — destrutivo, confirmar.",
      };
    }
    return { status: "OK", diagnosis: "MemPalace saudável.", repair: "" };
  },
};

const devflowConfig = {
  id: "devflow-config",
  title: "Configuração DevFlow (.context/.devflow.yaml)",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const path = join(ctx.cwd, ".context", ".devflow.yaml");
    if (!existsSync(path)) {
      return { status: "WARN", diagnosis: ".context/.devflow.yaml ausente.", repair: "Rode /devflow config." };
    }
    try {
      const raw = readFileSync(path, "utf-8");
      if (!/\bstrategy:|\bgit:/.test(raw)) {
        return { status: "WARN", diagnosis: ".devflow.yaml sem seção git/strategy.", repair: "Rode /devflow config." };
      }
    } catch {
      return { status: "WARN", diagnosis: ".devflow.yaml ilegível.", repair: "Rode /devflow config." };
    }
    return { status: "OK", diagnosis: "Configuração DevFlow presente.", repair: "" };
  },
};

// Onde está (ou deveria estar) um git hook do DevFlow. Política D12: só .git/hooks da
// árvore principal; com core.hooksPath o operador cola o trecho no gerenciador.
// Sem ctx.exec (rotinas com stub) → comportamento antigo: <cwd>/.git.
function gitFacts(ctx) {
  const facts = { common: join(ctx.cwd, ".git"), hooksPath: null, gitVersion: null };
  if (typeof ctx.exec !== "function") return facts;
  try {
    const c = ctx.exec("git", ["-C", ctx.cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (c && c.status === 0 && String(c.stdout || "").trim()) facts.common = String(c.stdout).trim();
    // --type=path expande ~ (sem ele, "~/hooks" viria cru e geraria WARN falso).
    const h = ctx.exec("git", ["-C", ctx.cwd, "config", "--type=path", "--get", "core.hooksPath"]);
    if (h && h.status === 0 && String(h.stdout || "").trim()) facts.hooksPath = String(h.stdout).trim();
    const v = ctx.exec("git", ["--version"]);
    const m = v && v.status === 0 ? /(\d+)\.(\d+)/.exec(String(v.stdout || "")) : null;
    if (m) facts.gitVersion = [Number(m[1]), Number(m[2])];
  } catch { /* fica o default */ }
  return facts;
}

// installed: hook direto em .git/hooks (sem core.hooksPath), ou trecho encadeado com a cópia estável.
function hookState(ctx, facts, hook, marker) {
  const read = (p) => { try { return readFileSync(p, "utf-8"); } catch { return ""; } };
  const chainRef = `devflow-hooks/${hook}`;
  const direct = read(join(facts.common, "hooks", hook));
  if (!facts.hooksPath && direct.includes(marker) && !direct.includes(chainRef)) return "installed";
  const places = [join(ctx.cwd, ".husky", hook),
    ...["lefthook.yml", "lefthook.yaml", "lefthook.toml", "lefthook.json", ".lefthook.yml", ".lefthook.yaml", ".lefthook.toml",
      ".lefthook.json", "lefthook-local.yml", ".config/lefthook.yml", ".config/lefthook.yaml"].map((f) => join(ctx.cwd, f))];
  if (facts.hooksPath) places.push(isAbsolute(facts.hooksPath) ? join(facts.hooksPath, hook) : join(ctx.cwd, facts.hooksPath, hook));
  else places.push(join(facts.common, "hooks", hook));
  if (!places.some((p) => read(p).includes(chainRef))) return "absent";
  return read(join(facts.common, "devflow-hooks", hook)).includes(marker) ? "installed" : "chained-without-copy";
}

const gitHooks = {
  id: "git-hooks",
  title: "Git hooks DevFlow instalados conforme configuração",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const yaml = join(ctx.cwd, ".context", ".devflow.yaml");
    if (!existsSync(yaml)) return { status: "OK", diagnosis: "Sem .devflow.yaml (nada a exigir).", repair: "" };
    let raw = "";
    try { raw = readFileSync(yaml, "utf-8"); } catch { /* ignore */ }
    const autoMineOn = /autoMine:\s*post-merge/.test(raw);
    if (autoMineOn && hookState(ctx, gitFacts(ctx), "post-merge", "devflow:mempalace-automine") !== "installed") {
      return {
        status: "WARN",
        diagnosis: "mempalace.autoMine: post-merge está setado, mas o hook post-merge não está instalado (auto-mine inativo).",
        repair: "/devflow:devflow-memory install-hook",
      };
    }
    return { status: "OK", diagnosis: "Hooks coerentes com a configuração.", repair: "" };
  },
};

// Lê a seção grounding via parser único (ADR-011). O parse ad-hoc que vivia aqui
// capturava o comentário inline junto do valor — comparava
// "docs-mcp-server  # server canônico de documentação" contra as chaves do
// .mcp.json e acusava ausência de um server presente.
function readGrounding(cwd) {
  const path = join(cwd, ".context", ".devflow.yaml");
  const def = { mode: "off", server: "docs-mcp-server" };
  if (!existsSync(path)) return def;
  let raw = "";
  try { raw = readFileSync(path, "utf-8"); } catch { return def; }
  const strip = (v) => (v == null ? null : v.replace(/['"]/g, ""));
  return {
    mode: strip(readBlockField(raw, "grounding", "mode")) || "off",
    server: strip(readBlockField(raw, "grounding", "docsMcpServer")) || "docs-mcp-server",
  };
}

const groundingMcp = {
  id: "grounding-mcp",
  title: "Doc-grounding: MCP de docs canônico configurado",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const { mode, server } = readGrounding(ctx.cwd);
    if (!mode || mode === "off") {
      return { status: "OK", diagnosis: "Doc-grounding desativado (mode: off ou ausente).", repair: "" };
    }
    const mcp = readMcp(ctx.cwd);
    const servers = (mcp.present && !mcp.parseError && mcp.json && mcp.json.mcpServers) ? mcp.json.mcpServers : {};
    if (!Object.prototype.hasOwnProperty.call(servers, server)) {
      return {
        status: "WARN",
        diagnosis: `grounding ativo (mode: ${mode}) mas o docsMcpServer '${server}' não está no .mcp.json — o modo fica fail-closed para TODO fato de stack (sem fonte e sem fallback de memória).`,
        repair: `Configure o docs-mcp-server (/devflow config §2.4) ou ajuste grounding.docsMcpServer para um server presente em .mcp.json.`,
      };
    }
    return { status: "OK", diagnosis: `Doc-grounding ativo (mode: ${mode}); docsMcpServer '${server}' presente no .mcp.json.`, repair: "" };
  },
};

// tracker: lido pelo parser único (ADR-011). Bloco inválido é FAIL: o sync falharia fechado.
function readTrackerCfg(cwd) {
  const path = join(cwd, ".context", ".devflow.yaml");
  if (!existsSync(path)) return { cfg: null };
  try { return { cfg: readTracker(readFileSync(path, "utf-8")) }; }
  catch (e) { return { cfg: null, error: e.message }; }
}

const PROGRESS_MARKER = "devflow:progress-hook";
const LEDGER_WARN_BYTES = 12 * 1024 * 1024;

const trackerMcp = {
  id: "tracker-mcp",
  title: "Tracker externo: servidor MCP, impressão digital e mapa",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const { cfg, error } = readTrackerCfg(ctx.cwd);
    if (error) return { status: "FAIL", diagnosis: `tracker: inválido no .devflow.yaml — ${error}`, repair: "Corrija o bloco tracker: (/devflow config §4.8)." };
    if (!cfg || !cfg.enabled) return { status: "OK", diagnosis: "Tracker desligado (tracker.enabled ausente ou false).", repair: "" };
    const mcp = readMcp(ctx.cwd);
    const servers = (mcp.present && !mcp.parseError && mcp.json && mcp.json.mcpServers) ? mcp.json.mcpServers : {};
    if (!Object.prototype.hasOwnProperty.call(servers, cfg.mcpServer)) {
      // Ruling do controller (Task 13): tracker.mcpServer não bater com o .mcp.json não
      // significa necessariamente "servidor ausente" — conectores do claude.ai
      // (mcp__claude_ai_<nome>__) e de servidores de plugin (mcp__plugin_<plugin>_<servidor>__)
      // nunca aparecem no .mcp.json e são invisíveis ao doctor. O gate de escrita só
      // protege ferramentas com o prefixo exato mcp__<tracker.mcpServer>__: se o servidor
      // real for um desses conectores, tracker.mcpServer precisa ser exatamente o trecho
      // entre "mcp__" e o "__" final, senão o gate fica inerte (nenhuma escrita no tracker
      // passa pela aprovação). Interpola só cfg.mcpServer (config local validada) — nunca
      // algo vindo do .mcp.json ou do adaptador.
      return {
        status: "WARN",
        diagnosis: `tracker ligado mas o mcpServer '${cfg.mcpServer}' não está no .mcp.json — o gate de escrita só protege ferramentas com o prefixo exato mcp__${cfg.mcpServer}__. Se o servidor real for um conector do claude.ai (mcp__claude_ai_<nome>__) ou de plugin (mcp__plugin_<plugin>_<servidor>__), invisível ao doctor, tracker.mcpServer precisa ser exatamente o trecho entre "mcp__" e o "__" final — caso contrário o gate fica inerte e a escrita no tracker não passa pela aprovação.`,
        repair: `Ajuste tracker.mcpServer para esse trecho exato (entre "mcp__" e o "__" final do nome real da ferramenta) ou adicione o servidor ao .mcp.json (/devflow config §4.8).`,
      };
    }
    if (!cfg.expect.database) {
      return { status: "WARN", diagnosis: "tracker ligado sem tracker.expect.database — todo sync falha fechado até a impressão digital ser gravada.", repair: "Rode /devflow config §4.8 para confirmar o banco da sessão." };
    }
    const mapPath = join(contextPaths(ctx.cwd).tracker, `${cfg.adapter}.map.yaml`);
    try { loadMap(readFileSync(mapPath, "utf-8")); }
    catch {
      return { status: "WARN", diagnosis: `mapa do tracker ausente ou inválido (.context/tracker/${cfg.adapter}.map.yaml) — o gate de escrita nega todas as ferramentas do servidor até ele existir.`, repair: "/devflow config §4.8 (copia o mapa default do adaptador)." };
    }
    return { status: "OK", diagnosis: `Tracker ligado; mcpServer '${cfg.mcpServer}' presente, impressão digital e mapa válidos.`, repair: "" };
  },
};

const trackerHook = {
  id: "tracker-hook",
  title: "Tracker externo: git hooks e diretório do Progresso",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const { cfg, error } = readTrackerCfg(ctx.cwd);
    // Correção — rodada 1 (I2): bloco tracker: inválido NÃO é "tracker desligado" — cfg
    // vem null pelos dois motivos, mas só aqui o diagnóstico correto é outro (não avaliado)
    // e o repair de desinstalar hooks seria nocivo (ledger perde continuidade).
    if (error) {
      return {
        status: "WARN",
        diagnosis: "bloco tracker: inválido no .devflow.yaml — o estado dos hooks do Progresso não foi avaliado; veja o check tracker-mcp.",
        repair: "",
      };
    }
    const facts = gitFacts(ctx);
    const states = ["post-commit", "post-rewrite"].map((h) => [h, hookState(ctx, facts, h, PROGRESS_MARKER)]);
    const on = Boolean(cfg && cfg.enabled);
    if (!on) {
      if (states.some(([, s]) => s !== "absent")) {
        return { status: "WARN", diagnosis: "tracker desligado mas há hooks do Progresso instalados — o ledger segue sendo alimentado.", repair: `bash "$CLAUDE_PLUGIN_ROOT/scripts/uninstall-git-hook.sh" <repo> <post-commit|post-rewrite> ${PROGRESS_MARKER}` };
      }
      return { status: "OK", diagnosis: "Tracker desligado e sem hooks do Progresso.", repair: "" };
    }
    const v = facts.gitVersion;
    if (v && (v[0] < 2 || (v[0] === 2 && v[1] < 31))) {
      return { status: "WARN", diagnosis: `git ${v.join(".")} — o Progresso exige git ≥ 2.31 (rev-parse --path-format); shim e hooks ficam inertes.`, repair: "Atualize o git." };
    }
    if (!/[\\/]\.git$/.test(facts.common)) {
      return { status: "WARN", diagnosis: "layout de repositório não suportado (bare + worktree, submódulo ou --separate-git-dir) — o Progresso fica inerte e o gate nega o servidor do tracker.", repair: "Ligue o tracker num clone comum (árvore principal com .git)." };
    }
    const missing = states.filter(([, s]) => s !== "installed").map(([h, s]) => (s === "chained-without-copy" ? `${h} (trecho colado sem a cópia estável)` : h));
    if (missing.length) {
      return {
        status: "WARN",
        diagnosis: `tracker ligado, mas faltam hooks do Progresso: ${missing.join(", ")} — commits não entram no ledger.`,
        repair: facts.hooksPath
          ? "core.hooksPath definido: rode o instalador (/devflow config §4.8) e cole o trecho que ele imprime no gerenciador de hooks."
          : "/devflow config §4.8 (instala post-commit e post-rewrite).",
      };
    }
    const mainRoot = dirname(facts.common);
    const repairPrepare = "/devflow config §4.8 (passo de preparação) recria o diretório.";
    const refused = {
      status: "WARN",
      diagnosis: "estado do Progresso recusado (symlink ou não-diretório, típico de clone) — o shim descarta os commits; o estado precisa ser recriado localmente.",
      repair: repairPrepare,
    };
    // Correção — rodada 1 (I1): a leitura do diretório do Progresso passa pela contenção do
    // ADR-014 (progress-fs.mjs) — nunca existsSync/lstatSync direto no diretório, que segue
    // symlink. progressDir(root) devolve null quando o diretório não existe (WARN de ausência,
    // igual antes) e lança ContainmentError quando algum componente é symlink ou não é
    // diretório (WARN de estado recusado, mesmo repair do diretório ausente).
    let dir;
    try {
      dir = progressDir(mainRoot);
    } catch (e) {
      if (e instanceof ContainmentError) return refused;
      throw e;
    }
    if (!dir) {
      return { status: "WARN", diagnosis: "tracker ligado, mas o diretório do Progresso não existe na árvore principal — o shim descarta os commits (ex.: depois de git clean -xdf).", repair: repairPrepare };
    }
    // ledger.jsonl/timing.jsonl DENTRO do diretório já validado: se algum for symlink, mesma
    // regra do openContained (ELOOP) — trata como estado recusado, nunca segue o link para medir.
    let ledgerStat = null;
    try { ledgerStat = lstatSync(join(dir, "ledger.jsonl")); } catch { ledgerStat = null; }
    if (ledgerStat && ledgerStat.isSymbolicLink()) return refused;
    const size = ledgerStat ? ledgerStat.size : 0;
    if (size >= LEDGER_WARN_BYTES) {
      return { status: "WARN", diagnosis: `ledger do Progresso com ${Math.round(size / 1048576)} MiB — a 16 MiB o sync para; a rotação ainda é manual.`, repair: "Sincronize o que está pendente e arquive o ledger (ver ADR-015)." };
    }
    let timingStat = null;
    try { timingStat = lstatSync(join(dir, "timing.jsonl")); } catch { timingStat = null; }
    if (timingStat && timingStat.isSymbolicLink()) return refused;
    const tsize = timingStat ? timingStat.size : 0;
    if (tsize >= 8 * 1024 * 1024) {
      return { status: "WARN", diagnosis: "timing.jsonl passou de 8 MiB — o cronômetro deixou de ser lido; o próximo approve trunca o arquivo.", repair: "Rode /devflow:devflow-progress sync (o approve poda e trunca)." };
    }
    return { status: "OK", diagnosis: "Hooks do Progresso instalados e diretório presente.", repair: "" };
  },
};

// GAP-PERM-ROOT: PROACTIVE detection of a malformed/legacy permissions.yaml.
// The evaluator/hook already surface an actionable reason REACTIVELY (when an
// Edit/Write is denied); this check catches it at diagnosis time, BEFORE the
// repo-wide fail-closed lockout bites. Reuses the same detector the evaluator
// uses, so the two never disagree.
const permissionsHealth = {
  id: "permissions-health",
  title: "permissions.yaml válido (schema devflow-permissions/v0)",
  severity: "critical",
  destructive: false,
  run(ctx) {
    const path = join(ctx.cwd, ".context", "permissions.yaml");
    if (!existsSync(path)) {
      return {
        status: "OK",
        diagnosis: "Sem .context/permissions.yaml — opera em mode:prompt (sem lockout).",
        repair: "",
      };
    }
    const cfg = loadPermissions(ctx.cwd);
    // loadPermissions only sets __denyReason when it fail-closes (parse OR schema
    // error). A valid config never has it.
    if (cfg.__denyReason) {
      const markers = detectLegacySchema(cfg);
      const isLegacy = markers.length > 0;
      return {
        status: "FAIL",
        diagnosis: isLegacy
          ? `permissions.yaml em formato legado/não-conforme — fail-closed mode:deny em TODO o repositório (lockout de Edit/Write). Sinais: ${markers.join("; ")}.`
          : "permissions.yaml inválido (YAML não parseável) — fail-closed mode:deny em TODO o repositório (lockout de Edit/Write).",
        repair: "Migre para o schema devflow-permissions/v0: rode /devflow config (ou /devflow init).",
      };
    }
    return {
      status: "OK",
      diagnosis: "permissions.yaml válido (schema devflow-permissions/v0).",
      repair: "",
    };
  },
};

// Conta ADRs com `status: Aprovado` num diretório (ignora README.md).
function countApprovedAdrs(dir) {
  if (!existsSync(dir)) return 0;
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return 0;
  }
  let n = 0;
  for (const entry of entries) {
    if (entry === "README.md" || !entry.endsWith(".md")) continue;
    let content;
    try {
      content = readFileSync(join(dir, entry), "utf-8");
    } catch {
      continue;
    }
    if (/^status:\s*['"]?Aprovado['"]?\s*$/m.test(content)) n++;
  }
  return n;
}

// DOCTOR-1: ADRs aprovadas devem viver no canônico DDC v2 (engineering/adrs)
// para serem injetadas limpo pelo session-start. Se só existirem em path legado,
// o session-start ainda injeta (com aviso N6) — o doctor orienta a migração.
// Esta é a rede que teria pego o achado-mãe de path-drift.
const adrInjection = {
  id: "adr-injection",
  title: "ADRs aprovadas no path canônico DDC v2 (engineering/adrs)",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const canonical = contextPaths(ctx.cwd).adrs; // .context/engineering/adrs
    let inCanonical = 0;
    let inLegacyOnly = 0;
    const legacyDirs = [];
    for (const dir of resolveReadPaths(ctx.cwd, "adrs")) {
      const approved = countApprovedAdrs(dir);
      if (approved === 0) continue;
      if (dir === canonical) inCanonical += approved;
      else { inLegacyOnly += approved; legacyDirs.push(dir); }
    }
    if (inCanonical === 0 && inLegacyOnly === 0) {
      return { status: "OK", diagnosis: "Nenhuma ADR aprovada encontrada — nada a injetar.", repair: "" };
    }
    if (inCanonical === 0 && inLegacyOnly > 0) {
      const rel = legacyDirs.map(d => d.replace(`${ctx.cwd}/`, "")).join(", ");
      return {
        status: "WARN",
        diagnosis: `${inLegacyOnly} ADR(s) aprovada(s) vivem só em path legado (${rel}); o session-start injeta com aviso N6.`,
        repair: "Migre as ADRs para .context/engineering/adrs/ (canônico DDC v2) — ex.: /devflow update migration.",
      };
    }
    return {
      status: "OK",
      diagnosis: `${inCanonical} ADR(s) aprovada(s) no canônico engineering/adrs.`,
      repair: "",
    };
  },
};

const harnessSensors = {
  id: "harness-sensors",
  title: "Sensores do harness (.context/config/sensors.json)",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const cfg = join(ctx.cwd, ".context", ".devflow.yaml");
    const { signals } = readVerifyFromPath(cfg);
    const names = Object.keys(signals || {});
    if (names.length === 0) {
      return { status: "OK", diagnosis: "Projeto sem contrato verify: — nada a espelhar.", repair: "" };
    }

    const catalogPath = join(ctx.cwd, ".context", "config", "sensors.json");
    const repair = "Rode: node scripts/lib/sensors-from-verify.mjs write";

    if (!existsSync(catalogPath)) {
      return {
        status: "WARN",
        diagnosis:
          "Catálogo de sensores ausente: o gate de fase do harness exige 'tests'/'lint', " +
          "que não existem, e o avanço só passa com force. Os built-ins do dotcontext assumem npm/TS.",
        repair,
      };
    }

    let ids = [];
    try {
      const raw = JSON.parse(readFileSync(catalogPath, "utf-8"));
      ids = (raw.sensors || []).map((s) => s && s.id).filter(Boolean);
    } catch {
      return { status: "WARN", diagnosis: "sensors.json ilegível ou malformado.", repair };
    }

    const missing = names.filter((n) => !ids.includes(n));
    if (missing.length > 0) {
      return {
        status: "WARN",
        diagnosis: `Catálogo desatualizado: sinal(is) do verify: sem sensor — ${missing.join(", ")}.`,
        repair,
      };
    }

    return { status: "OK", diagnosis: `Catálogo cobre os ${names.length} sinais do verify:.`, repair: "" };
  },
};

// Os checks de plugin leem ~/.claude/plugins/*, estrutura do gerenciador de
// plugins do Claude Code. Fora dele (omp, OpenCode, CI, container) a pergunta
// não tem resposta certa nem errada: SKIP, nunca OK nem FAIL. Dizer OK ali
// seria confiança falsa — o pior resultado possível para um checkup.
const SKIP_NO_HARNESS = {
  status: "SKIP",
  diagnosis: "Ambiente sem ~/.claude/plugins — o estado de plugins não é verificável aqui.",
  repair: "",
};

const pluginDeclaredInstalled = {
  id: "plugin-declared-installed",
  title: "Plugins declarados pelo projeto estão instalados nesta máquina",
  severity: "critical",
  destructive: false,
  run(ctx) {
    const env = readPluginEnv({ cwd: ctx.cwd, home: ctx.home });
    if (env.harness !== "claude-code") return SKIP_NO_HARNESS;
    const keys = Object.keys(env.declared);
    if (!keys.length) {
      return { status: "OK", diagnosis: "O projeto não declara plugins em .claude/settings.json.", repair: "" };
    }
    const missing = keys.filter(k => !isInstalled(env, k));
    if (missing.length) {
      return {
        status: "FAIL",
        diagnosis: `Plugin(s) declarado(s) pelo projeto e ausente(s) nesta máquina: ${missing.join(", ")}.`,
        repair: `Instale com: ${missing.map(k => `/plugin install ${k}`).join(" && ")}`,
      };
    }
    return { status: "OK", diagnosis: `Os ${keys.length} plugins declarados estão instalados.`, repair: "" };
  },
};

const pluginScope = {
  id: "plugin-scope",
  title: "Plugins do projeto não estão habilitados em escopo user",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const env = readPluginEnv({ cwd: ctx.cwd, home: ctx.home });
    if (env.harness !== "claude-code") return SKIP_NO_HARNESS;
    // Só HABILITAÇÃO global. Instalação em escopo user é normal e esperada — o
    // PR #97 removeu a habilitação global, não a instalação.
    const leaked = Object.keys(env.declared).filter(k => env.enabledAtUser[k]);
    if (leaked.length) {
      return {
        status: "WARN",
        diagnosis: `Habilitado(s) em escopo user, carregando em todo projeto da máquina: ${leaked.join(", ")}.`,
        repair: "Remova a(s) entrada(s) de enabledPlugins em ~/.claude/settings.json — o projeto já as declara.",
      };
    }
    return { status: "OK", diagnosis: "Nenhum plugin do projeto vazando para o escopo user.", repair: "" };
  },
};

const CATALOG_STALE_DAYS = 7;

const pluginMarketplaceKnown = {
  id: "plugin-marketplace-known",
  title: "Marketplaces dos plugins declarados estão registrados",
  severity: "critical",
  destructive: false,
  run(ctx) {
    const env = readPluginEnv({ cwd: ctx.cwd, home: ctx.home });
    if (env.harness !== "claude-code") return SKIP_NO_HARNESS;
    const needed = [...new Set(Object.values(env.declared).map(d => d.marketplace))];
    if (!needed.length) return { status: "OK", diagnosis: "O projeto não declara plugins.", repair: "" };
    const missing = needed.filter(m => !env.marketplaces[m]);
    if (missing.length) {
      return {
        status: "FAIL",
        diagnosis: `Marketplace(s) referenciado(s) pelo projeto e não registrado(s) nesta máquina: ${missing.join(", ")}.`,
        repair: "Registre com /plugin marketplace add <repo>, ou confirme extraKnownMarketplaces em .claude/settings.json.",
      };
    }
    return { status: "OK", diagnosis: `Os ${needed.length} marketplaces necessários estão registrados.`, repair: "" };
  },
};

// Dias inteiros entre duas datas ISO; null quando alguma é inválida.
function daysBetween(isoA, isoB) {
  const a = Date.parse(isoA), b = Date.parse(isoB);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.floor((b - a) / 86400000);
}

const pluginUpToDate = {
  id: "plugin-up-to-date",
  title: "Plugins declarados estão atualizados",
  severity: "warn",
  destructive: false,
  run(ctx) {
    const env = readPluginEnv({ cwd: ctx.cwd, home: ctx.home });
    if (env.harness !== "claude-code") return SKIP_NO_HARNESS;
    const keys = Object.keys(env.declared);
    if (!keys.length) return { status: "OK", diagnosis: "O projeto não declara plugins.", repair: "" };

    // Compara a MAIOR versão instalada contra a publicada: qual entrada o
    // Claude Code resolve não é observável daqui, e a pergunta prática
    // ("preciso rodar /devflow update?") se responde pela mais alta.
    const behind = [];     // semver: sabemos que está atrás
    const diverged = [];   // sha: sabemos que difere, NÃO qual é mais novo
    const uncomparable = [];
    for (const key of keys) {
      const { name, marketplace } = env.declared[key];
      const pub = env.marketplaces[marketplace]?.published?.[name];
      if (!pub) continue;

      if (pub.kind === "sha") {
        // O plugin vive num repo de terceiro; o marketplace só ancora um
        // commit. Sha diferente prova divergência; dizer "desatualizado"
        // exigiria rede.
        const shas = (env.installs[key] || []).map(e => e.gitCommitSha).filter(Boolean);
        if (shas.length && !shas.includes(pub.value)) {
          // O sha citado é o da MAIOR versão instalada; o array traz também
          // instalações antigas, e citar a primeira apontaria a errada.
          const mine = highestInstalledEntry(env, key)?.gitCommitSha || shas[0];
          diverged.push(`${key} (instalado ${mine.slice(0, 8)}, marketplace ${pub.value.slice(0, 8)})`);
        }
        continue;
      }

      const highest = highestInstalled(env, key);
      if (!highest) {
        if (isInstalled(env, key)) uncomparable.push(key);
        continue;
      }
      const pi = parseVersion(highest), pp = parseVersion(pub.value);
      if (!pi || !pp) { uncomparable.push(key); continue; }
      for (let i = 0; i < 3; i++) {
        if (pi[i] !== pp[i]) { if (pi[i] < pp[i]) behind.push(`${key}: ${highest} → ${pub.value}`); break; }
      }
    }

    if (behind.length || diverged.length) {
      const parts = [];
      if (behind.length) parts.push(`atrás da versão publicada — ${behind.join("; ")}`);
      if (diverged.length) parts.push(`divergente do commit do marketplace, sem determinar qual é mais novo — ${diverged.join("; ")}`);
      return { status: "WARN", diagnosis: `Plugin(s) ${parts.join(" · ")}.`, repair: "Rode /devflow update." };
    }

    // Afirmar "atualizado" com base num catálogo velho é afirmação sem lastro.
    const stale = [...new Set(Object.values(env.declared).map(d => d.marketplace))]
      .filter(m => {
        const d = daysBetween(env.marketplaces[m]?.lastUpdated, `${ctx.today}T00:00:00.000Z`);
        return d != null && d > CATALOG_STALE_DAYS;
      });
    if (stale.length) {
      return {
        status: "WARN",
        diagnosis: `Nenhuma versão atrasada, mas o catálogo local de ${stale.join(", ")} tem mais de ${CATALOG_STALE_DAYS} dias — a comparação pode estar desatualizada.`,
        repair: "Rode /devflow update para atualizar o catálogo.",
      };
    }

    const note = uncomparable.length ? ` (não comparáveis, versão não-semver: ${uncomparable.join(", ")})` : "";
    return { status: "OK", diagnosis: `Todos os plugins declarados estão na versão publicada${note}.`, repair: "" };
  },
};

const mempalaceEnv = {
  id: "mempalace-env",
  title: "MemPalace exigido pelo projeto está utilizável nesta máquina",
  severity: "critical",
  destructive: false,
  run(ctx) {
    const cfgPath = join(ctx.cwd, ".context", ".devflow.yaml");
    if (!existsSync(cfgPath)) {
      return { status: "OK", diagnosis: "Sem .devflow.yaml — o projeto não exige MemPalace.", repair: "" };
    }
    let raw = "";
    try { raw = readFileSync(cfgPath, "utf-8"); } catch { /* ignore */ }
    const enabled = String(readBlockField(raw, "mempalace", "enabled") || "").replace(/['"]/g, "").trim();
    if (enabled !== "true") {
      return { status: "OK", diagnosis: "O projeto não exige MemPalace (mempalace.enabled ≠ true).", repair: "" };
    }
    // Barato de propósito: which + um JSON + um existsSync (~1ms). Contar
    // drawers exigiria `mempalace status`, medido em ~600ms — doze vezes o
    // orçamento inteiro do checkup diário. Isso fica no mempalace-health.
    if (!ctx.which("mempalace")) {
      return {
        status: "FAIL",
        diagnosis: "O projeto declara mempalace.enabled: true, mas o binário mempalace não está no PATH — esta máquina não tem memória de longo prazo.",
        repair: "Instale o MemPalace e rode 'mempalace init'.",
      };
    }
    const confPath = join(ctx.home, ".mempalace", "config.json");
    if (!existsSync(confPath)) {
      return {
        status: "WARN",
        diagnosis: "MemPalace instalado, mas sem ~/.mempalace/config.json — o caminho do palace é indeterminado.",
        repair: "Rode 'mempalace init'.",
      };
    }
    let palacePath = "";
    try { palacePath = JSON.parse(readFileSync(confPath, "utf-8")).palace_path || ""; } catch { /* ignore */ }
    if (!palacePath || !existsSync(palacePath)) {
      return {
        status: "FAIL",
        diagnosis: `O palace apontado pelo config não existe: ${palacePath || "(vazio)"}.`,
        repair: "Rode 'mempalace init'.",
      };
    }
    // Informa QUAL palace está em uso: a escolha é invisível hoje e determina
    // se a memória é compartilhada entre projetos.
    return { status: "OK", diagnosis: `MemPalace utilizável; palace em ${palacePath}.`, repair: "" };
  },
};

export const CHECKS = [mcpConfigValid, mcpConnectivity, mempalaceHealth, devflowConfig, gitHooks, groundingMcp, trackerMcp, trackerHook, permissionsHealth, adrInjection, harnessSensors, pluginDeclaredInstalled, pluginScope, pluginMarketplaceKnown, pluginUpToDate, mempalaceEnv];

export function getCheck(id) {
  return CHECKS.find(c => c.id === id);
}

const SEV_RANK = { FAIL: 0, WARN: 1, OK: 2, SKIP: 3 };

export async function runChecks(ctx, ids) {
  const selected = ids && ids.length ? CHECKS.filter(c => ids.includes(c.id)) : CHECKS;
  const results = [];
  for (const check of selected) {
    let r;
    try {
      r = await check.run(ctx);
    } catch (e) {
      r = { status: "WARN", diagnosis: `Check '${check.id}' falhou ao rodar: ${e.message}`, repair: "" };
    }
    results.push({ id: check.id, title: check.title, severity: check.severity, destructive: check.destructive, ...r });
  }
  results.sort((a, b) => SEV_RANK[a.status] - SEV_RANK[b.status]);
  return results;
}
