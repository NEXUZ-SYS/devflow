# Profundidade adaptativa dos planos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **DevFlow workflow:** adaptive-plan-depth | **Scale:** MEDIUM | **Phase:** P→R

**Goal:** Cada tarefa do plano PREVC sai em completo, contrato ou esboço, decidido por regra determinística e conferido por um verificador de plano.

**Architecture:** Duas libs puras (`plan-depth.mjs` decide o nível; `plan-depth-check.mjs` lê, confere e divide o plano em blocos) com CLIs finos, um leitor novo no parser único do `.devflow.yaml`, extensões nas libs do orquestrador e reescrita das skills de fase para o fluxo 4a/4b/4c, execução em blocos e detalhamento pós-gate.

**Tech Stack:** Node.js (ESM, zero dependências), `node:test`, skills em Markdown.

**Spec:** `docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md` · **ADR:** `.context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md`

**Agents:** backend-specialist (libs e CLIs), documentation-writer (skills), test-writer (antes de cada implementação)

**Extensão do spec:** `planBlocks` e o subcomando `blocks` (Tasks 3 e 4). A fase E precisa saber onde cada bloco termina, e calcular isso em prosa seria a regra de ordem que o spec manda tirar da skill.

## Global Constraints

- Zero dependências: só Node stdlib. Nada em `package.json`.
- Testes com `node --test`. Unit em `tests/**` (fora de `tests/e2e` e `tests/integration`); E2E em `tests/e2e/*.e2e.test.mjs`.
- Arquivo de teste novo precisa de `git add` antes de rodar `bash tests/run-unit.sh` (a lista vem de `git ls-files`).
- `.devflow.yaml` só é lido por `scripts/lib/devflow-config.mjs` (ADR-011). Nada de grep/regex ad-hoc.
- `scripts/lib/devflow-config.mjs` não importa módulo novo (invariante de pureza em `tests/lib/devflow-config-pure.test.mjs`).
- Skill não chama lib com `node -e` interpolado (SI-1): toda função usada por skill tem subcomando de CLI.
- Texto de plano nunca é escrito como literal dentro de comando de shell.
- Vocabulário de níveis: `completo`, `contrato`, `esboço` (com `ç`; as libs do orquestrador normalizam para NFC).
- Códigos de sinais, na ordem canônica: `touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `declaredCriticality=alta`, `declaredCriticality=baixa`, `floor=contrato`, `floor=completo`, `definesSharedContract`, `blockedByGate`.
- Separadores da linha de profundidade: ` · ` (U+00B7) e ` → ` (U+2192), exatos.
- Testes existentes que não podem quebrar: `test-prevc-planning-step3.5`, `test-planning-required-signals`, `test-tdd-enforcement`, `test-existing-project-support` ("task group" e "agent annotation" continuam no `prevc-planning`), `test-skill-adr-refs`, `test-structural`, `tests/omp/test-phase-skills-roles`, `tests/omp/test-autonomous-loop-omp-branch`, `tests/omp/test-parallel-dispatch-omp-branch`, `tests/scripts/test-skill-node-clis`, `tests/skills/test-prevc-execution-security-escalation.sh`.
- `bash tests/run-lint.sh` roda o `test-weakening-guard`: não remover nem enfraquecer assert existente.
- Linha de base: `bash tests/run-unit.sh` → 2259 testes, 0 falhas.
- `requiredSignals: [unit, e2e, lint]`
- Fora deste plano: a validação com o plano real do projeto real é da fase V (spec, "Validação com evidência real").

## Mapa de profundidade

**Contexto da decisão:** 9 ADRs carregadas no Step 1 (002, 006, 007, 008, 009, 010, 011, 013, 014) mais a ADR-016; nenhum doc de knowledge (o repositório não tem as camadas `business/`, `product/` nem `operations/`)
**Aprovação do mapa:** usuário em 2026-09-16

| Tarefa | Nível | Sinais | Motivo |
|---|---|---|---|
| Task 1 | contrato (strict) | definesSharedContract | `decideLevel` e o CLI são consumidos pelas Tasks 3, 9 e 11 |
| Task 2 | contrato (strict) | definesSharedContract | `parsePlan` e `extractTask` são consumidos pelas Tasks 3 e 4 |
| Task 3 | contrato (strict) | definesSharedContract | os códigos de achado e `planBlocks` são consumidos pelas Tasks 4, 10 e 11 |
| Task 4 | contrato (strict) | definesSharedContract | o CLI `check`/`extract`/`blocks` é chamado pelas skills das Tasks 9 a 13 |
| Task 5 | contrato | — | leitor isolado, consumido só pela Task 9 |
| Task 6 | contrato | — | libs e CLIs de ondas, consumidos só pela Task 12 |
| Task 7 | completo | touchesCriticalGuardrail | o prompt carrega texto do plano que o shell não pode interpretar |
| Task 8 | contrato | — | gate: confirma no docs-mcp como o `ao spawn` recebe o prompt |
| Task 9 | contrato | — | texto de skill; comportamento coberto pelo teste de ligação e pelos testes existentes |
| Task 10 | contrato | — | ajustes de texto em skills sem fluxo novo |
| Task 11 | completo | subtleRuntimeSemantics | a ordem bloco → gate → detalhamento → aprovação é a própria correção |
| Task 12 | esboço → completo | touchesCriticalGuardrail, subtleRuntimeSemantics, blockedByGate | polling com três listas e prompt fora do shell dependem do resultado do gate |
| Task 13 | contrato | — | CHANGELOG e verificação final |

---

### Task 1: Lib e CLI de decisão de profundidade

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: `decideLevel` e o CLI são consumidos pelas Tasks 3, 9 e 11
**Tests:** unit + e2e

**Files:**
- Create: `scripts/lib/plan-depth.mjs`
- Create: `scripts/plan-depth-decision.mjs`
- Test: `tests/validation/test-plan-depth-decision.mjs`
- Test: `tests/e2e/plan-depth.e2e.test.mjs` (cria o arquivo; as Tasks 4 e 5 acrescentam blocos `describe`)

**Interfaces:**
- Produces: `export const LEVELS = ['completo', 'contrato', 'esboço']`
- Produces: `export const SIGNAL_CODES` — os 8 códigos das Global Constraints, na ordem canônica
- Produces: `export function decideLevel(signals = {}) → { level, targetLevel, strict, reasons }`
  - entrada: `touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `definesSharedContract`, `blockedByGate` (`boolean | undefined`); `declaredCriticality` (`'alta' | 'baixa' | undefined`); `floor` (`'contrato' | 'completo' | undefined`)
  - saída: `level: 'completo' | 'contrato' | 'esboço'`, `targetLevel: 'completo' | 'contrato'`, `strict: boolean`, `reasons: string[]`
  - regra (spec, seção 2): base `contrato` → `touchesCriticalGuardrail`, `subtleRuntimeSemantics` ou `declaredCriticality === 'alta'` sobem para `completo` → `floor` sobe até o piso → `definesSharedContract` liga `strict` → `blockedByGate` faz `level = 'esboço'`
  - `reasons`: códigos presentes na ordem canônica; `floor=<nível>` só quando o piso subiu o nível; `declaredCriticality=baixa` entra, mas nunca abaixa
- Produces: `export function signalsFromCodes(codes: string[]) → { signals: object, unknown: string[] }` — converte os códigos da linha de profundidade em entrada de `decideLevel`; `unknown` recebe código fora do vocabulário e o segundo valor conflitante (`declaredCriticality=alta` com `declaredCriticality=baixa`; `floor=contrato` com `floor=completo`)
- Erros da lib: `TypeError('sinal <nome> deve ser boolean')`, `TypeError('declaredCriticality inválido: <valor>')`, `TypeError('floor inválido: <valor>')`; `signalsFromCodes` com argumento não-array: `TypeError('codes deve ser array')`
- Produces (CLI `scripts/plan-depth-decision.mjs`, cabeçalho no estilo de `scripts/adr-decision.mjs`):
  - `decide --touches-critical-guardrail=BOOL --subtle-runtime-semantics=BOOL --defines-shared-contract=BOOL --blocked-by-gate=BOOL [--declared-criticality=alta|baixa] [--floor=contrato|completo]` → stdout `JSON.stringify(decideLevel(...))`
  - `batch` → stdin `[{ "task": string, "signals": { as 4 chaves booleanas obrigatórias, declaredCriticality?, floor? } }]` → stdout `[{ task, level, targetLevel, strict, reasons }]`
  - exit 0 em sucesso; exit 2 com mensagem em stderr para: subcomando ausente ou desconhecido, flag booleana ausente, flag desconhecida, valor diferente de `true`/`false`, JSON inválido ou não-array, item sem `task` string, `signals` sem uma das 4 chaves booleanas, `TypeError` da lib

```js
// referência — não é a implementação
import { decideLevel } from './lib/plan-depth.mjs';
decideLevel({ touchesCriticalGuardrail: true, blockedByGate: true });
// → { level: 'esboço', targetLevel: 'completo', strict: false,
//     reasons: ['touchesCriticalGuardrail', 'blockedByGate'] }
```

