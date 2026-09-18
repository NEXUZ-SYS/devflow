---
name: prevc-planning
description: "Use during PREVC Planning phase — combines superpowers brainstorming (9-step Socratic process) with dotcontext context enrichment and plan scaffolding"
user-invocable: false
---

# PREVC Planning Phase

Turns ideas into validated specs and implementation plans through disciplined Socratic dialogue, enriched with project context.

<HARD-GATE>
Do NOT write any code, scaffold any project, or take any implementation action until you have presented a design and the user has approved it. This applies to EVERY project regardless of perceived simplicity.
</HARD-GATE>

**Announce at start:** "I'm using the devflow:prevc-planning skill for the Planning phase."

## Checklist

You MUST create a task for each of these items and complete them in order:

1. **Gather project context** (mode-aware)
2. **Invoke brainstorming** — `superpowers:brainstorming` for the 9-step Socratic process
3. **Enrich spec with context** — annotate spec with codebase-specific details
4. **Write implementation plan** — `superpowers:writing-plans`, com profundidade adaptativa por tarefa (4a esqueleto, 4b profundidade, 4c detalhamento)
5. **Handoff to dotcontext** (mode-aware)
6. **Gate check** — spec approved + plan written = ready to advance

## Step 1: Gather Project Context

### Full Mode
```
context({ action: "buildSemantic" })
agent({ action: "getPhaseDocs", phase: "P" })
```
Feed semantic context into the brainstorming process. The agent knows the codebase structure, patterns, and conventions before asking questions.

### Lite Mode
Read these files and incorporate into brainstorming:
- `.context/docs/project-overview.md` — project description, goals
- `.context/docs/codebase-map.json` — file structure, dependencies
- `.context/docs/development-workflow.md` — existing conventions
- `.context/docs/testing-strategy.md` — testing approach
- `.context/engineering/adrs/README.md` — active ADR guardrails (canonical since DDC v1.0; dual-read fallback to `.context/adrs/` e `.context/docs/adrs/` durante transição v1.0–v1.2)

### Minimal Mode
Explore project files, docs, and recent git commits directly.

### All Modes — ADR Guardrails Loading (filtered by task)

After gathering base context, check for active ADRs:

1. Check if `.context/engineering/adrs/README.md` exists (canonical since DDC v1.0). If not, fallback to `.context/adrs/README.md`, then `.context/docs/adrs/README.md` (legacy paths, dual-read during v1.0–v1.2 transition). `adr-filter` resolves the path programmatically via `resolveAdrPath()`. If neither exists, continue without ADR constraints (ADRs are opt-in).

2. If yes, **invoke `devflow:adr-filter`** passing the current task description. That skill:
   - Reads the README index
   - Resolves the project stacks (from task mentions or filesystem detection with precaution fallback)
   - Selects only the ADRs relevant to the task (by stack + semantic alignment)
   - Loads `## Guardrails` sections of the selected ADRs
   - Emits a focused `<ADR_GUARDRAILS filtered="true">` block

3. Collect the filtered guardrails as constraints for the brainstorming process. Announce: "Loaded N guardrails from M of K active ADRs (filtered for this task)."

**Important:** Guardrails from selected ADRs are treated as hard constraints during brainstorming:
- The brainstorming MUST NOT propose alternatives already rejected in ADRs
- The design MUST comply with all active guardrails
- If a guardrail conflicts with the task requirements, flag the conflict to the user instead of silently violating

**Fallback:** If `devflow:adr-filter` is unavailable (e.g., installation incomplete), fall back to loading **all** ADRs with `status: Aprovado` — correctness over optimization.

**Hierarchy:** Project ADRs (`scope: project`) override Organizational ADRs (`scope: organizational`) for the same topic.

### All Modes — Knowledge Layer Loading (filtered by task)

After loading ADR guardrails, check for a knowledge layer:

