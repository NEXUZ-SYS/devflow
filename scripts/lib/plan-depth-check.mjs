// scripts/lib/plan-depth-check.mjs
// plan-depth-check — parser de plano PREVC (gramática da spec, seção 3).
// Lê o markdown do plano e devolve a estrutura de tarefas, o mapa de profundidade
// e problemas de cabeçalho. Não faz I/O (node:fs só nos testes/CLI).
// Zero deps — Node stdlib only. Sem regex com dois quantificadores ilimitados:
// cercas, linha de profundidade e linhas do mapa são varridas por caractere/split.

import { decideLevel, signalsFromCodes } from './plan-depth.mjs';

const DEPTH_PREFIX = '**Profundidade:** ';
const GATE_PREFIX = '**Gate:** ';
const UNLOCK_PREFIX = '**Destrava com:** ';
const GATE_RESULT_PREFIX = '**Resultado do gate:** ';
const CASOS_TESTE_MARKER = '**Casos de teste:**';
const CONTEXT_PREFIX = '**Contexto da decisão:** ';
const APPROVAL_PREFIX = '**Aprovação do mapa:** ';
const MAP_HEADING_TEXT = '## Mapa de profundidade';

const MID_DOT_SEP = ' · '; // U+00B7
const ARROW_SEP = ' → '; // U+2192
const EM_DASH_SEP = ' — '; // U+2014
const STRICT_SUFFIX = ' (strict)';

function assertString(value) {
  if (typeof value !== 'string') {
    throw new TypeError('markdown deve ser string');
  }
}

// \r\n e \r isolado viram \n antes de qualquer leitura (spec, seção 3).
function normalizeLineEndings(text) {
  return text.replace(/\r\n|\r/g, '\n');
}

function isIdChar(ch) {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '.';
}

// headingLevel — número de '#' líderes (1 a 6) quando seguido de espaço (ou fim de
// linha); 0 quando não é um cabeçalho ATX válido. Varredura de caractere, linear.
function headingLevel(line) {
  let i = 0;
  while (i < line.length && line[i] === '#') i++;
  if (i === 0 || i > 6) return 0;
  if (i < line.length && line[i] !== ' ') return 0;
  return i;
}

// matchTaskHeadingLine — casa "<'#'.repeat(level)> Task <id>: <título>" no início da
// linha. `id` casa [A-Za-z0-9.]+. Varredura de caractere (sem regex).
function matchTaskHeadingLine(line, level) {
  const prefix = '#'.repeat(level) + ' Task ';
  if (!line.startsWith(prefix)) return null;
  let i = prefix.length;
  const idStart = i;
  while (i < line.length && isIdChar(line[i])) i++;
  if (i === idStart) return null;
  const idText = line.slice(idStart, i);
  if (line[i] !== ':' || line[i + 1] !== ' ') return null;
  const title = line.slice(i + 2);
  return { id: `Task ${idText}`, title };
}

// detectFenceOpen — CommonMark: até 3 espaços de indentação, depois 3+ crases ou
// tils; em cerca de crases a info string não tem crase. `lang` é a 1ª palavra da
// info string. Varredura de caractere, linear mesmo em linhas muito longas.
function detectFenceOpen(line) {
  let i = 0;
  let spaces = 0;
  while (i < line.length && line[i] === ' ' && spaces < 3) {
    i++;
    spaces++;
  }
  const ch = line[i];
  if (ch !== '`' && ch !== '~') return null;
  let j = i;
  let len = 0;
  while (j < line.length && line[j] === ch) {
    j++;
    len++;
  }
  if (len < 3) return null;
  const infoRaw = line.slice(j);
  if (ch === '`' && infoRaw.indexOf('`') !== -1) return null;
  const infoTrimmed = infoRaw.trim();
  let lang = '';
  if (infoTrimmed.length > 0) {
    const spIdx = infoTrimmed.indexOf(' ');
    lang = spIdx === -1 ? infoTrimmed : infoTrimmed.slice(0, spIdx);
  }
  return { char: ch, len, lang };
}

