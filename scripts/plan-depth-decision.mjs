#!/usr/bin/env node
// scripts/plan-depth-decision.mjs — CLI fino sobre lib/plan-depth.mjs.
// Usado para decidir a profundidade adaptativa (completo/contrato/esboço) de uma
// tarefa do plano PREVC, a partir de sinais booleanos julgados pelo LLM.
//
// Usage:
//   plan-depth-decision.mjs decide --touches-critical-guardrail=BOOL --subtle-runtime-semantics=BOOL \
//     --defines-shared-contract=BOOL --blocked-by-gate=BOOL \
//     [--declared-criticality=alta|baixa] [--floor=contrato|completo]
//     → stdout: JSON.stringify(decideLevel(...))
//
//   plan-depth-decision.mjs batch
//     → stdin: JSON array de { "task": string, "signals": {...} }, cap 256 KiB
//     → stdout: JSON array de { task, level, targetLevel, strict, reasons }
//
// exit 0 em sucesso; exit 2 (mensagem em stderr) em qualquer entrada malformada.

import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decideLevel } from './lib/plan-depth.mjs';

const MAX_STDIN_BYTES = 262144; // 256 KiB

const DECIDE_BOOL_FLAGS = [
  'touches-critical-guardrail',
  'subtle-runtime-semantics',
  'defines-shared-contract',
  'blocked-by-gate',
];
const DECIDE_KNOWN_FLAGS = new Set([...DECIDE_BOOL_FLAGS, 'declared-criticality', 'floor']);

const SIGNAL_BOOL_KEYS = ['touchesCriticalGuardrail', 'subtleRuntimeSemantics', 'definesSharedContract', 'blockedByGate'];
const SIGNAL_KNOWN_KEYS = new Set([...SIGNAL_BOOL_KEYS, 'declaredCriticality', 'floor']);

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

// Só a forma --name=value é aceita; qualquer outra coisa que comece com "--"
// (sem "=", ou nome fora do vocabulário conhecido) é flag desconhecida.
function parseFlags(argv, known) {
  const flags = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) fail(`argumento inesperado: ${arg}`);
    const eq = arg.indexOf('=');
    if (eq === -1) fail(`flag desconhecida: ${arg}`);
    const name = arg.slice(2, eq);
    const value = arg.slice(eq + 1);
    if (!known.has(name)) fail(`flag desconhecida: --${name}`);
    if (Object.prototype.hasOwnProperty.call(flags, name)) fail(`flag repetida: --${name}`);
    flags[name] = value;
  }
  return flags;
}

function requireBoolFlag(flags, name) {
  if (!Object.prototype.hasOwnProperty.call(flags, name)) fail(`flag obrigatória ausente: --${name}`);
  const value = flags[name];
  if (value !== 'true' && value !== 'false') fail(`valor inválido para --${name}: ${value} (use true|false)`);
  return value === 'true';
}

function runDecide(argv) {
  const flags = parseFlags(argv, DECIDE_KNOWN_FLAGS);
  const signals = {
    touchesCriticalGuardrail: requireBoolFlag(flags, 'touches-critical-guardrail'),
    subtleRuntimeSemantics: requireBoolFlag(flags, 'subtle-runtime-semantics'),
    definesSharedContract: requireBoolFlag(flags, 'defines-shared-contract'),
    blockedByGate: requireBoolFlag(flags, 'blocked-by-gate'),
  };
  if (Object.prototype.hasOwnProperty.call(flags, 'declared-criticality')) {
    signals.declaredCriticality = flags['declared-criticality'];
  }
  if (Object.prototype.hasOwnProperty.call(flags, 'floor')) {
    signals.floor = flags.floor;
  }

  let result;
  try {
    result = decideLevel(signals);
  } catch (err) {
    if (err instanceof TypeError) fail(err.message);
    throw err;
  }
  console.log(JSON.stringify(result));
}

// Lê stdin inteiro (bytes), aplicando o cap de 256 KiB antes de decodificar/parsear.
function readStdin() {
  let buf;
  try {
    buf = readFileSync(0);
  } catch (err) {
    fail(`erro lendo stdin: ${err.message}`);
  }
  if (buf.length > MAX_STDIN_BYTES) fail(`stdin acima do limite de 256 KiB (${buf.length} bytes)`);
  return buf.toString('utf8');
}

function runBatch() {
  const raw = readStdin();

  let items;
  try {
    items = JSON.parse(raw);
  } catch {
    fail('stdin não é JSON válido');
  }
  if (!Array.isArray(items)) fail('stdin deve ser um array JSON');

  const results = [];
  for (const item of items) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) fail('item inválido: precisa ser objeto');
    if (typeof item.task !== 'string') fail('item sem "task" string');

    const signals = item.signals;
    if (signals == null || typeof signals !== 'object' || Array.isArray(signals)) {
      fail(`item "${item.task}": "signals" ausente ou inválido`);
    }
    for (const key of SIGNAL_BOOL_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(signals, key)) fail(`item "${item.task}": signals sem "${key}"`);
    }
    for (const key of Object.keys(signals)) {
      if (!SIGNAL_KNOWN_KEYS.has(key)) fail(`item "${item.task}": signals com chave desconhecida "${key}"`);
    }

    let decision;
    try {
      decision = decideLevel(signals);
    } catch (err) {
      if (err instanceof TypeError) fail(`item "${item.task}": ${err.message}`);
      throw err;
    }
    results.push({ task: item.task, ...decision });
  }
  console.log(JSON.stringify(results));
}

function main() {
  const argv = process.argv.slice(2);
  const sub = argv[0];
  if (sub === 'decide') {
    runDecide(argv.slice(1));
  } else if (sub === 'batch') {
    runBatch();
  } else {
    console.error('Usage: plan-depth-decision.mjs <decide|batch> [flags]');
    fail(sub ? `subcomando desconhecido: ${sub}` : 'subcomando ausente');
  }
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main();
}