1. Check if any of the following directories exist: `.context/business/`, `.context/product/`, `.context/operations/`, or engineering narrative docs in `.context/engineering/`. If none exist, continue without knowledge context (the knowledge layer is opt-in).

2. If yes, **invoke `devflow:knowledge-filter`** passing the current task description. That skill:
   - Loads the knowledge index
   - Always includes docs with `activation: always` (business/product vision, glossary, compliance, tone, design-system, persona)
   - Adds `on-demand` docs whose layer or keywords match the task description
   - Emits a focused `<KNOWLEDGE filtered="true">` block with the selected docs' bodies

3. Collect the filtered knowledge as context for the brainstorming process. Announce: "Loaded N knowledge docs (M always-active + K task-relevant)."

**Note:** Knowledge docs inform the design — they provide the "why we exist / what the product promises / how it runs" context. They are descriptive, not hard constraints like ADR guardrails. Use them to ground proposals in business reality, not to block options.

**Fallback:** If `devflow:knowledge-filter` is unavailable (e.g., installation incomplete), fall back to loading only docs with `activation: always` — correctness over optimization.

### All Modes — Stack Layer Loading (filtered by detected framework)

After loading knowledge, check for relevant stacks:

1. The stacks default ship with the plugin (`assets/stacks/`) and are live-loaded — there is nothing to "exist" in the project. Proceed whenever the project has a dependency manifest (`package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml`).

2. **Invoke `devflow:stack-filter`** passing the current task description. That skill:
   - Runs `loadStacksMerged` (plugin defaults + project, project wins, respects `stacks.local.yaml`)
   - Filters to the stacks whose client package is in the detected deps (alias map); `node` always when `package.json` exists
   - Keyword-releases sinalless stacks (`harness-engineering`, `gemini`) only when the task mentions relevant terms
   - Emits a `<STACKS filtered="true">` block with `mcp__docs-mcp-server__search_docs` pointers per lib

3. Collect the filtered stacks as context. Announce: "Loaded N stacks relevant to the detected framework."

**Note:** Stacks are descriptive (what the project uses). For external lib/API/version facts, query the docs-mcp-server (`search_docs`) — never answer from training memory (`std-grounding`/doc-grounding).

**Fallback:** If `devflow:stack-filter` is unavailable or the project declares no deps, proceed without stack context — opt-in, like the ADR/knowledge filters.

## Step 2: Brainstorming

**REQUIRED SUB-SKILL:** Invoke `superpowers:brainstorming`

The superpowers brainstorming skill runs the full 9-step process:
1. Explore project context (already gathered in Step 1 — feed it in)
2. Offer visual companion (if applicable)
3. Ask clarifying questions — one at a time
4. Propose 2-3 approaches with trade-offs
5. Present design in sections, get approval per section
6. Write design doc
7. Spec self-review
8. User reviews spec
9. Transition to writing-plans

**DevFlow addition:** When proposing approaches, annotate each with:
- Which agents would be involved (from the 15 available)
- Which existing code/patterns to leverage (from context)
- Estimated scale (QUICK/SMALL/MEDIUM/LARGE)

## Step 3: Enrich Spec

After brainstorming produces the spec, enrich it:

### Full Mode
```
agent({ action: "orchestrate", phase: "P" })
```
The architect agent reviews the spec for technical feasibility.

### Lite Mode
Read `.context/agents/architect.md` and apply its review checklist manually.

### Minimal Mode
Skip enrichment — spec stands as-is from brainstorming.

## Step 3.5: ADR opportunity check (cross-aware)

After the spec is enriched and BEFORE writing the implementation plan, evaluate whether the design contains an architectural decision and **cruze com as ADRs já carregadas no Step 1** (bloco `<ADR_GUARDRAILS>`).

**Princípio:** o *julgamento* (sinais, relação) é seu (LLM); a *regra* (disparo 3/4 e a ação) é aplicada por `scripts/adr-decision.mjs` — não reimplemente em prosa.

### a) Detecção (heurística 3/4: núcleo + reforço)

