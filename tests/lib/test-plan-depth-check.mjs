// tests/lib/test-plan-depth-check.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parsePlan, extractTask, checkPlan, planBlocks, FINDING_CODES } from '../../scripts/lib/plan-depth-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(__dirname, '../fixtures/plan-depth');

function readFixture(name) {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

// --- tarefas, ordem, CRLF, ids ---

test('acha as tarefas na ordem', () => {
  const { tasks } = parsePlan(readFixture('valid-adaptive.md'));
  assert.deepEqual(tasks.map((t) => t.id), ['Task 1', 'Task 2', 'Task 3', 'Task 4']);
  assert.deepEqual(tasks.map((t) => t.index), [0, 1, 2, 3]);
});

test('CRLF lê igual a LF', () => {
  const lf = readFixture('valid-adaptive.md');
  const crlf = lf.replace(/\n/g, '\r\n');
  assert.deepEqual(parsePlan(crlf), parsePlan(lf));
});

test('ids alfanuméricos', () => {
  const md = [
    '### Task 7b: x',
    '',
    '### Task A0: y',
    '',
    '### Task 1.4: z',
    '',
  ].join('\n');
  const { tasks } = parsePlan(md);
  assert.deepEqual(tasks.map((t) => t.id), ['Task 7b', 'Task A0', 'Task 1.4']);
});

// --- mapa ---

test('lê o mapa e para no primeiro cabeçalho', () => {
  const { map } = parsePlan(readFixture('valid-adaptive.md'));
  assert.ok(map);
  assert.equal(map.approvalLine, 'usuário em 2026-09-16');
  assert.equal(map.rows.length, 4);
  assert.deepEqual(map.rows[2].signals, ['touchesCriticalGuardrail', 'blockedByGate']);
});

test('levelText do mapa mantém "(strict)"', () => {
  const { map } = parsePlan(readFixture('valid-adaptive.md'));
  assert.equal(map.rows[0].task, 'Task 1');
  assert.equal(map.rows[0].levelText, 'contrato (strict)');
});

// --- linha de profundidade ---

test('lê a linha de profundidade', () => {
  const { tasks } = parsePlan(readFixture('valid-adaptive.md'));
  const task1 = tasks.find((t) => t.id === 'Task 1');
  const task3 = tasks.find((t) => t.id === 'Task 3');
  assert.equal(task1.depth.strict, true);
  assert.equal(task1.depth.levelText, 'contrato (strict)');
  assert.equal(task3.depth.level, 'esboço');
  assert.equal(task3.depth.targetLevel, 'completo');
});

test('travessão vira lista vazia', () => {
  const md = '### Task 1: a\n\n**Profundidade:** contrato · sinais: — · motivo: x\n';
  const { tasks } = parsePlan(md);
  assert.deepEqual(tasks[0].depth.signals, []);
});

test('motivo pode conter separador', () => {
  const md = '### Task 1: a\n\n**Profundidade:** contrato · sinais: — · motivo: a · b\n';
  const { tasks } = parsePlan(md);
  assert.equal(tasks[0].depth.motivo, 'a · b');
});

test('separador errado é malformado', () => {
  const md = '### Task 1: a\n\n**Profundidade:** contrato | sinais: — | motivo: x\n';
  const { tasks } = parsePlan(md);
  assert.equal(tasks[0].depth, null);
  assert.equal(tasks[0].depthRaw, '**Profundidade:** contrato | sinais: — | motivo: x');
});

test('seta ASCII é malformada', () => {
  const md = '### Task 1: a\n\n**Profundidade:** esboço -> completo · sinais: — · motivo: x\n';
  const { tasks } = parsePlan(md);
  assert.equal(tasks[0].depth, null);
});

// --- marcações ---

test('marcação no meio da frase é texto', () => {
  const md = '### Task 1: a\n\nO campo **Gate:** fica no topo.\n';
  const { tasks } = parsePlan(md);
  assert.equal(tasks[0].gate, null);
});

test('primeira ocorrência vale', () => {
  const md = '### Task 1: a\n\n**Gate:** a\n**Gate:** b\n';
  const { tasks } = parsePlan(md);
  assert.equal(tasks[0].gate, 'a');
});

test('gate, destrava e resultado', () => {
  const md = [
    '### Task 1: a',
    '',
    '**Gate:** v',
    '**Destrava com:** Task 2, Task 5',
    '**Resultado do gate:** reprovado — versão incompatível',
    '',
  ].join('\n');
  const { tasks } = parsePlan(md);
  const t = tasks[0];
  assert.equal(t.gate, 'v');
  assert.deepEqual(t.unlockedBy, ['Task 2', 'Task 5']);
  assert.deepEqual(t.gateResult, { status: 'reprovado', summary: 'versão incompatível' });
});

test('casos de teste populados vêm sem o "- " inicial', () => {
  const { tasks } = parsePlan(readFixture('valid-adaptive.md'));
  const task1 = tasks.find((t) => t.id === 'Task 1');
  assert.deepEqual(task1.testCases, [
    '`caso um` — entrada: x → esperado: y',
    '`caso dois` — entrada: a → esperado: b',
  ]);
});

test('casos de teste exigem contiguidade', () => {
  const md = [
    '### Task 1: a',
    '',
    '**Casos de teste:**',
    '',
    '- a',
    '',
  ].join('\n');
  const { tasks } = parsePlan(md);
  assert.deepEqual(tasks[0].testCases, []);
});

// --- cercas ---

test('cerca aninhada não vaza', () => {
  const { tasks } = parsePlan(readFixture('nested-fence.md'));
  assert.equal(tasks.some((t) => t.id === 'Task 99'), false);
  const task1 = tasks.find((t) => t.id === 'Task 1');
  const nested = task1.fences.find((f) => f.contentLines === 6);
  assert.ok(nested, 'esperava um bloco de 4 crases com 6 linhas de conteúdo');
});

test('cerca de til', () => {
  const md = [
    '### Task 1: a',
    '',
    '~~~',
    '```',
    '~~~',
    '',
    '### Task 2: b',
    '',
  ].join('\n');
  const { tasks } = parsePlan(md);
  assert.equal(tasks.length, 2);
  const fence = tasks[0].fences[0];
  assert.equal(fence.contentLines, 1);
  assert.equal(fence.firstContentLine, '```');
});

test('cerca sem fechamento vai até o fim', () => {
  const md = [
    '### Task 1: a',
    '',
    '```',
    'conteúdo',
    '',
    '### Task 2: b',
    '',
  ].join('\n');
  const { tasks } = parsePlan(md);
  assert.equal(tasks.length, 1);
});

// --- cabeçalhos ---

test('cabeçalho em nível errado', () => {
  const { headingIssues } = parsePlan(readFixture('legacy.md'));
  assert.equal(headingIssues.length, 1);
  assert.ok(headingIssues[0].text.startsWith('## Task 3:'));
});

// --- passos ---

test('conta passos', () => {
  const { tasks } = parsePlan(readFixture('valid-adaptive.md'));
  const task1 = tasks.find((t) => t.id === 'Task 1');
  const task3 = tasks.find((t) => t.id === 'Task 3');
  assert.equal(task3.checkboxSteps, 0);
  assert.equal(task1.checkboxSteps, 3);
});

// --- extractTask ---

test('extractTask', () => {
  const md = readFixture('valid-adaptive.md');
  const text = extractTask(md, 'Task 3');
  assert.ok(text.startsWith('### Task 3:'));
  assert.equal(text.includes('### Task 4'), false);
  assert.equal(extractTask(md, 'Task 9'), null);
});

// --- performance / linearidade ---

test('linha longa é linear', () => {
  const longFence = '`'.repeat(100000) + '\r';
  const start1 = performance.now();
  parsePlan(longFence);
  assert.ok(performance.now() - start1 < 200, 'cerca de 100 mil crases deve ser rápida');

  const cells = Array.from({ length: 400 }, (_, i) => ` c${i} `).join('|');
  const md = ['## Mapa de profundidade', '', `| Task 1 |${cells}|`, ''].join('\n');
  const start2 = performance.now();
  parsePlan(md);
  assert.ok(performance.now() - start2 < 200, 'linha de tabela com 400 células deve ser rápida');
});

// --- entrada inválida ---

test('entrada não-string', () => {
  assert.throws(() => parsePlan(undefined), TypeError);
  assert.throws(() => extractTask(undefined, 'Task 1'), TypeError);
});

// --- checkPlan: FINDING_CODES, legado e opções ---

test('FINDING_CODES tem os 23 códigos, sem repetição', () => {
  assert.equal(FINDING_CODES.length, 23);
  assert.equal(new Set(FINDING_CODES).size, 23);
});

test('plano válido não gera achado', () => {
  const { legacy, findings } = checkPlan(readFixture('valid-adaptive.md'), { requireMap: true, autonomy: 'supervised' });
  assert.equal(legacy, false);
  assert.deepEqual(findings, []);
});

test('legado passa sem requireMap', () => {
  const { legacy, tasks, findings } = checkPlan(readFixture('legacy.md'), {});
  assert.equal(legacy, true);
  assert.deepEqual(findings, []);
  assert.ok(tasks.length > 0);
  assert.ok(tasks.every((t) => t.level === 'completo' && t.targetLevel === 'completo' && t.strict === false));
});

test('legado com requireMap', () => {
  const { findings } = checkPlan(readFixture('legacy.md'), { requireMap: true });
  assert.deepEqual(findings.map((f) => f.code).sort(), ['MAP_REQUIRED', 'TASK_HEADING_LEVEL'].sort());
});

test('opções inválidas lançam TypeError', () => {
  assert.throws(() => checkPlan('', { depth: 'raso' }), TypeError);
  assert.throws(() => checkPlan('', { autonomy: 'robo' }), TypeError);
});

// --- checkPlan: uma fixture por código (tabela "Fixtures por código" do brief) ---

const FINDING_FIXTURES = [
  ['task-heading-level.md', {}, ['TASK_HEADING_LEVEL']],
  ['task-duplicate-id.md', {}, ['TASK_DUPLICATE_ID']],
  ['map-strict-missing.md', {}, ['MAP_MISMATCH']],
  ['map-partial.md', {}, ['MAP_PARTIAL']],
  ['map-missing.md', {}, ['MAP_MISSING']],
  ['map-mismatch.md', {}, ['MAP_MISMATCH']],
  ['map-mismatch-orphan-row.md', {}, ['MAP_MISMATCH']],
  ['map-mismatch-task-without-row.md', {}, ['MAP_MISMATCH']],
  ['map-no-context.md', {}, ['MAP_NO_CONTEXT']],
  ['map-no-approval.md', { autonomy: 'supervised' }, ['MAP_NO_APPROVAL']],
  ['map-not-approved.md', { autonomy: 'supervised' }, ['MAP_NOT_APPROVED']],
  ['depth-line-malformed.md', {}, ['DEPTH_LINE_MALFORMED', 'MAP_MISMATCH']],
  ['signal-unknown.md', {}, ['SIGNAL_UNKNOWN']],
  ['level-mismatch.md', {}, ['LEVEL_MISMATCH']],
  ['contract-block-too-long.md', {}, ['CONTRACT_BLOCK_TOO_LONG']],
  ['contract-block-ten-lines.md', {}, []],
  ['contract-block-unlabeled.md', {}, ['CONTRACT_BLOCK_UNLABELED']],
  ['contract-strict-no-example.md', {}, ['CONTRACT_BLOCK_UNLABELED', 'CONTRACT_STRICT_NO_EXAMPLE']],
  ['contract-no-test-cases.md', {}, ['CONTRACT_NO_TEST_CASES']],
  ['sketch-no-gate-ref.md', {}, ['SKETCH_NO_GATE_REF']],
  ['sketch-gate-not-found.md', {}, ['SKETCH_GATE_NOT_FOUND']],
  ['sketch-ref-not-gate.md', {}, ['SKETCH_REF_NOT_GATE']],
  ['sketch-gate-after.md', {}, ['SKETCH_GATE_AFTER']],
  ['sketch-has-body.md', {}, ['SKETCH_HAS_BODY']],
  ['detailed-with-floor.md', {}, []],
];

test('uma fixture por código', () => {
  for (const [file, options, expectedCodes] of FINDING_FIXTURES) {
    const { findings } = checkPlan(readFixture(file), options);
    const got = new Set(findings.map((f) => f.code));
    const expected = new Set(expectedCodes);
    assert.deepEqual(
      got,
      expected,
      `${file}: esperava {${expectedCodes.join(', ')}}, achou {${[...got].join(', ')}}`,
    );
  }
});

// --- MAP_MISMATCH: um caso por sítio de emissão ---
//
// map-mismatch.md cobre só o terceiro sítio (tarefa que difere da linha do mapa).
// Os outros dois ganham fixture isolada: linha do mapa sem tarefa correspondente e
// tarefa com linha de profundidade mas sem linha no mapa.

test('MAP_MISMATCH: linha do mapa que não corresponde a nenhuma tarefa', () => {
  const { findings } = checkPlan(readFixture('map-mismatch-orphan-row.md'), {});
  assert.deepEqual(
    findings.map((f) => [f.task, f.message]),
    [
      ['Task 7', 'linha do mapa de Task 7 não corresponde a nenhuma tarefa do plano'],
      ['Task 8', 'linha do mapa de Task 8 não corresponde a nenhuma tarefa do plano'],
    ],
  );
});

test('MAP_MISMATCH: dois achados fora do plano ordenam de forma determinística', () => {
  // Duas tarefas inexistentes caem no mesmo sortIndex. Com POSITIVE_INFINITY o
  // comparador fazia Infinity - Infinity = NaN (comportamento indefinido pela
  // spec); com um índice finito a ordem é estável e igual à das linhas do mapa.
  const md = readFixture('map-mismatch-orphan-row.md');
  const primeiro = checkPlan(md, {}).findings.map((f) => f.task);
  const segundo = checkPlan(md, {}).findings.map((f) => f.task);
  assert.deepEqual(primeiro, segundo);
  assert.deepEqual(primeiro, ['Task 7', 'Task 8']);
});

test('MAP_MISMATCH: tarefa com linha de profundidade e sem linha no mapa', () => {
  const { findings } = checkPlan(readFixture('map-mismatch-task-without-row.md'), {});
  assert.deepEqual(
    findings.map((f) => [f.task, f.message]),
    [['Task 2', 'Task 2 tem linha de profundidade mas não tem linha no mapa']],
  );
});

test('MAP_MISMATCH: achado fora do plano ordena depois das tarefas reais', () => {
  // Task 1 (índice 0) difere do mapa; Task 9 é linha órfã. A real vem primeiro.
  const md = readFixture('map-mismatch-orphan-row.md')
    .replace('| Task 7 | contrato | — | tarefa que saiu do plano |\n', '')
    .replace('| Task 8 | contrato | — | outra tarefa que saiu do plano |', '| Task 9 | contrato | — | tarefa que saiu do plano |')
    .replace('| Task 1 | contrato | — | contrato simples |', '| Task 1 | completo | — | contrato simples |');
  const { findings } = checkPlan(md, {});
  assert.deepEqual(
    findings.filter((f) => f.code === 'MAP_MISMATCH').map((f) => f.task),
    ['Task 1', 'Task 9'],
  );
});

// --- checkPlan: modos full / fim da execução / CRLF / cerca aninhada / ordem dos sinais ---

test('depth full', () => {
  const { findings } = checkPlan(readFixture('valid-adaptive.md'), { depth: 'full' });
  assert.deepEqual(findings.map((f) => f.task), ['Task 1', 'Task 2', 'Task 3']);
  assert.ok(findings.every((f) => f.code === 'DEPTH_FULL_VIOLATION'));
});

test('fim da execução', () => {
  const { findings } = checkPlan(readFixture('valid-adaptive.md'), { endOfExecution: true });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'SKETCH_AT_END_OF_EXECUTION');
  assert.equal(findings[0].task, 'Task 3');
});

