---
name: autonomous-loop
description: "Use during PREVC Execution phase when autonomy is assisted or autonomous — manages story-by-story loop with specialist agent dispatch, TDD enforcement, and bidirectional escalation"
user-invocable: false
---

# Autonomous Loop — Story Execution Engine

Processes stories from `stories.yaml` one at a time, dispatching specialist agents, enforcing quality gates, and escalating to human when needed.

<HARD-GATE>
This skill is ONLY invoked by `devflow:prevc-execution` when the workflow has `autonomy: assisted` or `autonomy: autonomous`. Never invoke this skill directly for supervised workflows.
</HARD-GATE>

**Announce at start:** "I'm using the devflow:autonomous-loop skill to execute stories autonomously."

## Prerequisites

- `stories.yaml` exists at `.context/workflow/stories.yaml`
- Implementation plan exists and was approved (P phase complete)
- Workspace is set up (git branch created via git-strategy)

## Algorithm

### Step 1: Load Stories

Read `.context/workflow/stories.yaml`. Validate:
- File exists and is valid YAML
- At least one story with `status: pending`
- `escalation` config is present

If validation fails, escalate to human immediately.

### Step 1.5: Max Iteration Guard

Track the total number of story execution attempts in the loop. If the total exceeds a hard ceiling (default: 50 iterations), exit the loop and generate the final report. This prevents infinite loops from stories that flip-flop between `failed` and `in_progress`.

### Step 1.6: Gate de Execução Paralela (AO)

Antes da seleção story-by-story, decidir se a fase E roda em **paralelo via AO** ou **sequencial** (loop atual). Procedimento (o agente executa, lendo os arquivos e chamando as libs):