Avalie 4 sinais como booleanos:

| Sinal | Papel | Como detectar |
|---|---|---|
| **não-trivial** | núcleo (obrigatório) | Task não é bugfix, rename, typo, refactor cosmético |
| **afeta stack/arquitetura** | núcleo (obrigatório) | Menciona framework, biblioteca, padrão, protocolo, ferramenta de infra |
| **alternativas** | reforço (≥1) | ≥2 opções com tradeoffs ("X vs Y", "em vez de") |
| **implica guardrails** | reforço (≥1) | Cria regras de uso recorrentes ("sempre X", "evitar Y") |

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-decision.mjs evaluate \
  --non-trivial=<bool> --affects-stack=<bool> --alternatives=<bool> --guardrails=<bool>
```
Se `{"trigger": false}` → pule para o Step 4.

### b) Cruzamento com ADRs existentes

Se disparou, classifique a **relação** da decisão contra as ADRs presentes no bloco `<ADR_GUARDRAILS>` (cada header traz o `name` da ADR; use-o como identificador):

- **contradicts** — substitui/contraria uma ADR aprovada
- **extends** — adiciona/refina sem contrariar
- **aligned** — já coberta, sem novidade
- **none** — nenhuma ADR do bloco trata do tema

Na dúvida entre `aligned` e `contradicts/extends`, **prefira oferecer** (falso positivo > falso negativo).
```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-decision.mjs decide --relation=<relation> [--name=<adrName>]
```
`<adrName>` é o `name` do header (ex.: `observability-otel-genai`); `adr:evolve` o resolve por query.

### c) Ação

- **`action: "silent"`** (aligned) → siga para o Step 4 **sem nenhuma menção**.
- **`action: "evolve"`** → ofereça registrar a mudança na ADR existente, citando a ADR-alvo e o `evolveHint` (sugestão — o kind final é do `adr-builder` EVOLVE):

  > Detectei que esta decisão **<contradiz|estende>** a ADR **`<adrName>`**:
  >   "<frase-chave exata do spec>"
  >
  > - **(a) Sim**, rodar `<command>` (sugestão: `<evolveHint>`)
  > - **(b) Não**, seguir direto para o plan
  > - **(c) Não oferecer novamente neste workflow** (`skip_adr_offer=true`)

- **`action: "create"`** (none) → oferta de CREATE:

  > Detectei uma decisão arquitetural sem ADR correspondente:
  >   "<frase-chave exata do spec>"
  >
  > - **(a) Sim**, rodar `/devflow adr:new --mode=prefilled` com pré-preenchimento
  > - **(b) Não**, seguir direto para o plan
  > - **(c) Não oferecer novamente neste workflow** (`skip_adr_offer=true`)

**Comportamento por escolha:**
- **(a)** — suspende o fluxo, spawna o workflow filho (`adr:evolve` ou `adr:new`). Ao concluir, controle volta ao Step 4 com a ADR disponível.
- **(b)** — segue ao Step 4.
- **(c)** — escreve `skip_adr_offer: true` no workflow metadata. **Cobre todo o workflow** (Planning e o sweep do Confirmation).

A oferta sempre cita a frase-chave exata do spec (transparência).

## Step 4: Write Plan

**REQUIRED SUB-SKILL:** Invoke `superpowers:writing-plans`

The plan follows superpowers format (bite-sized 2-5 minute tasks, TDD, DRY, YAGNI) but with DevFlow additions.

No início do Step 4, leia `planning.depth` pelo parser único (ADR-011):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml
```

- **`adaptive`** (padrão): rode os três passos abaixo, em ordem — 4a (esqueleto), 4b (profundidade) e 4c (detalhamento). O mapa é aprovado antes do 4c porque o detalhamento é a parte cara.
- **`full`**: pule 4a e 4b. O 4c roda como o Step 4 de antes da profundidade adaptativa — toda tarefa sai completa, o plano sai sem `## Mapa de profundidade`.