// isFenceClose — mesmo caractere da abertura, comprimento >= ao da abertura, só
// espaços/tabs depois. Varredura de caractere, linear.
function isFenceClose(line, char, minLen) {
  let i = 0;
  let spaces = 0;
  while (i < line.length && line[i] === ' ' && spaces < 3) {
    i++;
    spaces++;
  }
  let j = i;
  let len = 0;
  while (j < line.length && line[j] === char) {
    j++;
    len++;
  }
  if (len < minLen) return false;
  for (let k = j; k < line.length; k++) {
    if (line[k] !== ' ' && line[k] !== '\t') return false;
  }
  return true;
}

// splitTableCells — divide uma linha de tabela markdown em células (trim em cada
// uma), descartando o `|` inicial/final. split('|'), não regex — linear mesmo com
// centenas de células.
function splitTableCells(line) {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.indexOf('|') === -1) return [];
  let body = trimmed;
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|')) body = body.slice(0, -1);
  return body.split('|').map((c) => c.trim());
}

// parseLevelPart — "<nível>" da linha de profundidade/mapa: completo | contrato |
// "esboço → completo|contrato", com " (strict)" opcional. null quando malformado
// (seta ASCII, separador errado, nível fora do vocabulário).
function parseLevelPart(levelPart) {
  let strict = false;
  let text = levelPart;
  if (text.endsWith(STRICT_SUFFIX)) {
    strict = true;
    text = text.slice(0, -STRICT_SUFFIX.length);
  }
  const arrowIdx = text.indexOf(ARROW_SEP);
  if (arrowIdx === -1) {
    if (text === 'completo' || text === 'contrato') {
      return { level: text, targetLevel: text, strict };
    }
    return null;
  }
  const left = text.slice(0, arrowIdx);
  const right = text.slice(arrowIdx + ARROW_SEP.length);
  if (left !== 'esboço') return null;
  if (right !== 'completo' && right !== 'contrato') return null;
  return { level: 'esboço', targetLevel: right, strict };
}

// parseDepthLine — linha completa (com o prefixo "**Profundidade:** "). Divide só
// nos dois primeiros " · " via indexOf (não regex). null quando malformada.
function parseDepthLine(line) {
  const rest = line.slice(DEPTH_PREFIX.length);
  const i1 = rest.indexOf(MID_DOT_SEP);
  if (i1 === -1) return null;
  const levelPart = rest.slice(0, i1);
  const afterLevel = rest.slice(i1 + MID_DOT_SEP.length);
  const i2 = afterLevel.indexOf(MID_DOT_SEP);
  if (i2 === -1) return null;
  const signalsPart = afterLevel.slice(0, i2);
  const motivoPart = afterLevel.slice(i2 + MID_DOT_SEP.length);

  const levelParsed = parseLevelPart(levelPart);
  if (!levelParsed) return null;

  const SIGNALS_PREFIX = 'sinais: ';
  if (!signalsPart.startsWith(SIGNALS_PREFIX)) return null;
  const codesText = signalsPart.slice(SIGNALS_PREFIX.length);
  const signals = codesText === '—' ? [] : codesText.split(', ');

  const MOTIVO_PREFIX = 'motivo: ';
  if (!motivoPart.startsWith(MOTIVO_PREFIX)) return null;
  const motivo = motivoPart.slice(MOTIVO_PREFIX.length);

  return {
    level: levelParsed.level,
    targetLevel: levelParsed.targetLevel,
    strict: levelParsed.strict,
    levelText: levelPart,
    signals,
    motivo,
  };
}

// parseGateResult — "<status> — <resumo>" (status é a primeira palavra, separador é
// o travessão U+2014 cercado de espaços).
function parseGateResult(rest) {
  const idx = rest.indexOf(EM_DASH_SEP);
  if (idx === -1) return null;
  const status = rest.slice(0, idx);
  const summary = rest.slice(idx + EM_DASH_SEP.length);
  if (status !== 'aprovado' && status !== 'reprovado') return null;
  return { status, summary };
}

