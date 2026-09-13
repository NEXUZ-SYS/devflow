#!/usr/bin/env node
// scripts/tracker-fake.mjs — adaptador falso do contrato de 4 operações (ADR-015).
// O "tracker" é um JSON local. Serve à CI, a demonstrações e (Task 15) à skill de
// exemplo — não é só um utilitário de teste, então trata o alvo de --remote e de
// --items como dado NÃO-confiável: recusa symlink no próprio arquivo e no
// diretório-pai (lstat, sem seguir — correção, rodada 1, achado m5), escreve por
// arquivo temporário no MESMO diretório + renameSync (nunca writeFileSync direto
// no alvo, para um symlink plantado depois da checagem virar substituição, não
// escrita através dele), recusa estado com forma inesperada antes de aceitar
// qualquer campo dele, e nunca ecoa o CONTEÚDO de um arquivo malformado na
// mensagem de erro (achado m4-d, rodada 2: esse stderr pode chegar ao contexto
// de um agente, via a skill da Task 15).
// Resíduo declarado (achado m4-c, rodada 2): a checagem de symlink cobre só o
// próprio arquivo e o diretório-pai IMEDIATO, com lstat — TOCTOU (o pai vira
// symlink DEPOIS do lstat, antes do rename) e os ancestrais ACIMA do pai (que
// não são conferidos e SÃO seguidos) ficam fora, ao contrário de
// scripts/lib/progress-fs.mjs, que anda a cadeia inteira e prende o caminho
// real à raiz do projeto. Isso é aceitável porque --remote/--items sempre
// chegam aqui já dentro de .context/runtime/progress/, e a CLI (progress-cli.mjs)
// recusa runtime versionado antes de qualquer sync-plan — quem orquestra este
// adaptador por fora da CLI deve parar se o sync-plan recusar, em vez de chamar
// tracker-fake.mjs direto contra um clone não verificado.
// Uso: tracker-fake.mjs <describe|resolve|create_anchor|push> --remote=<arquivo.json>
//        [--branch=<b>] [--title=<t>] [--type=<t>] [--items=<arquivo|->]
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT = { database: "fake-db", user: "fake-user", progressHome: "timesheet", nextId: 1, tasks: [], records: [] };
const anchorOf = (t) => ({ work_item: `fake:task:${t.id}`, path: [], sprint: null });

export function describeOp(state) {
  return {
    op: "describe", session: { database: state.database, user: state.user },
    capabilities: { progressHome: state.progressHome ?? "timesheet", canCreateSprint: false }, missingRequired: [],
    resolved: { title: "title", branch: "branch" }, models: { work_item: "task", timesheet: "record" },
  };
}

export function resolveOp(state, branch) {
  const t = state.tasks.find((x) => x.branch === branch);
  return { op: "resolve", branch, anchor: t ? anchorOf(t) : null };
}

// Procura pela branch antes de criar: um create_anchor repetido não duplica a tarefa.
export function createAnchorOp(state, { branch, title, type }) {
  let t = state.tasks.find((x) => x.branch === branch);
  if (!t) { t = { id: state.nextId++, branch, title, type: type ?? null }; state.tasks.push(t); }
  return { op: "create_anchor", branch, anchor: anchorOf(t) };
}

// Idempotência do lado do tracker: procura pela chave antes de criar.
export function pushOp(state, { progressHome, items }) {
  const results = items.map((it) => {
    let r = state.records.find((x) => x.ref === it.idempotencyKey);
    if (!r) {
      const timesheet = progressHome === "timesheet" && it.hours > 0;
      r = timesheet
        ? { id: state.nextId++, kind: "timesheet", ref: it.idempotencyKey, task: it.work_item, name: it.name, hours: it.hours, date: it.date }
        : { id: state.nextId++, kind: "message", ref: it.idempotencyKey, task: it.work_item,
          body: [it.name, it.body, it.hours ? `${it.hours} h` : null, it.idempotencyKey].filter(Boolean).join(" — ") };
      state.records.push(r);
    }
    return { key: it.key, remote_ref: `fake:record:${r.id}` };
  });
  return { op: "push", results };
}

function arg(argv, name) {
  const hit = argv.find((x) => x.startsWith(`--${name}=`));
  return hit === undefined ? undefined : hit.slice(name.length + 3);
}