### Step 4a — Esqueleto

Escreva as tarefas do plano só com o essencial para decidir a profundidade — nenhum corpo, nenhum passo com checkbox ainda:

- `### Task <id>: <título>`, com `<id>` único no plano, casando `[A-Za-z0-9.]+` (aceita `7`, `7b`, `A0`, `1.4`). Os ids não mudam depois deste passo: `plan_task` (Step 4.5) e o rastreio de progresso dependem deles.
- `**Files:**` e `**Interfaces:**` que já dá pra prever, para alimentar `definesSharedContract` no 4b.
- `**Gate:** <o que valida>` na tarefa de que outras dependem.
- `**Destrava com:** Task 2` (ou `Task 2, Task 5`) na tarefa bloqueada por um ou mais gates.

Nenhuma interface exata, caso de teste ou código ainda — isso é o Step 4c, depois que o mapa do 4b sair aprovado.

### Step 4b — Profundidade

Para cada tarefa do esqueleto, avalie os quatro sinais da regra determinística (spec, ADR-016), com o contexto do Step 1 (ADRs, knowledge, pedido do usuário):

| Sinal | `true` quando |
|---|---|
| `touchesCriticalGuardrail` | Errar custa caro: ADR com categoria `seguranca` no índice, knowledge de `business-compliance`, `product-policies` ou `operations-{secret-rotation,rollback,incident-response}`, ou o pedido nomeia autenticação, isolamento de dados, criptografia, migração ou pagamentos |
| `subtleRuntimeSemantics` | A correção depende de tempo, ordem, concorrência, retry/backoff ou falha parcial |
| `definesSharedContract` | Duas ou mais tarefas do plano consomem a interface — olhe o grafo de dependências do esqueleto, NUNCA o path do arquivo |
| `blockedByGate` | A tarefa vem depois de um gate ainda não concluído (`**Destrava com:**` do 4a) |

O bloco `<ADR_GUARDRAILS>` do Step 1 não traz a categoria da ADR. Localize o índice para ler a coluna "Categoria":

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/lib/path-resolver.mjs" adr-globs
```

Devolve os diretórios de ADR (canonical primeiro); leia o `README.md` de lá e cruze a coluna "Categoria" com o assunto de cada tarefa.

Envie os sinais de **todas** as tarefas numa chamada só (`batch`), nunca uma por tarefa. O JSON leva só o id da tarefa e os quatro booleanos — NUNCA o título ou qualquer prosa da tarefa, porque uma linha de texto do plano poderia fechar o heredoc. Use sempre delimitador entre aspas (`<<'JSON'`, nunca `<<JSON`), para o shell não expandir nada dentro:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-depth-decision.mjs" batch <<'JSON'
[
  { "task": "Task 1", "signals": { "touchesCriticalGuardrail": false, "subtleRuntimeSemantics": false, "definesSharedContract": true, "blockedByGate": false } },
  { "task": "Task 2", "signals": { "touchesCriticalGuardrail": true, "subtleRuntimeSemantics": false, "definesSharedContract": false, "blockedByGate": false } }
]
JSON
```

O comando devolve `[{ task, level, targetLevel, strict, reasons }]`. Com o resultado:

1. Escreva `## Mapa de profundidade` no cabeçalho do plano (ver `### Plan Header Extension`).
2. Em cada tarefa, logo abaixo de `**Agent:**`, escreva `**Profundidade:** <nível> · sinais: <códigos | —> · motivo: <texto livre>` (gramática completa abaixo).

**Aprovação do mapa**, conforme a autonomia do workflow:
- **Supervised:** mostre a tabela do mapa ao usuário e PARE até ele aprovar. Grave `**Aprovação do mapa:** usuário em <AAAA-MM-DD>`.
- **Assisted e autonomous:** grave `**Aprovação do mapa:** dispensada (<autonomia>) — revisada na fase R` e siga sem parar.

