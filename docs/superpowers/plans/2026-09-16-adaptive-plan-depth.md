# Profundidade adaptativa dos planos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **DevFlow workflow:** adaptive-plan-depth | **Scale:** MEDIUM | **Phase:** R (revisado) → E

**Goal:** Cada tarefa do plano PREVC sai em completo, contrato ou esboço, decidido por regra determinística e conferido por um verificador de plano.

**Architecture:** Duas libs puras (`plan-depth.mjs` decide o nível; `plan-depth-check.mjs` lê, confere e divide o plano em blocos) com CLIs finos e leitura segura de arquivo, um leitor novo no parser único do `.devflow.yaml`, falha fechada nas libs de stories do orquestrador e do runner, e reescrita das skills de fase para o fluxo 4a/4b/4c, execução em blocos e detalhamento pós-gate.

**Tech Stack:** Node.js (ESM, zero dependências), `node:test`, skills em Markdown.

**Spec:** `docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md` · **ADR:** `.context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md`

**Agents:** backend-specialist (libs e CLIs), documentation-writer (skills), test-writer (antes de cada implementação)

**Revisão da fase R (2026-09-16):** incorpora os achados de viabilidade e de segurança. Decisão 10 do spec: na v1 o modo paralelo do AO só roda com stories legadas, porque o `ao spawn` não entrega o corpo de um contrato ao worker. Por isso saíram o prompt do worker e o gate que confirmaria a entrega; este plano não tem gate nem tarefa em esboço e executa num bloco só.

## Global Constraints

- Zero dependências: só Node stdlib. Nada em `package.json`.
- Testes com `node --test`. Unit em `tests/**` (fora de `tests/e2e` e `tests/integration`); E2E em `tests/e2e/*.e2e.test.mjs`.
- Arquivo de teste novo precisa de `git add` antes de rodar `bash tests/run-unit.sh` (a lista vem de `git ls-files`).
- `.devflow.yaml` só é lido por `scripts/lib/devflow-config.mjs` (ADR-011). Nada de grep/regex ad-hoc.
- `scripts/lib/devflow-config.mjs` não importa módulo novo (invariante de pureza em `tests/lib/devflow-config-pure.test.mjs`).
- Skill não chama lib com `node -e` interpolado (SI-1): toda função usada por skill tem subcomando de CLI.
- Texto de plano, título ou descrição de story nunca é escrito como literal dentro de comando de shell nem em heredoc; o JSON enviado aos CLIs de stories leva todas as stories, só com `id`, `status`, `depth`, `gate`, `blocked_by`, `strict`, `target_depth` e `has_plan_task`; o de `batch` leva só ids de tarefa e booleanos.
- CLI novo detecta execução direta com `import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href`.
- Vocabulário de níveis: `completo`, `contrato`, `esboço` (com `ç`; as libs do orquestrador normalizam para NFC).
- Códigos de sinais, na ordem canônica: `touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `declaredCriticality=alta`, `declaredCriticality=baixa`, `floor=contrato`, `floor=completo`, `definesSharedContract`, `blockedByGate`.
- Separadores da linha de profundidade: ` · ` (U+00B7) e ` → ` (U+2192), exatos.
- Testes existentes que não podem quebrar: `test-prevc-planning-step3.5`, `test-planning-required-signals`, `test-tdd-enforcement`, `test-existing-project-support` ("task group" e "agent annotation" continuam no `prevc-planning`), `test-skill-adr-refs`, `test-structural`, `test-adr-path-resolver`, `tests/omp/test-phase-skills-roles`, `tests/omp/test-autonomous-loop-omp-branch`, `tests/omp/test-parallel-dispatch-omp-branch`, `tests/scripts/test-skill-node-clis`, `tests/orchestrator/orchestrator-dispatch.test`, `tests/runner/test-runner-lib`, `tests/instinct/test-config-interview`, `tests/skills/test-prevc-execution-security-escalation.sh`.
- `bash tests/run-lint.sh` roda o `test-weakening-guard`: não remover nem enfraquecer assert existente.
- Linha de base: `bash tests/run-unit.sh` → 2259 testes, 0 falhas.
- `requiredSignals: [unit, e2e, lint]`
- Fora deste plano: a validação com o plano real do projeto real é da fase V (spec, "Validação com evidência real").

## Mapa de profundidade

**Contexto da decisão:** 9 ADRs carregadas no Step 1 (002, 006, 007, 008, 009, 010, 011, 013, 014) mais a ADR-016; nenhum doc de knowledge (o repositório não tem as camadas `business/`, `product/` nem `operations/`)
**Aprovação do mapa:** usuário em 2026-09-16

| Tarefa | Nível | Sinais | Motivo |
|---|---|---|---|
| Task 1 | contrato (strict) | definesSharedContract | `decideLevel`, `signalsFromCodes` e o CLI são consumidos pelas Tasks 3, 7 e 9 |
| Task 2 | contrato (strict) | definesSharedContract | `parsePlan` e `extractTask` são consumidos pelas Tasks 3 e 4 |
| Task 3 | contrato (strict) | definesSharedContract | os códigos de achado e `planBlocks` são consumidos pelas Tasks 4, 8 e 9 |
| Task 4 | contrato (strict) | definesSharedContract | o CLI `check`/`extract`/`blocks` é chamado pelas skills das Tasks 7 a 10 e pela Task 11 |
| Task 5 | contrato (strict) | definesSharedContract | `read-planning-depth` é chamado pelas skills das Tasks 7, 8 e 9 |
| Task 6 | contrato | — | libs e CLIs de stories, consumidos só pela skill da Task 10 |
| Task 7 | contrato (strict) | definesSharedContract | `CALLS`, `PROBES` e `findCalls` do teste de ligação são estendidos pelas Tasks 8, 9 e 10 |
| Task 8 | contrato | — | ajustes de texto em skills sem fluxo novo |
| Task 9 | completo | subtleRuntimeSemantics | a ordem bloco → gate → detalhamento → aprovação é a própria correção |
| Task 10 | completo | subtleRuntimeSemantics | a ordem to-detail → ready-gates → ready e a trava do AO são a própria correção |
| Task 11 | contrato | — | CHANGELOG e verificação final |

---

### Task 1: Lib e CLI de decisão de profundidade

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: `decideLevel`, `signalsFromCodes` e o CLI são consumidos pelas Tasks 3, 7 e 9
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
- Erros da lib: `TypeError('sinal <nome> deve ser boolean')`, `TypeError('declaredCriticality inválido: <valor>')`, `TypeError('floor inválido: <valor>')`, `TypeError('codes deve ser array')`
- Produces (CLI `scripts/plan-depth-decision.mjs`, cabeçalho de uso no estilo de `scripts/adr-decision.mjs`):
  - `decide --touches-critical-guardrail=BOOL --subtle-runtime-semantics=BOOL --defines-shared-contract=BOOL --blocked-by-gate=BOOL [--declared-criticality=alta|baixa] [--floor=contrato|completo]` → stdout `JSON.stringify(decideLevel(...))`
  - `batch` → stdin `[{ "task": string, "signals": { as 4 chaves booleanas obrigatórias, declaredCriticality?, floor? } }]` → stdout `[{ task, level, targetLevel, strict, reasons }]`
  - exit 0 em sucesso; exit 2 com mensagem em stderr para: subcomando ausente ou desconhecido; flag booleana ausente; flag desconhecida; flag repetida; valor diferente de `true`/`false`; stdin acima de 256 KiB; JSON inválido ou não-array; item sem `task` string; `signals` sem uma das 4 chaves booleanas ou com chave fora de `touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `definesSharedContract`, `blockedByGate`, `declaredCriticality`, `floor`; `TypeError` da lib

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
- `entradas inválidas lançam TypeError` — entrada: `{ blockedByGate: 'true' }`, `{ declaredCriticality: 'media' }`, `{ floor: 'esboço' }`, `signalsFromCodes('x')` → esperado: `TypeError`
- `signalsFromCodes converte` — entrada: `['touchesCriticalGuardrail', 'floor=completo']` → esperado: `{ signals: { touchesCriticalGuardrail: true, floor: 'completo' }, unknown: [] }`
- `signalsFromCodes aponta desconhecido e conflito` — entrada: `['foo', 'declaredCriticality=alta', 'declaredCriticality=baixa']` → esperado: `unknown` é `['foo', 'declaredCriticality=baixa']`
- (E2E) `decide imprime JSON` — entrada: `decide` com `--touches-critical-guardrail=true` e as outras 3 flags `false` → esperado: exit 0 e `JSON.parse(stdout).level === 'completo'`
- (E2E) `flag ausente sai com 2` — entrada: `decide` sem `--blocked-by-gate` → esperado: exit 2 e stderr contém `blocked-by-gate`
- (E2E) `flag digitada errado sai com 2` — entrada: `--touches-critical=true` no lugar de `--touches-critical-guardrail=true` → esperado: exit 2
- (E2E) `flag repetida sai com 2` — entrada: `--touches-critical-guardrail=true --touches-critical-guardrail=false` com as demais → esperado: exit 2
- (E2E) `batch` — entrada (stdin): 2 itens válidos com `task` `Task 1` e `Task 2` → esperado: exit 0 e array de 2 itens com `task` preservado
- (E2E) `batch com chave ausente ou desconhecida sai com 2` — entrada: item sem `subtleRuntimeSemantics`; item com `declaredCritcality` → esperado: exit 2 nos dois
- (E2E) `batch acima de 256 KiB sai com 2` — entrada: stdin com 300 KiB → esperado: exit 2
- (E2E) `subcomando ausente ou desconhecido sai com 2` — entrada: nenhum argumento; `foo` → esperado: exit 2

**Aceite:**
- `scripts/lib/plan-depth.mjs` não importa nada.
- Os testes E2E usam `spawnSync('node', [...], { input, encoding: 'utf8' })` e sempre passam `input`.

