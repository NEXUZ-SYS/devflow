// scripts/lib/plan-depth-check.mjs
// plan-depth-check — parser de plano PREVC (gramática da spec, seção 3).
// Lê o markdown do plano e devolve a estrutura de tarefas, o mapa de profundidade
// e problemas de cabeçalho. Não faz I/O (node:fs só nos testes/CLI).
// Zero deps — Node stdlib only. Sem regex com dois quantificadores ilimitados:
// cercas, linha de profundidade e linhas do mapa são varridas por caractere/split.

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