**Sem ADR nem knowledge carregados no Step 1:** a base já é `contrato`, subindo só quando o próprio pedido nomeia um tema crítico. Grave `**Contexto da decisão:** sem contexto — nenhuma ADR nem knowledge carregada; base contrato, subida só por tema crítico no pedido`.

### Step 4c — Detalhamento

Invoque `superpowers:writing-plans` para escrever cada tarefa até o nível aprovado no mapa:

| Nível | O que a tarefa traz |
|---|---|
| **completo** | Código final em cada passo, como hoje |
| **contrato** | `**Files:**`, `**Interfaces:**` com assinaturas exatas, `**Casos de teste:**` (nome, entrada, resultado esperado) e `**Aceite:**`. Sem corpo de implementação. Um bloco de referência (primeira linha `// referência — não é a implementação` ou equivalente na linguagem do bloco, até 10 linhas) só quando a API é obscura ou para o exemplo de chamada exigido pelo `strict` |
| **esboço** | `**Objetivo:**`, `**Entregável:**` e o `**Destrava com:**` herdado do 4a. Sem passos com checkbox nem bloco cercado: a fase E detalha antes de executar |

**Precedência sobre o `writing-plans`:** nas tarefas em contrato e esboço, o nível decidido no 4b prevalece sobre a regra de "código em todo passo" do `writing-plans`. "No Placeholders" continua valendo para o que o nível exige — um contrato com `TBD` numa assinatura, ou um esboço sem `**Entregável:**` observável, é inválido do mesmo jeito.

**`strict`:** quando o mapa marca a tarefa como `(strict)` (duas ou mais tarefas consomem a interface), o contrato traz todas as assinaturas, todos os códigos de erro e um exemplo de chamada no bloco de referência. Não sobe para completo — no nível contrato as assinaturas já são o contrato.

`full` pula o 4a e o 4b: toda tarefa sai completa, como o Step 4 de antes da profundidade adaptativa.

### Gramática da profundidade

- **Fim de linha:** `\r\n` e `\r` viram `\n` antes de qualquer leitura pelo verificador.
- **Marcações** (`**Profundidade:**`, `**Gate:**`, `**Destrava com:**`, `**Resultado do gate:**`, `**Casos de teste:**`, `**Contexto da decisão:**`, `**Aprovação do mapa:**`) só valem no início da linha e fora de bloco cercado. Vale a primeira ocorrência dentro da tarefa (ou do mapa); no meio de uma frase é texto comum, não marcação.
- **Cercas** seguem o CommonMark: abrem com 3 ou mais crases ou tils e só fecham com o mesmo caractere e comprimento ≥ ao da abertura. Cabeçalhos e marcações dentro de um bloco cercado são ignorados — planos costumam trazer markdown de exemplo, inclusive cerca de 4 crases com cerca de 3 dentro.
- **Linha de profundidade**, logo abaixo de `**Agent:**`: `**Profundidade:** <nível> · sinais: <códigos | —> · motivo: <texto livre>`.
  - `<nível>` é `completo`, `contrato` ou `esboço → <completo|contrato>`, seguido de ` (strict)` quando for o caso.
  - Os separadores são exatos: ` · ` (U+00B7) e ` → ` (U+2192). Grafias como `->` ou `|` são rejeitadas pelo verificador. A linha é dividida só nos dois primeiros ` · ` — o motivo pode conter ` · ` à vontade.
  - `<códigos>` vêm de `reasons` (a ordem canônica dos sinais), separados por `, `, lidos como conjunto. `—` significa nenhum sinal.

