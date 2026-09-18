# Profundidade adaptativa dos planos — Design

**Data:** 2026-09-16
**Workflow PREVC:** `adaptive-plan-depth` · **Escala:** MEDIUM · **Autonomia:** supervised
**Status:** aprovado; revisado pelo arquiteto (Step 3) e na fase R (achados de viabilidade e segurança incorporados em 2026-09-16)

---

## Problema

O DevFlow delega o plano de implementação ao `superpowers:writing-plans`, que exige
código completo em todo passo ("No Placeholders", "code blocks required for code steps").
Num projeto real, o plano da Fase 0 saiu com **14,6 mil linhas e 21 tarefas com
código quase pronto**. Três consequências:

1. **Revisão humana inviável**, justamente com autonomia supervised.
2. **Código escrito antes do spike** que valida as versões (NestJS 12, Drizzle 1.0 RC,
   TypeScript 7). Se o spike reprovar uma versão, o código do plano vai para o lixo.
3. **Custo alto** de planejamento e de revisão.

Tirar o código de todo plano não resolve. As três revisões da fase R daquele plano
acharam defeitos de dois tipos:

- **Só visíveis porque havia código:** o backoff de login contornável com requisições em
  paralelo (R-1, `part-C1.md`, Task 12).
- **De desenho, visíveis num plano só com contrato:** a exceção de RLS fora da ADR-003.

A conclusão é variar a profundidade por tarefa, não abandonar o código.
Relatório de origem: `<projeto-real>/.context/plans/implementation/_rascunho-fase-0/revisao-fase-r.md`.

## Objetivo

Cada tarefa do plano sai com a profundidade que o risco dela pede: código completo onde
errar custa caro, contrato (interfaces, casos de teste e critérios de aceite) no resto, e
esboço nas tarefas que dependem de um gate ainda não concluído. A escolha é feita por uma
regra determinística sobre sinais que a IA avalia, fica registrada no plano, é aprovada
pelo humano quando a autonomia pede e é conferida mecanicamente por um verificador.

## Não-objetivos

- **Campo `criticality` obrigatório** no frontmatter de ADRs, standards e knowledge
  (abordagem B). Mexe em contratos de frontmatter, audits S1–S7 e K1–K5, loaders,
  materialização e nos 26 standards default. Fica para depois, se a inferência se mostrar
  fraca. A lib já aceita um valor declarado opcional.
- **Política por caminho** no `.devflow.yaml` (abordagem C). Tira da IA a decisão pedida e
  a ADR-013 já rejeitou inferir sinal por path (D2).
- **Standards como sinal** na v1 (ver "Sinais e regra de decisão").
- **Trocar a profundidade por execução** (ex.: `/devflow depth:full`). O único escape é o
  `.devflow.yaml`.
- **Mudar a fase V.** `requiredSignals` continua declarado à mão (ADR-013), nunca inferido
  da profundidade.
- **Mudar o planejamento interno do worker do AO** além do prompt que ele recebe.
- **Canal de contrato para workers do AO** (ponteiro + hash, ou entrega por arquivo quando o `ao`
  suportar). Na v1 o modo paralelo do AO só roda com stories legadas (decisão 10).