- [ ] **Step 1: Escrever os casos de `decideLevel`** (os 12 primeiros) em `tests/validation/test-plan-depth-decision.mjs`; `git add` no arquivo
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-decision.mjs
```

Esperado: FAIL, `Cannot find module` para `scripts/lib/plan-depth.mjs`

- [ ] **Step 3: Implementar `LEVELS`, `SIGNAL_CODES` e `decideLevel`** e rodar o mesmo comando até PASS
- [ ] **Step 4: Escrever os casos de `TypeError` e `signalsFromCodes`**, confirmar a falha e implementar até PASS
- [ ] **Step 5: Escrever os casos E2E** em `tests/e2e/plan-depth.e2e.test.mjs`, dentro de `describe('plan-depth-decision CLI')`; `git add`
- [ ] **Step 6: Rodar e confirmar a falha**

```bash
node --test tests/e2e/plan-depth.e2e.test.mjs
```

Esperado: FAIL, o script `scripts/plan-depth-decision.mjs` não existe

- [ ] **Step 7: Implementar `decide`** e rodar até passar os casos de `decide`
- [ ] **Step 8: Implementar `batch`** e rodar até PASS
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
- Produces: `export function parsePlan(markdown: string) → { map, tasks, headingIssues }`
  - `map: null | { contextLine: string | null, approvalLine: string | null, rows: MapRow[] }` — seção `## Mapa de profundidade` até o próximo cabeçalho de nível 1 a 3 fora de cerca; `contextLine`/`approvalLine` são o texto após `**Contexto da decisão:** ` e `**Aprovação do mapa:** `
  - `MapRow = { task: string, levelText: string, signals: string[], motivo: string }` — linhas da tabela cuja primeira célula é `Task <id>`; `levelText` é a célula inteira, com ` (strict)` quando houver; célula `—` vira `[]`; sinais separados por `, `
  - `tasks: Task[]`, com `Task = { id, title, index, startLine, endLine, depth, depthRaw, gate, unlockedBy, gateResult, testCases, checkboxSteps, fences }`
    - `id: string` (`'Task 7b'`), `title: string`, `index: number` (0-based), `startLine`/`endLine: number` (1-based, inclusivos)
    - `depth: null | { level, targetLevel, strict, levelText, signals: string[], motivo: string }` — `levelText` é o nível inteiro, com ` (strict)` quando houver
    - `depthRaw: string | null` — a linha `**Profundidade:** …` inteira quando existe, válida ou não
    - `gate: string | null`, `unlockedBy: string[]`, `gateResult: null | { status: 'aprovado' | 'reprovado', summary: string }`
    - `testCases: string[]` — itens `- ` contíguos logo abaixo de `**Casos de teste:**`, sem linha em branco entre eles
    - `checkboxSteps: number` — linhas `- [ ]` ou `- [x]` fora de cerca
    - `fences: { lang: string, contentLines: number, firstContentLine: string }[]`
  - `headingIssues: { line: number, text: string }[]` — `## Task <id>:` ou `#### Task <id>:` fora de cerca
- Produces: `export function extractTask(markdown: string, taskId: string) → string | null` — linhas `startLine..endLine` unidas por `\n`
- Erros: `TypeError('markdown deve ser string')` em `parsePlan` e `extractTask`
- Gramática (spec, seção 3):
  - fim de linha: `\r\n` e `\r` viram `\n` antes de tudo
  - tarefa: linha que começa com `### Task `, seguida de id em `[A-Za-z0-9.]+`, `: ` e título; termina antes do próximo cabeçalho de nível 1 a 3 fora de cerca
  - marcações (`**Profundidade:**`, `**Gate:**`, `**Destrava com:**`, `**Resultado do gate:**`, `**Casos de teste:**`, `**Contexto da decisão:**`, `**Aprovação do mapa:**`) só valem no início da linha e fora de cerca; vale a primeira ocorrência dentro da tarefa ou do mapa
  - linha de profundidade: `**Profundidade:** <nível> · sinais: <códigos | —> · motivo: <texto>`, dividida só nos dois primeiros ` · `; `<nível>` é `completo`, `contrato` ou `esboço → completo|contrato`, com ` (strict)` opcional; qualquer outra forma deixa `depth: null` e `depthRaw` preenchido
  - `**Destrava com:** Task 2, Task 5` → `['Task 2', 'Task 5']`; `**Resultado do gate:** aprovado — <resumo>`
  - cercas (CommonMark): abertura com até 3 espaços e 3 ou mais crases ou tils (em cerca de crases, a info string não tem crase); fecha com o mesmo caractere, comprimento ≥ ao da abertura e só espaços depois; cerca sem fechamento vai até o fim; `lang` é a primeira palavra da info string; linhas de cerca não contam em `contentLines`; nada dentro de cerca é interpretado
  - sem regex com dois quantificadores ilimitados: cercas, linha de profundidade e linhas do mapa por varredura de caracteres e `split`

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
| `legacy.md` | `### Task 1:` e `### Task 2:` com código e passos, sem mapa nem linha de profundidade, e um `## Task 3:` no fim |
| `nested-fence.md` | Igual a `valid-adaptive.md`, com um bloco de 4 crases (`markdown`) na `Task 1`, primeira linha `<!-- referência — não é a implementação -->`, 6 linhas de conteúdo incluindo uma cerca de 3 crases e a linha `### Task 99: falsa` |

**Casos de teste:**
- `acha as tarefas na ordem` — entrada: `valid-adaptive.md` → esperado: ids `['Task 1', 'Task 2', 'Task 3', 'Task 4']` e `index` 0 a 3
- `CRLF lê igual a LF` — entrada: `valid-adaptive.md` com `\n` trocado por `\r\n` em memória → esperado: o mesmo resultado de `parsePlan` do arquivo LF
- `lê o mapa e para no primeiro cabeçalho` — entrada: `valid-adaptive.md` → esperado: `map.approvalLine === 'usuário em 2026-09-16'`, exatamente 4 `rows` e `rows[2].signals` igual a `['touchesCriticalGuardrail', 'blockedByGate']`
- `lê a linha de profundidade` — entrada: `valid-adaptive.md` → esperado: `Task 1` com `strict: true`; `Task 3` com `level: 'esboço'` e `targetLevel: 'completo'`
- `travessão vira lista vazia` — entrada: `**Profundidade:** contrato · sinais: — · motivo: x` → esperado: `signals: []`
- `motivo pode conter separador` — entrada: `**Profundidade:** contrato · sinais: — · motivo: a · b` → esperado: `motivo: 'a · b'`
- `separador errado é malformado` — entrada: `**Profundidade:** contrato | sinais: — | motivo: x` → esperado: `depth: null` e `depthRaw` preenchido
- `seta ASCII é malformada` — entrada: nível `esboço -> completo` → esperado: `depth: null`
- `marcação no meio da frase é texto` — entrada: tarefa com a linha `O campo **Gate:** fica no topo.` e sem `**Gate:**` no início de linha → esperado: `gate: null`
- `primeira ocorrência vale` — entrada: tarefa com duas linhas `**Gate:** a` e `**Gate:** b` → esperado: `gate: 'a'`
- `gate, destrava e resultado` — entrada: tarefa com `**Gate:** v`, `**Destrava com:** Task 2, Task 5` e `**Resultado do gate:** reprovado — versão incompatível` → esperado: `gate: 'v'`, `unlockedBy: ['Task 2', 'Task 5']`, `gateResult: { status: 'reprovado', summary: 'versão incompatível' }`
- `casos de teste exigem contiguidade` — entrada: `**Casos de teste:**` seguido de linha em branco e de `- a` → esperado: `testCases: []`
- `ids alfanuméricos` — entrada: `### Task 7b: x`, `### Task A0: y`, `### Task 1.4: z` → esperado: ids `Task 7b`, `Task A0` e `Task 1.4`
- `cerca aninhada não vaza` — entrada: `nested-fence.md` → esperado: nenhuma tarefa `Task 99` e o bloco de 4 crases com `contentLines: 6`
- `cerca de til` — entrada: bloco `~~~` contendo uma linha de 3 crases → esperado: o bloco fecha só no `~~~`
- `cerca sem fechamento vai até o fim` — entrada: `### Task 1: a`, uma cerca de 3 crases sem fechamento e depois `### Task 2: b` → esperado: 1 tarefa
- `cabeçalho em nível errado` — entrada: `legacy.md` → esperado: `headingIssues` com 1 item cujo `text` começa com `## Task 3:`
- `conta passos` — entrada: `valid-adaptive.md` → esperado: `Task 3.checkboxSteps === 0` e `Task 1.checkboxSteps === 3`
- `extractTask` — entrada: `valid-adaptive.md` com `'Task 3'` e com `'Task 9'` → esperado: texto que começa com `### Task 3:` e não contém `### Task 4`; e `null`
- `linha longa é linear` — entrada: uma linha com 100 mil crases seguida de `\r`; uma linha de tabela `| Task 1 |` com 400 células → esperado: `parsePlan` termina em menos de 200 ms em cada caso
- `entrada não-string` — entrada: `parsePlan(undefined)` → esperado: `TypeError`

**Aceite:**
- O módulo não faz I/O (`node:fs` só nos testes).
- `parsePlan` não lança para nenhuma string.

- [ ] **Step 1: Criar as 3 fixtures**; `git add`
- [ ] **Step 2: Escrever os casos de tarefas, CRLF, ids e cabeçalhos**; `git add` no arquivo de teste
- [ ] **Step 3: Rodar e confirmar a falha**

```bash
node --test tests/lib/test-plan-depth-check.mjs
```

Esperado: FAIL, `Cannot find module` para `scripts/lib/plan-depth-check.mjs`

- [ ] **Step 4: Implementar a normalização, a varredura de cercas e a divisão em tarefas** e rodar até passar esses casos
- [ ] **Step 5: Escrever os casos da linha de profundidade, do mapa e das marcações**, confirmar a falha e implementar até PASS
- [ ] **Step 6: Escrever os casos de cercas, `extractTask` e linha longa**, confirmar a falha e implementar até PASS
- [ ] **Step 7: Commit**

```bash
git add scripts/lib/plan-depth-check.mjs tests/lib/test-plan-depth-check.mjs tests/fixtures/plan-depth/
git commit -m "feat(plan-depth): parser de plano com cercas CommonMark"
```

### Task 3: Regras do verificador e blocos

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: os códigos de achado e `planBlocks` são consumidos pelas Tasks 4, 8 e 9
**Tests:** unit

**Files:**
- Modify: `scripts/lib/plan-depth-check.mjs`
- Test: `tests/lib/test-plan-depth-check.mjs`
- Create: fixtures da tabela "Fixtures por código" em `tests/fixtures/plan-depth/`