### Plan Header Extension
```markdown
# [Feature Name] Implementation Plan

> **DevFlow workflow:** [workflow-name] | **Scale:** [MEDIUM] | **Phase:** P→R

**Goal:** [One sentence]
**Architecture:** [2-3 sentences]
**Tech Stack:** [Key technologies]
**Agents:** [Which agents will be involved in execution]

---

## Mapa de profundidade

**Contexto da decisão:** [N ADRs e M docs de knowledge carregados no Step 1 — ou a linha "sem contexto" do 4b]
**Aprovação do mapa:** [usuário em AAAA-MM-DD — ou "dispensada (<autonomia>) — revisada na fase R"]

| Tarefa | Nível | Sinais | Motivo |
|---|---|---|---|
| Task 2 | contrato | — | [motivo] |
| Task 4 | contrato (strict) | definesSharedContract | [motivo] |
```
**Só com `planning.depth: adaptive`** (Step 4b). Com `full`, o header não traz `## Mapa de profundidade`.

### Agent Annotations Per Task
For each task group, note which agent role is best suited. The agent annotation now sits under a `### Task N:` heading (not `## Task Group:`), with the depth line from Step 4b right below `**Agent:**` (grammar: "logo abaixo de `**Agent:**`"):
```markdown
### Task 3: API Layer — create endpoint

**Agent:** backend-specialist
**Profundidade:** contrato · sinais: — · motivo: endpoint novo sem sinal crítico
**Handoff from:** architect (after design review)
**Gate:** contrato do endpoint aprovado
**Destrava com:** Task 1

- [ ] Step 1: Write failing test for endpoint
- [ ] Step 2: Run test, confirm failure
...
```

### Step 4.5: Generate stories.yaml (if autonomy is assisted or autonomous)

Só gere `stories.yaml` depois que o verificador do Step 5.5 sair com **0** — um nível corrigido no 5.5 não pode deixar `depth` desatualizado nas stories. Se o Step 5.5 ainda não rodou (ou saiu diferente de 0), volte lá antes de continuar.

After the plan is written and approved, decompose it into stories for the autonomous loop.

**Source selection (in priority order):**

1. **`--from-prd` flag or PRD detected in Step 1.5 of prevc-flow:** Convert PRD phases into stories directly (skip brainstorming for story generation, use PRD scope as source)
2. **Implementation plan exists:** Decompose plan task groups into stories
3. **Neither:** Error — cannot generate stories without a plan or PRD

#### Path A: From PRD (existing projects)

When `--from-prd` is set or prevc-flow detected an active PRD:

1. Read the PRD file (`.context/plans/*-prd.md`)
2. Find the current phase (marked `⏳ In Progress`)
3. Parse the phase's **Scope** section — each bullet point becomes a story
4. For each scope item:
   - `id`: Sequential (S1, S2, S3, ...)
   - `title`: Scope item text
   - `description`: Expand from PRD context + existing `.context/docs/` (codebase map, project overview)
   - `agent`: Infer from scope item content (e.g., "API endpoint" → `backend-specialist`, "UI component" → `frontend-specialist`, "migration" → `database-specialist`)
   - `priority`: Sequential based on PRD order
   - `blocked_by`: Derive from natural dependencies (DB schema before API, API before UI)
5. Set escalation defaults from `templates/stories-schema.yaml`
6. Write to `.context/workflow/stories.yaml`
7. Announce: "Generated stories.yaml with <N> stories from PRD phase <phase>."

**Important:** Enrich story descriptions with existing project context. Read `.context/docs/project-overview.md` and `.context/docs/codebase-map.json` to include real file paths, existing patterns, and conventions in each story description.

#### Path B: From implementation plan (default)

**Uma tarefa = uma story.** Cada `### Task <id>:` do plano vira exatamente uma story — nunca mais, nunca menos. Tarefa grande demais é dividida na fase P (right-sizing do `writing-plans`, Step 4a), antes das stories existirem; dividir depois só vale para uma story sem `plan_task` (comportamento legado).