// pushFenceRecord — fecha um registro de cerca (abertura conhecida, linha de
// fechamento encontrada). Linhas de cerca não contam em contentLines.
function pushFenceRecord(fenceRecords, fenceOpen, closeLineNo, lines) {
  const contentStart = fenceOpen.startLine + 1;
  const contentEnd = closeLineNo - 1;
  const contentLines = contentEnd >= contentStart ? contentEnd - contentStart + 1 : 0;
  const firstContentLine = contentLines > 0 ? lines[contentStart - 1] : '';
  fenceRecords.push({
    startLine: fenceOpen.startLine,
    endLine: closeLineNo,
    lang: fenceOpen.lang,
    contentLines,
    firstContentLine,
  });
}

// extractTaskFields — varre o corpo de uma tarefa (fora de cerca) coletando as
// marcações (primeira ocorrência vale) e contando passos com checkbox.
function extractTaskFields(lines, lineFenced, startLine, endLine) {
  let depth = null;
  let depthRaw = null;
  let gate = null;
  let unlockedBy = [];
  let gateResult = null;
  let testCases = [];
  let checkboxSteps = 0;

  let foundDepth = false;
  let foundGate = false;
  let foundUnlocked = false;
  let foundGateResult = false;
  let foundTestCasesMarker = false;

  for (let lineNo = startLine + 1; lineNo <= endLine; lineNo++) {
    const idx = lineNo - 1;
    if (lineFenced[idx]) continue;
    const line = lines[idx];

    if (line.startsWith('- [ ]') || line.startsWith('- [x]')) checkboxSteps++;

    if (!foundDepth && line.startsWith(DEPTH_PREFIX)) {
      foundDepth = true;
      depthRaw = line;
      depth = parseDepthLine(line);
    } else if (!foundGate && line.startsWith(GATE_PREFIX)) {
      foundGate = true;
      gate = line.slice(GATE_PREFIX.length);
    } else if (!foundUnlocked && line.startsWith(UNLOCK_PREFIX)) {
      foundUnlocked = true;
      unlockedBy = line.slice(UNLOCK_PREFIX.length).split(', ');
    } else if (!foundGateResult && line.startsWith(GATE_RESULT_PREFIX)) {
      foundGateResult = true;
      gateResult = parseGateResult(line.slice(GATE_RESULT_PREFIX.length));
    } else if (!foundTestCasesMarker && line === CASOS_TESTE_MARKER) {
      foundTestCasesMarker = true;
      let j = lineNo + 1;
      while (j <= endLine) {
        const jIdx = j - 1;
        if (lineFenced[jIdx]) break;
        const jLine = lines[jIdx];
        if (!jLine.startsWith('- ')) break;
        testCases.push(jLine.slice(2));
        j++;
      }
    }
  }

  return { depth, depthRaw, gate, unlockedBy, gateResult, testCases, checkboxSteps };
}

// extractMapFields — varre o corpo do mapa (fora de cerca): contextLine/approvalLine
// (primeira ocorrência) e as linhas de tabela cuja 1ª célula começa com "Task ".
function extractMapFields(lines, lineFenced, startLine, endLine) {
  let contextLine = null;
  let approvalLine = null;
  const rows = [];
  let foundContext = false;
  let foundApproval = false;

  for (let lineNo = startLine + 1; lineNo <= endLine; lineNo++) {
    const idx = lineNo - 1;
    if (lineFenced[idx]) continue;
    const line = lines[idx];

    if (!foundContext && line.startsWith(CONTEXT_PREFIX)) {
      foundContext = true;
      contextLine = line.slice(CONTEXT_PREFIX.length);
      continue;
    }
    if (!foundApproval && line.startsWith(APPROVAL_PREFIX)) {
      foundApproval = true;
      approvalLine = line.slice(APPROVAL_PREFIX.length);
      continue;
    }

    const cells = splitTableCells(line);
    if (cells.length === 0) continue;
    const task = cells[0];
    if (!task.startsWith('Task ')) continue;

    const levelText = cells[1] || '';
    const signalsCell = cells[2] || '';
    const signals = signalsCell === '—' || signalsCell === '' ? [] : signalsCell.split(', ');
    const motivo = cells[3] || '';
    rows.push({ task, levelText, signals, motivo });
  }

  return { contextLine, approvalLine, rows };
}