**Casos de teste:**
- `sem sinais → contrato` — entrada: `{}` → esperado: `{ level: 'contrato', targetLevel: 'contrato', strict: false, reasons: [] }`
- `guardrail crítico sobe` — entrada: `{ touchesCriticalGuardrail: true }` → esperado: `level: 'completo'`, `reasons: ['touchesCriticalGuardrail']`
- `semântica sutil sobe` — entrada: `{ subtleRuntimeSemantics: true }` → esperado: `level: 'completo'`
- `criticidade alta sobe` — entrada: `{ declaredCriticality: 'alta' }` → esperado: `level: 'completo'`, `reasons: ['declaredCriticality=alta']`
- `criticidade baixa não abaixa` — entrada: `{ touchesCriticalGuardrail: true, declaredCriticality: 'baixa' }` → esperado: `level: 'completo'` e `reasons` contém `declaredCriticality=baixa`
- `contrato compartilhado liga strict sem subir` — entrada: `{ definesSharedContract: true }` → esperado: `level: 'contrato'`, `strict: true`
- `gate guarda o nível` — entrada: `{ blockedByGate: true, subtleRuntimeSemantics: true }` → esperado: `level: 'esboço'`, `targetLevel: 'completo'`
- `floor sobe e aparece em reasons` — entrada: `{ floor: 'completo' }` → esperado: `level: 'completo'`, `reasons: ['floor=completo']`
- `floor que não sobe não aparece` — entrada: `{ floor: 'contrato' }` e `{ touchesCriticalGuardrail: true, floor: 'completo' }` → esperado: `reasons: []` e `reasons: ['touchesCriticalGuardrail']`
- `ordem canônica de reasons` — entrada: os 4 booleanos `true` e `declaredCriticality: 'alta'` → esperado: `['touchesCriticalGuardrail', 'subtleRuntimeSemantics', 'declaredCriticality=alta', 'definesSharedContract', 'blockedByGate']`
- `invariantes nas 48 combinações` — entrada: laço sobre 4 booleanos × `declaredCriticality ∈ {undefined, 'baixa', 'alta'}` → esperado, em cada combinação: `targetLevel` igual com e sem `blockedByGate`; nível com `'baixa'` igual ao nível com `undefined`; `level` igual com e sem `definesSharedContract`; `reasons.length > 0` sempre que `targetLevel === 'completo'`
- `floor nunca baixa` — entrada: as 48 combinações × `floor ∈ {'contrato', 'completo'}` → esperado: `targetLevel` com `floor` ≥ `targetLevel` sem `floor` e ≥ `floor` (ordem `contrato` < `completo`)
- `entradas inválidas lançam TypeError` — entrada: `{ blockedByGate: 'true' }`, `{ declaredCriticality: 'media' }`, `{ floor: 'esboço' }` → esperado: `TypeError`
- `signalsFromCodes converte` — entrada: `['touchesCriticalGuardrail', 'floor=completo']` → esperado: `{ signals: { touchesCriticalGuardrail: true, floor: 'completo' }, unknown: [] }`
- `signalsFromCodes aponta desconhecido e conflito` — entrada: `['foo', 'declaredCriticality=alta', 'declaredCriticality=baixa']` → esperado: `unknown` é `['foo', 'declaredCriticality=baixa']`
- (E2E) `decide imprime JSON` — entrada: `decide` com `--touches-critical-guardrail=true` e as outras 3 flags `false` → esperado: exit 0 e `JSON.parse(stdout).level === 'completo'`
- (E2E) `flag ausente sai com 2` — entrada: `decide` sem `--blocked-by-gate` → esperado: exit 2 e stderr contém `blocked-by-gate`
- (E2E) `flag digitada errado sai com 2` — entrada: `--touches-critical=true` no lugar de `--touches-critical-guardrail=true` → esperado: exit 2
- (E2E) `batch` — entrada (stdin): 2 itens válidos com `task` `Task 1` e `Task 2` → esperado: exit 0 e array de 2 itens com `task` preservado
- (E2E) `batch com chave ausente sai com 2` — entrada: item sem `subtleRuntimeSemantics` → esperado: exit 2
- (E2E) `subcomando desconhecido sai com 2` — entrada: `foo` → esperado: exit 2

**Aceite:**
- `scripts/lib/plan-depth.mjs` não importa nada.
- Os testes E2E usam `spawnSync('node', [...], { input, encoding: 'utf8' })` e sempre passam `input` (evita travar em stdin).

- [ ] **Step 1: Escrever os casos unit** em `tests/validation/test-plan-depth-decision.mjs` e dar `git add` no arquivo
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-decision.mjs
```

Esperado: FAIL, `Cannot find module` para `scripts/lib/plan-depth.mjs`

- [ ] **Step 3: Implementar `scripts/lib/plan-depth.mjs`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Escrever os casos E2E** em `tests/e2e/plan-depth.e2e.test.mjs`, dentro de `describe('plan-depth-decision CLI')`, e dar `git add`
- [ ] **Step 6: Rodar e confirmar a falha**

```bash
node --test tests/e2e/plan-depth.e2e.test.mjs
```

Esperado: FAIL, o script `scripts/plan-depth-decision.mjs` não existe

- [ ] **Step 7: Implementar `scripts/plan-depth-decision.mjs`**
- [ ] **Step 8: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 9: Commit**

```bash
git add scripts/lib/plan-depth.mjs scripts/plan-depth-decision.mjs tests/validation/test-plan-depth-decision.mjs tests/e2e/plan-depth.e2e.test.mjs
git commit -m "feat(plan-depth): lib e CLI de decisão de profundidade"
```

### Task 2: Parser de plano

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: `parsePlan` e `extractTask` são consumidos pelas Tasks 3 e 4
**Tests:** unit

**Files:**
- Create: `scripts/lib/plan-depth-check.mjs`
- Test: `tests/lib/test-plan-depth-check.mjs`
- Create: `tests/fixtures/plan-depth/valid-adaptive.md`, `tests/fixtures/plan-depth/legacy.md`, `tests/fixtures/plan-depth/nested-fence.md`

**Interfaces:**
- Consumes: nada (a Task 3 importa `plan-depth.mjs` neste mesmo arquivo)
- Produces: `export function parsePlan(markdown: string) → { map, tasks, headingIssues }`
  - `map: null | { contextLine: string | null, approvalLine: string | null, rows: MapRow[] }` — seção `## Mapa de profundidade` até o próximo `## ` fora de cerca; `contextLine`/`approvalLine` são o texto após `**Contexto da decisão:** ` e `**Aprovação do mapa:** `
  - `MapRow = { task: string, levelText: string, signals: string[], motivo: string }` — linhas `| Task <id> | … | … | … |`; célula `—` vira `[]`; sinais separados por `, `
  - `tasks: Task[]`, com `Task = { id, title, index, startLine, endLine, depth, depthRaw, gate, unlockedBy, gateResult, testCases, checkboxSteps, fences }`
    - `id: string` (`'Task 7b'`), `title: string`, `index: number` (0-based), `startLine`/`endLine: number` (1-based, inclusivos)
    - `depth: null | { level, targetLevel, strict, levelText, signals: string[], motivo: string }`
    - `depthRaw: string | null` — a linha `**Profundidade:** …` inteira quando existe, válida ou não
    - `gate: string | null`, `unlockedBy: string[]`, `gateResult: null | { status: 'aprovado' | 'reprovado', summary: string }`
    - `testCases: string[]` — itens `- ` contíguos logo abaixo de `**Casos de teste:**`
    - `checkboxSteps: number` — linhas `- [ ]` ou `- [x]` fora de cerca
    - `fences: { lang: string, contentLines: number, firstContentLine: string }[]`
  - `headingIssues: { line: number, text: string }[]` — `## Task <id>:` ou `#### Task <id>:` fora de cerca