1. Read the implementation plan
2. For each task in the plan, create a story entry:
   - `id`: Sequential (S1, S2, S3, ...)
   - `title`: Task title
   - `description`: Combine the task's steps into a concise description that fits in 1 context window (tarefa em esboço: use o `**Objetivo:**`)
   - `agent`: Use the agent annotation from the plan (e.g., `backend-specialist`)
   - `priority`: Sequential based on plan order
   - `blocked_by`: Derive from task dependencies (if Task 3 depends on Task 1, S3 blocked_by [S1]) **e** inclui a story de toda tarefa listada em `**Destrava com:**` — os gates que a tarefa espera
   - `depth`: da linha `**Profundidade:**` da tarefa — `completo`, `contrato` ou `esboço`
   - `target_depth`: só quando `depth` é `esboço` — o nível que a tarefa assume quando o gate que a destrava aprova
   - `strict`: `true` quando a linha de profundidade traz `(strict)`
   - `gate`: `true` na story de uma tarefa com `**Gate:**`
   - `acceptance`: de `**Aceite:**` (tarefa completa ou contrato) ou de `**Entregável:**` (tarefa em esboço)
   - `plan_task`: ponteiro para a tarefa no plano canônico — `"<caminho do plano>#Task <id>"`
3. Set escalation defaults from `templates/stories-schema.yaml`
4. Write to `.context/workflow/stories.yaml`
5. Announce: "Generated stories.yaml with <N> stories for autonomous execution."

**Reference:** See `templates/stories-schema.yaml` for the full schema.

**Important:** Each story MUST fit in a single context window. Splitting after the fact only applies to a story without `plan_task` (legacy shape) — a story with `plan_task` maps 1:1 to a plan task, right-sized already in Step 4a. If a task group is too large, split it at planning time, not here. A good story is: one model, one endpoint, one component, one migration — not "build the entire API."

**Planos com profundidade rodam no loop sequencial.** Quando alguma story tem `depth`, o modo paralelo do AO (Step 1.6 do `autonomous-loop`) não roda: o `ao spawn` não entrega o corpo de um contrato ao worker (decisão 10 do design). Para paralelizar, use `planning.depth: full` — plano `full` gera stories sem os seis campos novos, no formato legado.

## Step 5: Handoff to Dotcontext

After writing-plans generates the plan and the user approves:

### Full Mode
1. Read the complete spec (written by `superpowers:brainstorming` in Step 2, typically at `docs/superpowers/specs/<file>.md`)
2. Derive planName from the spec title (slugified)
3. Create the plan in dotcontext:
   ```
   context({ action: "scaffoldPlan", planName: "<slug>", title: "<spec title>", summary: "<FULL SPEC CONTENT>", semantic: true, autoFill: true })
   ```
4. Link to active workflow:
   ```
   plan({ action: "link", planSlug: "<slug>" })
   ```
5. Inform user: "Plan linked to dotcontext workflow. Ready for Review."

### Lite Mode
1. Convert the Markdown plan to dotcontext v2 format
2. Save as `.context/plans/<slug>.md`
3. Include the full spec as a section of the file
4. Track via Claude Code tasks

### Minimal Mode
No conversion — execution follows superpowers workflow.

## Step 5.5: Validate Test-First Ordering in Plan

<HARD-GATE>
Before the Planning gate can pass, verify the implementation plan follows TDD ordering:

1. **Every task group must start with a test step** — "Write failing test" before any "Implement" step. Numa tarefa em **contrato**, `**Casos de teste:**` (nome, entrada, resultado esperado) já É o teste declarado — o executor escreve o teste a partir desses casos antes de implementar; não exija um passo "Write failing test" separado.
2. **Test types must be specified** — each task group must declare which test types are needed:
   - Unit tests (always)
   - Integration tests (if task touches API, DB, or service boundaries)
   - E2E tests (if task touches auth, payments, user flows, CLI tools)
3. **No implementation step without a preceding test step** — if a task group has implementation code but no test code before it, the plan is invalid
4. **Tarefa em esboço é isenta.** Sem passos e sem código, não há o que validar aqui — o test-first dela é cobrado no detalhamento da fase E, quando o gate que a destrava aprova.