0. **Trava de profundidade (antes de tudo).** Conte as stories com `depth`, montando o JSON com **todas** as stories e só os campos `id`, `status`, `depth`, `gate`, `blocked_by`, `strict`, `target_depth` e `has_plan_task` (`true` quando a story tem `plan_task`). Nunca título, descrição ou texto do plano:

   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" count-with-depth <<'JSON'
   {"stories": [{"id": "S1", "status": "pending", "depth": "contrato", "gate": false, "blocked_by": []}]}
   JSON
   ```

   - Resultado maior que 0 → decisão `sequential`, com o aviso: "⚠ plano com profundidade: o AO não entrega o contrato ao worker (`ao spawn --prompt` tira quebras de linha e limita a 4096 caracteres); use `planning.depth: full` para paralelizar". A trava tem a mesma precedência de `AO_OK=false`: `--parallel` não a sobrepõe. Siga para o Step 2.
   - Saída diferente de 0, ou stdout que não é um inteiro → escale (Step 5) com a mensagem do stderr.
   - Resultado 0 → siga para o item 1.

1. **Disponibilidade do AO** (`AO_OK`): `command -v ao` resolve **E** o plugin está em user-scope. Reusar o comando de detecção do Step 0.6 do `project-init` (`parsePluginUserScope` sobre `claude plugin list` para `devflow@NEXUZ-SYS` e `superpowers@`). Qualquer falha → `AO_OK=false`.
2. Ler `.context/.devflow.yaml` (seção `orchestrator`) e `.context/workflow/stories.yaml` (stories com `id` + `blocked_by`).
3. **Nº de stories na primeira onda** (`N`) — prontas a iniciar (sem dependências pendentes): passar as stories como JSON e computar —
   ```bash
   printf '%s' "$STORIES_JSON" | node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-dispatch.mjs" independent-count
   ```
   onde `$STORIES_JSON` é o array `[{id, blocked_by}]` extraído do stories.yaml.
4. **Decisão** —
   ```bash
   printf '%s' "$CFG_JSON" | node "$CLAUDE_PLUGIN_ROOT/scripts/lib/orchestrator-config.mjs" should-parallelize "$SCALE" "$N" "$AO_OK"
   ```
   onde `$CFG_JSON` é `{orchestrator: {...}}` extraído do `.devflow.yaml`, `$SCALE` é a escala do workflow, `$N` é o passo 3, `$AO_OK` é o passo 1.

- Override por flag: `--parallel` força `parallel`; `--no-parallel` força `sequential` (ganha do `.devflow.yaml`).
- `decision: "sequential"` → seguir o loop atual (Steps 2-4). FIM deste step.
- `decision: "ask"` → perguntar ao operador (AskUserQuestion: "N stories independentes em <escala> — paralelizar via AO (N workers) ou sequencial?"). Resposta decide.
- `decision: "parallel"` → ir para o Step 1.7 (modo paralelo).
- **Fallback (AO_OK=false tem PRECEDÊNCIA sobre --parallel):** se `AO_OK=false` em qualquer ponto — incluindo quando o flag `--parallel` foi passado — forçar `sequential` imediatamente, com aviso explícito ao operador: "⚠ --parallel ignorado: AO indisponível; instale o plugin em --scope user (`ao install --scope user`)". Não ir para o Step 1.7 com AO ausente.

### Step 1.7: Execução em Ondas via AO (quando decision = parallel)

**Setup (uma vez):**
1. Gerar `.ao-rules` no repo do projeto via `aoRulesContent()`.
2. Gerar `agent-orchestrator.yaml` (num dir de controle) via `agentOrchestratorYaml({ projectId: sanitizeProjectId(nome), repo, path, port, sessionPrefix })`, onde `nome` é o basename do repositório git (`git rev-parse --show-toplevel | xargs basename`).
3. `cd <dir-controle> && ao start <projectId>` (sobe dashboard + supervisor). Se falhar → **fallback sequencial**.

**Loop de ondas (pipeline):**

> **Teto de iterações:** Este loop respeita o mesmo teto do Step 1.5 (padrão: 50 iterações totais de execução de story). Ao atingir o teto, encerrar o loop e escalar para o humano, assim como no modo sequencial.

1. Carregar stories de `.context/workflow/stories.yaml`; `norm = normalizeStories(stories)`; `maxW = maxWidthFrom(config)`.
2. Separar três conjuntos disjuntos:
   - `completedIds` = ids com `status: completed` (ÚNICO conjunto que satisfaz dependências de outras stories — dependentes de stories fora deste conjunto permanecem BLOQUEADAS).
   - `inProgressIds` = ids com `status: in_progress` e sessão viva (usados apenas para o cap de largura `maxW`).
   - `terminaisNaoCompletaveis` = ids com `status: escalated` OU (`status: failed` com `attempts >= max_retries_per_story`). **NÃO incluir em `completedIds`** — isso liberaria dependentes indevidamente.
3. `prontas = readyStories(norm, completedIds, inProgressIds, maxW)`. Em seguida, **remover de `prontas` qualquer id em `terminaisNaoCompletaveis`** (não re-despachar terminais). Se `prontas` vazio e nada em `inProgressIds` e nem tudo done → erro de DAG (ciclo) ou todos os caminhos bloqueados por terminais → escalar.
4. Para cada id em `prontas`: marcar `status: in_progress` em stories.yaml; `ao spawn <id> --prompt "/devflow scale:SMALL <story.title + acceptance>"` (cada worker roda DevFlow-mini com TDD; guardrails via `.ao-rules`).
5. Polling: `curl -s localhost:<port>/api/sessions` (usar a porta definida no `agent-orchestrator.yaml` gerado — campo `port`; default 3000 — a mesma passada a `agentOrchestratorYaml`) (ou `ao status`) → quando a sessão de uma story abre PR, marcar a story `status: completed` (+ guardar a URL do PR). Reactions ci-failed/changes-requested ficam OFF no P3 (Plano 4 as ativa) — falha de worker → marcar `failed` e aplicar retry/escalonamento do loop atual.
6. Repetir 3-5 até que toda story esteja em **estado terminal**: `completed`, `escalated`, ou `failed` sem retry restante (`attempts >= max_retries_per_story`). Stories `failed` com retries disponíveis voltam a ser elegíveis (reusar a lógica de retry/escalonamento dos Steps 4/5 do loop sequencial). Stories `escalated` e `failed`-definitivo NÃO entram em `completedIds` (não viram PR e não liberam dependentes), mas contam para o encerramento do loop. Pipeline: novas stories liberam assim que suas deps estão em `completedIds` (não espera a onda inteira).

**Encerramento:**
- Coletados todos os PRs → seguir para **V global** (fase Validation, no código integrado) e **C global** (fase Confirmation, merge ordenado pelo DAG via `computeWaves(norm)`, sem auto-merge).
- `ao stop` ao final.
- → ir para Step 6 (Final Report).

### Step 2: Story Selection

Select the next story using this priority. When `stories.yaml` has stories with `depth`, items 3 and 4 come from the lib — never pick those stories by reading `stories.yaml` alone.

**Executable depth (items 1 and 2).** Items 1 and 2 read `stories.yaml` directly, so they must apply the depth filter themselves: a story with no `depth` key is a legacy story and is executable; a story with `depth` is executable only when the value is exactly `completo` or `contrato` (normalize it: NFC, cut at the first ` #`, trim — the schema documents these fields and a stray inline comment must not turn into an executable depth). Anything else — `esboço`, empty, unknown value — is **not** executable. A story in `esboço` that shows up as `in_progress` or `failed` goes to **Step 2.5** (detail it), never to Step 3: the ADR forbids executing or dispatching a sketch.