- Produces: `export function extractTask(markdown: string, taskId: string) → string | null` — linhas `startLine..endLine` unidas por `\n`
- Erros: `TypeError('markdown deve ser string')` em `parsePlan` e `extractTask`
- Gramática (spec, seção 3):
  - tarefa: `^### Task ([A-Za-z0-9.]+): (.+)$` fora de cerca; termina antes do próximo cabeçalho `#`, `##` ou `###` fora de cerca, ou no fim do texto
  - linha de profundidade: `**Profundidade:** <nível> · sinais: <códigos | —> · motivo: <texto>`, com `<nível>` casando `^(completo|contrato|esboço → (completo|contrato))( \(strict\))?$`; qualquer outra forma deixa `depth: null` e `depthRaw` preenchido
  - `**Destrava com:** Task 2, Task 5` → `['Task 2', 'Task 5']`; `**Resultado do gate:** aprovado — <resumo>`
  - cercas (CommonMark): abertura `` ^ {0,3}(`{3,}|~{3,})(.*)$ ``, com info string sem crase quando a cerca é de crases; fecha com o mesmo caractere, comprimento ≥ ao da abertura e só espaços depois; cerca sem fechamento vai até o fim; `lang` é a primeira palavra da info string; linhas de cerca não contam em `contentLines`; nada dentro de cerca é interpretado

```js
// referência — não é a implementação
const plan = parsePlan(readFileSync('tests/fixtures/plan-depth/valid-adaptive.md', 'utf8'));
plan.tasks.find((t) => t.id === 'Task 3').depth;
// → { level: 'esboço', targetLevel: 'completo', strict: false, levelText: 'esboço → completo',
//     signals: ['touchesCriticalGuardrail', 'blockedByGate'], motivo: 'isolamento por tenant' }
```

**Fixtures:**

| Arquivo | Conteúdo |
|---|---|
| `valid-adaptive.md` | Cabeçalho; mapa com `**Contexto da decisão:** 1 ADR`, `**Aprovação do mapa:** usuário em 2026-09-16` e 4 linhas; `Task 1` contrato (strict) `definesSharedContract` com bloco `ts` rotulado de 3 linhas, `**Casos de teste:**` com 2 itens, bloco `bash` de 1 linha e 3 passos com checkbox; `Task 2` contrato `—` com `**Gate:** versão X funciona`, 1 caso de teste e 2 passos; `Task 3` esboço → completo `touchesCriticalGuardrail, blockedByGate` com `**Destrava com:** Task 2`, `**Objetivo:**` e `**Entregável:**`; `Task 4` completo `subtleRuntimeSemantics` com bloco `js` de 15 linhas e passos |
| `legacy.md` | `### Task 1:` e `### Task 2:` com código e passos, sem mapa nem linha de profundidade, e um `## Task 3:` |
| `nested-fence.md` | Igual a `valid-adaptive.md`, com um bloco de 4 crases (`markdown`) na `Task 1`, primeira linha `<!-- referência — não é a implementação -->`, 6 linhas de conteúdo incluindo uma cerca de 3 crases e a linha `### Task 99: falsa` |

**Casos de teste:**
- `acha as tarefas na ordem` — entrada: `valid-adaptive.md` → esperado: ids `['Task 1', 'Task 2', 'Task 3', 'Task 4']` e `index` 0 a 3
- `lê o mapa` — entrada: `valid-adaptive.md` → esperado: `map.approvalLine === 'usuário em 2026-09-16'`, 4 `rows` e `rows[2].signals` igual a `['touchesCriticalGuardrail', 'blockedByGate']`
- `lê a linha de profundidade` — entrada: `valid-adaptive.md` → esperado: `Task 1` com `strict: true`; `Task 3` com `level: 'esboço'` e `targetLevel: 'completo'`
- `travessão vira lista vazia` — entrada: `**Profundidade:** contrato · sinais: — · motivo: x` → esperado: `signals: []`
- `separador errado é malformado` — entrada: `**Profundidade:** contrato | sinais: — | motivo: x` → esperado: `depth: null` e `depthRaw` preenchido
- `seta ASCII é malformada` — entrada: nível `esboço -> completo` → esperado: `depth: null`
- `gate, destrava e resultado` — entrada: tarefa com `**Gate:** v`, `**Destrava com:** Task 2, Task 5` e `**Resultado do gate:** reprovado — versão incompatível` → esperado: `gate: 'v'`, `unlockedBy: ['Task 2', 'Task 5']`, `gateResult: { status: 'reprovado', summary: 'versão incompatível' }`
- `ids alfanuméricos` — entrada: `### Task 7b: x`, `### Task A0: y`, `### Task 1.4: z` → esperado: ids `Task 7b`, `Task A0` e `Task 1.4`
- `cerca aninhada não vaza` — entrada: `nested-fence.md` → esperado: nenhuma tarefa `Task 99` e o bloco de 4 crases com `contentLines: 6`
- `cerca de til` — entrada: bloco `~~~` contendo uma linha de 3 crases → esperado: o bloco fecha só no `~~~`
- `cerca sem fechamento vai até o fim` — entrada: `### Task 1: a`, uma cerca de 3 crases sem fechamento e depois `### Task 2: b` → esperado: 1 tarefa
- `cabeçalho em nível errado` — entrada: `legacy.md` → esperado: `headingIssues` com 1 item cujo `text` começa com `## Task 3:`
- `conta passos` — entrada: `valid-adaptive.md` → esperado: `Task 3.checkboxSteps === 0` e `Task 1.checkboxSteps === 3`
- `extractTask` — entrada: `valid-adaptive.md` com `'Task 3'` e com `'Task 9'` → esperado: texto que começa com `### Task 3:` e não contém `### Task 4`; e `null`
- `entrada não-string` — entrada: `parsePlan(undefined)` → esperado: `TypeError`

**Aceite:**
- O módulo não faz I/O (`node:fs` só nos testes).
- `parsePlan` não lança para nenhuma string.

- [ ] **Step 1: Criar as 3 fixtures e escrever os casos** em `tests/lib/test-plan-depth-check.mjs`; `git add` nos arquivos novos
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/lib/test-plan-depth-check.mjs
```

Esperado: FAIL, `Cannot find module` para `scripts/lib/plan-depth-check.mjs`

- [ ] **Step 3: Implementar `parsePlan` e `extractTask`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Commit**

```bash
git add scripts/lib/plan-depth-check.mjs tests/lib/test-plan-depth-check.mjs tests/fixtures/plan-depth/
git commit -m "feat(plan-depth): parser de plano com cercas CommonMark"
```

### Task 3: Regras do verificador e blocos

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: os códigos de achado e `planBlocks` são consumidos pelas Tasks 4, 10 e 11
**Tests:** unit

**Files:**
- Modify: `scripts/lib/plan-depth-check.mjs`
- Test: `tests/lib/test-plan-depth-check.mjs`
- Create: fixtures da tabela "Fixtures por código" em `tests/fixtures/plan-depth/`

**Interfaces:**
- Consumes: `decideLevel`, `signalsFromCodes` (Task 1); `parsePlan` (Task 2)
- Produces: `export const FINDING_CODES` — os 22 códigos da tabela "Regras", nessa ordem
- Produces: `export function checkPlan(markdown, { depth = 'adaptive', requireMap = false, autonomy, endOfExecution = false } = {}) → { legacy, tasks, findings }`
  - `legacy: boolean` — nenhuma tarefa com `depthRaw` e `map === null`
  - `tasks: { task, level, targetLevel, strict, gate: boolean, unlockedBy: string[] }[]` — em plano legado, `level` e `targetLevel` valem `'completo'` e `strict` vale `false`; tarefa sem `depth` válido em plano não legado tem `level: null`
  - `findings: { code: string, task: string | null, message: string }[]`, na ordem de `FINDING_CODES` e depois das tarefas
  - `TypeError('depth inválido: <valor>')` e `TypeError('autonomy inválida: <valor>')`
- Produces: `export function planBlocks(markdown) → { tasks: string[], gate: string | null }[]` — percorre as tarefas em ordem e fecha um bloco depois de cada tarefa com `**Gate:**` que tenha ao menos uma tarefa em esboço com o id dela em `**Destrava com:**`; `gate` é o id dessa tarefa e `null` no último bloco; sem esboço, um bloco só

**Regras:**

| Código | Dispara quando | `task` |
|---|---|---|
| `MAP_REQUIRED` | `requireMap` e `legacy` | `null` |
| `TASK_HEADING_LEVEL` | (`map` existe ou `requireMap`) para cada item de `headingIssues` | `null` |
| `MAP_PARTIAL` | não legado e a tarefa não tem `depthRaw` | id |
| `MAP_MISSING` | alguma tarefa tem `depthRaw` e `map === null` | `null` |
| `MAP_MISMATCH` | `map` existe e: linha do mapa sem tarefa, tarefa com `depth` sem linha no mapa, `levelText` diferente ou conjunto de sinais diferente | id |
| `MAP_NO_CONTEXT` | `map` existe sem `contextLine` | `null` |
| `MAP_NO_APPROVAL` | `map` existe sem `approvalLine` | `null` |
| `MAP_NOT_APPROVED` | `autonomy === 'supervised'` e `approvalLine` não casa `^usuário em \d{4}-\d{2}-\d{2}$` | `null` |
| `DEPTH_LINE_MALFORMED` | `depthRaw` presente e `depth === null` | id |
| `SIGNAL_UNKNOWN` | `signalsFromCodes(depth.signals).unknown` não vazio | id |
| `LEVEL_MISMATCH` | sem `SIGNAL_UNKNOWN` e `decideLevel` difere em `level`, `targetLevel` ou `strict` | id |
| `CONTRACT_BLOCK_TOO_LONG` | tarefa em contrato com cerca de `contentLines > 10` | id |
| `CONTRACT_BLOCK_UNLABELED` | tarefa em contrato com cerca cuja `lang` não é `bash`, `sh`, `shell`, `zsh` nem `console` e cuja `firstContentLine` não contém `referência — não é a implementação` | id |
| `CONTRACT_STRICT_NO_EXAMPLE` | tarefa em contrato `strict` sem cerca com o rótulo | id |
| `CONTRACT_NO_TEST_CASES` | tarefa em contrato com `testCases.length === 0` | id |
| `SKETCH_NO_GATE_REF` | tarefa em esboço com `unlockedBy.length === 0` | id |
| `SKETCH_GATE_NOT_FOUND` | id de `unlockedBy` sem tarefa | id |
| `SKETCH_REF_NOT_GATE` | tarefa referida em `unlockedBy` sem `gate` | id |
| `SKETCH_GATE_AFTER` | tarefa referida com `index` maior que o da tarefa em esboço | id |
| `SKETCH_HAS_BODY` | tarefa em esboço com `checkboxSteps > 0` ou `fences.length > 0` | id |
| `DEPTH_FULL_VIOLATION` | `depth === 'full'`, não legado e tarefa com `level !== 'completo'` | id |
| `SKETCH_AT_END_OF_EXECUTION` | `endOfExecution` e tarefa com `level === 'esboço'` | id |

Plano legado só pode gerar `MAP_REQUIRED` e `TASK_HEADING_LEVEL`.

```js
// referência — não é a implementação
const r = checkPlan(md, { requireMap: true, autonomy: 'supervised' });
r.findings.map((f) => `${f.code} ${f.task ?? ''}`); // [] num plano válido
planBlocks(md); // [{ tasks: ['Task 1', 'Task 2'], gate: 'Task 2' }, { tasks: ['Task 3', 'Task 4'], gate: null }]
```

**Fixtures por código** (cada uma é `valid-adaptive.md` com a mudança indicada):

| Arquivo | Mudança | Código |
|---|---|---|
| `task-heading-level.md` | acrescenta `## Task 5: x` | `TASK_HEADING_LEVEL` |
| `map-partial.md` | remove a linha de profundidade da `Task 4` | `MAP_PARTIAL` |
| `map-missing.md` | remove a seção do mapa | `MAP_MISSING` |
| `map-mismatch.md` | mapa diz `contrato` para a `Task 4` | `MAP_MISMATCH` |
| `map-no-context.md` | remove `**Contexto da decisão:**` | `MAP_NO_CONTEXT` |
| `map-no-approval.md` | remove `**Aprovação do mapa:**` | `MAP_NO_APPROVAL` |
| `map-not-approved.md` | aprovação `dispensada (assisted) — revisada na fase R` (usar `autonomy: 'supervised'`) | `MAP_NOT_APPROVED` |
| `depth-line-malformed.md` | `Task 4` com `|` no lugar de ` · ` | `DEPTH_LINE_MALFORMED` (e `MAP_MISMATCH`) |
| `signal-unknown.md` | `Task 4` e mapa com sinal `racecondition` | `SIGNAL_UNKNOWN` |
| `level-mismatch.md` | `Task 4` e mapa com `contrato · sinais: touchesCriticalGuardrail` | `LEVEL_MISMATCH` |
| `contract-block-too-long.md` | bloco `ts` da `Task 1` com 11 linhas | `CONTRACT_BLOCK_TOO_LONG` |
| `contract-block-ten-lines.md` | bloco `ts` da `Task 1` com 10 linhas | nenhum |
| `contract-block-unlabeled.md` | bloco `ts` extra sem rótulo na `Task 2` | `CONTRACT_BLOCK_UNLABELED` |
| `contract-strict-no-example.md` | remove o rótulo do bloco `ts` da `Task 1` | `CONTRACT_STRICT_NO_EXAMPLE` (e `CONTRACT_BLOCK_UNLABELED`) |
| `contract-no-test-cases.md` | remove `**Casos de teste:**` da `Task 2` | `CONTRACT_NO_TEST_CASES` |
| `sketch-no-gate-ref.md` | remove `**Destrava com:**` da `Task 3` | `SKETCH_NO_GATE_REF` |
| `sketch-gate-not-found.md` | `**Destrava com:** Task 9` | `SKETCH_GATE_NOT_FOUND` |
| `sketch-ref-not-gate.md` | `**Destrava com:** Task 1` | `SKETCH_REF_NOT_GATE` |
| `sketch-gate-after.md` | `**Gate:**` passa da `Task 2` para a `Task 4` e `**Destrava com:** Task 4` | `SKETCH_GATE_AFTER` |
| `sketch-has-body.md` | acrescenta `- [ ] Step 1: x` na `Task 3` | `SKETCH_HAS_BODY` |

**Casos de teste:**
- `plano válido não gera achado` — entrada: `valid-adaptive.md` com `{ requireMap: true, autonomy: 'supervised' }` → esperado: `legacy: false` e `findings: []`
- `legado passa sem requireMap` — entrada: `legacy.md` com `{}` → esperado: `legacy: true`, `findings: []` e todos os níveis `completo`
- `legado com requireMap` — entrada: `legacy.md` com `{ requireMap: true }` → esperado: códigos `MAP_REQUIRED` e `TASK_HEADING_LEVEL`
- `uma fixture por código` — entrada: cada linha da tabela "Fixtures por código" → esperado: o conjunto de códigos de `findings` é exatamente o da coluna "Código"
- `depth full` — entrada: `valid-adaptive.md` com `{ depth: 'full' }` → esperado: `DEPTH_FULL_VIOLATION` para `Task 1`, `Task 2` e `Task 3`
- `fim da execução` — entrada: `valid-adaptive.md` com `{ endOfExecution: true }` → esperado: `SKETCH_AT_END_OF_EXECUTION` só para `Task 3`
- `sinais em outra ordem` — entrada: `valid-adaptive.md` com `blockedByGate, touchesCriticalGuardrail` na `Task 3` e no mapa → esperado: `findings: []`
- `cerca aninhada não gera falso achado` — entrada: `nested-fence.md` com `{ requireMap: true }` → esperado: `findings: []`
- `tarefa detalhada com floor` — entrada: `valid-adaptive.md` com a `Task 3` reescrita como `completo · sinais: floor=completo` e com passos → esperado: `findings: []`
- `opções inválidas` — entrada: `{ depth: 'raso' }` e `{ autonomy: 'robo' }` → esperado: `TypeError`
- `planBlocks com gate` — entrada: `valid-adaptive.md` → esperado: `[{ tasks: ['Task 1', 'Task 2'], gate: 'Task 2' }, { tasks: ['Task 3', 'Task 4'], gate: null }]`
- `planBlocks sem esboço` — entrada: `legacy.md` → esperado: um bloco com todas as tarefas e `gate: null`
- `gate sem dependente em esboço não corta` — entrada: a fixture do caso `tarefa detalhada com floor` → esperado: um bloco só
- `todo código coberto` — entrada: `FINDING_CODES` → esperado: cada código aparece em ao menos um caso acima

**Aceite:**
- `checkPlan` e `planBlocks` não lançam para nenhuma string de markdown (só `checkPlan` com opções inválidas).

- [ ] **Step 1: Criar as fixtures por código e escrever os casos**; `git add` nas fixtures novas
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/lib/test-plan-depth-check.mjs
```

Esperado: FAIL, `checkPlan is not a function`

- [ ] **Step 3: Implementar `FINDING_CODES`, `checkPlan` e `planBlocks`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Commit**

```bash
git add scripts/lib/plan-depth-check.mjs tests/lib/test-plan-depth-check.mjs tests/fixtures/plan-depth/
git commit -m "feat(plan-depth): regras do verificador e cálculo de blocos"
```

### Task 4: CLI do verificador

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: o CLI `check`/`extract`/`blocks` é chamado pelas skills das Tasks 9 a 13
**Tests:** e2e

**Files:**
- Create: `scripts/plan-depth-check.mjs`
- Test: `tests/e2e/plan-depth.e2e.test.mjs` (novo `describe('plan-depth-check CLI')`)

**Interfaces:**
- Consumes: `checkPlan`, `planBlocks` (Task 3); `extractTask` (Task 2)
- Produces (CLI, `#!/usr/bin/env node`, cabeçalho de uso no estilo de `scripts/adr-decision.mjs`):
  - `check <plano.md> [--depth=adaptive|full] [--require-map] [--autonomy=supervised|assisted|autonomous] [--end-of-execution]` → stdout `JSON.stringify(checkPlan(...))`; exit 0 sem achados, 1 com achados
  - `extract <plano.md> <taskId>` → stdout corpo da tarefa com `\n` final; exit 0; exit 1 com `tarefa não encontrada: <taskId>` em stderr
  - `blocks <plano.md>` → stdout `JSON.stringify(planBlocks(...))`; exit 0
  - exit 2 com mensagem em stderr: subcomando ausente ou desconhecido, caminho ausente, arquivo ilegível ou maior que 1 MiB, flag desconhecida, `--depth` ou `--autonomy` inválido, `extract` sem `taskId`

```bash
# referência — não é a implementação
node scripts/plan-depth-check.mjs check "$PLANO" --require-map --autonomy=supervised
node scripts/plan-depth-check.mjs extract "$PLANO" "Task 4"
node scripts/plan-depth-check.mjs blocks "$PLANO"
```

**Casos de teste:**
- `check válido sai com 0` — entrada: `check valid-adaptive.md --require-map --autonomy=supervised` → esperado: exit 0 e `JSON.parse(stdout).findings` vazio
- `check com achado sai com 1` — entrada: `check level-mismatch.md` → esperado: exit 1 e `findings[0].code === 'LEVEL_MISMATCH'`
- `require-map em legado` — entrada: `check legacy.md --require-map` → esperado: exit 1 e código `MAP_REQUIRED`
- `depth full` — entrada: `check valid-adaptive.md --depth=full` → esperado: exit 1 e código `DEPTH_FULL_VIOLATION`
- `fim da execução` — entrada: `check valid-adaptive.md --end-of-execution` → esperado: exit 1 e código `SKETCH_AT_END_OF_EXECUTION`
- `extract` — entrada: `extract valid-adaptive.md "Task 3"` → esperado: exit 0 e stdout começa com `### Task 3:`
- `extract inexistente` — entrada: `extract valid-adaptive.md "Task 9"` → esperado: exit 1
- `blocks` — entrada: `blocks valid-adaptive.md` → esperado: exit 0 e 2 blocos
- `uso errado sai com 2` — entrada: sem argumentos; `check` sem caminho; `check valid-adaptive.md --autonomy=robo`; `check valid-adaptive.md --foo`; `check /nao/existe.md`; `extract valid-adaptive.md` → esperado: exit 2 em todos

**Aceite:**
- stdout de `check` e `blocks` é sempre JSON válido quando o exit é 0 ou 1.

- [ ] **Step 1: Escrever os casos** no `describe('plan-depth-check CLI')`
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/e2e/plan-depth.e2e.test.mjs
```

Esperado: FAIL nos casos do CLI do verificador (script inexistente)

- [ ] **Step 3: Implementar `scripts/plan-depth-check.mjs`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Commit**

```bash
git add scripts/plan-depth-check.mjs tests/e2e/plan-depth.e2e.test.mjs
git commit -m "feat(plan-depth): CLI check, extract e blocks"
```

### Task 5: `planning.depth` no parser único

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: leitor isolado, consumido só pela Task 9
**Tests:** unit + e2e

**Files:**
- Modify: `scripts/lib/devflow-config.mjs` (função nova ao lado de `readStandardsMaterialize`; ramo novo em `main()`; linha de uso no `else` final e no comentário do topo)
- Test: `tests/lib/test-devflow-config-planning-depth.mjs`
- Test: `tests/e2e/plan-depth.e2e.test.mjs` (novo `describe('devflow-config read-planning-depth')`)

**Interfaces:**
- Consumes: `readBlockField` (mesmo arquivo)
- Produces: `export function readPlanningDepth(src) → { depth: 'adaptive' | 'full', unknownValue: string | null }` — `readBlockField(src, 'planning', 'depth')`, remove um par de aspas simples ou duplas em volta do valor, trata vazio como ausente; ausente ou `adaptive` → `adaptive`; `full` → `full`; outro valor → `full` com `unknownValue`
- Produces (CLI): `devflow-config.mjs read-planning-depth <path>` → stdout `adaptive\n` ou `full\n`; com `unknownValue`, stderr `aviso: planning.depth "<valor>" desconhecido; usando full\n`; arquivo ausente ou ilegível → `adaptive`; exit 0 sempre

**Casos de teste:**
- `bloco ausente` — entrada: YAML só com `git:` → esperado: `{ depth: 'adaptive', unknownValue: null }`
- `bloco sem a chave` — entrada: `planning:\n  outro: x\n` → esperado: `depth: 'adaptive'`
- `valor vazio` — entrada: `planning:\n  depth:\n` → esperado: `depth: 'adaptive'`, `unknownValue: null`
- `adaptive` — entrada: `planning:\n  depth: adaptive\n` → esperado: `depth: 'adaptive'`
- `full com comentário` — entrada: `planning:\n  depth: full  # escape\n` → esperado: `{ depth: 'full', unknownValue: null }`
- `aspas` — entrada: `depth: "adaptive"` e `depth: 'full'` → esperado: `adaptive` e `full`, sem `unknownValue`
- `desconhecido` — entrada: `depth: completo` → esperado: `{ depth: 'full', unknownValue: 'completo' }`
- `chave em outro bloco` — entrada: `git:\n  depth: full\n` → esperado: `depth: 'adaptive'`
- `entrada não-string` — entrada: `undefined` → esperado: `depth: 'adaptive'`
- (E2E) `full` — entrada: `.devflow.yaml` com `depth: full` num diretório de `mkdtempSync` → esperado: stdout `full`, stderr vazio, exit 0
- (E2E) `desconhecido` — entrada: `depth: raso` → esperado: stdout `full`, stderr contém `aviso`, exit 0
- (E2E) `arquivo ausente` — entrada: caminho inexistente → esperado: stdout `adaptive`, exit 0

**Aceite:**
- `tests/lib/devflow-config-pure.test.mjs` e `tests/lib/devflow-config-parity.test.mjs` continuam passando.

- [ ] **Step 1: Escrever os casos unit** e dar `git add` no arquivo novo
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/lib/test-devflow-config-planning-depth.mjs
```

Esperado: FAIL, `readPlanningDepth` não é exportado

- [ ] **Step 3: Implementar `readPlanningDepth`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Escrever os casos E2E e confirmar a falha** com `node --test tests/e2e/plan-depth.e2e.test.mjs`
- [ ] **Step 6: Implementar o ramo `read-planning-depth` e confirmar PASS** no mesmo comando, mais `node --test tests/lib/devflow-config-pure.test.mjs tests/lib/devflow-config-parity.test.mjs`
- [ ] **Step 7: Commit**

```bash
git add scripts/lib/devflow-config.mjs tests/lib/test-devflow-config-planning-depth.mjs tests/e2e/plan-depth.e2e.test.mjs
git commit -m "feat(config): planning.depth no parser único"
```

### Task 6: Ondas do orquestrador com esboço e gate

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: libs e CLIs de ondas, consumidos só pela Task 12
**Tests:** unit

**Files:**
- Modify: `scripts/lib/orchestrator-waves.mjs`
- Modify: `scripts/lib/orchestrator-dispatch.mjs`
- Test: `tests/orchestrator/orchestrator-waves.test.mjs` (casos novos; os `it` atuais ficam intactos)
- Test: `tests/scripts/test-skill-node-clis.mjs` (casos novos)

**Interfaces:**
- Produces: `readyStories(stories, doneIds, inFlightIds, maxWidth = Infinity) → string[]` — assinatura mantida; passa a excluir stories com `depth` `esboço` e com `gate: true`
- Produces: `export function readyGates(stories, doneIds, inFlightIds) → string[]` — `gate: true`, `depth` diferente de `esboço`, fora de `doneIds` e de `inFlightIds`, todas as dependências em `doneIds`; sem limite de largura
- Produces: `export function storiesToDetail(stories, doneIds) → string[]` — `depth` `esboço`, fora de `doneIds`, todas as dependências em `doneIds`
- As três validam antes de filtrar, só as stories com `depth` definido: `depth` normalizado para NFC fora de `completo`, `contrato` e `esboço` → `Error('depth inválido na story <id>: <valor>')`; dependência para id inexistente → `Error('story <id> depende de id inexistente: <dep>')`. Stories sem `depth` mantêm o descarte silencioso de hoje.
- `stories` continuam no formato normalizado (`depends_on`).
- Produces (CLI em `orchestrator-dispatch.mjs`, JSON por stdin, SI-1): `ready` ← `{ stories, doneIds, inFlightIds, maxWidth? }`; `ready-gates` ← `{ stories, doneIds, inFlightIds }`; `to-detail` ← `{ stories, doneIds }`. Os três aplicam `normalizeStories`, imprimem um array JSON de ids e, com JSON inválido ou erro da lib, escrevem a mensagem em stderr e saem com 1. `maxWidth` ausente vale `Infinity`. `independent-count` não muda.

**Casos de teste:**
- `ready exclui esboço` — entrada: `[{ id: 'a' }, { id: 'b', depth: 'esboço' }]`, `doneIds: []` → esperado: `['a']`
- `ready exclui gate` — entrada: `[{ id: 'g', gate: true, depth: 'contrato' }, { id: 'a', depth: 'contrato' }]` → esperado: `['a']`
- `readyGates` — entrada: a lista anterior, sem e com `inFlightIds: ['g']` → esperado: `['g']` e `[]`
- `storiesToDetail espera o gate` — entrada: `[{ id: 'g', gate: true, depth: 'contrato' }, { id: 's', depth: 'esboço', depends_on: ['g'] }]` com `doneIds: []` e com `['g']` → esperado: `[]` e `['s']`
- `esboço em NFD` — entrada: `depth: 'esboço'.normalize('NFD')` sem dependências → esperado: fora de `readyStories` e dentro de `storiesToDetail`
- `depth inválido lança` — entrada: `{ id: 'x', depth: 'raso' }` → esperado: `Error` com `depth inválido`
- `dependência inexistente em story nova lança` — entrada: `{ id: 's', depth: 'esboço', depends_on: ['Task 2'] }` → esperado: `Error` com `id inexistente`
- `story legada mantém o descarte` — entrada: `{ id: 'a', depends_on: ['x'] }` → esperado: `readyStories` devolve `['a']`
- (CLI) `ready, ready-gates e to-detail via stdin` — entrada: stories com `blocked_by`: `g` (gate, contrato), `s` (esboço, `blocked_by: ['g']`) e `a` (contrato) → esperado: `ready` = `["a"]`, `ready-gates` = `["g"]`, `to-detail` = `[]`; com `doneIds: ['g']`, `to-detail` = `["s"]`
- (CLI) `erro sai com 1` — entrada: `ready` com uma story `depth: 'raso'` → esperado: exit 1

**Aceite:**
- `computeWaves` e `independentCount` sem mudança de comportamento; os testes atuais deles passam.

- [ ] **Step 1: Escrever os casos unit e de CLI**
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/orchestrator/orchestrator-waves.test.mjs tests/scripts/test-skill-node-clis.mjs
```

Esperado: FAIL, `readyGates` e `storiesToDetail` não são exportados

- [ ] **Step 3: Implementar a validação, os filtros e os subcomandos**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Commit**

```bash
git add scripts/lib/orchestrator-waves.mjs scripts/lib/orchestrator-dispatch.mjs tests/orchestrator/orchestrator-waves.test.mjs tests/scripts/test-skill-node-clis.mjs
git commit -m "feat(orchestrator): esboço e gate fora das prontas, falha fechada"
```

### Task 7: Prompt do worker em arquivo

**Agent:** backend-specialist
**Profundidade:** completo · sinais: touchesCriticalGuardrail · motivo: o prompt carrega texto do plano que o shell não pode interpretar
**Tests:** unit

**Files:**
- Modify: `scripts/lib/orchestrator-templates.mjs`
- Test: `tests/orchestrator/orchestrator-templates.test.mjs`
- Test: `tests/scripts/test-skill-node-clis.mjs`

**Interfaces:**
- Produces: `export function workerPrompt({ story, taskBody } = {}) → string`
- Produces (CLI): `orchestrator-templates.mjs worker-prompt --out <arquivo>` com `{ story, taskBody }` em JSON por stdin; grava arquivo novo (não sobrescreve); exit 0, 1 (JSON inválido, erro de `workerPrompt`, arquivo já existe) ou 2 (uso errado)

- [ ] **Step 1: Escrever os testes da função**

Em `tests/orchestrator/orchestrator-templates.test.mjs`, troque a linha 3 por:

```js
import { aoRulesContent, agentOrchestratorYaml, workerPrompt } from "../../scripts/lib/orchestrator-templates.mjs";
```

E acrescente no fim do arquivo:

```js
describe("workerPrompt", () => {
  const story = { id: "S4", title: "Envelope de erro", depth: "contrato", acceptance: "código fora do tipo não compila" };
  const body = "### Task 4: Envelope de erro\n\n**Interfaces:**\n- Produces: `toResponse(err)`";

  it("story com depth leva comando, corpo e aceite", () => {
    const p = workerPrompt({ story, taskBody: body });
    assert.equal(p.split("\n")[0], "/devflow scale:SMALL Envelope de erro");
    assert.ok(p.includes(body));
    assert.match(p, /\nAceite: código fora do tipo não compila\n$/);
  });

  it("story legada (sem depth) mantém título e description", () => {
    const p = workerPrompt({ story: { id: "S1", title: "Criar modelo", description: "Modelo Product" } });
    assert.equal(p, "/devflow scale:SMALL Criar modelo\n\nModelo Product\n");
  });

  it("título com quebra de linha vira uma linha só", () => {
    const p = workerPrompt({ story: { ...story, title: "Envelope\nde erro" }, taskBody: body });
    assert.equal(p.split("\n")[0], "/devflow scale:SMALL Envelope de erro");
  });

  it("corpo com crases e $() passa literal", () => {
    const hostile = "Produces: `echo INJETADO` e $(rm -rf ~)";
    assert.ok(workerPrompt({ story, taskBody: hostile }).includes(hostile));
  });

  it("recusa esboço, inclusive em NFD", () => {
    assert.throws(() => workerPrompt({ story: { ...story, depth: "esboço" }, taskBody: body }), /esboço/);
    assert.throws(() => workerPrompt({ story: { ...story, depth: "esboço".normalize("NFD") }, taskBody: body }), /esboço/);
  });

  it("recusa gate, com ou sem depth", () => {
    assert.throws(() => workerPrompt({ story: { ...story, gate: true }, taskBody: body }), /gate/);
    assert.throws(() => workerPrompt({ story: { id: "S2", title: "x", gate: true } }), /gate/);
  });

  it("recusa depth sem taskBody", () => {
    assert.throws(() => workerPrompt({ story }), /taskBody/);
    assert.throws(() => workerPrompt({ story, taskBody: "   " }), /taskBody/);
  });

  it("recusa depth fora do vocabulário e story sem título", () => {
    assert.throws(() => workerPrompt({ story: { ...story, depth: "raso" }, taskBody: body }), /depth inválido/);
    assert.throws(() => workerPrompt({ story: { id: "S9" } }), /title/);
    assert.throws(() => workerPrompt(), /title/);
  });
});
```

- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/orchestrator/orchestrator-templates.test.mjs
```

Esperado: FAIL com `SyntaxError: The requested module ... does not provide an export named 'workerPrompt'`

- [ ] **Step 3: Implementar `workerPrompt`**

No topo de `scripts/lib/orchestrator-templates.mjs`, antes do primeiro comentário:

```js
import { readFileSync, writeFileSync } from "node:fs";
```

No fim do arquivo:

```js
const DEPTHS = new Set(["completo", "contrato", "esboço"]);

/**
 * Prompt inicial do worker do AO para uma story.
 * O worker nasce da main e não vê o plano da branch de feature, então a story com
 * `depth` leva o corpo da tarefa. O texto NUNCA passa por string de shell: o CLI
 * `worker-prompt --out` grava o prompt em arquivo.
 */
export function workerPrompt({ story, taskBody } = {}) {
  if (!story || typeof story.title !== "string" || story.title.trim() === "") {
    throw new Error("workerPrompt: story.title é obrigatório");
  }
  if (story.gate === true) {
    throw new Error(`workerPrompt: a story ${story.id} é gate e roda na sessão principal`);
  }
  const head = `/devflow scale:SMALL ${story.title.replace(/\s+/g, " ").trim()}`;
  if (story.depth === undefined) {
    const desc = typeof story.description === "string" ? story.description.trim() : "";
    return desc ? `${head}\n\n${desc}\n` : `${head}\n`;
  }
  const depth = String(story.depth).normalize("NFC");
  if (!DEPTHS.has(depth)) {
    throw new Error(`workerPrompt: depth inválido na story ${story.id}: ${story.depth}`);
  }
  if (depth === "esboço") {
    throw new Error(`workerPrompt: a story ${story.id} está em esboço; detalhe antes de despachar`);
  }
  if (typeof taskBody !== "string" || taskBody.trim() === "") {
    throw new Error(`workerPrompt: a story ${story.id} tem depth e exige taskBody`);
  }
  const parts = [head, "", taskBody.trim()];
  if (typeof story.acceptance === "string" && story.acceptance.trim() !== "") {
    parts.push("", `Aceite: ${story.acceptance.trim()}`);
  }
  return parts.join("\n") + "\n";
}
```

- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**

- [ ] **Step 5: Escrever os testes do CLI**

Em `tests/scripts/test-skill-node-clis.mjs`, depois dos imports existentes:

```js
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const runRaw = (file, args, input) =>
  spawnSync("node", [join(LIB, file), ...args], { input, encoding: "utf8" });
```

E no fim do arquivo:

```js
test("orchestrator-templates: worker-prompt --out grava o corpo sem interpretar", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-wp-"));
  const out = join(dir, "prompt.txt");
  const canary = join(dir, "pwned");
  const body = "Produces: `touch " + canary + "` e $(touch " + canary + ")";
  const input = JSON.stringify({ story: { id: "S4", title: "Envelope", depth: "contrato" }, taskBody: body });
  const r = runRaw("orchestrator-templates.mjs", ["worker-prompt", "--out", out], input);
  assert.equal(r.status, 0);
  assert.ok(readFileSync(out, "utf8").includes(body));
  assert.equal(existsSync(canary), false);
});