**Quick check:** Scan the plan for task groups. For each group:
- Does "test" or "spec" appear BEFORE "implement" or "code"? (tarefa em contrato: `**Casos de teste:**` conta como o teste)
- Are test types annotated? (e.g., `**Tests:** unit + integration`)
- Is there at least one test file path in the `Test:` field, OR — numa tarefa em contrato — pelo menos um item em `**Casos de teste:**`?
- A tarefa é esboço? Pule a checagem acima para ela.

If any task group violates test-first ordering, fix the plan before advancing.
</HARD-GATE>

### Rodar o verificador de profundidade

Depois da checagem de test-first, rode o verificador mecânico sobre o plano escrito no Step 4c. O bloco abaixo é autossuficiente — define `PLANO`, `DEPTH` e `AUTONOMY` antes de chamar o verificador, sem depender de estado de shell de um passo anterior:

```bash
PLANO="<caminho do arquivo do plano escrito no Step 4>"
DEPTH=$(node "${CLAUDE_PLUGIN_ROOT}/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml)
AUTONOMY="<supervised|assisted|autonomous — a autonomia deste workflow>"
REQUIRE_MAP="--require-map"; [ "$DEPTH" = "full" ] && REQUIRE_MAP=""
node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" $REQUIRE_MAP --autonomy="$AUTONOMY"
```

`--require-map` sai do comando quando `DEPTH=full` — plano `full` não tem mapa nem linhas de profundidade. O Step 5.5 só passa com o verificador saindo em **0**:
- Saída 0: sem achados, siga para o Step 4.5.
- Saída 1: achados (`findings`) em JSON no stdout — corrija o plano (ou o mapa) e rode de novo.
- Saída 2: uso errado ou arquivo de plano recusado.

### Emitir `requiredSignals` no plano

Além de anotar os tipos de teste em prosa, o plano declara os sinais que a fase V
vai **exigir observados** (contrato `verify:`, ver `devflow:prevc-validation` Step 1.5):

```yaml
requiredSignals: [unit, e2e]
```

Regras:
- Vocabulário fechado: `unit`, `integration`, `e2e`, `lint`.
- A derivação é humana (você escolhe consultando a tabela de tipos de teste); a
  verificação é mecânica (uma vez declarado `e2e`, a fase V exige `exit 0` observado).
- Declare `e2e` quando a task toca auth, pagamentos, fluxos de usuário, CLI/hooks
  (mesma regra do "E2E is mandatory when…" da prevc-validation).
- Declare `lint` sempre (gate determinístico não é opcional por task — D6).
- **Não** infira sinais dos paths tocados (heurística frágil, rejeitada em D2). A
  fase R revisa a escolha.

## Step 6: Gate Check

The Planning phase gate requires:
- Design spec written and approved by user
- Implementation plan written
- Plan validates test-first ordering (Step 5.5)
- Verificador de profundidade (`plan-depth-check.mjs check`) roda com saída 0 — cobre a aprovação do mapa quando `planning.depth` é `adaptive`
- Plan linked to workflow (Full mode) or saved to docs/

**When gate is met:** Announce readiness to advance.

### Full Mode
```
workflow-advance()  # Moves to R phase
```

## Anti-Patterns

| Thought | Reality |
|---------|---------|
| "I already know the codebase" | Context enrichment finds what you missed. Always gather. |
| "The spec is obvious" | Obvious specs still need user approval. No exceptions. |
| "Plans are busywork" | Bite-sized plans prevent 3-hour debugging sessions. Write them. |
| "Agent annotations are overhead" | They enable parallel execution in E phase. Worth the 2 minutes. |
| "I can skip the dotcontext handoff" | Without it, agents execute blind. The handoff is the bridge. |

## Model role (omp)

Quando `detect-runtime` = `omp`, selecione o model role conforme `omp/omp-roles.yaml`:
- brainstorming/writing-plans → `pi/plan`
No Claude Code esta seção é inerte.