// parsePlan — parser principal (gramática completa, spec seção 3).
export function parsePlan(markdown) {
  assertString(markdown);
  const normalized = normalizeLineEndings(markdown);
  const lines = normalized.split('\n');
  const N = lines.length;

  const lineFenced = new Array(N).fill(false);
  const fenceRecords = [];
  const headingLines = []; // todo cabeçalho nível 1-3, fora de cerca
  const taskPatternHeadings = []; // nível 2, 3 ou 4 casando "Task <id>: "

  let fenceOpen = null;

  for (let idx = 0; idx < N; idx++) {
    const lineNo = idx + 1;
    const line = lines[idx];

    if (fenceOpen) {
      lineFenced[idx] = true;
      if (isFenceClose(line, fenceOpen.char, fenceOpen.len)) {
        pushFenceRecord(fenceRecords, fenceOpen, lineNo, lines);
        fenceOpen = null;
      }
      continue;
    }

    const open = detectFenceOpen(line);
    if (open) {
      fenceOpen = { char: open.char, len: open.len, startLine: lineNo, lang: open.lang };
      lineFenced[idx] = true;
      continue;
    }

    const level = headingLevel(line);
    if (level >= 1 && level <= 3) {
      headingLines.push({ line: lineNo, text: line });
    }
    if (level === 2 || level === 3 || level === 4) {
      const m = matchTaskHeadingLine(line, level);
      if (m) taskPatternHeadings.push({ line: lineNo, level, id: m.id, title: m.title, text: line });
    }
  }

  // cerca sem fechamento vai até o fim do documento (tudo dela é conteúdo).
  if (fenceOpen) {
    const contentStart = fenceOpen.startLine + 1;
    const contentEnd = N;
    const contentLines = contentEnd >= contentStart ? contentEnd - contentStart + 1 : 0;
    const firstContentLine = contentLines > 0 ? lines[contentStart - 1] : '';
    fenceRecords.push({
      startLine: fenceOpen.startLine,
      endLine: N,
      lang: fenceOpen.lang,
      contentLines,
      firstContentLine,
    });
  }

  const headingIssues = taskPatternHeadings
    .filter((h) => h.level === 2 || h.level === 4)
    .map((h) => ({ line: h.line, text: h.text }));

  const taskHeadings = taskPatternHeadings.filter((h) => h.level === 3);

  // ponteiro avançando sobre headingLines (ordenado ascendente) para achar, em O(n)
  // total, o próximo cabeçalho-fronteira depois de cada tarefa/mapa.
  let boundaryPtr = 0;
  function endLineAfter(lineNo) {
    while (boundaryPtr < headingLines.length && headingLines[boundaryPtr].line <= lineNo) boundaryPtr++;
    return boundaryPtr < headingLines.length ? headingLines[boundaryPtr].line - 1 : N;
  }

  const tasks = taskHeadings.map((h, index) => {
    const startLine = h.line;
    const endLine = endLineAfter(startLine);
    const fields = extractTaskFields(lines, lineFenced, startLine, endLine);
    const fences = fenceRecords
      .filter((f) => f.startLine > startLine && f.startLine <= endLine)
      .map((f) => ({ lang: f.lang, contentLines: f.contentLines, firstContentLine: f.firstContentLine }));
    return {
      id: h.id,
      title: h.title,
      index,
      startLine,
      endLine,
      depth: fields.depth,
      depthRaw: fields.depthRaw,
      gate: fields.gate,
      unlockedBy: fields.unlockedBy,
      gateResult: fields.gateResult,
      testCases: fields.testCases,
      checkboxSteps: fields.checkboxSteps,
      fences,
    };
  });

  // o mapa é processado depois das tarefas para não interferir no ponteiro de
  // boundaryPtr (que já pode ter avançado); busca o cabeçalho e recalcula a
  // fronteira com uma varredura própria (headingLines é pequeno em planos reais).
  const mapHeading = headingLines.find((h) => h.text === MAP_HEADING_TEXT);
  let map = null;
  if (mapHeading) {
    const startLine = mapHeading.line;
    let endLine = N;
    for (const h of headingLines) {
      if (h.line > startLine) {
        endLine = h.line - 1;
        break;
      }
    }
    map = extractMapFields(lines, lineFenced, startLine, endLine);
  }

  return { map, tasks, headingIssues };
}

