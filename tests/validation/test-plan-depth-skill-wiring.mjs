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

// ─── autonomous-loop Step 2.5: retomada não infere aprovação do git ───────────
//
// Árvore limpa NÃO é registro de decisão humana: um commit de outra origem (outro
// agente, o usuário, um hook) limpa a árvore e a aprovação seria pulada em
// silêncio. A retomada volta sempre para a aprovação; `git status --porcelain`
// sobrou só no item 6, para o que ele de fato sabe dizer (se há algo a commitar).

const LOOP_SKILL = "skills/autonomous-loop/SKILL.md";

function sectionOf(markdown, heading) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === heading);
  assert.notEqual(start, -1, `seção não encontrada: ${heading}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^### /.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

test("Step 2.5 não deriva aprovação do estado do git", () => {
  const step = sectionOf(read(LOOP_SKILL), "### Step 2.5: Detalhar story em esboço");
  assert.match(
    step,
    /Nunca derive a aprovação do estado do git/,
    "Step 2.5 precisa dizer explicitamente que aprovação não se lê da árvore",
  );
  assert.doesNotMatch(
    step,
    /Saída vazia:.*(aprovação|aprovado)/i,
    "a bifurcação que inferia aprovação de árvore limpa não pode voltar",
  );
  assert.doesNotMatch(
    step,
    /sem pedir aprovação/i,
    "nenhum caminho do Step 2.5 pode pular a aprovação",
  );
});

test("Step 2.5 usa git status só para decidir se há o que commitar (item 6)", () => {
  const step = sectionOf(read(LOOP_SKILL), "### Step 2.5: Detalhar story em esboço");
  const itens = step.split(/^\d+\. /m);
  const comGitStatus = itens.filter((i) => i.includes("git status --porcelain"));
  assert.equal(
    comGitStatus.length,
    1,
    `git status --porcelain deve aparecer em exatamente um item do Step 2.5 (achado em ${comGitStatus.length})`,
  );
  assert.match(comGitStatus[0], /commite só o plano|sem commitar de novo/);
  assert.match(comGitStatus[0], /docs\(plan\): detalha o bloco pós-/);
});

// ─── autonomous-loop Step 2: itens 1 e 2 filtram profundidade ────────────────
//
// Os itens 3 e 4 vêm da lib (que já exclui esboço); os itens 1 e 2 (`in_progress`
// e `failed` com retry) escolhem lendo stories.yaml direto e podiam mandar uma
// story em esboço para o Step 3 — despachar tarefa em esboço, proibido pelo ADR.

test("Step 2 filtra profundidade executável nos itens 1 e 2", () => {
  const step = sectionOf(read(LOOP_SKILL), "### Step 2: Story Selection");

  const itens = step.split(/^\d+\. /m);
  const inProgress = itens.find((i) => i.includes("status: in_progress"));
  const failed = itens.find((i) => i.includes("status: failed"));
  assert.ok(inProgress, "item 1 (in_progress) não encontrado no Step 2");
  assert.ok(failed, "item 2 (failed) não encontrado no Step 2");
  assert.match(inProgress, /executable depth/i, "item 1 precisa exigir profundidade executável");
  assert.match(failed, /executable depth/i, "item 2 precisa exigir profundidade executável");

  // A regra precisa estar escrita, não só referida: legada = executável; com
  // depth, só completo e contrato.
  assert.match(step, /no `depth` key.*legacy.*executable/is);
  assert.match(step, /`completo`\s+or\s+`contrato`/);

  // E o destino de uma story em esboço que aparece in_progress/failed.
  assert.match(
    step,
    /esboço.*`in_progress`.*`failed`.*Step 2\.5/is,
    "o Step 2 precisa mandar a story em esboço para o Step 2.5, nunca para o Step 3",
  );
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