**Interfaces:**
- Consumes: `decideLevel`, `signalsFromCodes` (Task 1); `parsePlan` (Task 2)
- Produces: `export const FINDING_CODES` — os 23 códigos da tabela "Regras", nessa ordem
- Produces: `export function checkPlan(markdown, { depth = 'adaptive', requireMap = false, autonomy, endOfExecution = false } = {}) → { legacy, tasks, findings }`
  - `legacy: boolean` — nenhuma tarefa com `depthRaw` e `map === null`
  - `tasks: { task, level, targetLevel, strict, gate: boolean, unlockedBy: string[] }[]` — em plano legado, `level` e `targetLevel` valem `'completo'` e `strict` vale `false`; tarefa sem `depth` válido em plano não legado tem `level: null`
  - `findings: { code: string, task: string | null, message: string }[]`, ordenados pela ordem de `FINDING_CODES` e depois pela ordem das tarefas
  - `TypeError('depth inválido: <valor>')` e `TypeError('autonomy inválida: <valor>')`
- Produces: `export function planBlocks(markdown) → { tasks: string[], gate: string | null }[]` — percorre as tarefas em ordem e fecha um bloco depois de cada tarefa com `**Gate:**` que seja citada no `**Destrava com:**` de ao menos uma tarefa em esboço (em qualquer posição); `gate` é o id dessa tarefa e `null` no último bloco; sem tarefas, `[]`; sem esboço, um bloco só; tarefa com linha de profundidade malformada não é esboço

**Regras:**

| Código | Dispara quando | `task` |
|---|---|---|
| `MAP_REQUIRED` | `requireMap` e `legacy` | `null` |
| `TASK_HEADING_LEVEL` | (`map` existe ou `requireMap`) para cada item de `headingIssues` | `null` |
| `TASK_DUPLICATE_ID` | (`map` existe ou `requireMap`) e duas ou mais tarefas com o mesmo id (`extractTask` e `plan_task` ficariam ambíguos) | id |
| `MAP_PARTIAL` | não legado e a tarefa não tem `depthRaw` | id |
| `MAP_MISSING` | alguma tarefa tem `depthRaw` e `map === null` | `null` |
| `MAP_MISMATCH` | `map` existe e: linha do mapa com id sem tarefa; tarefa com `depthRaw` sem linha no mapa; tarefa com `depthRaw` cuja linha do mapa difere em `levelText` ou no conjunto de sinais (linha malformada conta como `levelText` diferente). Tarefa sem `depthRaw` não entra aqui | id |
| `MAP_NO_CONTEXT` | `map` existe sem `contextLine` | `null` |
| `MAP_NO_APPROVAL` | `map` existe sem `approvalLine` | `null` |
| `MAP_NOT_APPROVED` | `autonomy === 'supervised'`, `approvalLine` presente e diferente de `usuário em ` seguido de data `AAAA-MM-DD` | `null` |
| `DEPTH_LINE_MALFORMED` | `depthRaw` presente e `depth === null` | id |
| `SIGNAL_UNKNOWN` | `signalsFromCodes(depth.signals).unknown` não vazio | id |
| `LEVEL_MISMATCH` | sem `SIGNAL_UNKNOWN` e `decideLevel` difere em `level`, `targetLevel` ou `strict` | id |
| `CONTRACT_BLOCK_TOO_LONG` | tarefa em contrato com cerca de `contentLines > 10` | id |
| `CONTRACT_BLOCK_UNLABELED` | tarefa em contrato com cerca cuja `lang` não é `bash`, `sh`, `shell`, `zsh` nem `console` e cuja `firstContentLine` não contém `referência — não é a implementação` | id |
| `CONTRACT_STRICT_NO_EXAMPLE` | tarefa em contrato `strict` sem cerca com o rótulo | id |
| `CONTRACT_NO_TEST_CASES` | tarefa em contrato com `testCases.length === 0` | id |
| `SKETCH_NO_GATE_REF` | tarefa em esboço com `unlockedBy.length === 0` | id |
| `SKETCH_GATE_NOT_FOUND` | id de `unlockedBy` sem tarefa | id |
| `SKETCH_REF_NOT_GATE` | tarefa referida em `unlockedBy` existe e não tem `gate` | id |
| `SKETCH_GATE_AFTER` | tarefa referida existe, tem `gate` e tem `index` maior que o da tarefa em esboço | id |
| `SKETCH_HAS_BODY` | tarefa em esboço com `checkboxSteps > 0` ou `fences.length > 0` | id |
| `DEPTH_FULL_VIOLATION` | `depth === 'full'`, não legado e tarefa com `level !== 'completo'` | id |
| `SKETCH_AT_END_OF_EXECUTION` | `endOfExecution` e tarefa com `level === 'esboço'` | id |

Plano legado só pode gerar `MAP_REQUIRED`, `TASK_HEADING_LEVEL` e `TASK_DUPLICATE_ID`.

```js
// referência — não é a implementação
const r = checkPlan(md, { requireMap: true, autonomy: 'supervised' });
r.findings.map((f) => `${f.code} ${f.task ?? ''}`); // [] num plano válido
planBlocks(md); // [{ tasks: ['Task 1', 'Task 2'], gate: 'Task 2' }, { tasks: ['Task 3', 'Task 4'], gate: null }]
```

**Fixtures por código** (cada uma é `valid-adaptive.md` com a mudança indicada; opções `{}` quando a coluna não diz outra coisa):

| Arquivo | Mudança | Opções | Códigos esperados (exatos) |
|---|---|---|---|
| `task-heading-level.md` | acrescenta `## Task 5: x` no fim do arquivo | `{}` | `TASK_HEADING_LEVEL` |
| `task-duplicate-id.md` | acrescenta no fim uma segunda `### Task 4: repetida` com a mesma linha de profundidade da `Task 4` | `{}` | `TASK_DUPLICATE_ID` |
| `map-strict-missing.md` | linha do mapa da `Task 1` sem ` (strict)` | `{}` | `MAP_MISMATCH` |
| `map-partial.md` | remove a linha de profundidade da `Task 4` (mantém a linha do mapa) | `{}` | `MAP_PARTIAL` |
| `map-missing.md` | remove a seção do mapa inteira | `{}` | `MAP_MISSING` |
| `map-mismatch.md` | linha do mapa da `Task 4` diz `contrato` | `{}` | `MAP_MISMATCH` |
| `map-no-context.md` | remove `**Contexto da decisão:**` | `{}` | `MAP_NO_CONTEXT` |
| `map-no-approval.md` | remove `**Aprovação do mapa:**` | `{ autonomy: 'supervised' }` | `MAP_NO_APPROVAL` |
| `map-not-approved.md` | aprovação `dispensada (assisted) — revisada na fase R` | `{ autonomy: 'supervised' }` | `MAP_NOT_APPROVED` |
| `depth-line-malformed.md` | linha da `Task 4` com `|` no lugar de ` · ` | `{}` | `DEPTH_LINE_MALFORMED`, `MAP_MISMATCH` |
| `signal-unknown.md` | `Task 4` e sua linha do mapa com sinal `racecondition` | `{}` | `SIGNAL_UNKNOWN` |
| `level-mismatch.md` | `Task 2` e sua linha do mapa com `contrato · sinais: touchesCriticalGuardrail` | `{}` | `LEVEL_MISMATCH` |
| `contract-block-too-long.md` | bloco `ts` da `Task 1` com 11 linhas | `{}` | `CONTRACT_BLOCK_TOO_LONG` |
| `contract-block-ten-lines.md` | bloco `ts` da `Task 1` com 10 linhas | `{}` | nenhum |
| `contract-block-unlabeled.md` | bloco `ts` extra sem rótulo na `Task 2` | `{}` | `CONTRACT_BLOCK_UNLABELED` |
| `contract-strict-no-example.md` | remove o rótulo do bloco `ts` da `Task 1` | `{}` | `CONTRACT_BLOCK_UNLABELED`, `CONTRACT_STRICT_NO_EXAMPLE` |
| `contract-no-test-cases.md` | remove `**Casos de teste:**` e seus itens da `Task 2` | `{}` | `CONTRACT_NO_TEST_CASES` |
| `sketch-no-gate-ref.md` | remove `**Destrava com:**` da `Task 3` | `{}` | `SKETCH_NO_GATE_REF` |
| `sketch-gate-not-found.md` | `**Destrava com:** Task 9` | `{}` | `SKETCH_GATE_NOT_FOUND` |
| `sketch-ref-not-gate.md` | `**Destrava com:** Task 1` | `{}` | `SKETCH_REF_NOT_GATE` |
| `sketch-gate-after.md` | `**Gate:**` sai da `Task 2`, entra na `Task 4`, e `**Destrava com:** Task 4` | `{}` | `SKETCH_GATE_AFTER` |
| `sketch-has-body.md` | acrescenta `- [ ] Step 1: x` na `Task 3` | `{}` | `SKETCH_HAS_BODY` |
| `detailed-with-floor.md` | `Task 3` reescrita como `completo · sinais: floor=completo · motivo: detalhada`, com 2 passos, e linha do mapa igual | `{}` | nenhum |

**Casos de teste:**
- `plano válido não gera achado` — entrada: `valid-adaptive.md` com `{ requireMap: true, autonomy: 'supervised' }` → esperado: `legacy: false` e `findings: []`
- `legado passa sem requireMap` — entrada: `legacy.md` com `{}` → esperado: `legacy: true`, `findings: []` e todos os níveis `completo`
- `legado com requireMap` — entrada: `legacy.md` com `{ requireMap: true }` → esperado: códigos exatos `MAP_REQUIRED` e `TASK_HEADING_LEVEL`
- `uma fixture por código` — entrada: cada linha da tabela "Fixtures por código", com as opções indicadas → esperado: o conjunto de códigos de `findings` é exatamente o da última coluna
- `depth full` — entrada: `valid-adaptive.md` com `{ depth: 'full' }` → esperado: `DEPTH_FULL_VIOLATION` para `Task 1`, `Task 2` e `Task 3`
- `fim da execução` — entrada: `valid-adaptive.md` com `{ endOfExecution: true }` → esperado: `SKETCH_AT_END_OF_EXECUTION` só para `Task 3`
- `sinais em outra ordem` — entrada: `valid-adaptive.md` com `blockedByGate, touchesCriticalGuardrail` na `Task 3` e no mapa → esperado: `findings: []`
- `cerca aninhada não gera falso achado` — entrada: `nested-fence.md` com `{ requireMap: true }` → esperado: `findings: []`
- `CRLF não vira legado` — entrada: `valid-adaptive.md` com `\r\n`, `{ requireMap: true }` → esperado: `legacy: false` e `findings: []`
- `opções inválidas` — entrada: `{ depth: 'raso' }` e `{ autonomy: 'robo' }` → esperado: `TypeError`
- `planBlocks com gate` — entrada: `valid-adaptive.md` → esperado: `[{ tasks: ['Task 1', 'Task 2'], gate: 'Task 2' }, { tasks: ['Task 3', 'Task 4'], gate: null }]`
- `planBlocks sem esboço` — entrada: `legacy.md` → esperado: um bloco com todas as tarefas e `gate: null`
- `planBlocks sem tarefas` — entrada: `''` → esperado: `[]`
- `gate sem dependente em esboço não corta` — entrada: `detailed-with-floor.md` → esperado: um bloco só
- `todo código coberto` — entrada: `FINDING_CODES` → esperado: cada código aparece em ao menos um caso acima

