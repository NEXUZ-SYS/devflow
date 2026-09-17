// tests/validation/test-plan-depth-decision.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, SIGNAL_CODES, decideLevel, signalsFromCodes } from '../../scripts/lib/plan-depth.mjs';

// --- contrato dos exports (Global Constraints §vocabulário/ordem canônica) ---

test('LEVELS: vocabulário e ordem do contrato', () =>
  assert.deepEqual(LEVELS, ['completo', 'contrato', 'esboço']));

test('SIGNAL_CODES: os 8 códigos, ordem canônica', () =>
  assert.deepEqual(SIGNAL_CODES, [
    'touchesCriticalGuardrail',
    'subtleRuntimeSemantics',
    'declaredCriticality=alta',
    'declaredCriticality=baixa',
    'floor=contrato',
    'floor=completo',
    'definesSharedContract',
    'blockedByGate',
  ]));

// --- decideLevel: os 12 casos do brief ---

test('sem sinais → contrato', () =>
  assert.deepEqual(decideLevel({}),
    { level: 'contrato', targetLevel: 'contrato', strict: false, reasons: [] }));

test('guardrail crítico sobe', () => {
  const r = decideLevel({ touchesCriticalGuardrail: true });
  assert.equal(r.level, 'completo');
  assert.deepEqual(r.reasons, ['touchesCriticalGuardrail']);
});

test('semântica sutil sobe', () => {
  const r = decideLevel({ subtleRuntimeSemantics: true });
  assert.equal(r.level, 'completo');
});

test('criticidade alta sobe', () => {
  const r = decideLevel({ declaredCriticality: 'alta' });
  assert.equal(r.level, 'completo');
  assert.deepEqual(r.reasons, ['declaredCriticality=alta']);
});

test('criticidade baixa não abaixa', () => {
  const r = decideLevel({ touchesCriticalGuardrail: true, declaredCriticality: 'baixa' });
  assert.equal(r.level, 'completo');
  assert.ok(r.reasons.includes('declaredCriticality=baixa'));
});

test('contrato compartilhado liga strict sem subir', () => {
  const r = decideLevel({ definesSharedContract: true });
  assert.equal(r.level, 'contrato');
  assert.equal(r.strict, true);
});

test('gate guarda o nível', () => {
  const r = decideLevel({ blockedByGate: true, subtleRuntimeSemantics: true });
  assert.equal(r.level, 'esboço');
  assert.equal(r.targetLevel, 'completo');
});

test('floor sobe e aparece em reasons', () => {
  const r = decideLevel({ floor: 'completo' });
  assert.equal(r.level, 'completo');
  assert.deepEqual(r.reasons, ['floor=completo']);
});

test('floor que não sobe não aparece', () => {
  const r1 = decideLevel({ floor: 'contrato' });
  assert.deepEqual(r1.reasons, []);
  const r2 = decideLevel({ touchesCriticalGuardrail: true, floor: 'completo' });
  assert.deepEqual(r2.reasons, ['touchesCriticalGuardrail']);
});

test('ordem canônica de reasons', () => {
  const r = decideLevel({
    touchesCriticalGuardrail: true,
    subtleRuntimeSemantics: true,
    definesSharedContract: true,
    blockedByGate: true,
    declaredCriticality: 'alta',
  });
  assert.deepEqual(r.reasons, [
    'touchesCriticalGuardrail',
    'subtleRuntimeSemantics',
    'declaredCriticality=alta',
    'definesSharedContract',
    'blockedByGate',
  ]);
});

test('invariantes nas 48 combinações', () => {
  const bools = [true, false];
  const criticalities = [undefined, 'baixa', 'alta'];
  for (const touchesCriticalGuardrail of bools) {
    for (const subtleRuntimeSemantics of bools) {
      for (const definesSharedContract of bools) {
        for (const blockedByGate of bools) {
          for (const declaredCriticality of criticalities) {
            const base = { touchesCriticalGuardrail, subtleRuntimeSemantics, definesSharedContract, blockedByGate, declaredCriticality };

            const withGate = decideLevel(base);
            const withoutGate = decideLevel({ ...base, blockedByGate: false });
            assert.equal(withGate.targetLevel, withoutGate.targetLevel, JSON.stringify(base));

            const withBaixa = decideLevel({ ...base, declaredCriticality: 'baixa' });
            const withUndefined = decideLevel({ ...base, declaredCriticality: undefined });
            assert.equal(withBaixa.level, withUndefined.level, JSON.stringify(base));

            const withShared = decideLevel({ ...base, definesSharedContract: true });
            const withoutShared = decideLevel({ ...base, definesSharedContract: false });
            assert.equal(withShared.level, withoutShared.level, JSON.stringify(base));

            if (withGate.targetLevel === 'completo') {
              assert.ok(withGate.reasons.length > 0, JSON.stringify(base));
            }
          }
        }
      }
    }
  }
});

test('floor nunca baixa', () => {
  const bools = [true, false];
  const criticalities = [undefined, 'baixa', 'alta'];
  const floors = ['contrato', 'completo'];
  const RANK = { contrato: 1, completo: 2 };
  for (const touchesCriticalGuardrail of bools) {
    for (const subtleRuntimeSemantics of bools) {
      for (const definesSharedContract of bools) {
        for (const blockedByGate of bools) {
          for (const declaredCriticality of criticalities) {
            for (const floor of floors) {
              const base = { touchesCriticalGuardrail, subtleRuntimeSemantics, definesSharedContract, blockedByGate, declaredCriticality };
              const withoutFloor = decideLevel(base);
              const withFloor = decideLevel({ ...base, floor });
              const ctx = JSON.stringify({ ...base, floor });
              assert.ok(RANK[withFloor.targetLevel] >= RANK[withoutFloor.targetLevel], ctx);
              assert.ok(RANK[withFloor.targetLevel] >= RANK[floor], ctx);
            }
          }
        }
      }
    }
  }
});

// --- TypeError e signalsFromCodes ---

test('entradas inválidas lançam TypeError', () => {
  assert.throws(() => decideLevel({ blockedByGate: 'true' }), TypeError);
  assert.throws(() => decideLevel({ declaredCriticality: 'media' }), TypeError);
  assert.throws(() => decideLevel({ floor: 'esboço' }), TypeError);
  assert.throws(() => signalsFromCodes('x'), TypeError);
});

test('signalsFromCodes converte', () =>
  assert.deepEqual(signalsFromCodes(['touchesCriticalGuardrail', 'floor=completo']), {
    signals: { touchesCriticalGuardrail: true, floor: 'completo' },
    unknown: [],
  }));

test('signalsFromCodes aponta desconhecido e conflito', () => {
  const { unknown } = signalsFromCodes(['foo', 'declaredCriticality=alta', 'declaredCriticality=baixa']);
  assert.deepEqual(unknown, ['foo', 'declaredCriticality=baixa']);
});