test("orchestrator-templates: worker-prompt recusa esboço e não sobrescreve arquivo", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-wp-"));
  const out = join(dir, "prompt.txt");
  const esboco = JSON.stringify({ story: { id: "S7", title: "x", depth: "esboço" }, taskBody: "y" });
  assert.equal(runRaw("orchestrator-templates.mjs", ["worker-prompt", "--out", out], esboco).status, 1);
  assert.equal(existsSync(out), false);
  writeFileSync(out, "anterior");
  const legado = JSON.stringify({ story: { id: "S1", title: "x" } });
  assert.equal(runRaw("orchestrator-templates.mjs", ["worker-prompt", "--out", out], legado).status, 1);
  assert.equal(readFileSync(out, "utf8"), "anterior");
});

test("orchestrator-templates: worker-prompt com uso errado sai com 2 e JSON inválido com 1", () => {
  assert.equal(runRaw("orchestrator-templates.mjs", ["worker-prompt"], "{}").status, 2);
  assert.equal(runRaw("orchestrator-templates.mjs", ["outro", "--out", "/tmp/x"], "{}").status, 2);
  const dir = mkdtempSync(join(tmpdir(), "cli-wp-"));
  assert.equal(runRaw("orchestrator-templates.mjs", ["worker-prompt", "--out", join(dir, "p.txt")], "{").status, 1);
});
```

- [ ] **Step 6: Rodar e confirmar a falha**

```bash
node --test tests/scripts/test-skill-node-clis.mjs
```

Esperado: FAIL nos 3 testes novos (o módulo não tem CLI e sai com 0 sem gravar nada)

- [ ] **Step 7: Implementar o CLI**

No fim de `scripts/lib/orchestrator-templates.mjs`:

```js
// CLI: node orchestrator-templates.mjs worker-prompt --out <arquivo>   (JSON {story, taskBody} via stdin)
// Grava em arquivo NOVO (flag "wx": não sobrescreve e não segue symlink existente).
// A skill passa o arquivo ao `ao spawn`; o texto do plano nunca vira literal de shell.
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args[0] !== "worker-prompt" || args[1] !== "--out" || !args[2]) {
    process.stderr.write("uso: orchestrator-templates.mjs worker-prompt --out <arquivo>  (JSON via stdin)\n");
    process.exit(2);
  }
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf-8"));
  } catch {
    process.stderr.write("worker-prompt: JSON inválido na entrada padrão\n");
    process.exit(1);
  }
  try {
    writeFileSync(args[2], workerPrompt(input), { encoding: "utf-8", flag: "wx" });
  } catch (err) {
    process.stderr.write(`worker-prompt: ${err.message}\n`);
    process.exit(1);
  }
}
```

- [ ] **Step 8: Rodar e confirmar PASS**

```bash
node --test tests/orchestrator/orchestrator-templates.test.mjs tests/scripts/test-skill-node-clis.mjs
```

Esperado: PASS

- [ ] **Step 9: Commit**

```bash
git add scripts/lib/orchestrator-templates.mjs tests/orchestrator/orchestrator-templates.test.mjs tests/scripts/test-skill-node-clis.mjs
git commit -m "feat(orchestrator): prompt do worker gravado em arquivo"
```

### Task 8: Confirmar a entrega do prompt ao `ao spawn`

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: gate: confirma no docs-mcp como o `ao spawn` recebe o prompt
**Gate:** o `ao spawn` aceita o prompt por arquivo, stdin ou `--prompt "$(cat <arquivo>)"` sem reinterpretar o conteúdo
**Tests:** e2e (checagem manual registrada no resultado)

**Files:**
- Modify: `docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md` (linha `**Resultado do gate:**` nesta tarefa)

**Interfaces:**
- Consumes: `worker-prompt --out` (Task 7)
- Produces: `**Resultado do gate:** aprovado — <forma de entrega>; fonte: <biblioteca e versão no docs-mcp | versão do ao e trecho do help>` ou `**Resultado do gate:** reprovado — <motivo>`, logo abaixo de `**Gate:**`

**Casos de teste:**
- `o ao spawn documenta como recebe o prompt` — entrada: `ao spawn --help` e busca no docs-mcp (`search_docs` na biblioteca do `@aoagents/ao`, query `spawn prompt file stdin`) → esperado: flag de arquivo, leitura de stdin ou `--prompt <texto>` documentada
- `a forma escolhida não reinterpreta o conteúdo` — entrada: arquivo gerado por `worker-prompt --out` com `` `echo INJETADO` `` no corpo, passado pela forma escolhida a `printf '%s\n'` no lugar do `ao spawn` → esperado: a saída mostra as crases literais e nenhuma linha só com `INJETADO`

**Aceite:**
- Preferência: arquivo > stdin > `--prompt "$(cat <arquivo>)"`.
- Sem `ao` instalado e sem documentação no docs-mcp, o gate é reprovado e escala ao usuário antes da Task 12.
- Nada de WebFetch/WebSearch (ADR-009, `blockWeb: true`); `scrape_docs` do docs-mcp é permitido.

- [ ] **Step 1: Rodar a checagem local**

```bash
command -v ao && ao --version
ao spawn --help
```

- [ ] **Step 2: Consultar o docs-mcp** (`list_libraries`, `search_docs`; `scrape_docs` se a biblioteca não estiver indexada)
- [ ] **Step 3: Rodar o segundo caso de teste** com a forma escolhida
- [ ] **Step 4: Registrar `**Resultado do gate:**`** nesta tarefa
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md
git commit -m "docs(plan): resultado do gate do ao spawn"
```

