#!/usr/bin/env node
// scripts/tracker-fake.mjs — adaptador falso do contrato de 4 operações (ADR-015).
// O "tracker" é um JSON local. Serve à CI e a demonstrações sem sistema externo.
// Uso: tracker-fake.mjs <describe|resolve|create_anchor|push> --remote=<arquivo.json>
//        [--branch=<b>] [--title=<t>] [--type=<t>] [--items=<arquivo|->]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

function main(argv) {
  const [op] = argv;
  const remote = arg(argv, "remote");
  if (!remote) throw new Error("--remote obrigatório");
  const state = existsSync(remote) ? JSON.parse(readFileSync(remote, "utf-8")) : structuredClone(DEFAULT);
  let out;
  if (op === "describe") out = describeOp(state);
  else if (op === "resolve") out = resolveOp(state, arg(argv, "branch"));
  else if (op === "create_anchor") out = createAnchorOp(state, { branch: arg(argv, "branch"), title: arg(argv, "title"), type: arg(argv, "type") });
  else if (op === "push") {
    const src = arg(argv, "items");
    const req = JSON.parse(src === "-" ? readFileSync(0, "utf-8") : readFileSync(src, "utf-8"));
    out = pushOp(state, { progressHome: req.progressHome, items: req.items ?? [] });
  } else throw new Error("op desconhecida (use describe|resolve|create_anchor|push)");
  writeFileSync(remote, `${JSON.stringify(state, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (e) { process.stderr.write(`tracker-fake: ${e.message}\n`); process.exit(1); }
}
