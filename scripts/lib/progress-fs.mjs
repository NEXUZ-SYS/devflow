// scripts/lib/progress-fs.mjs — E/S contida do diretório do Progresso (ADR-014, ADR-015).
// .context/runtime/progress é dado NÃO-confiável quando chega por clone: um repo hostil
// pode versionar symlinks ali (PoC da fase R: truncou ~/.ssh/authorized_keys). Por isso:
//  - nenhum componente entre .context e o arquivo pode ser symlink;
//  - o caminho real do diretório tem de ficar sob o caminho real da raiz;
//  - arquivos abrem com O_NOFOLLOW (e O_NONBLOCK, para um FIFO não travar o processo);
//  - escrita atômica cria o temporário com O_EXCL e troca por rename, que substitui
//    o link em vez de escrever através dele.
// O .gitignore não é fronteira de confiança (ADR-014).
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync,
  renameSync, rmSync, writeSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { contextPaths } from "./context-paths.mjs";

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const NONBLOCK = constants.O_NONBLOCK ?? 0;
const FILE_RE = /^(?!\.\.?$)[A-Za-z0-9._-]{1,80}$/;

export class ContainmentError extends Error {}
export class SizeLimitError extends Error {}

function chain(root) {
  const dir = contextPaths(root).progress;
  return { dir, parts: [contextPaths(root).root, dirname(dir), dir] };
}

// "absent" quando algum componente não existe; lança quando existe e é suspeito.
function inspect(root) {
  const { dir, parts } = chain(root);
  for (const p of parts) {
    let st;
    try { st = lstatSync(p); }
    catch (e) { if (e.code === "ENOENT") return null; throw e; }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new ContainmentError(`estado do Progresso recusado: ${p.slice(root.length + 1)} é symlink ou não é diretório`);
    }
  }
  const base = realpathSync(root);
  if (!realpathSync(dir).startsWith(base + sep)) throw new ContainmentError("estado do Progresso fora da raiz do projeto");
  return dir;
}

function checkName(file) {
  if (!FILE_RE.test(String(file))) throw new ContainmentError("nome de arquivo inválido no diretório do Progresso");
}

function openContained(p, flags, file) {
  try { return openSync(p, flags | NOFOLLOW | NONBLOCK, 0o600); }
  catch (e) {
    if (e.code === "ELOOP" || e.code === "EMLINK") throw new ContainmentError(`${file} é symlink — recusado`);
    throw e;
  }
}

export function progressDir(root) {
  return inspect(root);
}

// Cria componente a componente e confere cada um ANTES de descer: o mkdir do último
// nível através de um symlink intermediário criaria diretório fora do repo.
export function ensureProgressDir(root) {
  for (const p of chain(root).parts) {
    try { mkdirSync(p); } catch (e) { if (e.code !== "EEXIST") throw e; }
    const st = lstatSync(p);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new ContainmentError(`estado do Progresso recusado: ${p.slice(root.length + 1)} é symlink ou não é diretório`);
    }
  }
  const dir = inspect(root);
  if (!dir) throw new ContainmentError("não foi possível criar o diretório do Progresso");
  return dir;
}

export function appendLine(root, file, line) {
  checkName(file);
  const p = join(ensureProgressDir(root), file);
  const fd = openContained(p, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT, file);
  try {
    if (!fstatSync(fd).isFile()) throw new ContainmentError(`${file} não é arquivo regular`);
    writeSync(fd, line.endsWith("\n") ? line : `${line}\n`);
  } finally { closeSync(fd); }
}

export function readText(root, file, maxBytes) {
  checkName(file);
  const dir = inspect(root);
  if (!dir) return null;
  let fd;
  try { fd = openContained(join(dir, file), constants.O_RDONLY, file); }
  catch (e) { if (e.code === "ENOENT") return null; throw e; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new ContainmentError(`${file} não é arquivo regular`);
    if (st.size > maxBytes) throw new SizeLimitError(`${file} acima de ${Math.ceil(maxBytes / 1048576)} MiB — rotacione antes de sincronizar`);
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) {
      const n = readSync(fd, buf, off, st.size - off, off);
      if (n === 0) break;
      off += n;
    }
    return buf.subarray(0, off).toString("utf-8");
  } finally { closeSync(fd); }
}

export function writeAtomic(root, file, text) {
  checkName(file);
  const dir = ensureProgressDir(root);
  const tmp = join(dir, `.${file}.${process.pid}.${Date.now()}.tmp`);
  const fd = openContained(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, file);
  try { writeSync(fd, text); } finally { closeSync(fd); }
  renameSync(tmp, join(dir, file));
}

export function removeFile(root, file) {
  checkName(file);
  const dir = inspect(root);
  if (dir) rmSync(join(dir, file), { force: true }); // unlink: remove o link, nunca o alvo
}