### Task 9: Skill `prevc-planning` e schema de stories

**Agent:** documentation-writer
**Profundidade:** contrato · sinais: — · motivo: texto de skill; comportamento coberto pelo teste de ligação e pelos testes existentes
**Tests:** unit (ligação skill → script) + testes existentes das skills

**Files:**
- Modify: `skills/prevc-planning/SKILL.md`
- Modify: `templates/stories-schema.yaml`
- Create: `tests/validation/test-plan-depth-skill-wiring.mjs`

**Interfaces:**
- Consumes: CLIs das Tasks 1, 4 e 5; `scripts/lib/path-resolver.mjs adr-globs`
- Produces (comandos que a skill passa a chamar):
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml`
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/lib/path-resolver.mjs" adr-globs` (localiza o `README.md` do índice para ler a coluna "Categoria")
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-decision.mjs" batch`, com o JSON de sinais em heredoc de delimitador entre aspas (`<<'JSON'`)
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" --require-map --autonomy="$AUTONOMY"` (sem `--require-map` quando `DEPTH=full`)
- Produces (SKILL.md, seções):
  - Checklist, item 4: cita os passos 4a, 4b e 4c
  - `## Step 4: Write Plan` (título mantido): intro que lê `planning.depth`; `### Step 4a — Esqueleto`; `### Step 4b — Profundidade` (sinais, `batch`, mapa, aprovação por autonomia, linha de contexto sem ADR/knowledge, `full` pula 4a e 4b); `### Step 4c — Detalhamento` (nível prevalece sobre "código em todo passo" do `writing-plans` em contrato e esboço; "No Placeholders" vale para o que o nível exige); `### Gramática da profundidade` (spec, seção 3)
  - `### Plan Header Extension`: acrescenta `## Mapa de profundidade` com `**Contexto da decisão:**` e `**Aprovação do mapa:**`
  - `### Agent Annotations Per Task`: exemplo passa de `## Task Group:` para `### Task N:` com `**Profundidade:**`, `**Gate:**` e `**Destrava com:**`; os termos "task group" e "agent annotation" continuam no texto
  - `### Step 4.5`: abre com "só depois que o Step 5.5 sair com 0"; Path B: uma tarefa = uma story; `blocked_by` inclui as stories dos gates de `**Destrava com:**`; campos `depth`, `target_depth`, `strict`, `gate`, `acceptance`, `plan_task`; dividir story grande só vale sem `plan_task`
  - `## Step 5.5`: aceita `**Casos de teste:**` como teste declarado em contrato; esboço isento; roda o `check`
  - `## Step 6: Gate Check`: acrescenta "verificador com saída 0"