- **Resolver a divergência DevFlow × dotcontext sobre a fase C** (ver "Achados fora do
  escopo").

## Decisões fechadas no brainstorming

| # | Pergunta | Decisão |
|---|---|---|
| 1 | O que resolver | Revisão humana viável, nada de código antes do spike, execução confiável por agentes e custo de planejamento |
| 2 | Quem decide a profundidade | Conforme a autonomia. Supervised: a IA mostra o mapa tarefa → nível → motivo e espera aprovação antes de detalhar. Assisted e autonomous: a IA decide, registra o motivo e a fase R revisa |
| 3 | O que entra no nível contrato | Interfaces exatas, casos de teste (nome, entrada, resultado esperado) e critérios de aceite. O executor escreve o teste antes de implementar |
| 4 | Quando o esboço vira detalhe | No checkpoint da fase E: ao concluir a tarefa de gate, a execução pausa e o DevFlow detalha o bloco seguinte |
| 5 | Projeto sem sinais de contexto | Base contrato. Sobe para completo quando o próprio pedido toca tema crítico. O plano registra que decidiu sem contexto |
| 6 | Rollout | Ligada por padrão, com `planning.depth: full` como escape. CHANGELOG registra como mudança de comportamento |
| 7 | Abordagem | Inferir dos artefatos existentes com uma lib de decisão (A agora, B depois) |
| 8 | Quem aprova o bloco detalhado na fase E | Supervised e assisted: o usuário. Autonomous: o agente, numa revisão curta que escala em BLOCK |
| 9 | Profundidade no SMALL | Mesma regra das outras escalas. SMALL é um ajuste pouco maior que um bug e não precisa de plano detalhado |
| 10 | AO paralelo com planos que têm profundidade | Na v1, só com stories legadas. O `ao spawn` não entrega o corpo de um contrato ao worker (achado R1 da fase R) |

## Arquitetura

### 1. Os três níveis

| Nível | O que a tarefa traz |
|---|---|
| **completo** | Código final em cada passo, como hoje |
| **contrato** | Arquivos, interfaces com assinaturas exatas (`Consumes`/`Produces`), casos de teste com entrada e resultado, critérios de aceite e nomes já fixados (rotas, códigos de erro, tipos). Sem corpo de implementação. Trecho de referência, com até 10 linhas e rótulo, só quando a API é obscura ou para o exemplo de chamada do `strict` |
| **esboço** | Objetivo, entregável observável e o gate que destrava a tarefa. Não pode ser executada: a fase E detalha antes |

- **Esboço não é um nível escolhido.** É o estado adiado de um nível já decidido
  (`targetLevel`). Quando o gate conclui, a tarefa é detalhada até esse nível ou acima.
- **Contrato `strict`.** Quando duas ou mais tarefas do plano consomem a interface, o
  contrato fica `strict`: todas as assinaturas, todos os códigos de erro e um exemplo de
  chamada. Não sobe para completo, porque no nível contrato as assinaturas já são o
  contrato. A marca `strict` pode aparecer em qualquer nível, mas só tem exigência própria
  no contrato.
- **TDD continua valendo nos três níveis.** No contrato, o executor escreve o teste a
  partir dos casos antes de implementar.

### 2. Sinais e regra de decisão

A IA avalia sinais booleanos por tarefa. A regra vive numa lib pura, no mesmo padrão de
`scripts/lib/adr-decision.mjs`.

| Sinal | `true` quando | Evidência consultada |
|---|---|---|
| `touchesCriticalGuardrail` | Errar custa caro | ADR com categoria `seguranca` (coluna "Categoria" do índice de ADRs); knowledge `business-compliance`, `product-policies`, `operations-{secret-rotation,rollback,incident-response}`; ou o pedido nomeia autenticação, isolamento de dados, criptografia, migração ou pagamentos |
| `subtleRuntimeSemantics` | A correção depende de tempo, ordem, concorrência, retry/backoff ou falha parcial | É a classe do defeito R-1, que só apareceu porque havia código |
| `definesSharedContract` | Duas ou mais tarefas do mesmo plano consomem a interface | Grafo de dependências do plano, nunca o path (ADR-013 D2) |
| `blockedByGate` | A tarefa vem depois de um gate não concluído | `**Destrava com:**` declarado no plano |

- **Standards ficam fora da v1.** Medido neste repositório: `activation: always` aparece em
  1 de 26 standards (só `std-security`) e `enforcement.linter` em 26 de 26. Um sinal quase
  constante e um constante. O que diriam já está em `touchesCriticalGuardrail`, e usá-los
  obrigaria o Step 1 do planning a carregar standards, o que hoje não faz.
- **Categoria da ADR.** O bloco `<ADR_GUARDRAILS>` emitido pelo `adr-filter` não traz a
  categoria. O Step 4b a lê na coluna "Categoria" do índice `README.md` das ADRs,
  resolvido por `resolveAdrPath()` (ADR-006).

#### API — `scripts/lib/plan-depth.mjs`

```js
decideLevel({
  touchesCriticalGuardrail,   // boolean | undefined
  subtleRuntimeSemantics,     // boolean | undefined
  definesSharedContract,      // boolean | undefined
  blockedByGate,              // boolean | undefined
  declaredCriticality,        // 'alta' | 'baixa' | undefined
  floor,                      // 'contrato' | 'completo' | undefined
}) → {
  level,        // 'completo' | 'contrato' | 'esboço'
  targetLevel,  // 'completo' | 'contrato'
  strict,       // boolean
  reasons,      // string[]
}
```

Regra, em ordem:

1. `targetLevel` começa em `contrato`.
2. `touchesCriticalGuardrail`, `subtleRuntimeSemantics` ou `declaredCriticality === 'alta'`
   sobem `targetLevel` para `completo`.
3. `floor` sobe `targetLevel` até o piso, nunca baixa. É o piso do detalhamento na fase E.
4. `definesSharedContract` liga `strict`. Não muda o nível.
5. `blockedByGate` faz `level = 'esboço'`. Sem ele, `level = targetLevel`.

Contratos da lib:

- Sinal ausente vale `false`. Valor que não é booleano nem `undefined` lança `TypeError`.
- `declaredCriticality` ou `floor` fora do vocabulário lança `TypeError`.
- `declaredCriticality: 'baixa'` entra em `reasons`, mas nunca abaixa o nível.
- `reasons` traz os códigos dos sinais presentes: `touchesCriticalGuardrail`,
  `subtleRuntimeSemantics`, `declaredCriticality=alta`, `declaredCriticality=baixa`,
  `floor=<nível>` (só quando o piso subiu o nível), `definesSharedContract`,
  `blockedByGate`. A lib emite nessa ordem, mas quem lê trata a lista como **conjunto**.
- A lib não conhece a escala do workflow.

#### CLI — `scripts/plan-depth-decision.mjs`

Mesmo estilo do `adr-decision.mjs`: sem `findProjectRoot`, saída sempre JSON em stdout.
Diferente da lib, o CLI **falha fechado**: um nome de flag digitado errado não pode virar
`false` em silêncio e baixar o nível de uma tarefa crítica.

```
plan-depth-decision.mjs decide --touches-critical-guardrail=BOOL --subtle-runtime-semantics=BOOL
                               --defines-shared-contract=BOOL --blocked-by-gate=BOOL
                               [--declared-criticality=alta|baixa] [--floor=contrato|completo]
plan-depth-decision.mjs batch   < [{ "task": "Task 3", "signals": { ... } }, ...]
```

- `decide` exige as quatro flags booleanas e imprime o objeto de `decideLevel`.
- `batch` lê um array JSON da entrada padrão. Cada `signals` precisa das quatro chaves
  booleanas. Imprime `[{ task, level, targetLevel, strict, reasons }]`. Um plano de 21
  tarefas custa uma chamada, não 21.
- Saída 0 em sucesso. Saída 2, com mensagem em stderr, para subcomando desconhecido, flag
  ausente ou desconhecida, booleano diferente de `true`/`false`, JSON inválido ou
  `TypeError` da lib.

### 3. Formato do plano

O plano continua no formato do `superpowers:writing-plans` (cabeçalho, tarefas, `**Files:**`,
`**Interfaces:**`, passos com checkbox). A profundidade fixa uma gramática e acrescenta
marcações.

#### Gramática

- **Fim de linha:** `\r\n` e `\r` viram `\n` antes de qualquer leitura.
- **Tarefa:** seção iniciada por `### Task <id>: <título>`, com `<id>` único no plano e casando
  `[A-Za-z0-9.]+` (aceita `7`, `7b`, `A0`, `1.4`). A seção termina antes do próximo cabeçalho de
  nível 1 a 3 fora de bloco cercado. Os ids são imutáveis depois da fase P, porque `plan_task` e
  o rastreio de progresso dependem deles.
- **Marcações** (`**Profundidade:**`, `**Gate:**`, `**Destrava com:**`, `**Resultado do gate:**`,
  `**Casos de teste:**`, `**Contexto da decisão:**`, `**Aprovação do mapa:**`) só valem no início
  da linha e fora de bloco cercado. Vale a primeira ocorrência dentro da tarefa (ou do mapa).
  Marcação no meio de uma frase é texto.
- **Linha de profundidade**, logo abaixo de `**Agent:**`:

  ```
  **Profundidade:** <nível> · sinais: <códigos | —> · motivo: <texto livre>
  ```

  - `<nível>` é `completo`, `contrato` ou `esboço → <completo|contrato>`, seguido de
    ` (strict)` quando for o caso.
  - A linha é dividida só nos dois primeiros ` · ` (U+00B7). O motivo pode conter ` · `. A seta
    é ` → ` (U+2192). Grafias como `->` ou `|` são rejeitadas.
  - `<códigos>` são os de `reasons`, separados por `, `, lidos como conjunto. `—` significa
    nenhum sinal.
  - O texto do nível, na linha e na célula do mapa, inclui ` (strict)`: um mapa que omite o
    `strict` diverge da tarefa.
- **Casos de teste:** itens `- ` contíguos logo abaixo de `**Casos de teste:**`, sem linha em
  branco entre eles.
- **Gate**, na tarefa que valida algo de que outras dependem: `**Gate:** <o que valida>`.
  Uma tarefa em esboço também pode ser gate (gates encadeados).
- **Destrava com**, na tarefa bloqueada: `**Destrava com:** Task 2` ou
  `**Destrava com:** Task 2, Task 5`. A tarefa só é detalhada quando todos os gates listados
  concluírem. A linha continua no plano depois do detalhamento, como histórico.
- **Resultado do gate**, escrito na tarefa de gate quando ela conclui:
  `**Resultado do gate:** aprovado — <resumo>` ou `**Resultado do gate:** reprovado — <resumo>`.
- **Mapa:** a seção `## Mapa de profundidade` termina antes do próximo cabeçalho de nível 1 a 3
  fora de bloco cercado.

#### Mapa no cabeçalho

Logo depois das "Global Constraints":

```markdown
## Mapa de profundidade

**Contexto da decisão:** 5 ADRs e 3 docs de knowledge carregados no Step 1
**Aprovação do mapa:** usuário em 2026-09-20

| Tarefa | Nível | Sinais | Motivo |
|---|---|---|---|
| Task 2 | contrato | — | spike: um teste de fumaça valida as versões |
| Task 4 | contrato (strict) | definesSharedContract | consumida pelas Tasks 6, 8 e 9 |
| Task 7 | esboço → completo | touchesCriticalGuardrail, blockedByGate | isolamento por tenant (ADR-003) |
```

- **Sem ADR nem knowledge:** `**Contexto da decisão:** sem contexto — nenhuma ADR nem knowledge carregada; base contrato, subida só por tema crítico no pedido`.
- **Aprovação:** em supervised, `**Aprovação do mapa:** usuário em <AAAA-MM-DD>`. Em assisted
  e autonomous, `**Aprovação do mapa:** dispensada (<autonomia>) — revisada na fase R`. A
  linha é o registro que sobrevive a uma compactação e que o gate da fase P confere.

#### Exemplos

**Gate:**

```markdown
### Task 2: Spike de versões

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: spike: um teste de fumaça valida as versões
**Gate:** NestJS 12, Drizzle 1.0 RC e TypeScript 7 funcionam juntos
```

**Tarefa em esboço:**

```markdown
### Task 7: Repositório de sessões sobre Drizzle

**Agent:** backend-specialist
**Profundidade:** esboço → completo · sinais: touchesCriticalGuardrail, blockedByGate · motivo: isolamento por tenant (ADR-003)
**Destrava com:** Task 2

**Objetivo:** persistir sessões por tenant usando a versão do Drizzle que o spike aprovar
**Entregável:** `SessionRepository` com testes de isolamento passando contra Postgres real
```

**Tarefa em contrato** (o exemplo usa `strict`, que exige o exemplo de chamada):

````markdown
### Task 4: Envelope de erro da API

**Agent:** backend-specialist
**Profundidade:** contrato (strict) · sinais: definesSharedContract · motivo: consumida pelas Tasks 6, 8 e 9

**Files:**
- Create: `apps/api/src/common/api-error.ts`
- Test: `apps/api/test/common/api-error.spec.ts`

**Interfaces:**
- Produces: `type ApiErrorCode = 'AUTH_INVALID_CREDENTIALS' | 'AUTH_LOCKED' | 'TENANT_NOT_FOUND'`
- Produces: `class ApiError extends Error { constructor(code: ApiErrorCode, status: number, detail?: string) }`
- Produces: `toResponse(err: ApiError): { code: ApiErrorCode; detail: string | null }`

```ts
// referência — não é a implementação
throw new ApiError('AUTH_LOCKED', 423, 'tente de novo em 60 s');
```

**Casos de teste:**
- `serializa código e detalhe` — entrada: `new ApiError('TENANT_NOT_FOUND', 404, 'acme')` → esperado: `toResponse` devolve `{ code: 'TENANT_NOT_FOUND', detail: 'acme' }`
- `detalhe ausente vira null` — entrada: `new ApiError('AUTH_INVALID_CREDENTIALS', 401)` → esperado: `detail: null`

**Aceite:**
- Código fora de `ApiErrorCode` não compila

- [ ] **Step 1: Escrever os testes a partir dos casos**
- [ ] **Step 2: Rodar e confirmar a falha**

```bash
npm test -- apps/api/test/common/api-error.spec.ts
```

Esperado: FAIL, o módulo `api-error` não existe

- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e confirmar que passa**
- [ ] **Step 5: Commit**
````

Tarefa **completa** segue o formato atual do `writing-plans`, com a linha de profundidade.

### 4. Verificador de plano

A lib escolhe o nível, mas nada garante que o plano escrito respeita a escolha. O
verificador confere a consistência do markdown. Não avalia sinais.

#### API — `scripts/lib/plan-depth-check.mjs`

```js
parsePlan(markdown) → { map: { contextLine, approvalLine, rows } | null, tasks, headingIssues }
checkPlan(markdown, { depth = 'adaptive', requireMap = false, autonomy, endOfExecution = false }) →
  { legacy: boolean, tasks: [{ task, level, targetLevel, strict, gate, unlockedBy }], findings: [{ code, task, message }] }
extractTask(markdown, taskId) → string | null   // taskId no formato 'Task 4'
planBlocks(markdown) → { tasks: string[], gate: string | null }[]   // blocos da fase E
```

- **Blocos cercados seguem o CommonMark.** A abertura é uma linha com 3 ou mais crases ou
  tils. O bloco só fecha com o mesmo caractere e comprimento maior ou igual ao da abertura.
  A palavra depois da abertura é a linguagem. As linhas da cerca não contam no limite de
  10 linhas. Cabeçalhos e marcações dentro de blocos são ignorados, porque planos costumam
  trazer markdown de exemplo, inclusive cerca de 4 crases com cerca de 3 dentro.
- **Sem regex que retrocede.** Cercas, linha de profundidade e linhas do mapa são lidas por
  varredura de caracteres e `split`, nunca por regex com dois quantificadores ilimitados. Uma
  linha de 100 mil caracteres é processada em menos de 200 ms (medido na fase R: a regex
  ingênua de cerca levou 3,5 s e a de linha do mapa, 9,5 s com 1,6 mil caracteres).
- **Plano legado:** nenhuma tarefa com `**Profundidade:**` e nenhum mapa. Sem
  `requireMap`, conta como todo completo e não gera achado. Com `requireMap`, gera
  `MAP_REQUIRED`.
- O contrato completo (tipos de `Task` e `MapRow`, erros) está na Task 2 do plano.

#### CLI — `scripts/plan-depth-check.mjs`

```
plan-depth-check.mjs check <plano.md> [--depth=adaptive|full] [--require-map]
                                      [--autonomy=supervised|assisted|autonomous] [--end-of-execution]
plan-depth-check.mjs extract <plano.md> <taskId>
plan-depth-check.mjs blocks <plano.md>
```

- `check` imprime o resultado de `checkPlan` em JSON. Saída 0 sem achados, 1 com achados, 2
  para uso errado ou arquivo recusado.
- `extract` imprime o corpo da tarefa. Saída 1 quando a tarefa não existe.
- `blocks` imprime `planBlocks` em JSON: um bloco fecha depois de cada tarefa de gate com
  tarefa em esboço dependendo dela. Adicionado no plano: calcular os blocos em prosa seria a
  regra de ordem que a skill não pode conter.
- **Leitura segura do plano:** o caminho passa por `realpath` e precisa ficar dentro do
  diretório de trabalho, conferido com `path.relative` e nunca por prefixo de string (que
  aceitaria um diretório irmão como `/repo-x`); o arquivo é aberto com `O_NONBLOCK`; `fstat` precisa indicar arquivo
  regular; a leitura para em 1 MiB + 1 byte, e acima de 1 MiB a saída é 2. Isso recusa symlink
  para `/dev/zero` (medido na fase R: `stat.size` 0 e `bad_alloc`), FIFO e arquivo gigante.
- **Execução direta** detectada por `import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href`,
  que funciona com espaço e symlink no caminho do plugin. Vale para os dois CLIs novos.

#### Regras

| Código | Falha quando |
|---|---|
| `MAP_REQUIRED` | Com `--require-map`, o plano não tem mapa nem linhas de profundidade |
| `TASK_HEADING_LEVEL` | Com mapa ou `--require-map`, há `## Task <id>:` ou `#### Task <id>:` fora de bloco cercado |
| `TASK_DUPLICATE_ID` | Com mapa ou `--require-map`, duas tarefas têm o mesmo id |
| `MAP_PARTIAL` | Só parte das tarefas tem `**Profundidade:**` |
| `MAP_MISSING` | Há tarefas com `**Profundidade:**`, mas o plano não tem `## Mapa de profundidade` |
| `MAP_MISMATCH` | O mapa lista tarefas, níveis ou sinais diferentes dos das tarefas. Linha de profundidade malformada conta como nível diferente; tarefa sem a linha só gera `MAP_PARTIAL` |
| `MAP_NO_CONTEXT` | O mapa não tem a linha `**Contexto da decisão:**` |
| `MAP_NO_APPROVAL` | O mapa não tem a linha `**Aprovação do mapa:**` |
| `MAP_NOT_APPROVED` | Com `--autonomy=supervised`, a aprovação existe e não é `usuário em <data>` |
| `DEPTH_LINE_MALFORMED` | A linha `**Profundidade:**` não segue a gramática |
| `SIGNAL_UNKNOWN` | Uma tarefa declara código de sinal fora do vocabulário, ou dois valores conflitantes |
| `LEVEL_MISMATCH` | O nível, o `targetLevel` ou o `strict` escritos diferem do que `decideLevel` devolve para os sinais declarados |
| `CONTRACT_BLOCK_TOO_LONG` | Tarefa em contrato tem bloco cercado com mais de 10 linhas de conteúdo |
| `CONTRACT_BLOCK_UNLABELED` | Tarefa em contrato tem bloco que não é de shell (`bash`, `sh`, `shell`, `zsh`, `console`) sem `referência — não é a implementação` na primeira linha |
| `CONTRACT_STRICT_NO_EXAMPLE` | Tarefa em contrato `strict` sem nenhum bloco rotulado de referência |
| `CONTRACT_NO_TEST_CASES` | Tarefa em contrato sem `**Casos de teste:**` com pelo menos um item |
| `SKETCH_NO_GATE_REF` | Tarefa em esboço sem `**Destrava com:**` |
| `SKETCH_GATE_NOT_FOUND` | `**Destrava com:**` aponta para tarefa que não existe |
| `SKETCH_REF_NOT_GATE` | `**Destrava com:**` aponta para tarefa sem `**Gate:**` |
| `SKETCH_GATE_AFTER` | Um gate aparece depois da tarefa que ele destrava |
| `SKETCH_HAS_BODY` | Tarefa em esboço tem passos com checkbox ou blocos cercados |
| `DEPTH_FULL_VIOLATION` | Com `--depth=full`, alguma tarefa não é completa |
| `SKETCH_AT_END_OF_EXECUTION` | Com `--end-of-execution`, alguma tarefa ainda está em esboço |

O limite de 10 linhas vale para todo bloco, inclusive de shell: um bloco de shell longo numa
tarefa em contrato costuma ser implementação disfarçada de heredoc.

O verificador roda no Step 5.5 do planning, na revisão de viabilidade da fase R, depois de
cada detalhamento na fase E e no gate da fase E.

### 5. Fluxo por fase

#### P — o Step 4 passa a ter três passos

No início do Step 4, a skill lê `planning.depth` pelo parser único (seção 6).

- **4a, esqueleto.** Tarefas com objetivo, arquivos, dependências e gates
  (`**Gate:**`, `**Destrava com:**`). Nenhum corpo.
- **4b, profundidade.** A IA avalia os sinais de cada tarefa com o contexto do Step 1 (ADRs,
  categoria lida no índice, knowledge, pedido), chama `plan-depth-decision.mjs batch` e
  escreve o mapa no cabeçalho.
  - **Supervised:** mostra o mapa, para até o usuário aprovar e grava a linha de aprovação.
  - **Assisted e autonomous:** grava a aprovação como dispensada e segue. A fase R revisa.
  - **Sem ADR nem knowledge:** a linha de contexto registra a decisão sem contexto.
- **4c, detalhamento.** O `superpowers:writing-plans` escreve cada tarefa até o nível
  aprovado. O Step 4 declara que, nas tarefas em contrato e esboço, o nível prevalece sobre
  a regra do `writing-plans` de pôr código em todo passo. O "No Placeholders" continua
  valendo para o que o nível exige: um contrato com `TBD` numa assinatura é inválido.
- **`planning.depth: full`:** os passos 4a e 4b são pulados e o 4c roda como o Step 4 de
  hoje. O plano sai sem mapa e todo completo.

O mapa é aprovado antes do 4c porque o detalhamento é a parte cara.

- **Step 5.5 (test-first):** aceita `**Casos de teste:**` como teste declarado nas tarefas em
  contrato. Tarefa em esboço fica isenta e é cobrada no detalhamento. O step roda
  `plan-depth-check.mjs check <plano> --depth=<valor> --autonomy=<autonomia>`, com
  `--require-map` quando o valor é `adaptive`. O plano só passa com saída 0.
- **Step 4.5 (stories):** só gera o `stories.yaml` depois que o verificador do Step 5.5 sai
  com 0, para que um nível corrigido no 5.5 não deixe `depth` desatualizado nas stories.
  Gera os campos da seção 7.
- **Step 6 (gate):** exige o verificador limpo, que já cobre a linha de aprovação do mapa.
- **Alinhamento de formato:** o exemplo de anotação de agente passa de `## Task Group:` para
  `### Task N:`. A skill mantém os termos "task group" e "agent annotation", que o
  `test-existing-project-support.mjs` exige.

#### R — revisar também o nível

- A revisão de viabilidade (Step 3 do `prevc-review`) ganha o critério **profundidade**: o
  revisor roda o verificador com os mesmos parâmetros do Step 5.5, e `LEVEL_MISMATCH` vira
  REVISE. Continua sendo trabalho do revisor perceber um sinal mal avaliado, como
  autenticação marcada `false`.
- O critério "Granularity: 2-5 minutes" vale para tarefas completas e em contrato. Tarefa em
  esboço não tem passos.
- Numa tarefa em esboço, o R revisa só objetivo, entregável e gate.

#### E — execução em blocos delimitados por gate

**Plano canônico.** Em todos os modos, o arquivo escrito pelo `writing-plans` é o plano
canônico para o verificador, o detalhamento e o `plan_task`. O plano do dotcontext (Full) e
o `.context/plans/<slug>.md` (Lite) continuam só como rastreio. O detalhamento não cria nem
remove tarefas, só reescreve corpos, então o que eles rastreiam não muda.

**Blocos.** Um bloco é a sequência de tarefas a partir da posição atual até o próximo gate
com tarefas em esboço dependendo dele, inclusive. Plano sem esboço é um bloco só, e nada muda
em relação a hoje.

| Modo | Como o bloco executa |
|---|---|
| Full | A `prevc-execution` orquestra só as tarefas do bloco |
| Lite | A execução lê as tarefas do bloco no plano canônico |
| Minimal | O `superpowers:subagent-driven-development` (ou `executing-plans`) recebe só as tarefas do bloco |

Isso preserva o "Execute all tasks from the plan without stopping" do SDD: ele executa o
bloco inteiro sem parar, e a pausa acontece na `prevc-execution`, entre um bloco e o
próximo. O fim do bloco é o sinal de que o gate concluiu.

- **Tarefas concluídas ficam fora.** Depois de um detalhamento os blocos são recalculados e se
  juntam. O executor recebe só as tarefas ainda não concluídas do bloco, segundo o rastreio do
  modo: `plan getStatus` no Full, as caixas do `.context/plans/<slug>.md` no Lite e o ledger do
  SDD no Minimal.
- **Saída diferente de 0** de `check` ou `blocks` para a execução e vai ao usuário. `blocks` vazio
  também, quando o plano não é legado.
- **Plano canônico com mudança não commitada** para a execução e vai ao usuário: é o estado de um
  detalhamento interrompido antes da aprovação.
- **Plano legado.** A fase E não passa `--require-map`, para não quebrar workflow que começou
  antes da atualização (10 dos 24 planos deste repositório usam `## Task N:`, que o parser não lê
  como tarefa). Com `planning.depth: adaptive`, `legacy: true` faz a skill avisar e pedir
  confirmação (em autonomous, escalar); com `full`, segue sem perguntar. Confirmado, o plano
  inteiro executa como antes, sem blocos. O vetor de CRLF achado na fase R está fechado pela
  normalização do parser.

**Depois do gate:**

1. **Registrar o resultado** na tarefa de gate (`**Resultado do gate:**`).
2. **Gate reprovado** escala para o usuário em qualquer autonomia. As tarefas destravadas
   por ele voltam para a fase P, e a execução não segue.
3. **Gate aprovado:** reavaliar os três sinais restantes das tarefas destravadas com o que o
   gate descobriu e chamar a lib com `blockedByGate: false` e `floor: <targetLevel anterior>`.
   O nível aprovado na fase P é piso: pode subir, nunca baixar.
4. **Reescrever essas tarefas** e as linhas delas no mapa. No loop autônomo, a story continua em
   esboço até a aprovação (seção 7).
5. **Rodar o verificador** sobre o plano reescrito.
6. **Revisão curta do bloco:** Step 3 (viabilidade) e Step R.x (conflito com ADR) do
   `prevc-review`, só sobre as tarefas novas.
7. **Aprovar**, conforme a tabela. Só depois: commit próprio do plano
   (`docs(plan): detalha o bloco pós-<gate>`), atualização das stories no loop autônomo e
   execução do próximo bloco. Aprovação antes do commit faz a retomada depois de uma interrupção
   cair de novo na aprovação, e nunca na execução.

| Autonomia | Quem aprova o bloco detalhado |
|---|---|
| supervised | O usuário |
| assisted | O usuário. O assisted promete humano em P e R, e ninguém leu esse bloco |
| autonomous | O agente, na revisão curta. BLOCK escala para o usuário |

**Detalhamento não é replanejamento.** O detalhamento pós-gate estava previsto no plano
aprovado. Replanejamento, que volta para a fase P, é o que o plano não previa: gate
reprovado e mudança de contrato `strict`. A frase "Re-planning happens in P phase" do
`autonomous-loop` ganha essa exceção explícita.

**Desvio de contrato durante a execução.** A interface é obrigatória, o corpo é livre.

- **Contrato comum:** mudar uma assinatura exige atualizar o plano antes de codar, como o
  anti-pattern da `prevc-execution` já manda.
- **Contrato `strict`:** mudar uma assinatura é replanejamento e escala para o usuário em
  qualquer autonomia.

**Gate da fase E:** exige `plan-depth-check.mjs check <plano> --end-of-execution` com saída 0.

#### V e C

Não mudam. A fase V continua observando os `requiredSignals` declarados.

#### `prevc-flow`

A descrição do assisted ("Human in P+R, autonomous E") e a linha E da tabela de autonomia
passam a dizer que o loop pausa para o usuário aprovar o bloco detalhado depois de cada
gate.

### 6. Configuração — `planning.depth`

```yaml
planning:
  depth: adaptive   # adaptive (padrão) | full
```

- **Leitura só pelo parser único (ADR-011).** Nova função em `scripts/lib/devflow-config.mjs`:

  ```js
  readPlanningDepth(src) → { depth: 'adaptive' | 'full', unknownValue: string | null }
  ```

  Reusa `readBlockField(src, 'planning', 'depth')`, sem import novo, preservando a invariante
  de pureza travada por `tests/lib/devflow-config-pure.test.mjs`.
- **Semântica**, depois de remover aspas simples ou duplas do valor (`findScalar` não as
  remove):
  - bloco ou chave ausente, valor vazio ou `adaptive` → `adaptive`;
  - `full` → `full`;
  - qualquer outro valor → `full`, com `unknownValue` preenchido. Quem escreveu a chave quis
    mudar o padrão, e voltar ao comportamento atual é mais seguro que ignorar o pedido. É o
    inverso do `standards.materialize`, onde só `false` desliga.
- **Subcomando novo:** `devflow-config.mjs read-planning-depth <path>` imprime o valor em
  stdout e, quando `unknownValue` existe, um aviso em stderr. Arquivo ausente ou ilegível
  imprime `adaptive`. Saída sempre 0.
- **Onde aparece:** a entrevista do `config` e o `project-init` não perguntam, porque a
  ausência já é o padrão. A chave é documentada na skill `config` e no CHANGELOG.
- **Escala:** QUICK não tem fase P. SMALL, MEDIUM e LARGE usam a mesma regra. No SMALL o
  esboço quase nunca aparece, porque tarefa pequena raramente tem gate.

### 7. `stories.yaml`, loop autônomo e AO

#### Campos novos por story

Em `templates/stories-schema.yaml`:

```yaml
    # Sem comentário inline nestes campos: o parser de stories.yaml do runner não
    # remove comentário, e o valor sairia com o comentário grudado.
    #   depth        — completo | contrato | esboço
    #   target_depth — só quando depth é esboço
    #   strict       — true no contrato consumido por duas ou mais tarefas do plano
    #   gate         — true na story de uma tarefa com **Gate:**
    #   acceptance   — de **Aceite:** ou, em esboço, de **Entregável:**
    #   plan_task    — "<plano canônico>#<Task id>"
    depth: contrato
    target_depth: completo
    strict: false
    gate: false
    acceptance: "<de **Aceite:** ou, em esboço, de **Entregável:**>"
    plan_task: "docs/superpowers/plans/2026-09-20-exemplo.md#Task 4"
```

- **Uma tarefa, uma story.** Com `plan_task`, a regra atual de dividir uma tarefa grande em
  várias stories não vale. Tarefa grande demais é dividida na fase P, pelo right-sizing do
  `writing-plans`.
- **`blocked_by`** inclui os ids das stories dos gates listados em `**Destrava com:**`, além
  das dependências de sempre.
- **`plan_task`** aponta para a tarefa no plano canônico. Hoje o loop sequencial trabalha com
  um resumo na `description`, e o código do plano se perde. Com o ponteiro, ele lê a tarefa
  inteira via `plan-depth-check.mjs extract`.
- **`acceptance`** não existia. O Step 1.7 já citava "title + acceptance", sem campo
  correspondente.
- **O detalhamento atualiza as stories**, além do plano: `depth`, remove `target_depth` e
  reescreve `description` e `acceptance`. Sem isso a story continua em esboço, `to-detail` a
  devolve em toda iteração e o loop trava.
- **Story legada** (arquivo em que nenhuma story tem `depth`) segue o comportamento atual.
- **Gate reprovado** no loop: o resultado vai para o plano num commit só do plano, a story fica
  `escalated` (nunca `completed`) e as stories destravadas por ele voltam para a fase P.

#### Falha fechada

Aplicada por `readyStories`, `readyGates`, `storiesToDetail` e `countWithDepth` antes de filtrar
ou contar. Sem a validação em `countWithDepth`, uma story com `depth: null` contaria 0 e
liberaria o AO:

- `gate` presente e não booleano (`"true"`, `1`, `"yes"`) lança erro.
- `depth` presente (inclusive `null` e `''`) e, depois de NFC, fora de `completo`, `contrato`
  e `esboço` lança erro.
- `depth` ausente lança erro quando alguma story do arquivo tem `depth`, ou quando a própria
  story tem `gate`, `plan_task`, `has_plan_task`, `target_depth`, `strict` ou `acceptance`.
- Em arquivo com `depth`, dependência para id inexistente e id duplicado lançam erro.
- Conjuntos de ids usam `Set` ou `Map`, nunca objeto literal (`toString` e `__proto__` não
  podem "existir").

#### Libs e CLIs

Pela regra SI-1 (`tests/scripts/test-skill-node-clis.mjs`), skill não chama lib com
`node -e` interpolado. Toda função nova que a skill usa ganha subcomando de CLI.

- **`scripts/lib/orchestrator-waves.mjs`:** `readyStories` passa a excluir stories em esboço e
  de gate; nova `readyGates(stories, doneIds, inFlightIds)`; nova
  `storiesToDetail(stories, doneIds)`.
- **`scripts/lib/orchestrator-dispatch.mjs`:** subcomandos `ready`, `ready-gates`, `to-detail` e
  `count-with-depth`, com JSON pela entrada padrão limitado a 256 KiB. `doneIds` e
  `inFlightIds` ausentes valem `[]`; `maxWidth` ausente vale `Infinity`. Erro da lib ou JSON
  inválido: stderr e saída 1. Subcomando desconhecido passa a sair com 2 (hoje sai com 0 em
  silêncio, o que esconderia um subcomando inexistente). A detecção de execução direta passa a
  usar `realpath`: executado por symlink ou com espaço no caminho, o script hoje sai com 0 sem
  fazer nada, e a trava do AO leria um resultado vazio.
- **`scripts/runner-lib.mjs`:** `getNextStory`, usado pelo `devflow-runner`, ignora stories em
  esboço. O runner não detalha; quando só sobra esboço, ele para.
- **O JSON enviado aos CLIs** leva todas as stories, só com `id`, `status`, `depth`, `gate`,
  `blocked_by`, `strict`, `target_depth` e `has_plan_task`. Título, descrição e corpo nunca
  entram, porque uma linha do texto poderia fechar o heredoc.

#### Loop sequencial (`autonomous-loop`, Step 2)

A cada iteração, nesta ordem:

1. `to-detail` → detalhar a story (seção 5, "Depois do gate"), com aprovação do usuário em
   assisted e do agente em autonomous (BLOCK escala). O caminho de `plan_task` só aceita letras,
   dígitos, `.`, `_`, `/` e `-`, porque vai entre aspas duplas num comando; o id, só `Task <id>`.
   Numa story `strict`, mudar assinatura durante a execução escala. O detalhamento é
   retomável, e a retomada NUNCA deriva aprovação do git: aprovação é decisão humana e o estado
   do working tree não a registra — um commit de outra origem (outro agente, o usuário, um hook)
   limparia a árvore e a aprovação seria pulada em silêncio. A retomada volta sempre para a
   aprovação; no máximo se paga uma reaprovação. A idempotência mora no commit, onde
   `git status --porcelain -- "<plano>"` responde só o que o git sabe de fato — se há algo a
   commitar: saída vazia significa que o commit já saiu numa tentativa anterior;
2. `ready-gates` → executar a story de gate, registrar o resultado; gate reprovado escala;
3. `ready` → executar a próxima story.

Sem nada nas três listas e sem story em andamento, o loop encerra com o relatório atual.

#### Modo paralelo do AO (Step 1.6)

- **Na v1, só com stories legadas.** Se `count-with-depth` devolve mais que 0, a decisão é
  `sequential`, com o aviso (erro ou resultado que não é inteiro escala): "plano com profundidade: o AO não entrega o contrato ao worker;
  use `planning.depth: full` para paralelizar". `--parallel` não sobrepõe, com a mesma
  precedência de `AO_OK=false`.
- **Por quê.** No `ao` 0.9.5 instalado (`ao-cli/dist/commands/spawn.js`), `--prompt` troca
  quebras de linha por espaço, recusa mais de 4096 caracteres e não existe entrada por arquivo
  nem stdin. O corpo de um contrato não chega ao worker. A alternativa de ponteiro + hash foi
  descartada na v1: o worker sem permissões leria arquivo fora da worktree e a conferência do
  hash ficaria a cargo do LLM, não de um controle mecânico.
- O Step 1.7 continua igual para stories legadas.

#### `parallel-dispatch`

O template por tarefa (`Task/Agent/Inputs/Outputs/Verification`) ganha `Depth:`, e a skill
proíbe despachar tarefa em esboço ou tarefa de gate.

### 8. Compatibilidade e rollout

- **Plano legado** (sem mapa e sem linha de profundidade) conta como todo completo na fase E.
  Workflow em andamento não muda de comportamento no meio: o `--require-map` só entra no Step
  5.5 de planos novos, e a fase E só pede confirmação quando encontra plano sem mapa.
- **Projetos com AO:** planos novos com profundidade rodam no loop sequencial. Para paralelizar,
  `planning.depth: full`.
- **CHANGELOG:** entrada em `### Changed` descrevendo a mudança de comportamento, o escape
  `planning.depth: full` e o efeito no AO.
- **Versão:** o repositório usa `versioning: pipeline` (conferido com
  `devflow-config.mjs read-versioning`). O bump sai do `release.yml`; nada é editado à mão.
- **Alcance em projetos-cliente:** a qualidade dos sinais depende das camadas de knowledge
  (`business/`, `product/`, `operations/`) e do índice de ADRs. Sem elas, vale a decisão 5,
  e o plano diz isso na linha de contexto.

## ADRs que pesam

| ADR | O que exige | Como o design atende |
|---|---|---|
| 011 | Todo campo de `.devflow.yaml` lido por `devflow-config.mjs` | `readPlanningDepth` e `read-planning-depth` no parser único; a `prevc-review` lê o valor pelo CLI |
| 013 | `requiredSignals` declarado, não inferido; nada de sinal por path (D2); nada de código inline no argv | A fase V não muda; `definesSharedContract` vem do grafo do plano; JSON dos CLIs só por stdin |
| 006 | Paths por `context-paths.mjs`; não criar arquivos em `docs/`, `agents/`, `skills/`, `plans/` por mecanismo DevFlow | Índice de ADRs por `path-resolver.mjs`; o detalhamento reescreve o plano que o `writing-plans` criou |
| 009 | Fato de ferramenta externa não vem de memória | O limite do `ao spawn` foi conferido no código do `ao` 0.9.5 instalado |
| 010 | Skill consome knowledge, não duplica | O Step 4b consulta o knowledge carregado no Step 1 |
| 014 | Não carregar conteúdo não-confiável como instrução; contenção por `realpath` | Nenhum texto de plano vai a worker do AO na v1; o verificador lê o plano com contenção por `realpath` |

**ADR nova (016).** A decisão tem alternativas descartadas (B e C) e cria regras
recorrentes. Guardrails:

- SEMPRE decidir o nível por `plan-depth.mjs`; nunca em prosa.
- NUNCA inferir sinal ou nível pelo path dos arquivos.
- NUNCA executar tarefa em esboço; detalhar antes.
- NUNCA usar o modo paralelo do AO com stories que têm `depth` (v1).
- SEMPRE aprovação humana do mapa em supervised e do bloco detalhado em supervised e assisted.
- NUNCA derivar `requiredSignals` da profundidade.
- NUNCA escrever texto do plano como literal dentro de comando de shell.
- SEMPRE ler `planning.depth` pelo parser único; valor desconhecido vale `full`.

## Testes

Todos testam comportamento (entrada → saída). Nenhum teste só procura texto em arquivo.

| Arquivo | Tipo | Cobre |
|---|---|---|
| `tests/validation/test-plan-depth-decision.mjs` | unit | Casos de cada passo da regra; laço sobre as 48 combinações conferindo invariantes; `floor` nunca baixa; `TypeError` para entradas inválidas |
| `tests/lib/test-plan-depth-check.mjs` | unit | Plano válido passa; cada código tem um plano de exemplo, inclusive id duplicado e mapa sem `(strict)`; bloco de 10 linhas passa e de 11 falha; cerca de 4 crases com cerca de 3 dentro; CRLF; marcação no meio da frase é texto; linha de 100 mil caracteres em menos de 200 ms; sinais em outra ordem; ids `7b`, `A0` e `1.4`; `extractTask` e `planBlocks` |
| `tests/lib/test-devflow-config-planning-depth.mjs` | unit | Chave ausente, vazia, `adaptive`, `full`, com aspas, desconhecida, com comentário; `depth:` de outro bloco não é lido |
| `tests/orchestrator/orchestrator-waves.test.mjs` | unit | Esboço e gate fora de `readyStories`; `readyGates`; `storiesToDetail`; NFD; todas as regras de falha fechada, inclusive em `countWithDepth`; story legada inalterada |
| `tests/orchestrator/orchestrator-dispatch.test.mjs` e `tests/scripts/test-skill-node-clis.mjs` | unit | `ready`, `ready-gates`, `to-detail` e `count-with-depth` via CLI; JSON acima de 256 KiB; subcomando desconhecido sai com 2, inclusive executado por symlink |
| `tests/runner/test-runner-lib.mjs` | unit | `getNextStory` ignora esboço e devolve `null` quando só sobra esboço |
| `tests/validation/test-adr-path-resolver.mjs` | unit | `path-resolver.mjs` com subcomando desconhecido sai com 2 |
| `tests/e2e/plan-depth.e2e.test.mjs` | E2E | CLIs reais como subprocesso: `decide` (flag ausente, repetida ou desconhecida → 2) e `batch` (chave desconhecida → 2); `check`, `extract` e `blocks` sobre os planos de exemplo; caminho fora do diretório, diretório irmão, symlink, FIFO e arquivo acima de 1 MiB → 2; `read-planning-depth` sobre `.devflow.yaml` em diretório temporário |
| `tests/validation/test-plan-depth-skill-wiring.mjs` | unit | Extrai das skills alteradas as chamadas aos scripts nas três grafias usadas hoje; executa cada uma contra uma fixture, com `input` sempre definido; confere que o script sai com 2 para um subcomando falso (sonda válida) e com 0 ou 1 para o real |

Os planos de exemplo ficam em `tests/fixtures/plan-depth/` e os testes só os leem.

**Armadilha:** `tests/run-unit.sh` monta a lista com `git ls-files`. Teste novo sem `git add`
fica fora da execução sem aviso.

**Testes existentes que precisam continuar passando:**

- `tests/validation/test-prevc-planning-step3.5.mjs` — busca `## Step 4: Write Plan`; os
  passos 4a, 4b e 4c entram como `###` dentro dele.
- `tests/validation/test-planning-required-signals.mjs`
- `tests/validation/test-tdd-enforcement.mjs`
- `tests/validation/test-existing-project-support.mjs` — exige "task group" e "agent
  annotation" no `prevc-planning`, além de trechos do `prevc-flow` e do `using-devflow`.
- `tests/validation/test-skill-adr-refs.mjs`
- `tests/validation/test-structural.mjs`
- `tests/validation/test-adr-path-resolver.mjs`
- `tests/omp/test-phase-skills-roles.mjs`, `tests/omp/test-autonomous-loop-omp-branch.mjs`,
  `tests/omp/test-parallel-dispatch-omp-branch.mjs`
- `tests/scripts/test-skill-node-clis.mjs`
- `tests/orchestrator/orchestrator-dispatch.test.mjs`, `tests/runner/test-runner-lib.mjs`
- `tests/instinct/test-config-interview.mjs`
- `tests/skills/test-prevc-execution-security-escalation.sh` (roda no `run-e2e.sh`)

Linha de base: `bash tests/run-unit.sh` → 2259 testes, 185 suítes, 0 falhas.

`requiredSignals: [unit, e2e, lint]`

## Validação com evidência real (fase V)

Só leitura no projeto real, sem reescrever o plano de lá. Aplicar a lib às 21 tarefas do
plano da Fase 0 (`.context/plans/implementation/2026-09-14-fase-0-fundacoes.md`) e conferir
duas previsões contra `revisao-fase-r.md`:

1. `part-C1.md`, Task 12 (backoff contornável, R-1) sai **completo** por
   `subtleRuntimeSemantics`.
2. As tarefas de RLS (`part-A.md`, Task 3; `part-C1.md`, Task 11) saem **completo** por
   `touchesCriticalGuardrail`.

Medir também quantas linhas as tarefas em contrato deixariam de ter. Se uma das previsões
falhar, a regra de decisão volta para discussão antes do merge.

## Riscos

| Risco | Mitigação |
|---|---|
| O `writing-plans` insiste em pôr código em tarefa de contrato, por causa do "No Placeholders" | O Step 4c declara a precedência do nível; `CONTRACT_BLOCK_TOO_LONG` e `CONTRACT_BLOCK_UNLABELED` pegam o que escapar |
| O 4b é pulado e o plano sai sem marcações, passando como legado | `--require-map` no Step 5.5 e na fase R quando `planning.depth` é `adaptive`; na fase E, confirmação do usuário |
| Plano com CRLF vira legado e passa sem checagem | Normalização de fim de linha no parser, com fixture |
| O SDD executa o plano inteiro sem parar e implementa uma tarefa em esboço | Execução em blocos: o SDD só recebe as tarefas até o próximo gate |
| Sinal mal avaliado (ex.: contrato consumido por duas tarefas sem `definesSharedContract`) | A fase R revisa (este plano teve três casos pegos assim). No SMALL não há fase R; risco aceito na decisão 9 |
| Flag digitada errado no CLI vira `false` e baixa o nível | O CLI exige as quatro flags e sai com 2 para flag ausente, repetida ou desconhecida |
| ReDoS ou leitura de `/dev/zero`/FIFO trava as fases P, R e E | Parser sem regex que retrocede; leitura com `fstat`, `O_NONBLOCK`, teto de 1 MiB e contenção por `realpath` |
| Story de gate ou em esboço escapa por tipo errado (`gate: "true"`, `depth` ausente) | Falha fechada nas libs do orquestrador (seção 7) |
| Projetos com AO perdem paralelismo em planos novos | Escape `planning.depth: full`; canal de contrato para workers fica no backlog |
| Gate reprovado seguido de detalhamento | Resultado do gate registrado; reprovado escala e volta para a fase P |
| Detalhamento pós-gate vira gargalo em supervised | Uma pausa por gate, não por tarefa |

## Achados fora do escopo

- **DevFlow e dotcontext divergem sobre a fase C.** O `prevc-flow` roda a Confirmation a
  partir do MEDIUM, mas o `scaling.js` do dotcontext só inclui C no LARGE (MEDIUM =
  `['P','R','E','V']`). Por isso o `workflow-status` deste workflow mostra
  `C: skipped — Not required for scale MEDIUM`.

O contrato detalhado de cada função (tipos de `Task`, `MapRow`, erros) está no plano:
`docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md`, Tasks 1 a 6.

## Mapa de arquivos

**Novos**

- `scripts/lib/plan-depth.mjs`, `scripts/plan-depth-decision.mjs`
- `scripts/lib/plan-depth-check.mjs`, `scripts/plan-depth-check.mjs`
- `tests/validation/test-plan-depth-decision.mjs`, `tests/lib/test-plan-depth-check.mjs`,
  `tests/lib/test-devflow-config-planning-depth.mjs`, `tests/e2e/plan-depth.e2e.test.mjs`,
  `tests/validation/test-plan-depth-skill-wiring.mjs`
- `tests/fixtures/plan-depth/*.md`

**Alterados**

- `scripts/lib/devflow-config.mjs` — `readPlanningDepth` e `read-planning-depth`
- `scripts/lib/orchestrator-waves.mjs` — `readyStories` sem esboço e gate, `readyGates`,
  `storiesToDetail`, falha fechada
- `scripts/lib/orchestrator-dispatch.mjs` — `ready`, `ready-gates`, `to-detail`,
  `count-with-depth`; subcomando desconhecido sai com 2
- `scripts/runner-lib.mjs` — `getNextStory` ignora esboço
- `scripts/lib/path-resolver.mjs` — subcomando desconhecido sai com 2
- `templates/stories-schema.yaml` — `depth`, `target_depth`, `strict`, `gate`, `acceptance`,
  `plan_task`
- `skills/prevc-planning/SKILL.md` — Step 4 (4a/4b/4c, mapa, gramática, `### Task N:`),
  Step 4.5 (depois do verificador, uma tarefa por story), Step 5.5, Step 6
- `skills/prevc-review/SKILL.md` — critério profundidade (lendo `planning.depth` pelo CLI),
  granularidade, esboço
- `skills/prevc-execution/SKILL.md` — plano canônico, blocos por modo, tarefas concluídas fora do
  bloco, resultado do gate, detalhamento, desvio de contrato, gate da fase E
- `skills/autonomous-loop/SKILL.md` — Step 1.6 (AO só com stories legadas), Step 2 (três listas
  por iteração, gate no loop, stories atualizadas no detalhamento), exceção ao "Re-planning
  happens in P phase"
- `skills/parallel-dispatch/SKILL.md` — `Depth:` e proibição de esboço e gate
- `skills/config/SKILL.md` — documentação de `planning.depth`
- `skills/prevc-flow/SKILL.md` — descrição do assisted e linha E da tabela de autonomia
- `references/skills-map.md`, `skills/using-devflow/SKILL.md` — menções ao contrato do plano
- `.context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md` — guardrail do AO
- testes existentes listados na tabela de testes
- `CHANGELOG.md`