1. Stories with `status: in_progress` **and an executable depth** (session died mid-execution — treat as retry)
2. Stories with `status: failed`, `attempts < max_retries_per_story` **and an executable depth** (retry)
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

3. Se a tarefa já não está em esboço no plano, o detalhamento foi interrompido depois da reescrita. Vá ao item 5 (aprovação). Nunca derive a aprovação do estado do git: aprovação é decisão humana e não se lê da árvore — um commit de outra origem (outro agente, o usuário, um hook) deixaria a árvore limpa e a aprovação seria pulada em silêncio. O pior caso desta regra é pagar uma reaprovação depois de uma interrupção.
4. Siga os passos 3 a 5 de "Depois do gate" da `devflow:prevc-execution`: reavalie os três sinais, chame `decide` com `--blocked-by-gate=false` e `--floor=<target_depth da story>`, reescreva a tarefa e a linha do mapa, rode `check` até sair com 0 e faça a revisão curta. Ainda não faça commit.
5. **Aprovação:**
   - `assisted` → pare e mostre as tarefas detalhadas ao usuário, no formato do relatório do Step 5 com `Reason: detalhamento pós-gate aguardando aprovação`. "continue" aprova; qualquer outra resposta é orientação para refazer o detalhamento.
   - `autonomous` → a revisão curta decide. BLOCK → Step 5.
6. Aprovado: se `git status --porcelain -- "$PLANO"` tiver saída, commite só o plano com `docs(plan): detalha o bloco pós-<gate>`; se estiver vazia, o commit já saiu numa tentativa anterior — siga para o item 7 sem commitar de novo. `$PLANO` é o caminho do plano canônico, de `plan_task`. O git responde aqui só o que ele sabe de fato: se há algo a commitar.
7. **Atualize a story** em `stories.yaml`: `depth` recebe o nível devolvido, `target_depth` sai, e `description` e `acceptance` são reescritos a partir da tarefa detalhada. Sem isso, `to-detail` devolve a mesma story para sempre.
8. Volte ao Step 2.

**Distinguish exit reasons** for the final report:
- All stories `completed` → "All stories complete"
- Some stories `escalated`, rest `completed` → "Loop paused, N stories escalated"
- Remaining stories all `blocked` (circular deps or deps on escalated stories) → "All remaining stories are blocked. Unblock dependencies or re-plan."

### Step 3: Execute Story

For the selected story:

**3a. Update status:**
```yaml
# In stories.yaml
status: in_progress
attempts: <current + 1>
```

**3b. Update checkpoint:**
Write to `.context/workflow/.checkpoint/handoff.md`:
```
## Autonomous Loop Progress
- Feature: <feature name>
- Current story: <story.id> — <story.title>
- Attempt: <story.attempts>
- Completed: <stats.completed>/<stats.total>
- Mode: <current_autonomy>
```