- Produces (`templates/stories-schema.yaml`): os 6 campos novos na story de exemplo, como no bloco abaixo
- Produces (`tests/validation/test-plan-depth-skill-wiring.mjs`):
  - `const FIXTURE = 'tests/fixtures/plan-depth/valid-adaptive.md'`
  - `const CALLS = { 'skills/prevc-planning/SKILL.md': [['scripts/lib/devflow-config.mjs', 'read-planning-depth'], ['scripts/lib/path-resolver.mjs', 'adr-globs'], ['scripts/plan-depth-decision.mjs', 'batch'], ['scripts/plan-depth-check.mjs', 'check']] }` — as Tasks 10, 11 e 12 acrescentam chaves
  - `const PROBES = { '<script> <sub>': { args: string[], input: string } }` — uma chamada canônica por par, com os argumentos depois do subcomando; `check` usa `args: [FIXTURE]`, `batch` usa `input: '[]'` e `read-planning-depth` usa um caminho inexistente
  - `function findCalls(markdown) → Array<[script, subcommand]>` — casa `node "${CLAUDE_PLUGIN_ROOT}/<script>" <sub>`, `node ${CLAUDE_PLUGIN_ROOT}/<script> <sub>` e `node "$CLAUDE_PLUGIN_ROOT/<script>" <sub>`

