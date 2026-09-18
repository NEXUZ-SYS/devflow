#!/usr/bin/env node
// scripts/plan-depth-check.mjs — CLI fino sobre lib/plan-depth-check.mjs.
// Usado pelas skills de PREVC para checar a profundidade adaptativa de um plano,
// extrair o corpo de uma tarefa e calcular os blocos de execução (gate/esboço).
//
// Usage:
//   plan-depth-check.mjs check <plano.md> [--depth=adaptive|full] [--require-map] \
//     [--autonomy=supervised|assisted|autonomous] [--end-of-execution]
//     → stdout: JSON.stringify(checkPlan(...))
//     → exit 0 sem achados, exit 1 com achados
//
//   plan-depth-check.mjs extract <plano.md> <taskId>
//     → stdout: corpo da tarefa (com "\n" final); exit 0
//     → exit 1 com "tarefa não encontrada: <taskId>" em stderr quando ausente
//
//   plan-depth-check.mjs blocks <plano.md>
//     → stdout: JSON.stringify(planBlocks(...)); exit 0
//
// Leitura do plano é sempre "segura": o caminho precisa resolver (realpathSync)
// para dentro do cwd atual (também resolvido via realpathSync, checado com
// path.relative — nunca por prefixo de string); abertura é O_RDONLY|O_NONBLOCK;
// só arquivo regular (fstatSync().isFile()); no máximo 1 MiB.
//
// exit 2 (mensagem em stderr): subcomando ausente/desconhecido, caminho ausente,
// flag desconhecida/repetida/malformada, --depth ou --autonomy inválido, taskId
// ausente ou fora de "Task <id>", ou arquivo recusado pela leitura segura.

import { realpathSync, openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPlan, extractTask, planBlocks } from './lib/plan-depth-check.mjs';

const MAX_PLAN_BYTES = 1024 * 1024; // 1 MiB
const TASK_ID_RE = /^Task [A-Za-z0-9.]+$/;
const CHECK_BOOL_FLAGS = new Set(['require-map', 'end-of-execution']);
const CHECK_VALUE_FLAGS = new Set(['depth', 'autonomy']);

// CliError — erro de uso/leitura já com mensagem pronta para stderr. Nunca chama
// process.exit diretamente: quem lança fica livre para fechar recursos (fd) em
// finally antes do processo sair (fail() é sempre o último passo, no nível mais
// externo da chamada).
class CliError extends Error {}

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

