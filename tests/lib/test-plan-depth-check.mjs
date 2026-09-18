// tests/lib/test-plan-depth-check.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parsePlan, extractTask } from '../../scripts/lib/plan-depth-check.mjs';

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

// --- linha de profundidade ---

test('lê a linha de profundidade', () => {
  const { tasks } = parsePlan(readFixture('valid-adaptive.md'));
  const task1 = tasks.find((t) => t.id === 'Task 1');
  const task3 = tasks.find((t) => t.id === 'Task 3');
  assert.equal(task1.depth.strict, true);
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