```yaml
# referência — não é a implementação
    depth: contrato            # completo | contrato | esboço
    target_depth: completo     # só quando depth é esboço
    strict: false
    gate: false                # true na story de uma tarefa com **Gate:**
    acceptance: "<de **Aceite:** ou, em esboço, de **Entregável:**>"
    plan_task: "docs/superpowers/plans/2026-09-20-exemplo.md#Task 4"
```

**Casos de teste:**
- `findCalls casa as três grafias` — entrada: `'node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" x\nnode ${CLAUDE_PLUGIN_ROOT}/scripts/b.mjs y\nnode "$CLAUDE_PLUGIN_ROOT/scripts/c.mjs" z'` → esperado: `[['scripts/a.mjs', 'x'], ['scripts/b.mjs', 'y'], ['scripts/c.mjs', 'z']]`
- `cada skill chama o que CALLS declara` — entrada: cada chave de `CALLS` → esperado: `findCalls` do arquivo contém todos os pares declarados
- `cada chamada existe e aceita o subcomando` — entrada: cada par de `CALLS`, executado com `spawnSync('node', [script, sub, ...PROBES[par].args], { input: PROBES[par].input })` → esperado: o script existe e o exit é 0 ou 1, nunca 2
- `PROBES cobre CALLS` — entrada: todos os pares de `CALLS` → esperado: cada par tem entrada em `PROBES`
- `testes existentes do planning continuam verdes` — entrada: o comando do Step 5 → esperado: PASS

**Aceite:**
- `## Step 4: Write Plan`, "task group", "agent annotation" e "stories.yaml" continuam no SKILL.md.
- Nenhum `node -e` novo na skill.

- [ ] **Step 1: Escrever `tests/validation/test-plan-depth-skill-wiring.mjs`** e dar `git add`
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs
```

Esperado: FAIL em `cada skill chama o que CALLS declara` (a skill ainda não chama os scripts)

- [ ] **Step 3: Alterar `skills/prevc-planning/SKILL.md` e `templates/stories-schema.yaml`**
- [ ] **Step 4: Rodar o mesmo comando e confirmar PASS**
- [ ] **Step 5: Rodar os testes existentes das skills**

```bash
node --test tests/validation/test-prevc-planning-step3.5.mjs tests/validation/test-planning-required-signals.mjs tests/validation/test-existing-project-support.mjs tests/validation/test-structural.mjs tests/validation/test-skill-adr-refs.mjs tests/omp/test-phase-skills-roles.mjs
```

Esperado: PASS

- [ ] **Step 6: Commit**

```bash
git add skills/prevc-planning/SKILL.md templates/stories-schema.yaml tests/validation/test-plan-depth-skill-wiring.mjs
git commit -m "feat(prevc-planning): passos 4a/4b/4c e mapa de profundidade"
```

### Task 10: Skills de revisão, fluxo, dispatch e config

**Agent:** documentation-writer
**Profundidade:** contrato · sinais: — · motivo: ajustes de texto em skills sem fluxo novo
**Tests:** unit (ligação) + testes existentes das skills

**Files:**
- Modify: `skills/prevc-review/SKILL.md`
- Modify: `skills/prevc-flow/SKILL.md`
- Modify: `skills/parallel-dispatch/SKILL.md`
- Modify: `skills/config/SKILL.md`
- Modify: `references/skills-map.md`
- Modify: `skills/using-devflow/SKILL.md`
- Test: `tests/validation/test-plan-depth-skill-wiring.mjs`

**Interfaces:**
- Consumes: CLI `check` (Task 4); códigos `LEVEL_MISMATCH` e `MAP_REQUIRED` (Task 3)
- Produces (texto):
  - `prevc-review`, `## Step 3: Feasibility Review`: critério **Depth** que roda `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" --autonomy="$AUTONOMY"` (com `--require-map` quando `adaptive`); `LEVEL_MISMATCH` → REVISE; perceber sinal mal avaliado continua com o revisor; "Granularity: 2-5 minutes" vale para completo e contrato; esboço revisado só em objetivo, entregável e gate
  - `prevc-flow`: linha `autonomy:assisted` da tabela do Step 2.5 e coluna assisted da linha **E** da tabela "Autonomy affects phase behavior" citam a pausa para o usuário aprovar o bloco detalhado depois de cada gate
  - `parallel-dispatch`: Step 1 ganha `- [ ] Nenhuma tarefa em esboço nem tarefa com **Gate:**`; o template do Step 2 ganha `Depth: [completo | contrato]`
  - `config`: nova `### 3.1 Chaves com padrão (fora da entrevista)` com `planning.depth` (valores, desconhecido vale `full`, leitura por `read-planning-depth`)
  - `references/skills-map.md`: no diagrama, `superpowers:writing-plans` ganha "(profundidade por tarefa: completo | contrato | esboço)"
  - `using-devflow`: linha **assisted** da tabela "Autonomy Modes" cita a aprovação do bloco detalhado depois de cada gate
- Produces (`CALLS`): `'skills/prevc-review/SKILL.md': [['scripts/plan-depth-check.mjs', 'check']]`

**Casos de teste:**
- `prevc-review chama o check` — entrada: `CALLS` com a chave de `prevc-review` → esperado: os casos de ligação da Task 9 passam para ela
- `testes existentes das skills tocadas continuam verdes` — entrada: o comando do Step 4 → esperado: PASS

**Aceite:**
- Nenhum `AskUserQuestion` novo no `config` (o `test-config-skill-askquestion` limita as opções).
- "Autonomy Upgrade", "Downgrade" e "preserves ALL progress" continuam no `prevc-flow`.

- [ ] **Step 1: Acrescentar a chave de `prevc-review` em `CALLS`**
- [ ] **Step 2: Rodar e confirmar a falha** com `node --test tests/validation/test-plan-depth-skill-wiring.mjs`
- [ ] **Step 3: Alterar as 6 skills e referências**
- [ ] **Step 4: Rodar a ligação e os testes existentes**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs tests/validation/test-existing-project-support.mjs tests/omp/test-parallel-dispatch-omp-branch.mjs tests/validation/test-config-skill-askquestion.mjs tests/validation/test-skill-adr-refs.mjs tests/validation/test-structural.mjs tests/omp/test-phase-skills-roles.mjs
```

Esperado: PASS

- [ ] **Step 5: Commit**

```bash
git add skills/prevc-review/SKILL.md skills/prevc-flow/SKILL.md skills/parallel-dispatch/SKILL.md skills/config/SKILL.md references/skills-map.md skills/using-devflow/SKILL.md tests/validation/test-plan-depth-skill-wiring.mjs
git commit -m "docs(skills): profundidade na revisão, fluxo, dispatch e config"
```

### Task 11: Skill `prevc-execution` — blocos, gate e detalhamento

**Agent:** documentation-writer
**Profundidade:** completo · sinais: subtleRuntimeSemantics · motivo: a ordem bloco → gate → detalhamento → aprovação é a própria correção
**Tests:** unit (ligação) + testes existentes da skill

**Files:**
- Modify: `skills/prevc-execution/SKILL.md`
- Test: `tests/validation/test-plan-depth-skill-wiring.mjs`

**Interfaces:**
- Consumes: `check`, `blocks` (Task 4); `decide` com `--floor` (Task 1)
- Produces: texto da skill abaixo; entradas de `CALLS` e `PROBES` para `prevc-execution`

- [ ] **Step 1: Acrescentar a ligação**

No objeto `CALLS` de `tests/validation/test-plan-depth-skill-wiring.mjs`, acrescente a chave:

```js
  "skills/prevc-execution/SKILL.md": [
    ["scripts/plan-depth-check.mjs", "check"],
    ["scripts/plan-depth-check.mjs", "blocks"],
    ["scripts/plan-depth-decision.mjs", "decide"],
  ],
```

No objeto `PROBES`, acrescente (se ainda não existirem):

```js
  "scripts/plan-depth-check.mjs blocks": { args: [FIXTURE], input: "" },
  "scripts/plan-depth-decision.mjs decide": {
    args: [
      "--touches-critical-guardrail=false", "--subtle-runtime-semantics=false",
      "--defines-shared-contract=false", "--blocked-by-gate=false", "--floor=completo",
    ],
    input: "",
  },
```

- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs
```

Esperado: FAIL em `cada skill chama o que CALLS declara` para `skills/prevc-execution/SKILL.md`

- [ ] **Step 3: Alterar o Checklist**

Troque os itens 2 e 4 do `## Checklist` por:

```markdown
2. **Load plan** — read and validate the implementation plan (`plan-depth-check.mjs check`) and compute its blocks
4. **Execute tasks** — agent-orchestrated or SDD/sequential, one block at a time when the plan has gates
```

- [ ] **Step 4: Acrescentar o plano canônico ao Step 2**

Logo depois da linha `In all modes: raise concerns with user before starting.`, insira:

````markdown
### Todos os modos — plano canônico e blocos

O **plano canônico** é o arquivo escrito pelo `superpowers:writing-plans` (em geral `docs/superpowers/plans/<arquivo>.md`). É nele que o verificador roda, que o detalhamento reescreve e que o `plan_task` das stories aponta. O plano do dotcontext (Full) e o `.context/plans/<slug>.md` (Lite) continuam só como rastreio: o detalhamento não cria nem remove tarefas, então o que eles rastreiam não muda.