// extractTask — texto (startLine..endLine, unidas por "\n") da tarefa `taskId`, ou
// null quando não existe.
export function extractTask(markdown, taskId) {
  assertString(markdown);
  const normalized = normalizeLineEndings(markdown);
  const lines = normalized.split('\n');
  const { tasks } = parsePlan(markdown);
  const found = tasks.find((t) => t.id === taskId);
  if (!found) return null;
  return lines.slice(found.startLine - 1, found.endLine).join('\n');
}

// ---------------------------------------------------------------------------
// Verificador (checkPlan) e cálculo de blocos (planBlocks) — tabela "Regras" da
// spec (seção 4). Julgamento vem de decideLevel/signalsFromCodes (Task 1, lib
// plan-depth.mjs); aqui só a checagem estrutural/consistência do markdown.
// ---------------------------------------------------------------------------

// FINDING_CODES — os 23 códigos de achado, na ordem exata da tabela "Regras" da
// spec. Essa é também a ordem primária usada para ordenar `findings`.
export const FINDING_CODES = [
  'MAP_REQUIRED',
  'TASK_HEADING_LEVEL',
  'TASK_DUPLICATE_ID',
  'MAP_PARTIAL',
  'MAP_MISSING',
  'MAP_MISMATCH',
  'MAP_NO_CONTEXT',
  'MAP_NO_APPROVAL',
  'MAP_NOT_APPROVED',
  'DEPTH_LINE_MALFORMED',
  'SIGNAL_UNKNOWN',
  'LEVEL_MISMATCH',
  'CONTRACT_BLOCK_TOO_LONG',
  'CONTRACT_BLOCK_UNLABELED',
  'CONTRACT_STRICT_NO_EXAMPLE',
  'CONTRACT_NO_TEST_CASES',
  'SKETCH_NO_GATE_REF',
  'SKETCH_GATE_NOT_FOUND',
  'SKETCH_REF_NOT_GATE',
  'SKETCH_GATE_AFTER',
  'SKETCH_HAS_BODY',
  'DEPTH_FULL_VIOLATION',
  'SKETCH_AT_END_OF_EXECUTION',
];

const VALID_DEPTH_OPTIONS = ['adaptive', 'full'];
const VALID_AUTONOMY_OPTIONS = ['supervised', 'assisted', 'autonomous'];
const SHELL_FENCE_LANGS = ['bash', 'sh', 'shell', 'zsh', 'console'];
const REFERENCE_MARKER = 'referência — não é a implementação';
const APPROVAL_RE = /^usuário em \d{4}-\d{2}-\d{2}$/;

// hasLabelMarker — a cerca traz o comentário de referência (o "rótulo" exigido de
// um exemplo de contrato strict, independente da linguagem da cerca).
function hasLabelMarker(fence) {
  return fence.firstContentLine.includes(REFERENCE_MARKER);
}

// isUnlabeledFence — CONTRACT_BLOCK_UNLABELED: cercas em linguagem de shell ficam
// isentas (podem ser só o comando a rodar); as demais precisam do rótulo.
function isUnlabeledFence(fence) {
  return !SHELL_FENCE_LANGS.includes(fence.lang) && !hasLabelMarker(fence);
}

// sameSignalSet — compara duas listas de sinais como conjunto (ordem não importa;
// cardinalidade importa). Usado por MAP_MISMATCH.
function sameSignalSet(a, b) {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, i) => value === sortedB[i]);
}