// readPlanSafely — leitura segura do plano markdown (regras da Task 4): caminho
// precisa resolver, via realpathSync, para dentro do cwd (também resolvido);
// contenção é checada com path.relative (nunca por prefixo de string — evita o
// falso-positivo de diretórios irmãos tipo repo/ vs repo-x/); abertura é
// O_RDONLY|O_NONBLOCK (FIFO sem escritor não trava); só arquivo regular; no
// máximo 1 MiB. O descritor sempre fecha (try/finally), mesmo em erro.
function readPlanSafely(rawPath) {
  let resolved;
  try {
    resolved = realpathSync(rawPath);
  } catch (err) {
    throw new CliError(`caminho do plano inválido: ${err.message}`);
  }

  let cwdReal;
  try {
    cwdReal = realpathSync(process.cwd());
  } catch (err) {
    throw new CliError(`diretório de trabalho inválido: ${err.message}`);
  }

  const rel = relative(cwdReal, resolved);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new CliError(`caminho do plano fora do diretório de trabalho: ${rawPath}`);
  }

  let fd;
  try {
    fd = openSync(resolved, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (err) {
    throw new CliError(`não foi possível abrir o plano: ${err.message}`);
  }

  try {
    if (!fstatSync(fd).isFile()) {
      throw new CliError(`caminho do plano não é um arquivo regular: ${rawPath}`);
    }

    const buf = Buffer.alloc(MAX_PLAN_BYTES + 1);
    let total = 0;
    while (total < buf.length) {
      const n = readSync(fd, buf, total, buf.length - total, null);
      if (n === 0) break;
      total += n;
    }
    if (total > MAX_PLAN_BYTES) {
      throw new CliError(`plano acima do limite de 1 MiB: ${rawPath}`);
    }
    return buf.toString('utf8', 0, total);
  } finally {
    closeSync(fd);
  }
}

function readPlanOrExit(rawPath) {
  try {
    return readPlanSafely(rawPath);
  } catch (err) {
    if (err instanceof CliError) fail(err.message);
    throw err;
  }
}

// parseCheckArgs — <plano.md> posicional + flags booleanas (--require-map,
// --end-of-execution) e com valor (--depth, --autonomy). Só sintaxe é validada
// aqui; o vocabulário de depth/autonomy fica a cargo de checkPlan (TypeError →
// exit 2), para não duplicar a lista de valores válidos da lib na CLI.
function parseCheckArgs(argv) {
  if (argv.length === 0 || argv[0].startsWith('--')) {
    fail('caminho do plano ausente');
  }
  const planPath = argv[0];
  const opts = { depth: undefined, requireMap: false, autonomy: undefined, endOfExecution: false };
  const seen = new Set();

  for (const arg of argv.slice(1)) {
    if (!arg.startsWith('--')) fail(`argumento inesperado: ${arg}`);
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (seen.has(name)) fail(`flag repetida: --${name}`);
    seen.add(name);

    if (CHECK_BOOL_FLAGS.has(name)) {
      if (eq !== -1) fail(`flag não aceita valor: --${name}`);
      if (name === 'require-map') opts.requireMap = true;
      else opts.endOfExecution = true;
    } else if (CHECK_VALUE_FLAGS.has(name)) {
      if (eq === -1) fail(`flag requer valor: --${name}`);
      const value = arg.slice(eq + 1);
      if (name === 'depth') opts.depth = value;
      else opts.autonomy = value;
    } else {
      fail(`flag desconhecida: --${name}`);
    }
  }

  return { planPath, ...opts };
}

function runCheck(argv) {
  const { planPath, depth, requireMap, autonomy, endOfExecution } = parseCheckArgs(argv);
  const markdown = readPlanOrExit(planPath);

  let result;
  try {
    result = checkPlan(markdown, { depth, requireMap, autonomy, endOfExecution });
  } catch (err) {
    if (err instanceof TypeError) fail(err.message);
    throw err;
  }

  console.log(JSON.stringify(result));
  process.exitCode = result.findings.length > 0 ? 1 : 0;
}

function runExtract(argv) {
  if (argv.length === 0) fail('caminho do plano ausente');
  const planPath = argv[0];
  if (argv.length === 1) fail('taskId ausente');
  const taskId = argv[1];
  if (argv.length > 2) fail(`argumento inesperado: ${argv[2]}`);
  if (!TASK_ID_RE.test(taskId)) fail(`taskId malformado (esperado "Task <id>"): ${taskId}`);

  const markdown = readPlanOrExit(planPath);
  const body = extractTask(markdown, taskId);
  if (body === null) {
    console.error(`tarefa não encontrada: ${taskId}`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`${body}\n`);
}

function runBlocks(argv) {
  if (argv.length === 0) fail('caminho do plano ausente');
  const planPath = argv[0];
  if (argv.length > 1) fail(`argumento inesperado: ${argv[1]}`);

  const markdown = readPlanOrExit(planPath);
  console.log(JSON.stringify(planBlocks(markdown)));
}

function main() {
  const argv = process.argv.slice(2);
  const sub = argv[0];
  if (sub === 'check') {
    runCheck(argv.slice(1));
  } else if (sub === 'extract') {
    runExtract(argv.slice(1));
  } else if (sub === 'blocks') {
    runBlocks(argv.slice(1));
  } else {
    fail(sub ? `subcomando desconhecido: ${sub}` : 'subcomando ausente');
  }
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main();
}
