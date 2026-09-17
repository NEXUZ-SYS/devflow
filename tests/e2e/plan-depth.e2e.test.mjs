// tests/e2e/plan-depth.e2e.test.mjs — CLI plan-depth-decision.mjs via subprocess real.
// describe('plan-depth-decision CLI') é criado aqui; as Tasks 4 e 5 acrescentam blocos
// describe próprios neste mesmo arquivo — helpers ficam locais e simples de propósito.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const CLI = resolve(import.meta.dirname, '../../scripts/plan-depth-decision.mjs');

function run(args, input = '') {
  return spawnSync('node', [CLI, ...args], { input, encoding: 'utf8' });
}

describe('plan-depth-decision CLI', () => {
  test('decide imprime JSON', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.level, 'completo');
  });

  test('flag ausente sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
    ]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /blocked-by-gate/);
  });

  test('flag digitada errado sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 2);
  });

  test('flag repetida sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--touches-critical-guardrail=false',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 2);
  });

  test('batch', () => {
    const items = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, subtleRuntimeSemantics: false, definesSharedContract: false, blockedByGate: false } },
      { task: 'Task 2', signals: { touchesCriticalGuardrail: false, subtleRuntimeSemantics: false, definesSharedContract: true, blockedByGate: false } },
    ];
    const r = run(['batch'], JSON.stringify(items));
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.length, 2);
    assert.deepEqual(out.map((o) => o.task), ['Task 1', 'Task 2']);
  });

  test('batch com chave ausente ou desconhecida sai com 2', () => {
    const missingKey = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, definesSharedContract: false, blockedByGate: false } },
    ];
    const r1 = run(['batch'], JSON.stringify(missingKey));
    assert.equal(r1.status, 2);

    const unknownKey = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, subtleRuntimeSemantics: false, definesSharedContract: false, blockedByGate: false, declaredCritcality: 'alta' } },
    ];
    const r2 = run(['batch'], JSON.stringify(unknownKey));
    assert.equal(r2.status, 2);
  });

  test('batch acima de 256 KiB sai com 2', () => {
    const big = 'x'.repeat(300 * 1024);
    const r = run(['batch'], big);
    assert.equal(r.status, 2);
  });

  test('subcomando ausente ou desconhecido sai com 2', () => {
    const r1 = run([]);
    assert.equal(r1.status, 2);
    const r2 = run(['foo']);
    assert.equal(r2.status, 2);
  });
});