**Aceite:**
- `checkPlan` e `planBlocks` não lançam para nenhuma string de markdown (só `checkPlan` com opções inválidas).

- [ ] **Step 1: Escrever `FINDING_CODES`, os casos de legado e de opções**; confirmar a falha

```bash
node --test tests/lib/test-plan-depth-check.mjs
```

Esperado: FAIL com `SyntaxError: The requested module ... does not provide an export named 'checkPlan'`

- [ ] **Step 2: Implementar o esqueleto de `checkPlan`** (legado, opções, `MAP_REQUIRED`, `TASK_HEADING_LEVEL`) até PASS
- [ ] **Step 3: Regras do mapa e dos ids** — criar as fixtures `map-*`, `task-heading-level.md` e `task-duplicate-id.md`, escrever os casos, confirmar a falha, implementar até PASS
- [ ] **Step 4: Regras de linha, sinal e nível** — fixtures `depth-line-malformed.md`, `signal-unknown.md`, `level-mismatch.md` e o caso de sinais em outra ordem; RED, implementar, PASS
- [ ] **Step 5: Regras de contrato** — fixtures `contract-*`; RED, implementar, PASS
- [ ] **Step 6: Regras de esboço** — fixtures `sketch-*`; RED, implementar, PASS
- [ ] **Step 7: Modos `full` e fim da execução, CRLF e cerca aninhada**; RED, implementar, PASS
- [ ] **Step 8: `planBlocks`** — fixture `detailed-with-floor.md` e os 4 casos; RED, implementar, PASS
- [ ] **Step 9: Commit**

```bash
git add scripts/lib/plan-depth-check.mjs tests/lib/test-plan-depth-check.mjs tests/fixtures/plan-depth/
git commit -m "feat(plan-depth): regras do verificador e cálculo de blocos"
```

### Task 4: CLI do verificador

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: o CLI `check`/`extract`/`blocks` é chamado pelas skills das Tasks 7 a 10 e pela Task 11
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
  - exit 2 com mensagem em stderr: subcomando ausente ou desconhecido; caminho ausente; flag desconhecida ou repetida; `--depth` ou `--autonomy` inválido; `extract` sem `taskId` ou com `taskId` fora de `Task <id>`; arquivo recusado
- Leitura do plano (arquivo recusado → exit 2): `realpathSync` do caminho precisa ficar dentro de `realpathSync(process.cwd())`, conferido com `path.relative` (recusa resultado vazio, que começa com `..` ou absoluto; nunca por prefixo de string); abrir com `O_RDONLY | O_NONBLOCK`; `fstatSync(fd).isFile()` obrigatório; ler com `readSync` até 1 MiB + 1 byte e recusar acima de 1 MiB; fechar o descritor em qualquer caminho

```bash
# referência — não é a implementação
node scripts/plan-depth-check.mjs check "$PLANO" --require-map --autonomy=supervised
node scripts/plan-depth-check.mjs extract "$PLANO" "Task 4"
node scripts/plan-depth-check.mjs blocks "$PLANO"
```

**Casos de teste:**
- `check válido sai com 0` — entrada: `check tests/fixtures/plan-depth/valid-adaptive.md --require-map --autonomy=supervised` (cwd na raiz do repo) → esperado: exit 0 e `JSON.parse(stdout).findings` vazio
- `check com achado sai com 1` — entrada: `check level-mismatch.md` → esperado: exit 1 e `findings[0].code === 'LEVEL_MISMATCH'`
- `require-map em legado` — entrada: `check legacy.md --require-map` → esperado: exit 1 e código `MAP_REQUIRED`
- `depth full` — entrada: `check valid-adaptive.md --depth=full` → esperado: exit 1 e código `DEPTH_FULL_VIOLATION`
- `fim da execução` — entrada: `check valid-adaptive.md --end-of-execution` → esperado: exit 1 e código `SKETCH_AT_END_OF_EXECUTION`
- `extract` — entrada: `extract valid-adaptive.md "Task 3"` → esperado: exit 0 e stdout começa com `### Task 3:`
- `extract inexistente` — entrada: `extract valid-adaptive.md "Task 9"` → esperado: exit 1
- `blocks` — entrada: `blocks valid-adaptive.md` → esperado: exit 0 e 2 blocos
- `caminho fora do diretório` — entrada: cwd num `mkdtempSync`, caminho absoluto de `valid-adaptive.md` do repo → esperado: exit 2
- `diretório irmão` — entrada: cwd `<tmp>/repo`, plano em `<tmp>/repo-x/plano.md` passado como `../repo-x/plano.md` → esperado: exit 2
- `symlink para fora` — entrada: cwd num `mkdtempSync` com symlink `plano.md` → `/etc/hostname` → esperado: exit 2
- `FIFO não trava` — entrada: cwd num `mkdtempSync` com FIFO criado por `mkfifo` (caso pulado se `mkfifo` não existir), `spawnSync` com `timeout: 5000` → esperado: exit 2 e sem timeout
- `arquivo acima de 1 MiB` — entrada: cwd num `mkdtempSync` com `plano.md` de 1 MiB + 10 bytes → esperado: exit 2
- `uso errado sai com 2` — entrada: sem argumentos; `check` sem caminho; `check valid-adaptive.md --autonomy=robo`; `check valid-adaptive.md --foo`; `check valid-adaptive.md --require-map --require-map`; `extract valid-adaptive.md`; `extract valid-adaptive.md "Tarefa 1"` → esperado: exit 2 em todos

**Aceite:**
- stdout de `check` e `blocks` é sempre JSON válido quando o exit é 0 ou 1.

- [ ] **Step 1: Escrever os casos de `check`, `extract` e `blocks`** no `describe('plan-depth-check CLI')` e confirmar a falha

```bash
node --test tests/e2e/plan-depth.e2e.test.mjs
```

Esperado: FAIL nos casos do CLI do verificador (script inexistente)

- [ ] **Step 2: Implementar os subcomandos e o parse de flags** até passar esses casos
- [ ] **Step 3: Escrever os casos de leitura segura e de uso errado** e confirmar a falha
- [ ] **Step 4: Implementar a leitura segura** até PASS
- [ ] **Step 5: Commit**

```bash
git add scripts/plan-depth-check.mjs tests/e2e/plan-depth.e2e.test.mjs
git commit -m "feat(plan-depth): CLI check, extract e blocks com leitura segura"
```

### Task 5: `planning.depth` no parser único

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: `read-planning-depth` é chamado pelas skills das Tasks 7, 8 e 9
**Tests:** unit + e2e

**Files:**
- Modify: `scripts/lib/devflow-config.mjs` (função nova ao lado de `readStandardsMaterialize`; ramo novo em `main()`; linha de uso no `else` final e no comentário do topo)
- Test: `tests/lib/test-devflow-config-planning-depth.mjs`
- Test: `tests/e2e/plan-depth.e2e.test.mjs` (novo `describe('devflow-config read-planning-depth')`)

**Interfaces:**
- Consumes: `readBlockField` (mesmo arquivo)
- Produces: `export function readPlanningDepth(src) → { depth: 'adaptive' | 'full', unknownValue: string | null }` — `readBlockField(src, 'planning', 'depth')`, remove um par de aspas simples ou duplas em volta do valor, trata vazio como ausente; ausente ou `adaptive` → `adaptive`; `full` → `full`; outro valor → `full` com `unknownValue`
- Produces (CLI): `devflow-config.mjs read-planning-depth <path>` → stdout `adaptive\n` ou `full\n`; com `unknownValue`, stderr `aviso: planning.depth "<valor>" desconhecido; usando full\n`; arquivo ausente ou ilegível → `adaptive`; exit 0 sempre

```bash
# referência — não é a implementação
DEPTH=$(node "$CLAUDE_PLUGIN_ROOT/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml)
```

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

Esperado: FAIL com `SyntaxError` (export `readPlanningDepth` inexistente)

- [ ] **Step 3: Implementar `readPlanningDepth`** e rodar o mesmo comando até PASS
- [ ] **Step 4: Escrever os casos E2E e confirmar a falha** com `node --test tests/e2e/plan-depth.e2e.test.mjs`
- [ ] **Step 5: Implementar o ramo `read-planning-depth`** até PASS e rodar `node --test tests/lib/devflow-config-pure.test.mjs tests/lib/devflow-config-parity.test.mjs`
- [ ] **Step 6: Commit**

```bash
git add scripts/lib/devflow-config.mjs tests/lib/test-devflow-config-planning-depth.mjs tests/e2e/plan-depth.e2e.test.mjs
git commit -m "feat(config): planning.depth no parser único"
```

### Task 6: Stories com profundidade — ondas, dispatch e runner

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: libs e CLIs de stories, consumidos só pela skill da Task 10
**Tests:** unit

**Files:**
- Modify: `scripts/lib/orchestrator-waves.mjs`
- Modify: `scripts/lib/orchestrator-dispatch.mjs`
- Modify: `scripts/runner-lib.mjs`
- Test: `tests/orchestrator/orchestrator-waves.test.mjs`, `tests/orchestrator/orchestrator-dispatch.test.mjs`, `tests/scripts/test-skill-node-clis.mjs`, `tests/runner/test-runner-lib.mjs` (casos novos; os existentes ficam intactos)