**3c. Dispatch specialist agent:**

Use `devflow:agent-dispatch` to load the agent specified in `story.agent`.

Priority chain:
1. Full mode: `agent({ action: "getInfo", agent: "<story.agent>" })`
2. Lite mode: Read `.context/agents/<story.agent>.md`
3. Minimal: Read bundled `agents/<story.agent>.md`

**3d. Execute with TDD enforced (RED → GREEN → REFACTOR):**
The agent must follow this sequence:
1. **RED** — Write failing test for the story's requirements
2. **Run** — Confirm it fails for the right reason (not syntax error)
3. **GREEN** — Implement minimal code to pass
4. **Run** — Full test suite passes (all tests, not just new ones)
5. **REFACTOR** — Clean up if needed (tests must still pass)

**Test types per story:**
| Story touches... | Required tests |
|-----------------|---------------|
| Pure functions, business logic | Unit |
| API, DB, service boundaries | Unit + Integration |
| Auth, payments, user flows, CLI | Unit + Integration + E2E |

**Desvio de contrato:** numa story com `strict: true`, mudar uma assinatura da interface é replanejamento, porque outras stories a consomem: pare e vá ao Step 5, em qualquer autonomia. Numa story em contrato comum, atualize a tarefa no plano canônico antes de escrever o código.

**3e. Quality gates:**
After implementation:
1. **Typecheck** — run project's typecheck command (if applicable)
2. **Test suite** — run full test suite, not just new tests
3. **Security scan** — if story touches auth, data, or API endpoints, invoke `devflow:security-audit` (lightweight mode)

### Branch omp (quando `detect-runtime` reporta `omp`)

No dispatch do specialist agent, em vez do `Task` do Claude Code:
- `task` com `agent: <story.agent>`, `isolated: true`, e `schema` do output do agente
  (`omp/schemas/review-verdict.json` p/ review; `validation-verdict.json` p/ validação).
- Stories independentes (sem `blocked_by` mútuo) num único `task` com várias entries,
  concorrentes, `model: pi/smol`.
Na avaliação do resultado, os **gates leem o JSON validado** (`overall_correctness === "correct"`,
`passed === true`) em vez de prosa. Mesmas regras de retry/escalonamento/circuit-breaker.

### Step 4: Evaluate Result

**If all gates pass:**

**Story de gate (`gate: true`):** registre na tarefa de `plan_task` a linha `**Resultado do gate:** aprovado — <resumo>` ou `**Resultado do gate:** reprovado — <resumo>`.
- Aprovado → siga os itens abaixo e inclua o plano no commit.
- Reprovado → faça o commit só do plano (`docs(plan): gate <story.id> reprovado`), **não** siga os itens abaixo nem marque `completed`; marque `status: escalated`, `error: "gate reprovado — <resumo>"` e vá ao Step 5, em qualquer autonomia. As stories destravadas por ele voltam para a fase P.
1. Commit changes (stage only files relevant to the story — avoid `git add -A` which may stage unrelated files):
   ```
   git add <relevant files>
   git commit -m "feat(<story.id>): <story.title>"
   ```
2. Update stories.yaml:
   ```yaml
   status: completed
   completed_at: "<ISO 8601>"
   duration_s: <elapsed seconds>
   ```
3. Update stats:
   ```yaml
   stats.completed: <+1>
   stats.consecutive_failures: 0
   ```
4. **Upgrade check** (bidirectional escalation):
   - Count consecutive completed stories (no failures in between)
   - If count >= `escalation.upgrade_after_streak` AND current mode is `assisted`:
     - Announce: "Last <N> stories completed without issues. Want to switch to autonomous mode?"
     - If user approves: update `stats.current_autonomy: autonomous`
     - If no response (autonomous mode): continue silently
5. Continue to Step 2 (next story)

**If gates fail:**
1. Increment `stats.consecutive_failures`
2. Record error: `story.error: "<failure description>"`

3. **Security check:**
   - If the failure involves a security finding: immediately escalate (Step 5)
   - Set `story.status: escalated`