// resolveTaskDepth — nível/piso/strict "oficiais" de uma tarefa para as demais
// regras: sempre o DECLARADO na linha de profundidade (nunca o recomputado por
// decideLevel — o recomputo só alimenta LEVEL_MISMATCH, spec seção 4). Em plano
// legado força 'completo'/'completo'/false; tarefa sem linha de profundidade
// válida (ausente ou malformada) em plano não legado fica com level null.
function resolveTaskDepth(task, legacy) {
  if (legacy) return { level: 'completo', targetLevel: 'completo', strict: false };
  if (task.depth) {
    return { level: task.depth.level, targetLevel: task.depth.targetLevel, strict: task.depth.strict };
  }
  return { level: null, targetLevel: null, strict: false };
}

// checkPlan — roda as regras da spec sobre o plano já parseado (parsePlan) e
// devolve os achados ordenados por FINDING_CODES e, dentro do mesmo código, pela
// ordem das tarefas no plano.
export function checkPlan(markdown, options = {}) {
  const { depth = 'adaptive', requireMap = false, autonomy, endOfExecution = false } = options;

  if (!VALID_DEPTH_OPTIONS.includes(depth)) {
    throw new TypeError(`depth inválido: ${depth}`);
  }
  if (autonomy !== undefined && !VALID_AUTONOMY_OPTIONS.includes(autonomy)) {
    throw new TypeError(`autonomy inválida: ${autonomy}`);
  }

  const { map, tasks, headingIssues } = parsePlan(markdown);
  const legacy = tasks.every((t) => t.depthRaw === null) && map === null;
  const byId = new Map(tasks.map((t) => [t.id, t]));

  // Tarefa fora do plano (ex.: linha do mapa sem tarefa) ordena DEPOIS de todas as
  // tarefas reais. O índice é `tasks.length`, finito de propósito: com
  // POSITIVE_INFINITY, dois achados do mesmo código apontando para tarefas
  // inexistentes davam `Infinity - Infinity = NaN` no comparador de `raw.sort`, e
  // comparador que devolve NaN é comportamento indefinido pela spec da linguagem.
  function sortIndexFor(task) {
    if (task === null) return -1;
    const t = byId.get(task);
    return t ? t.index : tasks.length;
  }

  const raw = [];
  function add(code, task, message) {
    raw.push({ code, task, message, sortIndex: sortIndexFor(task) });
  }

  const mapOrRequired = Boolean(map) || requireMap;

  // MAP_REQUIRED
  if (requireMap && legacy) {
    add('MAP_REQUIRED', null, 'o mapa de profundidade é obrigatório e o plano é legado (sem mapa e sem linhas de profundidade)');
  }

  // TASK_HEADING_LEVEL
  if (mapOrRequired) {
    for (const issue of headingIssues) {
      add('TASK_HEADING_LEVEL', null, `cabeçalho de tarefa em nível inesperado (linha ${issue.line}): ${issue.text}`);
    }
  }

  // TASK_DUPLICATE_ID
  if (mapOrRequired) {
    const counts = new Map();
    for (const t of tasks) counts.set(t.id, (counts.get(t.id) || 0) + 1);
    for (const [id, count] of counts) {
      if (count >= 2) add('TASK_DUPLICATE_ID', id, `${id} aparece ${count} vezes no plano`);
    }
  }

  // MAP_PARTIAL
  if (!legacy) {
    for (const t of tasks) {
      if (t.depthRaw === null) add('MAP_PARTIAL', t.id, `${t.id} não tem linha de profundidade`);
    }
  }

  // MAP_MISSING
  if (map === null && tasks.some((t) => t.depthRaw !== null)) {
    add('MAP_MISSING', null, 'há tarefas com linha de profundidade mas o plano não tem "## Mapa de profundidade"');
  }

  // MAP_MISMATCH
  if (map) {
    const rowById = new Map(map.rows.map((r) => [r.task, r]));
    for (const row of map.rows) {
      if (!byId.has(row.task)) {
        add('MAP_MISMATCH', row.task, `linha do mapa de ${row.task} não corresponde a nenhuma tarefa do plano`);
      }
    }
    for (const t of tasks) {
      if (t.depthRaw === null) continue; // tarefa sem depthRaw não entra em MAP_MISMATCH
      const row = rowById.get(t.id);
      if (!row) {
        add('MAP_MISMATCH', t.id, `${t.id} tem linha de profundidade mas não tem linha no mapa`);
        continue;
      }
      const differs = t.depth === null || t.depth.levelText !== row.levelText || !sameSignalSet(t.depth.signals, row.signals);
      if (differs) {
        add('MAP_MISMATCH', t.id, `${t.id} difere entre a linha de profundidade e a linha do mapa`);
      }
    }
  }

  // MAP_NO_CONTEXT
  if (map && map.contextLine === null) {
    add('MAP_NO_CONTEXT', null, 'o mapa não tem "**Contexto da decisão:**"');
  }

  // MAP_NO_APPROVAL
  if (map && map.approvalLine === null) {
    add('MAP_NO_APPROVAL', null, 'o mapa não tem "**Aprovação do mapa:**"');
  }

  // MAP_NOT_APPROVED
  if (autonomy === 'supervised' && map && map.approvalLine !== null && !APPROVAL_RE.test(map.approvalLine)) {
    add('MAP_NOT_APPROVED', null, `aprovação do mapa fora do formato "usuário em AAAA-MM-DD": ${map.approvalLine}`);
  }

  const signalUnknownIds = new Set();

  // DEPTH_LINE_MALFORMED
  for (const t of tasks) {
    if (t.depthRaw !== null && t.depth === null) {
      add('DEPTH_LINE_MALFORMED', t.id, `linha de profundidade malformada em ${t.id}: ${t.depthRaw}`);
    }
  }

  // SIGNAL_UNKNOWN
  for (const t of tasks) {
    if (t.depth === null) continue;
    const { unknown } = signalsFromCodes(t.depth.signals);
    if (unknown.length > 0) {
      signalUnknownIds.add(t.id);
      add('SIGNAL_UNKNOWN', t.id, `${t.id} tem sinal fora do vocabulário: ${unknown.join(', ')}`);
    }
  }

  // LEVEL_MISMATCH — só quando a tarefa não tem SIGNAL_UNKNOWN.
  for (const t of tasks) {
    if (t.depth === null || signalUnknownIds.has(t.id)) continue;
    const { signals } = signalsFromCodes(t.depth.signals);
    const computed = decideLevel(signals);
    if (computed.level !== t.depth.level || computed.targetLevel !== t.depth.targetLevel || computed.strict !== t.depth.strict) {
      const strictText = computed.strict ? ', strict' : '';
      add(
        'LEVEL_MISMATCH',
        t.id,
        `${t.id} declara "${t.depth.levelText}" mas a regra calcula ${computed.level} (piso ${computed.targetLevel}${strictText})`,
      );
    }
  }

  // nível "oficial" de cada tarefa para as regras de contrato/esboço/full/fim
  const resolved = new Map(tasks.map((t) => [t.id, resolveTaskDepth(t, legacy)]));

  // CONTRACT_BLOCK_TOO_LONG / CONTRACT_BLOCK_UNLABELED / CONTRACT_STRICT_NO_EXAMPLE / CONTRACT_NO_TEST_CASES
  for (const t of tasks) {
    const r = resolved.get(t.id);
    if (r.level !== 'contrato') continue;

    for (const fence of t.fences) {
      if (fence.contentLines > 10) {
        add('CONTRACT_BLOCK_TOO_LONG', t.id, `bloco de código de ${t.id} tem ${fence.contentLines} linhas (máximo 10)`);
      }
      if (isUnlabeledFence(fence)) {
        add('CONTRACT_BLOCK_UNLABELED', t.id, `bloco de código sem rótulo em ${t.id} (lang: ${fence.lang || '—'})`);
      }
    }

    if (r.strict && !t.fences.some(hasLabelMarker)) {
      add('CONTRACT_STRICT_NO_EXAMPLE', t.id, `${t.id} é contrato strict mas não tem bloco de exemplo rotulado`);
    }

    if (t.testCases.length === 0) {
      add('CONTRACT_NO_TEST_CASES', t.id, `${t.id} é contrato mas não tem "**Casos de teste:**"`);
    }
  }

  // SKETCH_NO_GATE_REF / SKETCH_GATE_NOT_FOUND / SKETCH_REF_NOT_GATE / SKETCH_GATE_AFTER / SKETCH_HAS_BODY
  for (const t of tasks) {
    const r = resolved.get(t.id);
    if (r.level !== 'esboço') continue;

    if (t.unlockedBy.length === 0) {
      add('SKETCH_NO_GATE_REF', t.id, `${t.id} está em esboço mas não tem "**Destrava com:**"`);
    } else {
      if (t.unlockedBy.some((refId) => !byId.has(refId))) {
        add('SKETCH_GATE_NOT_FOUND', t.id, `${t.id} referencia uma tarefa de gate que não existe`);
      }
      if (t.unlockedBy.some((refId) => byId.has(refId) && byId.get(refId).gate === null)) {
        add('SKETCH_REF_NOT_GATE', t.id, `${t.id} referencia uma tarefa sem "**Gate:**"`);
      }
      if (
        t.unlockedBy.some((refId) => {
          const ref = byId.get(refId);
          return ref && ref.gate !== null && ref.index > t.index;
        })
      ) {
        add('SKETCH_GATE_AFTER', t.id, `${t.id} referencia um gate que vem depois dela no plano`);
      }
    }

    if (t.checkboxSteps > 0 || t.fences.length > 0) {
      add('SKETCH_HAS_BODY', t.id, `${t.id} está em esboço mas já tem passos ou blocos de código`);
    }
  }

  // DEPTH_FULL_VIOLATION
  if (depth === 'full' && !legacy) {
    for (const t of tasks) {
      const r = resolved.get(t.id);
      if (r.level !== 'completo') {
        add('DEPTH_FULL_VIOLATION', t.id, `${t.id} não está completo sob depth=full (nível: ${r.level ?? 'inválido'})`);
      }
    }
  }

  // SKETCH_AT_END_OF_EXECUTION
  if (endOfExecution) {
    for (const t of tasks) {
      const r = resolved.get(t.id);
      if (r.level === 'esboço') {
        add('SKETCH_AT_END_OF_EXECUTION', t.id, `${t.id} continua em esboço no fim da execução`);
      }
    }
  }

  raw.sort((a, b) => {
    const byCode = FINDING_CODES.indexOf(a.code) - FINDING_CODES.indexOf(b.code);
    if (byCode !== 0) return byCode;
    return a.sortIndex - b.sortIndex;
  });

  const findings = raw.map(({ code, task, message }) => ({ code, task, message }));

  const outTasks = tasks.map((t) => {
    const r = resolved.get(t.id);
    return {
      task: t.id,
      level: r.level,
      targetLevel: r.targetLevel,
      strict: r.strict,
      gate: t.gate !== null,
      unlockedBy: t.unlockedBy,
    };
  });

  return { legacy, tasks: outTasks, findings };
}

// planBlocks — divide as tarefas (em ordem) em blocos: um bloco fecha depois de uma
// tarefa com "**Gate:**" quando alguma tarefa em esboço (level 'esboço' — linha de
// profundidade malformada não conta como esboço) a cita em "**Destrava com:**", em
// qualquer posição do plano. Não valida nada disso (é papel de checkPlan), só corta.
export function planBlocks(markdown) {
  const { tasks } = parsePlan(markdown);

  const referencedGates = new Set();
  for (const t of tasks) {
    if (t.depth && t.depth.level === 'esboço') {
      for (const refId of t.unlockedBy) referencedGates.add(refId);
    }
  }

  const blocks = [];
  let current = [];
  for (const t of tasks) {
    current.push(t.id);
    if (t.gate !== null && referencedGates.has(t.id)) {
      blocks.push({ tasks: current, gate: t.id });
      current = [];
    }
  }
  if (current.length > 0) {
    blocks.push({ tasks: current, gate: null });
  }
  return blocks;
}