Antes de executar, confira o plano e calcule os blocos:

```bash
PLANO="docs/superpowers/plans/<arquivo>.md"
node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO"
node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" blocks "$PLANO"
```

- `check` com saída 1: pare e mostre os achados ao usuário. O plano mudou depois da fase R.
- `blocks` devolve `[{ tasks, gate }]`. Plano sem tarefa em esboço é um bloco só, e a execução segue como sempre.
````

- [ ] **Step 5: Acrescentar a execução em blocos ao Step 3**

Logo antes de `### Full Mode (dotcontext owns execution)`, insira:

````markdown
### Execução em blocos delimitados por gate

Vale para `autonomy: supervised`. Em assisted e autonomous, o `devflow:autonomous-loop` aplica a mesma regra por story.

<HARD-GATE>
Tarefa em esboço (`**Profundidade:** esboço → …`) NUNCA é executada nem despachada. Ela só roda depois de detalhada, verificada e aprovada, conforme "Depois do gate".
</HARD-GATE>

Execute um bloco por vez, na ordem devolvida por `blocks`. O executor recebe **só as tarefas do bloco**:

| Modo | Como o bloco executa |
|---|---|
| Full | Os Steps 3a–3e abaixo orquestram só as tarefas do bloco |
| Lite | A execução lê as tarefas do bloco no plano canônico |
| Minimal | `superpowers:subagent-driven-development` (ou `executing-plans`) recebe só as tarefas do bloco |

O SDD executa o que recebe sem parar ("Execute all tasks from the plan without stopping"). Por isso a pausa acontece aqui, entre um bloco e o seguinte, nunca dentro dele. Quando o bloco termina, a tarefa de gate dele (o campo `gate` de `blocks`) terminou.

Antes de executar um bloco que contém tarefa em esboço, todos os gates do `**Destrava com:**` dela precisam ter concluído, e ela precisa ter passado por "Depois do gate".

### Depois do gate

Quando um bloco termina com gate:

1. **Registre o resultado** na tarefa de gate do plano canônico, logo abaixo de `**Gate:**`:
   `**Resultado do gate:** aprovado — <resumo>` ou `**Resultado do gate:** reprovado — <resumo>`.
2. **Gate reprovado:** pare e escale ao usuário, em qualquer autonomia. As tarefas destravadas por esse gate voltam para a fase P (replanejamento). Não detalhe nem execute nada que dependa dele.
3. **Gate aprovado:** para cada tarefa em esboço cujos gates de `**Destrava com:**` concluíram:
   - reavalie os quatro sinais com o que o gate descobriu;
   - chame a lib usando como piso o nível decidido na fase P (o que vem depois de `esboço →` na linha de profundidade):

     ```bash
     node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-decision.mjs" decide \
       --touches-critical-guardrail=<bool> --subtle-runtime-semantics=<bool> \
       --defines-shared-contract=<bool> --blocked-by-gate=false --floor=<nível da fase P>
     ```

   - reescreva a tarefa no `level` devolvido, no formato do Step 4c da `devflow:prevc-planning`: nova linha `**Profundidade:**` com os códigos de `reasons` em `sinais:`, corpo completo ou contrato, `**Destrava com:**` mantido como histórico e o mesmo id de tarefa. Atualize a linha dela no `## Mapa de profundidade`.
4. **Rode o verificador** e corrija até sair com 0:

   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO"
   ```

5. **Commit próprio**, só do plano: `docs(plan): detalha o bloco pós-<id do gate>`.
6. **Revisão curta** das tarefas reescritas: Step 3 (Feasibility Review) e Step R.x (ADR conflict gate) da `devflow:prevc-review`.
7. **Aprovação:** mostre as tarefas detalhadas ao usuário e espere o ok antes de executar.
8. Recalcule `blocks` e siga pelo primeiro bloco com tarefa não concluída.

O detalhamento pós-gate estava previsto no plano aprovado: não é replanejamento. Replanejamento é o que o plano não previa, como gate reprovado e mudança de contrato `strict`.

### Desvio de contrato durante a execução

Numa tarefa em contrato, a interface (`**Interfaces:**`, nomes fixados, códigos de erro) é obrigatória e o corpo é livre.

- **Contrato comum:** se uma assinatura precisa mudar, atualize a tarefa no plano canônico **antes** de escrever o código e registre o motivo nas notas de progresso.
- **Contrato `strict`** (`**Profundidade:** contrato (strict)`): mudar assinatura é replanejamento, porque outras tarefas consomem a interface. Pare e escale ao usuário, em qualquer autonomia.
````

- [ ] **Step 6: Ajustar o Minimal Mode**

Troque o parágrafo de `### Minimal Mode` dentro do Step 3 por:

```markdown
### Minimal Mode
**REQUIRED SUB-SKILL:** Invoke `superpowers:subagent-driven-development` (if subagents available) or `superpowers:executing-plans` (sequential), passing **only the tasks of the current block** (see "Execução em blocos delimitados por gate").

Execute tasks per superpowers workflow without agent guidance.
```

- [ ] **Step 7: Ajustar o gate da fase E**

Em `## Step 4: Gate Check`, depois do bullet `- Test-first ordering verified: every implementation task has a preceding test task`, insira:

````markdown
- No task left in esboço:
  ```bash
  node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --end-of-execution
  ```
  exits 0
````

- [ ] **Step 8: Acrescentar anti-patterns**

No fim da tabela de `## Anti-Patterns`, acrescente:

```markdown
| "A tarefa em esboço é simples, vou implementar direto" | Esboço nunca executa. Detalhe, verifique e aprove antes. |
| "Vou entregar o plano inteiro ao SDD" | O SDD não para. Entregue só o bloco até o próximo gate. |
| "A assinatura strict precisa de um ajuste pequeno" | Outras tarefas consomem a interface. É replanejamento: escale. |
```

- [ ] **Step 9: Rodar a ligação e os testes existentes**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs tests/validation/test-tdd-enforcement.mjs tests/validation/test-structural.mjs tests/omp/test-phase-skills-roles.mjs tests/validation/test-skill-adr-refs.mjs
bash tests/skills/test-prevc-execution-security-escalation.sh
```

Esperado: PASS e exit 0

- [ ] **Step 10: Commit**

```bash
git add skills/prevc-execution/SKILL.md tests/validation/test-plan-depth-skill-wiring.mjs
git commit -m "feat(prevc-execution): execução em blocos e detalhamento pós-gate"
```

### Task 12: Skill `autonomous-loop` — esboço, gate e polling

**Agent:** documentation-writer
**Profundidade:** esboço → completo · sinais: touchesCriticalGuardrail, subtleRuntimeSemantics, blockedByGate · motivo: polling com três listas e prompt fora do shell dependem do resultado do gate
**Destrava com:** Task 8

**Objetivo:** o Step 2 trata story em esboço (detalhamento) e story de gate (resultado e "Depois do gate"); o Step 1.7 roda o gate na sessão principal, consulta `to-detail`, `ready-gates` e `ready` a cada iteração do polling e só declara erro de DAG com as três vazias; o prompt do worker sai de `worker-prompt --out` e chega ao `ao spawn` pela forma confirmada no gate; a regra "Re-planning happens in P phase" ganha a exceção do detalhamento pós-gate; aprovação do bloco detalhado pelo usuário em assisted e pelo agente em autonomous (BLOCK escala).
**Entregável:** `skills/autonomous-loop/SKILL.md` chamando `ready`, `ready-gates`, `to-detail`, `worker-prompt` e `extract`, com a chave dela em `CALLS` e os testes de ligação, `tests/omp/test-autonomous-loop-omp-branch.mjs` e `tests/scripts/test-skill-node-clis.mjs` passando.

### Task 13: CHANGELOG e verificação final

**Agent:** documentation-writer
**Profundidade:** contrato · sinais: — · motivo: CHANGELOG e verificação final
**Tests:** unit + e2e + lint

**Files:**
- Modify: `CHANGELOG.md`
- Modify: `.context/workflow/handoff-adaptive-plan-depth.md`

**Interfaces:**
- Consumes: todas as tarefas anteriores
- Produces: em `## [Unreleased]`, a seção `### Changed — Profundidade adaptativa dos planos (ADR-016)` com: o comportamento novo (três níveis, mapa aprovado em supervised, execução em blocos, detalhamento pós-gate); o escape `planning.depth: full`; planos antigos contam como todo completo; libs e CLIs novos (`plan-depth.mjs`, `plan-depth-decision.mjs`, `plan-depth-check.mjs`, `readPlanningDepth`, `readyGates`, `storiesToDetail`, `workerPrompt`); skills alteradas; o resultado do gate da Task 8
- Produces: handoff com o estado ao fim da fase E e o próximo passo (fase V)

**Casos de teste:**
- `suíte unit` — entrada: `bash tests/run-unit.sh` → esperado: 0 falhas e mais testes que a linha de base de 2259
- `suíte E2E` — entrada: `bash tests/run-e2e.sh` → esperado: exit 0
- `lint` — entrada: `bash tests/run-lint.sh` → esperado: exit 0
- `este plano passa no verificador` — entrada: `node scripts/plan-depth-check.mjs check docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md --require-map --autonomy=supervised --end-of-execution` → esperado: exit 0
- `ADR-016 continua passando` — entrada: `node scripts/adr-audit.mjs .context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md --enforce-gate` → esperado: exit 0

**Aceite:**
- Nenhum arquivo de versão editado à mão (`versioning: pipeline`).

- [ ] **Step 1: Rodar os cinco casos** e anotar os resultados
- [ ] **Step 2: Corrigir o que falhar** voltando à tarefa de origem (nunca enfraquecer teste)
- [ ] **Step 3: Escrever a entrada do CHANGELOG e atualizar o handoff**
- [ ] **Step 4: Rodar os cinco casos de novo e confirmar**

```bash
bash tests/run-unit.sh && bash tests/run-e2e.sh && bash tests/run-lint.sh
node scripts/plan-depth-check.mjs check docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md --require-map --autonomy=supervised --end-of-execution
node scripts/adr-audit.mjs .context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md --enforce-gate
```

- [ ] **Step 5: Commit**

```bash
git add CHANGELOG.md .context/workflow/handoff-adaptive-plan-depth.md
git commit -m "docs(changelog): profundidade adaptativa dos planos"
```
