#!/usr/bin/env node
// tests/validation/test-plan-depth-skill-wiring.mjs
// Teste de ligação: garante que a skill prevc-planning REALMENTE chama os CLIs
// da profundidade adaptativa (não apenas menciona os nomes em prosa) e que cada
// script aceita o subcomando declarado, com uma "sonda" que falha o teste se o
// script sair com 0 para um subcomando inexistente (o que esconderia um
// subcomando digitado errado).
//
// CALLS, PROBES e findCalls ficam no topo porque as Tasks 8, 9 e 10 acrescentam
// chaves a CALLS/PROBES (autonomous-loop, prevc-review, parallel-dispatch) sem
// duplicar o mecanismo de sonda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (rel) => readFileSync(resolve(ROOT, rel), "utf-8");

const FIXTURE = "tests/fixtures/plan-depth/valid-adaptive.md";

// CALLS — por skill (arquivo relativo à raiz do repo), os pares [script, subcomando]
// que o markdown precisa chamar de fato via `node "${CLAUDE_PLUGIN_ROOT}/<script>" <sub>`
// (ou uma das outras duas grafias que findCalls reconhece).
const CALLS = {
  "skills/prevc-planning/SKILL.md": [
    ["scripts/lib/devflow-config.mjs", "read-planning-depth"],
    ["scripts/lib/path-resolver.mjs", "adr-globs"],
    ["scripts/plan-depth-decision.mjs", "batch"],
    ["scripts/plan-depth-check.mjs", "check"],
  ],
  "skills/prevc-review/SKILL.md": [
    ["scripts/lib/devflow-config.mjs", "read-planning-depth"],
    ["scripts/plan-depth-check.mjs", "check"],
  ],
  "skills/prevc-execution/SKILL.md": [
    ["scripts/plan-depth-check.mjs", "check"],
    ["scripts/plan-depth-check.mjs", "blocks"],
    ["scripts/plan-depth-decision.mjs", "decide"],
    ["scripts/lib/devflow-config.mjs", "read-planning-depth"],
  ],
  "skills/autonomous-loop/SKILL.md": [
    ["scripts/lib/orchestrator-dispatch.mjs", "count-with-depth"],
    ["scripts/lib/orchestrator-dispatch.mjs", "to-detail"],
    ["scripts/lib/orchestrator-dispatch.mjs", "ready-gates"],
    ["scripts/lib/orchestrator-dispatch.mjs", "ready"],
    ["scripts/plan-depth-check.mjs", "extract"],
  ],
};

// PROBES — uma chamada canônica por par "<script> <sub>": os argumentos entram
// DEPOIS do subcomando, e a chamada roda com cwd na raiz do repo. `input` está
// sempre definido (mesmo que vazio) porque spawnSync com stdin herdado do
// terminal prende o teste quando o script lê stdin (batch).
const PROBES = {
  "scripts/lib/devflow-config.mjs read-planning-depth": {
    args: ["tests/fixtures/plan-depth/__wiring-probe-missing__.yaml"],
    input: "",
  },
  "scripts/lib/path-resolver.mjs adr-globs": { args: [], input: "" },
  "scripts/plan-depth-decision.mjs batch": { args: [], input: "[]" },
  "scripts/plan-depth-check.mjs check": { args: [FIXTURE], input: "" },
  "scripts/plan-depth-check.mjs blocks": { args: [FIXTURE], input: "" },
  "scripts/plan-depth-decision.mjs decide": {
    args: [
      "--touches-critical-guardrail=false", "--subtle-runtime-semantics=false",
      "--defines-shared-contract=false", "--blocked-by-gate=false", "--floor=completo",
    ],
    input: "",
  },
  "scripts/lib/orchestrator-dispatch.mjs count-with-depth": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs to-detail": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs ready-gates": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs ready": { args: [], input: '{"stories":[]}' },
  "scripts/plan-depth-check.mjs extract": { args: [FIXTURE, "Task 1"], input: "" },
};

// findCalls — extrai pares [script, subcomando] do texto de uma skill, casando
// as três grafias em uso hoje nas skills do DevFlow:
//   node "${CLAUDE_PLUGIN_ROOT}/<script>" <sub>
//   node ${CLAUDE_PLUGIN_ROOT}/<script> <sub>
//   node "$CLAUDE_PLUGIN_ROOT/<script>" <sub>
// em qualquer posição da linha (inclusive depois de um pipe ou dentro de $()).
const CALL_RE = /\bnode\s+"?\$\{?CLAUDE_PLUGIN_ROOT\}?\/([\w./-]+)"?\s+([\w-]+)/g;

function findCalls(markdown) {
  const pairs = [];
  for (const m of markdown.matchAll(CALL_RE)) {
    pairs.push([m[1], m[2]]);
  }
  return pairs;
}

function uniquePairs(callsMap) {
  const seen = new Map();
  for (const pairs of Object.values(callsMap)) {
    for (const [script, sub] of pairs) {
      seen.set(`${script} ${sub}`, [script, sub]);
    }
  }
  return [...seen.values()];
}

function uniqueScripts(callsMap) {
  const seen = new Set();
  for (const pairs of Object.values(callsMap)) {
    for (const [script] of pairs) seen.add(script);
  }
  return [...seen];
}

test("findCalls casa as três grafias", () => {
  const input =
    'node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" x\n' +
    "node ${CLAUDE_PLUGIN_ROOT}/scripts/b.mjs y\n" +
    'printf x | node "$CLAUDE_PLUGIN_ROOT/scripts/lib/c.mjs" z';
  assert.deepEqual(findCalls(input), [
    ["scripts/a.mjs", "x"],
    ["scripts/b.mjs", "y"],
    ["scripts/lib/c.mjs", "z"],
  ]);
});

test("cada skill chama o que CALLS declara", () => {
  for (const [skillPath, pairs] of Object.entries(CALLS)) {
    const found = findCalls(read(skillPath)).map(([s, c]) => `${s} ${c}`);
    for (const [script, sub] of pairs) {
      assert.ok(
        found.includes(`${script} ${sub}`),
        `${skillPath} não chama "${script} ${sub}" (achados: ${found.join(", ") || "nenhum"})`
      );
    }
  }
});

test("PROBES cobre CALLS", () => {
  for (const [script, sub] of uniquePairs(CALLS)) {
    const key = `${script} ${sub}`;
    assert.ok(Object.prototype.hasOwnProperty.call(PROBES, key), `PROBES sem entrada para "${key}"`);
  }
});

test("sonda válida", () => {
  for (const script of uniqueScripts(CALLS)) {
    const r = spawnSync("node", [script, "__sonda_invalida__"], {
      cwd: ROOT,
      input: "",
      encoding: "utf8",
    });
    assert.equal(
      r.status,
      2,
      `${script} deveria sair com 2 para subcomando falso (saiu com ${r.status}); ` +
        `um script que sai com 0 em silêncio invalida a sonda`
    );
  }
});

test("cada chamada existe e aceita o subcomando", () => {
  for (const [script, sub] of uniquePairs(CALLS)) {
    const probe = PROBES[`${script} ${sub}`];
    assert.ok(probe, `sem PROBES para "${script} ${sub}"`);
    const r = spawnSync("node", [script, sub, ...probe.args], {
      cwd: ROOT,
      input: probe.input,
      encoding: "utf8",
    });
    assert.ok(
      r.status === 0 || r.status === 1,
      `${script} ${sub} saiu com ${r.status} (esperado 0 ou 1); stderr: ${r.stderr}`
    );
  }
});