**Interfaces:**
- Produces: `readyStories(stories, doneIds, inFlightIds, maxWidth = Infinity) → string[]` — assinatura mantida; passa a excluir stories em esboço e com `gate: true`
- Produces: `export function readyGates(stories, doneIds, inFlightIds) → string[]` — `gate: true`, fora de esboço, fora de `doneIds` e de `inFlightIds`, todas as dependências em `doneIds`; sem limite de largura
- Produces: `export function storiesToDetail(stories, doneIds) → string[]` — em esboço, fora de `doneIds`, todas as dependências em `doneIds`
- Falha fechada, aplicada por `readyStories`, `readyGates`, `storiesToDetail` e `countWithDepth` antes de filtrar ou contar (mensagens com o id da story):
  - `gate` presente e não booleano → `Error('gate deve ser boolean na story <id>')`
  - `depth` presente (inclusive `null` e `''`) e, depois de `normalize('NFC')`, fora de `completo`, `contrato` e `esboço` → `Error('depth inválido na story <id>: <valor>')`
  - `depth` ausente quando alguma story do conjunto tem `depth`, ou quando a própria story tem `gate`, `plan_task`, `has_plan_task`, `target_depth`, `strict` ou `acceptance` → `Error('depth ausente na story <id>')`
  - conjunto com `depth`: dependência para id inexistente → `Error('story <id> depende de id inexistente: <dep>')`; id duplicado → `Error('id duplicado: <id>')`
  - ids em `Set`/`Map`, nunca objeto literal
  - conjunto sem nenhuma story com `depth` (legado): comportamento de hoje, com o descarte silencioso de dependência inexistente
- Produces: `export function countWithDepth(stories) → number` em `orchestrator-dispatch.mjs`, com a mesma validação (lança nos mesmos casos)
- Produces (CLI em `orchestrator-dispatch.mjs`, JSON por stdin, SI-1):
  - `ready` ← `{ stories, doneIds?, inFlightIds?, maxWidth? }`; `ready-gates` ← `{ stories, doneIds?, inFlightIds? }`; `to-detail` ← `{ stories, doneIds? }` → stdout array JSON de ids
  - `count-with-depth` ← `{ stories }` → stdout número
  - todos aplicam `normalizeStories`; `doneIds`/`inFlightIds` ausentes valem `[]`; `maxWidth` ausente vale `Infinity`
  - stdin acima de 256 KiB, JSON inválido ou erro da lib → mensagem em stderr e exit 1
  - subcomando ausente ou desconhecido → uso em stderr e exit 2; `independent-count` não muda
  - detecção de execução direta trocada para `import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href` (hoje, executado por symlink ou com espaço no caminho, o script sai com 0 sem fazer nada)
- Produces (teste): em `tests/scripts/test-skill-node-clis.mjs`, `import { spawnSync } from "node:child_process"` e `const runRaw = (file, args, input) => spawnSync("node", [join(LIB, file), ...args], { input, encoding: "utf8" });`, para os casos com exit diferente de 0
- Produces: `getNextStory(stories, maxRetries)` em `scripts/runner-lib.mjs` ignora stories cujo `depth`, normalizado para NFC, é `esboço`, nos três ramos (travadas, falhas e pendentes)

**Casos de teste:**
- `ready exclui esboço` — entrada: `[{ id: 'a', depth: 'contrato' }, { id: 'b', depth: 'esboço' }]`, `doneIds: []` → esperado: `['a']`
- `ready exclui gate` — entrada: `[{ id: 'g', gate: true, depth: 'contrato' }, { id: 'a', depth: 'contrato' }]` → esperado: `['a']`
- `readyGates` — entrada: a lista anterior, sem e com `inFlightIds: ['g']` → esperado: `['g']` e `[]`
- `storiesToDetail espera o gate` — entrada: `[{ id: 'g', gate: true, depth: 'contrato' }, { id: 's', depth: 'esboço', depends_on: ['g'] }]` com `doneIds: []` e com `['g']` → esperado: `[]` e `['s']`
- `esboço em NFD` — entrada: `depth: 'esboço'.normalize('NFD')` sem dependências → esperado: fora de `readyStories` e dentro de `storiesToDetail`
- `gate não booleano lança` — entrada: `gate: 'true'`, `gate: 1` → esperado: `Error` com `gate deve ser boolean`
- `depth inválido lança` — entrada: `depth: 'raso'`, `depth: null`, `depth: ''`, `depth: 'Esboço'` → esperado: `Error` com `depth inválido`
- `depth ausente num conjunto com depth lança` — entrada: `[{ id: 'a', depth: 'contrato' }, { id: 'b' }]` → esperado: `Error` com `depth ausente na story b`
- `depth ausente com campo novo lança` — entrada: `[{ id: 'a', plan_task: 'p.md#Task 1' }]` → esperado: `Error` com `depth ausente`
- `dependência inexistente lança` — entrada: `[{ id: 's', depth: 'esboço', depends_on: ['Task 2'] }]` e `depends_on: ['toString']` → esperado: `Error` com `id inexistente` nos dois
- `id duplicado lança` — entrada: duas stories `id: 'a'` com `depth` → esperado: `Error` com `id duplicado`
- `legado mantém o descarte` — entrada: `[{ id: 'a', depends_on: ['x'] }]` → esperado: `readyStories` devolve `['a']`
- `countWithDepth` — entrada: `[{ id: 'a', depth: 'completo' }, { id: 'b', depth: 'contrato' }]` e `[{ id: 'a' }, { id: 'b' }]` → esperado: `2` e `0`
- `countWithDepth valida` — entrada: `[{ id: 'a', depth: null }]`, `[{ id: 'a', has_plan_task: true }]`, `[{ id: 'a', gate: true }]`, `[{ id: 'a' }, { id: 'b', depth: 'contrato' }]` → esperado: `Error` nos quatro
- (CLI) `ready, ready-gates e to-detail via stdin` — entrada: stories com `blocked_by`: `g` (gate, contrato), `s` (esboço, `blocked_by: ['g']`) e `a` (contrato) → esperado: `ready` = `["a"]`, `ready-gates` = `["g"]`, `to-detail` = `[]`; com `doneIds: ['g']`, `to-detail` = `["s"]`
- (CLI) `count-with-depth` — entrada: `{ stories: [{ id: 'a', depth: 'contrato' }] }` → esperado: stdout `1`; com `{ stories: [{ id: 'a', depth: null }] }` → exit 1
- (CLI) `detecção por realpath` — entrada: `orchestrator-dispatch.mjs` executado por um symlink num `mkdtempSync`, com subcomando `bogus` → esperado: exit 2
- (CLI) `erro sai com 1` — entrada: `ready` com uma story `depth: 'raso'`; `ready` com stdin de 300 KiB → esperado: exit 1 nos dois
- (CLI) `subcomando desconhecido sai com 2` — entrada: `bogus`; nenhum subcomando → esperado: exit 2
- (runner) `getNextStory ignora esboço` — entrada: pendentes `S1` (esboço, priority 1) e `S2` (contrato, priority 2) → esperado: `S2`; só `S1` pendente → esperado: `null`

**Aceite:**
- `computeWaves`, `independentCount` e `normalizeStories` sem mudança de comportamento; todos os testes existentes de `tests/orchestrator/` e `tests/runner/` passam.

- [ ] **Step 1: Escrever os casos de validação (falha fechada)** em `orchestrator-waves.test.mjs`; RED

```bash
node --test tests/orchestrator/orchestrator-waves.test.mjs
```

Esperado: FAIL nos casos novos

- [ ] **Step 2: Implementar a validação** até passar esses casos
- [ ] **Step 3: Escrever os casos de `readyStories`, `readyGates`, `storiesToDetail` e NFD**; RED; implementar; PASS
- [ ] **Step 4: Escrever `countWithDepth` e os casos de CLI** (com `runRaw`); RED

```bash
node --test tests/orchestrator/orchestrator-dispatch.test.mjs tests/scripts/test-skill-node-clis.mjs
```

- [ ] **Step 5: Implementar `countWithDepth` e os subcomandos** até PASS
- [ ] **Step 6: Escrever o caso do runner**; RED com `node --test tests/runner/test-runner-lib.mjs`; implementar; PASS
- [ ] **Step 7: Commit**

```bash
git add scripts/lib/orchestrator-waves.mjs scripts/lib/orchestrator-dispatch.mjs scripts/runner-lib.mjs tests/orchestrator/ tests/scripts/test-skill-node-clis.mjs tests/runner/test-runner-lib.mjs
git commit -m "feat(orchestrator): stories com profundidade e falha fechada"
```

### Task 7: Skill `prevc-planning`, schema de stories e teste de ligação

**Agent:** documentation-writer
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: `CALLS`, `PROBES` e `findCalls` do teste de ligação são estendidos pelas Tasks 8, 9 e 10
**Tests:** unit (ligação skill → script) + testes existentes das skills

**Files:**
- Modify: `skills/prevc-planning/SKILL.md`
- Modify: `templates/stories-schema.yaml`
- Modify: `scripts/lib/path-resolver.mjs` (subcomando ausente ou desconhecido sai com 2)
- Create: `tests/validation/test-plan-depth-skill-wiring.mjs`
- Test: `tests/validation/test-adr-path-resolver.mjs`

**Interfaces:**
- Consumes: CLIs das Tasks 1, 4 e 5; `scripts/lib/path-resolver.mjs adr-globs`
- Produces (comandos que a skill passa a chamar):
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml`
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/lib/path-resolver.mjs" adr-globs` (localiza o `README.md` do índice para ler a coluna "Categoria")
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-decision.mjs" batch`, com JSON em heredoc de delimitador entre aspas (`<<'JSON'`) contendo só ids de tarefa e booleanos
  - `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" --require-map --autonomy="$AUTONOMY"` (sem `--require-map` quando `DEPTH=full`), com `PLANO`, `DEPTH` e `AUTONOMY` definidos no mesmo comando
