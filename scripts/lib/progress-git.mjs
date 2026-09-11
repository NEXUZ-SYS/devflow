// scripts/lib/progress-git.mjs — fatos do git para o Progresso (ADR-015).
// Só execFileSync("git", argv): nunca shell, nunca comando montado em string.
// Consultas EM LOTE: o sync custa um número fixo de processos, não um por commit.
import { execFileSync } from "node:child_process";
import { dirname, isAbsolute, relative, sep } from "node:path";
import { contextPaths } from "./context-paths.mjs";
import { BRANCH_RE, HASH_RE } from "./progress-ledger.mjs";

const SHORT_RE = /^[0-9a-f]{7,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const MAX_BUFFER = 256 * 1024 * 1024;

let GIT_TIMEOUT_MS = 30_000;
// Comandos chamados por hooks encurtam o limite. execFileSync é síncrono: o limite tem de
// estar em cada chamada ao git (um setTimeout no processo não interromperia nada).
export function setGitTimeout(ms) { GIT_TIMEOUT_MS = ms; }

function git(root, args, { input } = {}) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf-8", maxBuffer: MAX_BUFFER, input, timeout: GIT_TIMEOUT_MS,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
  });
}
const uniqHex = (hashes) => [...new Set(hashes)].filter((h) => HASH_RE.test(String(h)));

// O ledger mora na árvore principal: um commit numa worktree cai no mesmo ledger,
// e `git worktree remove` não leva o histórico junto. Layout sem */.git (bare +
// worktree, submódulo, --separate-git-dir) e git < 2.31 (que ecoa a flag desconhecida)
// não são suportados → null: a CLI recusa, o gate nega o servidor, o doctor avisa.
// Shim e progress-lib.sh chegam à mesma resposta (no-op / falha).
export function progressRoot(cwd) {
  try {
    const common = git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
    if (common.includes("\n") || !isAbsolute(common) || !common.endsWith("/.git")) return null;
    return dirname(common);
  } catch { return null; }
}

// Raiz da worktree corrente (config, mapa e estado do PREVC moram aqui). Aceita subdiretório.
export function worktreeRoot(cwd) {
  try { return git(cwd, ["rev-parse", "--show-toplevel"]).trim() || null; } catch { return null; }
}

// :(icase) — num clone com core.ignorecase (macOS, Windows), `.CONTEXT/runtime/progress`
// é o mesmo diretório; o pathspec exato não o listaria.
export function trackedRuntime(root) {
  const rel = relative(root, contextPaths(root).progress).split(sep).join("/");
  // Falha do git (ENOBUFS num clone com milhares de caminhos, timeout) é dúvida → recusa.
  try { return git(root, ["ls-files", "--", `:(icase)${rel}`]).trim() !== ""; } catch { return true; }
}

export function currentBranch(root) {
  try {
    const b = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    return b !== "HEAD" && BRANCH_RE.test(b) ? b : null;
  } catch { return null; }
}

export function headHash(root) {
  try { const h = git(root, ["rev-parse", "HEAD"]).trim(); return HASH_RE.test(h) ? h : null; } catch { return null; }
}

export function resolveCommit(root, rev) {
  if (!SHORT_RE.test(String(rev))) return null;
  try { const h = git(root, ["rev-parse", "-q", "--verify", `${rev}^{commit}`]).trim(); return HASH_RE.test(h) ? h : null; }
  catch { return null; }
}

export function existingCommits(root, hashes) {
  const list = uniqHex(hashes);
  const ok = new Set();
  if (!list.length) return ok;
  const out = git(root, ["cat-file", "--batch-check"], { input: `${list.join("\n")}\n` });
  for (const line of out.split("\n")) {
    const [h, type] = line.split(" ");
    if (type === "commit") ok.add(h);
  }
  return ok;
}

// Só hashes existentes (filtre com existingCommits antes): o git log falha em objeto ausente.
export function commitsInfo(root, hashes) {
  const list = uniqHex(hashes);
  const map = new Map();
  if (!list.length) return map;
  const out = git(root, ["log", "--no-walk=unsorted", "--stdin", "--format=%H%x00%P%x00%s%x00%an%x00%ae%x00%cI%x1e"],
    { input: `${list.join("\n")}\n` });
  for (const rec of out.split("\x1e")) {
    const [hash, parents, subject, author, email, committedAt] = rec.replace(/^\n/, "").split("\0");
    if (HASH_RE.test(hash ?? "")) map.set(hash, { hash, parents: parents ? parents.split(" ") : [], subject, author, email, committedAt });
  }
  return map;
}

export function patchIds(root, hashes) {
  const list = uniqHex(hashes);
  const map = new Map();
  if (!list.length) return map;
  try {
    const diff = execFileSync("git", ["-C", root, "log", "--no-walk=unsorted", "--stdin", "-p", "--no-color", "--no-ext-diff"],
      { input: `${list.join("\n")}\n`, maxBuffer: MAX_BUFFER, timeout: GIT_TIMEOUT_MS, stdio: ["pipe", "pipe", "ignore"] });
    const out = execFileSync("git", ["-C", root, "patch-id", "--stable"],
      { input: diff, encoding: "utf-8", maxBuffer: MAX_BUFFER, timeout: GIT_TIMEOUT_MS, stdio: ["pipe", "pipe", "ignore"] });
    for (const line of out.split("\n")) {
      const [pid, h] = line.split(" ");
      if (pid && HASH_RE.test(h ?? "")) map.set(h, pid);
    }
  } catch { /* sem patch-id a tela só perde o agrupamento de possíveis duplicatas */ }
  return map;
}

// Commits alcançáveis por alguma ref (branches, tags, HEAD) desde `sinceIso`. Um commit
// desfeito por `reset` existe no banco de objetos, mas não está aqui.
export function reachableSet(root, sinceIso) {
  const args = ["rev-list", "--all"];
  if (sinceIso !== undefined) {
    if (!ISO_RE.test(String(sinceIso))) throw new Error("sinceIso inválido (ISO 8601 em UTC)");
    args.push(`--since=${sinceIso}`);
  }
  return new Set(git(root, args).split("\n").filter(Boolean));
}

export function isAncestor(root, a, b) {
  if (!HASH_RE.test(String(a)) || !HASH_RE.test(String(b))) return false;
  try { git(root, ["merge-base", "--is-ancestor", a, b]); return true; } catch { return false; }
}