test('sinais em outra ordem não gera achado', () => {
  const md = readFixture('valid-adaptive.md').replace(
    /touchesCriticalGuardrail, blockedByGate/g,
    'blockedByGate, touchesCriticalGuardrail',
  );
  const { findings } = checkPlan(md, {});
  assert.deepEqual(findings, []);
});

test('cerca aninhada não gera falso achado', () => {
  const { findings } = checkPlan(readFixture('nested-fence.md'), { requireMap: true });
  assert.deepEqual(findings, []);
});

test('CRLF não vira legado', () => {
  const crlf = readFixture('valid-adaptive.md').replace(/\n/g, '\r\n');
  const { legacy, findings } = checkPlan(crlf, { requireMap: true });
  assert.equal(legacy, false);
  assert.deepEqual(findings, []);
});

test('todo código coberto pelas fixtures e pelos outros casos', () => {
  const covered = new Set();
  for (const [file, options] of FINDING_FIXTURES) {
    checkPlan(readFixture(file), options).findings.forEach((f) => covered.add(f.code));
  }
  checkPlan(readFixture('legacy.md'), { requireMap: true }).findings.forEach((f) => covered.add(f.code));
  checkPlan(readFixture('valid-adaptive.md'), { depth: 'full' }).findings.forEach((f) => covered.add(f.code));
  checkPlan(readFixture('valid-adaptive.md'), { endOfExecution: true }).findings.forEach((f) => covered.add(f.code));

  const missing = FINDING_CODES.filter((code) => !covered.has(code));
  assert.deepEqual(missing, []);
});

// --- planBlocks ---

test('planBlocks com gate', () => {
  const blocks = planBlocks(readFixture('valid-adaptive.md'));
  assert.deepEqual(blocks, [
    { tasks: ['Task 1', 'Task 2'], gate: 'Task 2' },
    { tasks: ['Task 3', 'Task 4'], gate: null },
  ]);
});

test('planBlocks sem esboço', () => {
  const blocks = planBlocks(readFixture('legacy.md'));
  assert.deepEqual(blocks, [{ tasks: ['Task 1', 'Task 2'], gate: null }]);
});

test('planBlocks sem tarefas', () => {
  assert.deepEqual(planBlocks(''), []);
});

test('gate sem dependente em esboço não corta', () => {
  const blocks = planBlocks(readFixture('detailed-with-floor.md'));
  assert.deepEqual(blocks, [{ tasks: ['Task 1', 'Task 2', 'Task 3', 'Task 4'], gate: null }]);
});