- Produces (SKILL.md, seções):
  - Checklist, item 4: cita os passos 4a, 4b e 4c
  - `## Step 4: Write Plan` (título mantido): intro que lê `planning.depth`; `### Step 4a — Esqueleto`; `### Step 4b — Profundidade` (sinais, categoria da ADR pelo índice, `batch`, mapa, aprovação por autonomia com a linha `**Aprovação do mapa:**`, linha de contexto sem ADR/knowledge); `### Step 4c — Detalhamento` (nível prevalece sobre "código em todo passo" do `writing-plans` em contrato e esboço; "No Placeholders" vale para o que o nível exige); `### Gramática da profundidade` (spec, seção 3, inclusive CRLF, marcações no início da linha e cercas); `full` pula 4a e 4b
  - `### Plan Header Extension`: acrescenta `## Mapa de profundidade` com `**Contexto da decisão:**` e `**Aprovação do mapa:**`
  - `### Agent Annotations Per Task`: exemplo passa de `## Task Group:` para `### Task N:` com `**Profundidade:**`, `**Gate:**` e `**Destrava com:**`; os termos "task group" e "agent annotation" continuam no texto
  - `### Step 4.5`: abre com "só depois que o Step 5.5 sair com 0"; Path B: uma tarefa = uma story; `blocked_by` inclui as stories dos gates de `**Destrava com:**`; campos `depth`, `target_depth`, `strict`, `gate`, `acceptance`, `plan_task`; dividir story grande só vale sem `plan_task`; aviso de que planos com profundidade rodam no loop sequencial (decisão 10)
  - `## Step 5.5`: aceita `**Casos de teste:**` como teste declarado em contrato; esboço isento; roda o `check` e só passa com saída 0
  - `## Step 6: Gate Check`: acrescenta "verificador com saída 0"
- Produces (`templates/stories-schema.yaml`): os 6 campos novos na story de exemplo, como no bloco abaixo
- Produces (`path-resolver.mjs`): sem subcomando ou com subcomando diferente de `adr-globs`, imprime `uso: path-resolver.mjs adr-globs` em stderr e sai com 2
- Produces (`tests/validation/test-plan-depth-skill-wiring.mjs`):
  - `const FIXTURE = 'tests/fixtures/plan-depth/valid-adaptive.md'`
  - `const CALLS = { 'skills/prevc-planning/SKILL.md': [['scripts/lib/devflow-config.mjs', 'read-planning-depth'], ['scripts/lib/path-resolver.mjs', 'adr-globs'], ['scripts/plan-depth-decision.mjs', 'batch'], ['scripts/plan-depth-check.mjs', 'check']] }` — as Tasks 8, 9 e 10 acrescentam chaves
  - `const PROBES = { '<script> <sub>': { args: string[], input: string } }` — uma chamada canônica por par, com os argumentos depois do subcomando e cwd na raiz do repo; `check` usa `args: [FIXTURE]`, `batch` usa `input: '[]'`, `read-planning-depth` usa um caminho inexistente e `adr-globs` usa `args: []`
  - `function findCalls(markdown) → Array<[script, subcommand]>` — casa `node "${CLAUDE_PLUGIN_ROOT}/<script>" <sub>`, `node ${CLAUDE_PLUGIN_ROOT}/<script> <sub>` e `node "$CLAUDE_PLUGIN_ROOT/<script>" <sub>` em qualquer posição da linha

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
- `findCalls casa as três grafias` — entrada: `'node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" x\nnode ${CLAUDE_PLUGIN_ROOT}/scripts/b.mjs y\nprintf x | node "$CLAUDE_PLUGIN_ROOT/scripts/lib/c.mjs" z'` → esperado: `[['scripts/a.mjs', 'x'], ['scripts/b.mjs', 'y'], ['scripts/lib/c.mjs', 'z']]`
- `cada skill chama o que CALLS declara` — entrada: cada chave de `CALLS` → esperado: `findCalls` do arquivo contém todos os pares declarados
- `PROBES cobre CALLS` — entrada: todos os pares de `CALLS` → esperado: cada par tem entrada em `PROBES`
- `sonda válida` — entrada: cada script de `CALLS`, executado com o subcomando `__sonda_invalida__` e `input: ''` → esperado: exit 2 (script que sai com 0 para subcomando falso invalida a sonda e falha o teste)
- `cada chamada existe e aceita o subcomando` — entrada: cada par de `CALLS`, executado com `spawnSync('node', [script, sub, ...PROBES[par].args], { input: PROBES[par].input })` → esperado: exit 0 ou 1
- `path-resolver recusa subcomando` — entrada: `node scripts/lib/path-resolver.mjs bogus` e sem argumentos → esperado: exit 2 (em `test-adr-path-resolver.mjs`)
- `testes existentes do planning continuam verdes` — entrada: o comando do Step 9 → esperado: PASS

**Aceite:**
- `## Step 4: Write Plan`, "task group", "agent annotation" e "stories.yaml" continuam no SKILL.md.
- Nenhum `node -e` novo na skill.

- [ ] **Step 1: Escrever o teste do `path-resolver`**, RED, implementar a saída 2, PASS com `node --test tests/validation/test-adr-path-resolver.mjs`
- [ ] **Step 2: Escrever `tests/validation/test-plan-depth-skill-wiring.mjs`** e dar `git add`
- [ ] **Step 3: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs
```

Esperado: FAIL em `cada skill chama o que CALLS declara` (a skill ainda não chama os scripts)

- [ ] **Step 4: Alterar o Checklist e a intro do `## Step 4: Write Plan`** (leitura de `planning.depth`)
- [ ] **Step 5: Escrever `### Step 4a`, `### Step 4b` e `### Step 4c`**
- [ ] **Step 6: Escrever `### Gramática da profundidade` e ajustar `### Plan Header Extension` e `### Agent Annotations Per Task`**
- [ ] **Step 7: Ajustar `### Step 4.5` e `templates/stories-schema.yaml`**
- [ ] **Step 8: Ajustar `## Step 5.5` e `## Step 6: Gate Check`**; rodar o comando do Step 3 até PASS
- [ ] **Step 9: Rodar os testes existentes das skills**

```bash
node --test tests/validation/test-prevc-planning-step3.5.mjs tests/validation/test-planning-required-signals.mjs tests/validation/test-existing-project-support.mjs tests/validation/test-structural.mjs tests/validation/test-skill-adr-refs.mjs tests/validation/test-tdd-enforcement.mjs tests/omp/test-phase-skills-roles.mjs
```

Esperado: PASS

- [ ] **Step 10: Commit**

```bash
git add skills/prevc-planning/SKILL.md templates/stories-schema.yaml scripts/lib/path-resolver.mjs tests/validation/test-plan-depth-skill-wiring.mjs tests/validation/test-adr-path-resolver.mjs
git commit -m "feat(prevc-planning): passos 4a/4b/4c e mapa de profundidade"
```

### Task 8: Skills de revisão, fluxo, dispatch e config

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
- Consumes: CLI `check` (Task 4); códigos `LEVEL_MISMATCH` e `MAP_REQUIRED` (Task 3); `read-planning-depth` (Task 5)
- Produces (texto):
  - `prevc-review`, `## Step 3: Feasibility Review`: critério **Depth** que lê `planning.depth` com `node "$CLAUDE_PLUGIN_ROOT/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml` e roda `node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" --autonomy="$AUTONOMY"` (com `--require-map` quando `adaptive`), definindo as variáveis no mesmo comando; `LEVEL_MISMATCH` → REVISE; conferir se algum sinal foi mal avaliado (em especial `definesSharedContract` para interface com dois ou mais consumidores) continua com o revisor; "Granularity: 2-5 minutes" vale para completo e contrato; esboço revisado só em objetivo, entregável e gate
  - `prevc-flow`: linha `autonomy:assisted` da tabela do Step 2.5 e coluna assisted da linha **E** da tabela "Autonomy affects phase behavior" citam a pausa para o usuário aprovar o bloco detalhado depois de cada gate
  - `parallel-dispatch`: Step 1 ganha `- [ ] Nenhuma tarefa em esboço nem tarefa com **Gate:**`; o template do Step 2 ganha `Depth: [completo | contrato]`
  - `config`: nova `### 3.1 Chaves com padrão (fora da entrevista)` com `planning.depth` (valores, desconhecido vale `full`, leitura por `read-planning-depth`, efeito no AO: planos com profundidade rodam em sequência)
  - `references/skills-map.md`: no diagrama, `superpowers:writing-plans` ganha "(profundidade por tarefa: completo | contrato | esboço)"
  - `using-devflow`: linha **assisted** da tabela "Autonomy Modes" cita a aprovação do bloco detalhado depois de cada gate
- Produces (`CALLS`): `'skills/prevc-review/SKILL.md': [['scripts/lib/devflow-config.mjs', 'read-planning-depth'], ['scripts/plan-depth-check.mjs', 'check']]`

**Casos de teste:**
- `prevc-review chama read-planning-depth e check` — entrada: `CALLS` com a chave de `prevc-review` → esperado: os casos de ligação da Task 7 passam para ela
- `testes existentes das skills tocadas continuam verdes` — entrada: o comando do Step 9 → esperado: PASS

**Aceite:**
- Nenhum `AskUserQuestion` novo no `config`.
- "Autonomy Upgrade", "Downgrade" e "preserves ALL progress" continuam no `prevc-flow`.