4. **Retry check:**
   - If `story.attempts < escalation.max_retries_per_story`:
     - Set `story.status: failed`
     - **Mini-replanning:** Analyze the error, identify root cause, adjust approach
     - Log: "Story <id> failed (attempt <n>/<max>). Retrying with adjusted approach."
     - Continue to Step 2 (will re-select this story due to priority)
   - If `story.attempts >= escalation.max_retries_per_story`:
     - Set `story.status: escalated`
     - Proceed to Step 5

5. **Circuit breaker check:**
   - If `stats.consecutive_failures >= escalation.max_consecutive_failures`:
     - Escalate ALL remaining stories
     - Proceed to Step 5

### Step 5: Escalate to Human

When escalation is triggered:

1. Update `stories.yaml` with current state
2. Save checkpoint (handoff.md + trigger PreCompact if available)
3. Update `stats.current_autonomy: assisted`
4. Present escalation report:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Autonomous Loop — Escalation
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Reason: <reason>
  Story:  <story.id> — <story.title>
  Error:  <story.error>
  
  Progress: <completed>/<total> stories
  
  Suggestions:
  - <specific suggestion based on error>
  
  To resume: fix the issue and say "continue"
  To abort:  say "stop" or "/devflow:devflow-status"
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

5. Wait for human input:
   - "continue" → fix applied, resume loop from Step 2
   - "continue autonomous" → resume + upgrade to autonomous mode
   - "stop" → exit loop, generate final report
   - Any other input → treat as guidance, apply to current story, resume

### Step 6: Final Report

When the loop exits (all stories processed or stopped):

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Autonomous Loop — Complete
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  Feature:   <feature name>
  Completed: <n>/<total> stories
  Escalated: <n> stories
  Duration:  <total time>

  Stories:
  ✓ S1 — Create Product model (45s)
  ✓ S2 — POST /products endpoint (62s)
  ✗ S3 — ProductForm component (escalated)
  ⬚ S4 — Product list page (blocked by S3)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

Exit message depends on state:
- All stories `completed` → "All stories complete. Ready for Validation phase."
- Some `escalated` → "Loop paused. <n> stories need attention before Validation."
- Remaining all `blocked` → "All remaining stories are blocked. Unblock dependencies or re-plan."
- Max iteration ceiling reached → "Iteration limit reached. <n>/<total> completed. Review stories.yaml."

## Mode-Specific Behavior

### Full Mode
- Use dotcontext MCP for agent dispatch: `agent({ action: "orchestrate", task: "<story>" })`
- Update plan progress: `plan({ action: "updateStep", ... })`
- Track handoffs: `workflow-manage({ action: "handoff", ... })`

### Lite Mode
- Read agent playbooks from `.context/agents/<name>.md`
- Track progress by editing stories.yaml directly
- No MCP calls

### Minimal Mode
- Use bundled agent playbooks from plugin `agents/` directory
- Track via stories.yaml only

## Anti-Patterns

| Thought | Reality |
|---------|---------|
| "Skip TDD for small stories" | TDD is enforced for ALL stories. No exceptions. |
| "Retry indefinitely" | Max retries exist for a reason. Escalate and move on. |
| "Skip security for non-auth stories" | Security scan triggers are story-content-aware. Trust the gate. |
| "Push after each story" | Never push. Commit locally only. Push happens in Confirmation. |
| "Decompose a large story mid-loop" | If a story is too large, escalate. Re-planning happens in P phase. |
| "Detalhar a story em esboço é replanejar" | Não é: o detalhamento pós-gate estava no plano aprovado (Step 2.5). Replanejamento é gate reprovado ou mudança de contrato strict — esses escalam. |
| "Vou pôr o título da story no JSON do to-detail" | O JSON leva só id, status, depth, gate, blocked_by, strict, target_depth e has_plan_task. Texto de story ou de plano pode fechar o heredoc. |
| "--parallel vale mais que a trava de profundidade" | Não vale: com `depth`, o AO não entrega o contrato ao worker. Só `planning.depth: full` libera o paralelismo. |
| "Run two sessions on the same stories.yaml" | No locking mechanism exists. Two sessions will pick up the same story. Use one session at a time. |
