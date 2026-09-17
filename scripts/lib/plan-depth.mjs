// scripts/lib/plan-depth.mjs
// plan-depth — regra determinística de profundidade adaptativa das tarefas do plano PREVC.
// Julgamento (sinais booleanos, criticidade declarada) vem do LLM; a regra vive aqui (testável).
// Zero deps — Node stdlib only. Não importa nada (invariante do contrato, ver brief da Task 1).

// Vocabulário de níveis (com "ç"; consumidores normalizam para NFC).
export const LEVELS = ['completo', 'contrato', 'esboço'];

// Códigos de sinais, na ordem canônica (Global Constraints).
export const SIGNAL_CODES = [
  'touchesCriticalGuardrail',
  'subtleRuntimeSemantics',
  'declaredCriticality=alta',
  'declaredCriticality=baixa',
  'floor=contrato',
  'floor=completo',
  'definesSharedContract',
  'blockedByGate',
];

// Ordem apenas para comparar 'contrato' × 'completo' (o piso nunca é 'esboço').
const RANK = { contrato: 1, completo: 2 };

const BOOLEAN_SIGNAL_NAMES = SIGNAL_CODES.filter((code) => !code.includes('='));

function assertBooleanOrUndefined(value, name) {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new TypeError(`sinal ${name} deve ser boolean`);
  }
}

// decideLevel — regra determinística (spec, seção 2):
//   base 'contrato' → touchesCriticalGuardrail | subtleRuntimeSemantics | declaredCriticality=alta
//   sobem para 'completo' → floor sobe até o piso → definesSharedContract liga strict (sem subir)
//   → blockedByGate faz level='esboço' (sem afetar targetLevel).
export function decideLevel(signals = {}) {
  const {
    touchesCriticalGuardrail,
    subtleRuntimeSemantics,
    definesSharedContract,
    blockedByGate,
    declaredCriticality,
    floor,
  } = signals;

  assertBooleanOrUndefined(touchesCriticalGuardrail, 'touchesCriticalGuardrail');
  assertBooleanOrUndefined(subtleRuntimeSemantics, 'subtleRuntimeSemantics');
  assertBooleanOrUndefined(definesSharedContract, 'definesSharedContract');
  assertBooleanOrUndefined(blockedByGate, 'blockedByGate');

  if (declaredCriticality !== undefined && declaredCriticality !== 'alta' && declaredCriticality !== 'baixa') {
    throw new TypeError(`declaredCriticality inválido: ${declaredCriticality}`);
  }
  if (floor !== undefined && floor !== 'contrato' && floor !== 'completo') {
    throw new TypeError(`floor inválido: ${floor}`);
  }

  const raisedByCore = touchesCriticalGuardrail === true || subtleRuntimeSemantics === true || declaredCriticality === 'alta';
  let targetLevel = raisedByCore ? 'completo' : 'contrato';

  let floorRaised = false;
  if (floor !== undefined && RANK[floor] > RANK[targetLevel]) {
    floorRaised = true;
    targetLevel = floor;
  }

  const strict = definesSharedContract === true;
  const level = blockedByGate === true ? 'esboço' : targetLevel;

  const reasons = [];
  if (touchesCriticalGuardrail === true) reasons.push('touchesCriticalGuardrail');
  if (subtleRuntimeSemantics === true) reasons.push('subtleRuntimeSemantics');
  if (declaredCriticality === 'alta') reasons.push('declaredCriticality=alta');
  if (declaredCriticality === 'baixa') reasons.push('declaredCriticality=baixa');
  if (floorRaised && floor === 'contrato') reasons.push('floor=contrato');
  if (floorRaised && floor === 'completo') reasons.push('floor=completo');
  if (strict) reasons.push('definesSharedContract');
  if (blockedByGate === true) reasons.push('blockedByGate');

  return { level, targetLevel, strict, reasons };
}

// signalsFromCodes — converte os códigos da linha de profundidade (SIGNAL_CODES) em
// entrada de decideLevel. unknown recebe código fora do vocabulário e o SEGUNDO valor
// conflitante (o primeiro valor visto para declaredCriticality/floor vence e fica em signals).
export function signalsFromCodes(codes) {
  if (!Array.isArray(codes)) {
    throw new TypeError('codes deve ser array');
  }

  const signals = {};
  const unknown = [];

  for (const code of codes) {
    if (BOOLEAN_SIGNAL_NAMES.includes(code)) {
      signals[code] = true;
      continue;
    }
    if (code === 'declaredCriticality=alta' || code === 'declaredCriticality=baixa') {
      const value = code.slice('declaredCriticality='.length);
      if (signals.declaredCriticality !== undefined && signals.declaredCriticality !== value) {
        unknown.push(code);
      } else {
        signals.declaredCriticality = value;
      }
      continue;
    }
    if (code === 'floor=contrato' || code === 'floor=completo') {
      const value = code.slice('floor='.length);
      if (signals.floor !== undefined && signals.floor !== value) {
        unknown.push(code);
      } else {
        signals.floor = value;
      }
      continue;
    }
    unknown.push(code);
  }

  return { signals, unknown };
}