- [ ] **Step 1: Acrescentar a chave de `prevc-review` em `CALLS`**
- [ ] **Step 2: Rodar e confirmar a falha** com `node --test tests/validation/test-plan-depth-skill-wiring.mjs`
- [ ] **Step 3: Alterar `skills/prevc-review/SKILL.md`** e rodar a ligação até PASS
- [ ] **Step 4: Alterar `skills/prevc-flow/SKILL.md`**
- [ ] **Step 5: Alterar `skills/parallel-dispatch/SKILL.md`**
- [ ] **Step 6: Alterar `skills/config/SKILL.md`**
- [ ] **Step 7: Alterar `references/skills-map.md`**
- [ ] **Step 8: Alterar `skills/using-devflow/SKILL.md`**
- [ ] **Step 9: Rodar a ligação e os testes existentes**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs tests/validation/test-existing-project-support.mjs tests/omp/test-parallel-dispatch-omp-branch.mjs tests/validation/test-config-skill-askquestion.mjs tests/instinct/test-config-interview.mjs tests/validation/test-skill-adr-refs.mjs tests/validation/test-structural.mjs tests/omp/test-phase-skills-roles.mjs
```

Esperado: PASS

- [ ] **Step 10: Commit**

```bash
git add skills/prevc-review/SKILL.md skills/prevc-flow/SKILL.md skills/parallel-dispatch/SKILL.md skills/config/SKILL.md references/skills-map.md skills/using-devflow/SKILL.md tests/validation/test-plan-depth-skill-wiring.mjs
git commit -m "docs(skills): profundidade na revisão, fluxo, dispatch e config"
```

### Task 9: Skill `prevc-execution` — blocos, gate e detalhamento

**Agent:** documentation-writer
**Profundidade:** completo · sinais: subtleRuntimeSemantics · motivo: a ordem bloco → gate → detalhamento → aprovação é a própria correção
**Tests:** unit (ligação) + testes existentes da skill

**Files:**
- Modify: `skills/prevc-execution/SKILL.md`
- Test: `tests/validation/test-plan-depth-skill-wiring.mjs`

**Interfaces:**
- Consumes: `check`, `blocks` (Task 4); `decide` com `--floor` (Task 1); `read-planning-depth` (Task 5)
- Produces: texto da skill abaixo; entradas de `CALLS` e `PROBES` para `prevc-execution`

- [ ] **Step 1: Acrescentar a ligação**

No objeto `CALLS` de `tests/validation/test-plan-depth-skill-wiring.mjs`, acrescente a chave:

```js
  "skills/prevc-execution/SKILL.md": [
    ["scripts/plan-depth-check.mjs", "check"],
    ["scripts/plan-depth-check.mjs", "blocks"],
    ["scripts/plan-depth-decision.mjs", "decide"],
    ["scripts/lib/devflow-config.mjs", "read-planning-depth"],
  ],
```

No objeto `PROBES`, acrescente:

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

Antes de executar, confira o plano e calcule os blocos. Variáveis de shell não persistem entre chamadas: defina `PLANO` no mesmo comando.

```bash
PLANO="docs/superpowers/plans/<arquivo>.md"
git status --porcelain -- "$PLANO"
node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO"
node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" blocks "$PLANO"
node "$CLAUDE_PLUGIN_ROOT/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml
```

- **Qualquer saída diferente de 0** de `check` ou `blocks`: pare e mostre ao usuário. Saída 1 quer dizer que o plano mudou depois da fase R; saída 2, que o caminho está errado ou o arquivo foi recusado.
- **Plano canônico com mudança não commitada** (`git status --porcelain -- "$PLANO"` não vazio): pare e mostre ao usuário. Um detalhamento interrompido antes da aprovação deixa o plano assim, e a aprovação ainda não aconteceu.
- **Plano legado** (`check` devolve `legacy: true`): com `planning.depth: adaptive`, o plano não tem mapa — pode ser um plano escrito antes desta versão do DevFlow ou um mapa removido depois da fase R. Avise e peça confirmação ao usuário (em autonomous, escale). Com `full`, siga sem perguntar. Confirmado, ignore `blocks` e execute o plano inteiro como antes desta versão.
- **Plano não legado:** `blocks` devolve `[{ tasks, gate }]`; `blocks` vazio é erro (pare e mostre ao usuário). Plano sem tarefa em esboço é um bloco só, e a execução segue como sempre.
````

- [ ] **Step 5: Acrescentar a execução em blocos ao Step 3**

Logo antes de `### Full Mode (dotcontext owns execution)`, insira:

````markdown
### Execução em blocos delimitados por gate

Vale para a execução padrão: supervised, e assisted ou autonomous sem `stories.yaml`. Com `stories.yaml`, o `devflow:autonomous-loop` aplica a mesma regra por story.

<HARD-GATE>
Tarefa em esboço (`**Profundidade:** esboço → …`) NUNCA é executada nem despachada. Ela só roda depois de detalhada, verificada e aprovada, conforme "Depois do gate".
</HARD-GATE>

Execute um bloco por vez, na ordem devolvida por `blocks` (plano legado confirmado: um bloco só, com o plano inteiro). O executor recebe **só as tarefas ainda não concluídas do bloco**:

| Modo | Como o bloco executa |
|---|---|
| Full | Os Steps 3a–3e abaixo orquestram só essas tarefas |
| Lite | A execução lê essas tarefas no plano canônico |
| Minimal | `superpowers:subagent-driven-development` (ou `executing-plans`) recebe só essas tarefas |

O estado de conclusão vem do rastreio do modo: `plan({ action: "getStatus" })` no Full, as caixas de `.context/plans/<slug>.md` no Lite e o ledger do SDD no Minimal. Depois de um detalhamento os blocos são recalculados e podem se juntar; por isso a regra é sempre "só as não concluídas".

O SDD executa o que recebe sem parar ("Execute all tasks from the plan without stopping"). Por isso a pausa acontece aqui, entre um bloco e o seguinte, nunca dentro dele. Quando o bloco termina, a tarefa de gate dele (o campo `gate` de `blocks`) terminou.

Antes de executar um bloco que contém tarefa em esboço, todos os gates do `**Destrava com:**` dela precisam ter concluído, e ela precisa ter passado por "Depois do gate".

### Depois do gate

Quando um bloco termina com gate:

1. **Registre o resultado** na tarefa de gate do plano canônico, logo abaixo de `**Gate:**`:
   `**Resultado do gate:** aprovado — <resumo>` ou `**Resultado do gate:** reprovado — <resumo>`.