// lstat NUNCA segue o link final — ausente (ENOENT) não é recusado, é o caso normal
// da 1ª escrita. Qualquer OUTRO erro do lstat (permissão, ELOOP num ciclo de
// symlinks, etc.) é dúvida, não ausência — relançado, nunca engolido (achado
// m4-b, rodada 2). existsSync/readFileSync SEGUEM symlink, por isso não servem
// para esta checagem.
function refuseSymlink(p, label) {
  let st;
  try { st = lstatSync(p); }
  catch (e) { if (e.code === "ENOENT") return; throw e; }
  if (st.isSymbolicLink()) throw new Error(`recusado: ${label} é symlink`);
}

// Forma mínima que todo op abaixo pressupõe. Estado que não bate é tratado como
// malformado — nunca lido campo a campo na esperança de que dê certo.
function validState(s) {
  return Boolean(s) && typeof s === "object" && !Array.isArray(s)
    && Array.isArray(s.tasks) && Array.isArray(s.records)
    && Number.isInteger(s.nextId) && s.nextId >= 1
    && typeof s.database === "string" && typeof s.user === "string" && typeof s.progressHome === "string";
}

function readState(remote) {
  if (!existsSync(remote)) return structuredClone(DEFAULT);
  let parsed;
  try { parsed = JSON.parse(readFileSync(remote, "utf-8")); }
  catch { throw new Error("estado malformado: JSON inválido"); } // nunca ecoa o conteúdo do arquivo
  if (!validState(parsed)) throw new Error("estado malformado: forma inesperada (database/user/progressHome/nextId/tasks/records)");
  return parsed;
}

// Achado m4-d (rodada 2): --items é tão não-confiável quanto --remote (a Task 15 lê o
// stderr disto de volta) — mesma recusa de symlink, e o erro de parse/forma nunca
// ecoa o conteúdo lido.
function readItemsRequest(src) {
  if (src !== "-") {
    refuseSymlink(src, "--items");
    refuseSymlink(dirname(src), "diretório-pai de --items");
  }
  const raw = src === "-" ? readFileSync(0, "utf-8") : readFileSync(src, "utf-8");
  let req;
  try { req = JSON.parse(raw); }
  catch { throw new Error("--items não é JSON válido"); } // nunca ecoa o conteúdo do arquivo
  if (!req || typeof req !== "object" || Array.isArray(req) || (req.items !== undefined && !Array.isArray(req.items))) {
    throw new Error("--items: forma inesperada (esperado objeto com 'items' como array)");
  }
  return req;
}

// Nunca escreve ATRAVÉS do alvo: cria um temporário no MESMO diretório e troca por
// rename — um symlink plantado no CAMINHO FINAL depois da leitura (TOCTOU) é
// substituído, nunca seguido, porque rename troca a entrada de diretório, não o
// conteúdo (isso vale só para o componente final do caminho — o diretório-pai
// trocado por symlink depois do lstat, ou um ancestral acima dele, não tem essa
// garantia; ver o resíduo declarado no cabeçalho). Achado m4-a (rodada 2): se o
// rename falhar (ex.: diretório-pai virou não-diretório entre o lstat e aqui), o
// temporário é removido antes de relançar — nunca fica para trás.
function writeStateAtomic(remote, state) {
  const dir = dirname(remote);
  const tmp = join(dir, `.${basename(remote)}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { flag: "wx" });
  try {
    renameSync(tmp, remote);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* melhor esforço: não mascarar o erro original do rename */ }
    throw e;
  }
}

function main(argv) {
  const [op] = argv;
  const remote = arg(argv, "remote");
  if (!remote) throw new Error("--remote obrigatório");
  refuseSymlink(remote, "--remote");
  refuseSymlink(dirname(remote), "diretório-pai de --remote");
  const state = readState(remote);
  let out;
  if (op === "describe") out = describeOp(state);
  else if (op === "resolve") out = resolveOp(state, arg(argv, "branch"));
  else if (op === "create_anchor") out = createAnchorOp(state, { branch: arg(argv, "branch"), title: arg(argv, "title"), type: arg(argv, "type") });
  else if (op === "push") {
    const src = arg(argv, "items");
    if (!src) throw new Error("--items obrigatório");
    const req = readItemsRequest(src);
    out = pushOp(state, { progressHome: req.progressHome, items: req.items ?? [] });
  } else throw new Error("op desconhecida (use describe|resolve|create_anchor|push)");
  writeStateAtomic(remote, state);
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (e) { process.stderr.write(`tracker-fake: ${e.message}\n`); process.exit(1); }
}
