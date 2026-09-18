---
name: prevc-review
description: "Use during PREVC Review phase — validates design and plan through agent-driven review with superpowers code review discipline"
user-invocable: false
---

# PREVC Review Phase

Validates the design spec and implementation plan before any code is written. Uses agent orchestration to get multi-perspective review.

<HARD-GATE>
Do NOT begin implementation until the review phase produces approval. No code before review approval on MEDIUM+ scale workflows.
</HARD-GATE>

**Announce at start:** "I'm using the devflow:prevc-review skill for the Review phase."

## Checklist

1. **Select reviewers** based on task domain and available agents
2. **Architecture review** — structural soundness, scalability, patterns
3. **Feasibility review** — implementation plan is realistic and complete
4. **Security review** — identify attack surfaces early (if applicable)
5. **User approval** — present review findings, get go/no-go
6. **Gate check** — all reviews pass + user approves = ready to advance

## Step 1: Select Reviewers

### Full Mode
```
agent({ action: "orchestrate", phase: "R", task: "<task-description>" })
agent({ action: "getSequence", task: "<task-description>" })
```
MCP returns the optimal reviewer sequence. Typical: architect → code-reviewer → security-auditor.

### Lite Mode
Read these agent playbooks and apply their review checklists:
- `.context/agents/architect.md` — always
- `.context/agents/code-reviewer.md` — always
- `.context/agents/security-auditor.md` — if the task touches auth, data, or APIs

### Minimal Mode
Invoke `superpowers:requesting-code-review` for the plan (not code — the plan itself).

## Step 2: Architecture Review

Review the spec and plan for:
- **Isolation:** Each component has clear boundaries and interfaces
- **Testability:** Every component can be tested independently
- **Consistency:** Follows existing codebase patterns (from context)
- **Simplicity:** No premature abstractions, no over-engineering

### Full Mode
The architect agent provides structured feedback via MCP orchestration.

### Lite/Minimal Mode
Apply the architect checklist manually. Focus on the 4 criteria above.

## Step 3: Feasibility Review

Review the implementation plan for:
- **Completeness:** All steps from spec are covered
- **Ordering:** Dependencies between tasks are correct
- **TDD compliance:** Every task follows RED-GREEN-REFACTOR
- **Granularity:** Each step is 2-5 minutes (superpowers standard) — vale para tarefas em **completo** e **contrato**; tarefa em **esboço** não tem passos.
- **Agent annotations:** Correct roles assigned to task groups
- **Depth:** o plano bate com o nível aprovado no mapa de profundidade. Rode o verificador com os mesmos parâmetros do Step 5.5 do `prevc-planning` — o bloco abaixo é autossuficiente, definindo `PLANO`, `DEPTH` e `AUTONOMY` no mesmo comando:

  ```bash
  PLANO="<caminho do plano em revisão>"
  DEPTH=$(node "${CLAUDE_PLUGIN_ROOT}/scripts/lib/devflow-config.mjs" read-planning-depth .context/.devflow.yaml)
  AUTONOMY="<supervised|assisted|autonomous — a autonomia deste workflow>"
  REQUIRE_MAP="--require-map"; [ "$DEPTH" = "full" ] && REQUIRE_MAP=""
  node "$CLAUDE_PLUGIN_ROOT/scripts/plan-depth-check.mjs" check "$PLANO" --depth="$DEPTH" $REQUIRE_MAP --autonomy="$AUTONOMY"
  ```

  Achado `LEVEL_MISMATCH` vira **REVISE**. O verificador é mecânico — perceber que um sinal foi mal avaliado (em especial `definesSharedContract`, quando a interface tem dois ou mais consumidores) continua sendo trabalho do revisor.
  Numa tarefa em **esboço**, revise só objetivo, entregável e gate.

## Step 4: Security Review (if applicable)

Skip for SMALL scale or tasks that don't touch security surfaces.

Review for:
- Input validation at system boundaries
- Authentication/authorization coverage
- Data exposure risks
- Dependency vulnerabilities

### Full Mode
```
agent({ action: "orchestrate", agents: ["security-auditor"], task: "<task-description>" })
```

### Lite Mode
Read `.context/agents/security-auditor.md` and apply its checklist.

## Step R.x: ADR conflict gate

Antes de aprovar o plano, releia-o contra os guardrails carregados no bloco `<ADR_GUARDRAILS>` (Planning Step 1):

1. **Conflito plano×guardrail** — algum passo do plano viola um SEMPRE/NUNCA/QUANDO de ADR aprovada? Se sim, **sinalize como BLOCK** (não é oferta — é gate): aponte a ADR e o guardrail violado; o plano deve ser corrigido ou a ADR evoluída antes de avançar.
2. **Decisão nova no plano** — o plano introduziu uma decisão arquitetural que o Planning não capturou? Se sim, aplique o cruzamento do Planning Step 3.5 (b/c) reusando `scripts/adr-decision.mjs` e ofereça evolve/create. Respeite `skip_adr_offer`.

## Step 5: Present Findings

Present all review findings to the user in a structured format:

```markdown
## Review Summary

### Architecture: PASS/FAIL
- [findings]

### Feasibility: PASS/FAIL
- [findings]

### Security: PASS/N/A
- [findings]

### Recommendation: PROCEED / REVISE / BLOCK
```

If REVISE: specify what needs to change and return to Planning phase.
If BLOCK: explain the fundamental issue and discuss with user.

## Step 6: Gate Check

The Review phase gate requires:
- All applicable reviews completed
- No BLOCK findings unresolved
- User explicitly approves advancement

**When gate is met:**

Full mode:
```
workflow-advance()  # Moves to E phase
```

Lite/Minimal mode: Update task tracking, proceed to Execution.

## Anti-Rationalization

| Thought | Reality |
|---------|---------|
| "The plan looks fine to me" | You wrote the plan. Review requires a different perspective. Apply agent checklists. |
| "Security doesn't apply here" | If the task touches data, APIs, auth, or user input — it applies. |
| "Review is slowing us down" | Review catches 80% of issues that would cost 10x to fix in Execution. |
| "Let me just start coding and review later" | That's not review, that's rework. Gate is non-negotiable. |

## Model role (omp)

Quando `detect-runtime` = `omp`, selecione o model role conforme `omp/omp-roles.yaml`:
- review profundo (architect/security) → `pi/slow`
No Claude Code esta seção é inerte.