2. **Gate reprovado:** pare e escale ao usuário, em qualquer autonomia. As tarefas destravadas por esse gate voltam para a fase P (replanejamento). Não detalhe nem execute nada que dependa dele.
3. **Gate aprovado:** para cada tarefa em esboço cujos gates de `**Destrava com:**` concluíram:
   - reavalie os três sinais restantes (`touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `definesSharedContract`) com o que o gate descobriu;
   - chame a lib usando como piso o nível decidido na fase P (o que vem depois de `esboço →` na linha de profundidade):

     ```bash
     node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-decision.mjs" decide \
       --touches-critical-guardrail=<bool> --subtle-runtime-semantics=<bool> \
       --defines-shared-contract=<bool> --blocked-by-gate=false --floor=<nível da fase P>
     ```

   - reescreva a tarefa no `level` devolvido, no formato do Step 4c da `devflow:prevc-planning`: nova linha `**Profundidade:**` com os códigos de `reasons` em `sinais:`, corpo completo ou contrato, `**Destrava com:**` mantido como histórico e o mesmo id de tarefa. Atualize a linha dela no `## Mapa de profundidade`.
4. **Rode o verificador** e corrija até sair com 0:

   ```bash
   PLANO="docs/superpowers/plans/<arquivo>.md"
   node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO"
   ```

5. **Revisão curta** das tarefas reescritas: Step 3 (Feasibility Review) e Step R.x (ADR conflict gate) da `devflow:prevc-review`.
6. **Aprovação:** mostre as tarefas detalhadas ao usuário e espere o ok. Sem o ok, nada é commitado nem executado.
7. **Commit próprio**, só do plano e só depois da aprovação: `docs(plan): detalha o bloco pós-<id do gate>`.
8. Recalcule `blocks` e siga pelo primeiro bloco com tarefa não concluída, entregando só as não concluídas.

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
**REQUIRED SUB-SKILL:** Invoke `superpowers:subagent-driven-development` (if subagents available) or `superpowers:executing-plans` (sequential), passing **only the not-yet-completed tasks of the current block** (see "Execução em blocos delimitados por gate"; a confirmed legacy plan is a single block with the whole plan).

Execute tasks per superpowers workflow without agent guidance.
```

- [ ] **Step 7: Ajustar o gate da fase E**

Em `## Step 4: Gate Check`, depois do bullet `- Test-first ordering verified: every implementation task has a preceding test task`, insira:

````markdown
- No task left in esboço:
  ```bash
  PLANO="docs/superpowers/plans/<arquivo>.md"
  node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --end-of-execution
  ```
  exits 0
````

- [ ] **Step 8: Acrescentar anti-patterns**

No fim da tabela de `## Anti-Patterns`, acrescente:

```markdown
| "A tarefa em esboço é simples, vou implementar direto" | Esboço nunca executa. Detalhe, verifique e aprove antes. |
| "Vou entregar o plano inteiro ao SDD" | O SDD não para. Entregue só as tarefas não concluídas do bloco até o próximo gate. |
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

### Task 10: Skill `autonomous-loop` — seleção por profundidade e trava do AO

**Agent:** documentation-writer
**Profundidade:** completo · sinais: subtleRuntimeSemantics · motivo: a ordem to-detail → ready-gates → ready e a trava do AO são a própria correção
**Tests:** unit (ligação) + testes existentes da skill

**Files:**
- Modify: `skills/autonomous-loop/SKILL.md`
- Test: `tests/validation/test-plan-depth-skill-wiring.mjs`

**Interfaces:**
- Consumes: `ready`, `ready-gates`, `to-detail`, `count-with-depth` (Task 6); `extract`, `check` (Task 4); `decide` (Task 1); "Depois do gate" (Task 9)
- Produces: texto da skill abaixo; entradas de `CALLS` e `PROBES` para `autonomous-loop`

- [ ] **Step 1: Acrescentar a ligação**

No objeto `CALLS`, acrescente a chave:

```js
  "skills/autonomous-loop/SKILL.md": [
    ["scripts/lib/orchestrator-dispatch.mjs", "count-with-depth"],
    ["scripts/lib/orchestrator-dispatch.mjs", "to-detail"],
    ["scripts/lib/orchestrator-dispatch.mjs", "ready-gates"],
    ["scripts/lib/orchestrator-dispatch.mjs", "ready"],
    ["scripts/plan-depth-check.mjs", "extract"],
  ],
```

No objeto `PROBES`, acrescente:

```js
  "scripts/lib/orchestrator-dispatch.mjs count-with-depth": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs to-detail": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs ready-gates": { args: [], input: '{"stories":[]}' },
  "scripts/lib/orchestrator-dispatch.mjs ready": { args: [], input: '{"stories":[]}' },
  "scripts/plan-depth-check.mjs extract": { args: [FIXTURE, "Task 1"], input: "" },
```

- [ ] **Step 2: Rodar e confirmar a falha**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs
```

Esperado: FAIL em `cada skill chama o que CALLS declara` para `skills/autonomous-loop/SKILL.md`

- [ ] **Step 3: Acrescentar a trava do AO ao Step 1.6**

Logo depois da linha `Antes da seleção story-by-story, decidir se a fase E roda em **paralelo via AO** ou **sequencial** (loop atual). Procedimento (o agente executa, lendo os arquivos e chamando as libs):`, insira:

````markdown
0. **Trava de profundidade (antes de tudo).** Conte as stories com `depth`, montando o JSON com **todas** as stories e só os campos `id`, `status`, `depth`, `gate`, `blocked_by`, `strict`, `target_depth` e `has_plan_task` (`true` quando a story tem `plan_task`). Nunca título, descrição ou texto do plano:

   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" count-with-depth <<'JSON'
   {"stories": [{"id": "S1", "status": "pending", "depth": "contrato", "gate": false, "blocked_by": []}]}
   JSON
   ```

   - Resultado maior que 0 → decisão `sequential`, com o aviso: "⚠ plano com profundidade: o AO não entrega o contrato ao worker (`ao spawn --prompt` tira quebras de linha e limita a 4096 caracteres); use `planning.depth: full` para paralelizar". A trava tem a mesma precedência de `AO_OK=false`: `--parallel` não a sobrepõe. Siga para o Step 2.
   - Saída diferente de 0, ou stdout que não é um inteiro → escale (Step 5) com a mensagem do stderr.
   - Resultado 0 → siga para o item 1.
````

- [ ] **Step 4: Trocar a seleção do Step 2**

Substitua o trecho que vai de `### Step 2: Story Selection` até a linha `If no story is selectable (all blocked, escalated, or completed): exit loop.` (inclusive) por:

````markdown
### Step 2: Story Selection

Select the next story using this priority. When `stories.yaml` has stories with `depth`, items 3 and 4 come from the lib — never pick those stories by reading `stories.yaml` alone.

1. Stories with `status: in_progress` (session died mid-execution — treat as retry)
2. Stories with `status: failed` and `attempts < max_retries_per_story` (retry)
3. **Only when stories have `depth`:** ask the lib, in this order. Build the JSON with **all** stories and only the fields `id`, `status`, `depth`, `gate`, `blocked_by`, `strict`, `target_depth` and `has_plan_task` (never title, description or plan text). `doneIds` are the ids with `status: completed`; `inFlightIds` are the ids with `status` `in_progress`, `failed` or `escalated`.

   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" to-detail <<'JSON'
   {"stories": [{"id": "S2", "status": "completed", "depth": "contrato", "gate": true, "blocked_by": [], "has_plan_task": true}, {"id": "S3", "status": "pending", "depth": "esboço", "gate": false, "blocked_by": ["S2"], "target_depth": "completo", "has_plan_task": true}], "doneIds": ["S2"]}
   JSON
   ```

   - `to-detail` not empty → **Step 2.5** with its first id.
   - Else ask for ready gates, with the same stories plus `inFlightIds`:

     ```bash
     node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" ready-gates <<'JSON'
     {"stories": [{"id": "S2", "status": "pending", "depth": "contrato", "gate": true, "blocked_by": [], "has_plan_task": true}], "doneIds": [], "inFlightIds": []}
     JSON
     ```

     Not empty → execute that gate story (Step 3).
   - Else ask for ready stories, with the same JSON as `ready-gates`:

     ```bash
     node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" ready <<'JSON'
     {"stories": [{"id": "S4", "status": "pending", "depth": "contrato", "gate": false, "blocked_by": [], "has_plan_task": true}], "doneIds": [], "inFlightIds": []}
     JSON
     ```

     Its ids are the candidates for item 4.
   - Any non-zero exit → escalate (Step 5) with the stderr message: it means an invalid `depth`, a non-boolean `gate`, a missing `depth`, a duplicated id or a dependency to a nonexistent id.
4. Stories with `status: pending` (new work) — when item 3 ran, only the ids returned by `ready`
5. Among candidates, pick the one with lowest `priority` value
6. Skip stories whose `blocked_by` contains any story not yet `completed`
7. If `blocked_by` references a non-existent story ID, treat as an error and escalate that story

If no story is selectable (all blocked, escalated, completed, or only `esboço` stories waiting for a gate): exit loop.

### Step 2.5: Detalhar story em esboço

Uma story em esboço não é executada: ela é detalhada, como em "Depois do gate" da `devflow:prevc-execution`. A story continua em esboço até a aprovação, então este step pode ser retomado depois de uma interrupção.

1. Separe `plan_task` no último `#`: à esquerda, o caminho do plano canônico; à direita, o id da tarefa. O caminho só pode ter letras, dígitos, `.`, `_`, `/` e `-`; o id precisa ser `Task ` seguido só de letras, dígitos e pontos. Fora disso, escale (Step 5).
2. Leia a tarefa, com os dois valores entre aspas e sem colar texto do plano no comando:

   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" extract "<caminho do plano>" "<Task id>"
   ```

3. Se a tarefa já não está em esboço (detalhamento interrompido antes da aprovação), vá direto ao item 5.
4. Siga os passos 3 a 5 de "Depois do gate" da `devflow:prevc-execution`: reavalie os três sinais, chame `decide` com `--blocked-by-gate=false` e `--floor=<target_depth da story>`, reescreva a tarefa e a linha do mapa, rode `check` até sair com 0 e faça a revisão curta. Ainda não faça commit.
5. **Aprovação:**
   - `assisted` → pare e mostre as tarefas detalhadas ao usuário, no formato do relatório do Step 5 com `Reason: detalhamento pós-gate aguardando aprovação`. "continue" aprova; qualquer outra resposta é orientação para refazer o detalhamento.
   - `autonomous` → a revisão curta decide. BLOCK → Step 5.
6. Aprovado: faça o commit só do plano, `docs(plan): detalha o bloco pós-<gate>`.
7. **Atualize a story** em `stories.yaml`: `depth` recebe o nível devolvido, `target_depth` sai, e `description` e `acceptance` são reescritos a partir da tarefa detalhada. Sem isso, `to-detail` devolve a mesma story para sempre.
8. Volte ao Step 2.
````

- [ ] **Step 5: Registrar o resultado do gate no Step 4**

Logo depois da linha `**If all gates pass:**`, insira:

```markdown
**Story de gate (`gate: true`):** registre na tarefa de `plan_task` a linha `**Resultado do gate:** aprovado — <resumo>` ou `**Resultado do gate:** reprovado — <resumo>`.
- Aprovado → siga os itens abaixo e inclua o plano no commit.
- Reprovado → faça o commit só do plano (`docs(plan): gate <story.id> reprovado`), **não** siga os itens abaixo nem marque `completed`; marque `status: escalated`, `error: "gate reprovado — <resumo>"` e vá ao Step 5, em qualquer autonomia. As stories destravadas por ele voltam para a fase P.
```

- [ ] **Step 6: Acrescentar o desvio de contrato ao Step 3**

Logo antes da linha `**3e. Quality gates:**`, insira:

```markdown
**Desvio de contrato:** numa story com `strict: true`, mudar uma assinatura da interface é replanejamento, porque outras stories a consomem: pare e vá ao Step 5, em qualquer autonomia. Numa story em contrato comum, atualize a tarefa no plano canônico antes de escrever o código.
```

- [ ] **Step 7: Acrescentar anti-patterns**

Logo depois da linha `| "Decompose a large story mid-loop" | If a story is too large, escalate. Re-planning happens in P phase. |`, insira:

```markdown
| "Detalhar a story em esboço é replanejar" | Não é: o detalhamento pós-gate estava no plano aprovado (Step 2.5). Replanejamento é gate reprovado ou mudança de contrato strict — esses escalam. |
| "Vou pôr o título da story no JSON do to-detail" | O JSON leva só id, status, depth, gate, blocked_by, strict, target_depth e has_plan_task. Texto de story ou de plano pode fechar o heredoc. |
| "--parallel vale mais que a trava de profundidade" | Não vale: com `depth`, o AO não entrega o contrato ao worker. Só `planning.depth: full` libera o paralelismo. |
```

- [ ] **Step 8: Rodar a ligação e os testes existentes**

```bash
node --test tests/validation/test-plan-depth-skill-wiring.mjs tests/omp/test-autonomous-loop-omp-branch.mjs tests/validation/test-structural.mjs tests/validation/test-tdd-enforcement.mjs tests/orchestrator/ tests/scripts/test-skill-node-clis.mjs
```

Esperado: PASS

- [ ] **Step 9: Commit**

```bash
git add skills/autonomous-loop/SKILL.md tests/validation/test-plan-depth-skill-wiring.mjs
git commit -m "feat(autonomous-loop): seleção por profundidade e trava do AO"
```

### Task 11: CHANGELOG e verificação final

**Agent:** documentation-writer
**Profundidade:** contrato · sinais: — · motivo: CHANGELOG e verificação final
**Tests:** unit + e2e + lint

**Files:**
- Modify: `CHANGELOG.md`
- Modify: `.context/workflow/handoff-adaptive-plan-depth.md`

**Interfaces:**
- Consumes: todas as tarefas anteriores
- Produces: em `## [Unreleased]`, a seção `### Changed — Profundidade adaptativa dos planos (ADR-016)` com: o comportamento novo (três níveis, mapa aprovado em supervised, execução em blocos, detalhamento pós-gate); o escape `planning.depth: full`; planos antigos contam como todo completo; o efeito no AO (planos com profundidade rodam em sequência, com o motivo do `ao spawn`); libs e CLIs novos (`plan-depth.mjs`, `plan-depth-decision.mjs`, `plan-depth-check.mjs`, `readPlanningDepth`, `readyGates`, `storiesToDetail`, `countWithDepth`); `orchestrator-dispatch.mjs` e `path-resolver.mjs` passam a sair com 2 para subcomando desconhecido, e o `orchestrator-dispatch.mjs` detecta execução direta por `realpath`; skills alteradas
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
- [ ] **Step 3: Escrever a entrada do CHANGELOG**
- [ ] **Step 4: Atualizar o handoff**
- [ ] **Step 5: Rodar os cinco casos de novo e confirmar**

```bash
bash tests/run-unit.sh && bash tests/run-e2e.sh && bash tests/run-lint.sh
node scripts/plan-depth-check.mjs check docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md --require-map --autonomy=supervised --end-of-execution
node scripts/adr-audit.mjs .context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md --enforce-gate
```

- [ ] **Step 6: Commit**

```bash
git add CHANGELOG.md .context/workflow/handoff-adaptive-plan-depth.md
git commit -m "docs(changelog): profundidade adaptativa dos planos"
```
