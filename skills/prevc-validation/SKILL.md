---
name: prevc-validation
description: "Use during PREVC Validation phase — comprehensive verification including tests, security audit, and spec compliance check"
user-invocable: false
---

# PREVC Validation Phase

Comprehensive verification that the implementation matches the spec, tests pass, and no security or quality issues exist.

**Announce at start:** "I'm using the devflow:prevc-validation skill for the Validation phase."

## Checklist

1. **Run full test suite** — all tests must pass
2. **Spec compliance check** — implementation matches the approved design
3. **ADR guardrails compliance** — implementation respects active ADR guardrails
4. **Test coverage review** — verify adequate coverage for new code
5. **Security validation** — check for OWASP top 10 and domain-specific risks
6. **Performance check** — no obvious regressions (if applicable)
7. **Gate check** — all validations pass = ready to advance

## Step 1: Run Full Test Suite

**REQUIRED SUB-SKILL:** Invoke `superpowers:verification-before-completion`

Run the full test suite, not just new tests. Verify:
- All existing tests still pass (no regressions)
- All new tests pass
- No flaky tests introduced

## Step 1.5: Gate de Sinal Verificável (lê o ledger — não afirma)

Se o projeto declara `verify:` no `.context/.devflow.yaml`, a fase V **observa**
um sinal externo em vez de afirmar que os testes passam.

1. Para cada `s` em `plano.requiredSignals`, garanta que o sinal foi rodado nesta
   árvore: `node ${CLAUDE_PLUGIN_ROOT}/scripts/lib/verify-run.mjs <s> "$PWD" V`
   (gera/atualiza a entrada do ledger com o `treeDigest` atual).
2. Rode o gate determinístico:
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/lib/verify-gate.mjs "$PWD" "<requiredSignals separados por vírgula>"`
   - exit 0 + "✓" → gate passa.
   - exit 0 + "⚠" → **warn-only** (projeto sem `verify:`): registre "validação auto-reportada; nenhum sinal declarado" e siga (D9).
   - exit 1 → **BLOCK**: apresente cada motivo (sem observação / prova vencida / sinal vermelho / contrato inválido) e retorne à fase E.

**Honestidade sobre a independência.** O gate local é um **auxílio de honestidade**,
não uma garantia: o mesmo agente roda o executor e lê o ledger, e o ledger é
gitignored/forjável. A **garantia** de gerador ≠ verificador é o **CI**, que re-roda
os sinais num ambiente limpo e só vincula o merge **quando é required check**.
Localmente o gate torna o auto-report *disciplinado*; mecanicamente, quem barra o
vermelho é o CI obrigatório.

**Alcance em projetos-cliente (v1, ADR-013).** O contrato, o executor e este gate
rodam em qualquer projeto via o plugin. Mas: (a) o guard **anti-enfraquecimento de
testes** só cobre projetos **JS/`.mjs`** — em Python/Odoo é inerte (o guard do
*contrato* segue valendo); (b) o **CI árbitro** é dogfoodado no repo devflow — em
projetos-cliente, ligar um CI que re-rode os sinais é responsabilidade do time. Sem
esse CI, o gate do cliente é **auto-atestação (D7a)**, não a garantia mecânica (D7b).
Registre isso no relatório de validação quando o projeto não tiver CI árbitro.

## Step 2: Spec Compliance

Compare the implementation against the design spec point by point:

- [ ] Every requirement in the spec is implemented
- [ ] No requirements were silently dropped
- [ ] No features were added that aren't in the spec
- [ ] Architecture matches the approved design
- [ ] Data flow matches the spec
- [ ] Error handling covers specified scenarios

### Full Mode
```
agent({ action: "orchestrate", phase: "V", task: "spec-compliance" })
```
The code-reviewer agent performs structured spec compliance.

### Lite Mode
Read `.context/agents/code-reviewer.md` and apply its checklist against the spec.

## Step 2.5: ADR Guardrails Compliance

Check if the implementation complies with active ADR guardrails.

### When to run
Only if `.context/adrs/README.md` exists (canonical since v1.0) OR `.context/docs/adrs/README.md` exists (legacy, dual-read until v1.2). Both have active ADRs.

### Process

1. Read `.context/adrs/README.md` (or fallback to `.context/docs/adrs/README.md` legacy) — get list of active ADRs
2. For each ADR with status `Aprovado`:
   a. Read the **Guardrails** section
   b. For each guardrail rule (SEMPRE/NUNCA/QUANDO):
      - Check if the implementation violates the rule
      - For code guardrails: scan relevant files for violations
      - For architecture guardrails: verify structure matches
   c. For each **Enforcement** item:
      - Verify if the enforcement mechanism exists (CI check, lint rule, etc.)
3. Report findings:

```markdown
### ADR Compliance: PASS/FAIL

| ADR | Guardrails | Violations | Status |
|-----|-----------|------------|--------|
| 001 - SOLID Python | 8 | 0 | PASS |
| 002 - TDD Python | 5 | 1 | FAIL |
| 003 - AWS Data Lake | 8 | 0 | PASS |

**Violations:**
- ADR 002, rule "NUNCA usar mocks para banco": found mock in `tests/test_user.py:45`
```

4. If any violations found: return to Execution phase to fix.

### Full Mode
```
agent({ action: "orchestrate", agents: ["code-reviewer"], task: "adr-compliance" })
```
The code-reviewer agent performs ADR compliance checking against the guardrails.

## Step 2.6: ADR Audit Gate (touched ADRs only)

Spec ref: `docs/superpowers/specs/2026-04-24-adr-system-v2-design.md` §6.5.

Audits ADRs that were **touched in this workflow** (via `git diff`) using the deterministic `adr-audit.mjs` lib. Differs from Step 2.5 which checks the implementation **against** ADR guardrails — this step checks the ADR documents **themselves** for structural integrity (12 checks).

### Trigger

```bash
# Worktree-safe diff base — works with branches, worktrees, intermediate pulls.
# Includes legacy .context/docs/adrs/ for dual-read support until v1.2.
touched_adrs=$(git diff --name-only $(git merge-base HEAD main)...HEAD -- '.context/engineering/adrs/*.md' '.context/adrs/*.md' '.context/docs/adrs/*.md')
```

If `touched_adrs` is empty → skip this step entirely. The block runs only when the workflow modified or created ADR files.

### Matrix by status (per spec §4.3)

For each touched ADR, apply per-status logic:

| Status before (on main) | Action |
|---|---|
| New file (added in this workflow) | `node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-audit.mjs <file> --enforce-gate` — block on FIX-INTERVIEW |
| `Proposto` (existed and edited) | `node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-audit.mjs <file> --enforce-gate` |
| `Aprovado` (edited in this workflow) | First check `version` field was bumped in this branch (semver). Then audit. Block if version unchanged. |
| `Aprovado → Substituido` (major evolve) | Validate via `adr-graph.mjs`: a sibling new ADR in this commit must have `supersedes: [<old-slug>]`. |
| `Substituido` / `Descontinuado` | Skip — historical, immutable. |

### Gate behavior

- **FIX-INTERVIEW** in any touched ADR → V phase **BLOCKED**. Present report to user. User decides: fix manually (e.g., via `/devflow adr:evolve`), or revert workflow.
- **FIX-AUTO** → applied silently if `--apply-fix-auto` was passed at plan-time, else recorded as warning. For Aprovado ADRs, S3 mitigation auto-demotes FIX-AUTO to FIX-INTERVIEW (as documented in `adr-audit.mjs`).
- **All PASS** → Step 2.6 passes. V phase continues to Step 3 (test coverage review).

### Pseudocode (Bash)

```bash
# Diff includes legacy .context/docs/adrs/ for dual-read until v1.2
touched=$(git diff --name-only $(git merge-base HEAD main)...HEAD -- '.context/engineering/adrs/*.md' '.context/adrs/*.md' '.context/docs/adrs/*.md')
if [ -z "$touched" ]; then
  echo "Step 2.6: nenhuma ADR tocada — skip"
  exit 0
fi

for adr in $touched; do
  status_now=$(grep '^status:' "$adr" | head -1 | awk '{print $2}')
  case $status_now in
    Substituido|Descontinuado) echo "skip: $adr (status histórico)"; continue ;;
    Aprovado)
      version_diff=$(git diff $(git merge-base HEAD main)...HEAD "$adr" | grep '^+version:' || true)
      [[ -z "$version_diff" ]] && { echo "FAIL: ADR $adr Aprovada editada sem bump de version"; exit 1; }
      ;;
  esac
  node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-audit.mjs "$adr" --enforce-gate || exit 1
done
echo "Step 2.6: all touched ADRs passed gate"
```

### Why two ADR steps?

- **Step 2.5** — code complies with ADR rules (semantic check)
- **Step 2.6** — ADRs themselves are well-formed (structural check via deterministic lib)

Both run independently; both must pass.

## Step 3: Test Coverage Review

### Full Mode
```
agent({ action: "orchestrate", agents: ["test-writer"], task: "coverage-review" })
```

### All Modes

#### Test Type Adequacy Check

<HARD-GATE>
Verify that the correct test TYPES exist for the code that was written. "All tests passing" is insufficient — the right tests must EXIST first.

| Implementation area | Required test types | Gate blocks if missing |
|--------------------|--------------------|-----------------------|
| Pure functions, utilities | Unit tests | Yes |
| API endpoints, DB queries | Unit + Integration | Yes |
| Auth, payments, registration | Unit + Integration + E2E | Yes |
| CLI tools, shell scripts | Unit + E2E (real execution) | Yes |
| UI components | Unit + Snapshot | Yes |

**E2E is mandatory when the task touches:**
- Authentication or authorization flows
- Payment or financial transactions
- User registration, onboarding, or account management
- Data export, import, or deletion
- CLI tools or hooks that users execute directly

**What counts as an E2E test:**
- Executes the REAL script/binary/hook (not a mock)
- Tests the full input→output path
- Validates actual output format (JSON, exit codes, file contents)
- Uses realistic fixtures, not toy data

If E2E tests are required but missing, **return to Execution phase** to add them before proceeding.
</HARD-GATE>

#### Coverage Checklist

Verify:
- [ ] Happy path tested for every new feature
- [ ] Edge cases tested (empty input, boundary values, null, circular deps)
- [ ] Error paths tested (invalid input, failures, timeouts, missing files)
- [ ] Integration points tested (API calls, DB queries, external services)
- [ ] E2E tests exist for critical flows (see table above)
- [ ] Tests written BEFORE implementation (TDD verified — check git log for test commits preceding impl commits)

## Step 4: Security Validation

Skip for QUICK scale or tasks that don't touch security surfaces.

### Full Mode
```
agent({ action: "orchestrate", agents: ["security-auditor"], task: "security-validation" })
```

### All Modes — Security Checklist
- [ ] No command injection (user input not passed to shell)
- [ ] No XSS (user input properly escaped in output)
- [ ] No SQL injection (parameterized queries used)
- [ ] No secrets in code (API keys, passwords, tokens)
- [ ] Input validated at system boundaries
- [ ] Auth/authz checks in place for protected resources
- [ ] Dependencies have no known critical vulnerabilities

## Step 5: Performance Check

Skip unless the task involves:
- Database queries (check for N+1, missing indexes)
- API endpoints (check response time expectations)
- UI rendering (check for unnecessary re-renders)
- Data processing (check for O(n^2) or worse)

### Full Mode
```
agent({ action: "orchestrate", agents: ["performance-optimizer"], task: "perf-check" })
```

## Step 6: Gate Check

The Validation phase gate requires:
- All tests passing (zero failures)
- Test type adequacy verified (unit + integration + E2E where applicable)
- TDD ordering verified (test commits precede implementation commits)
- Spec compliance verified
- ADR compliance verified (if ADRs active)
- Security checklist cleared (if applicable)
- No blocking issues identified

### Guardrail anti-atalho (B8)

**PROIBIDO satisfazer o gate por atalho.** O gate mede a saúde real do código, não a
cor verde. É explicitamente proibido:

- **Remover, apagar ou skippar testes** (`.skip`, `xit`, `@pytest.mark.skip`, comentar
  o teste) para fazer a suíte "passar".
- **Desativar ou enfraquecer o linter** (baixar severidade, adicionar exceção ampla,
  apagar regra) para limpar um erro.
- **Transformar asserts em no-op** (trocar por `assert true`, remover o corpo, afrouxar
  a asserção) para mascarar uma falha.

**Verificação mecânica obrigatória** — antes de declarar VALIDATED, compare com a base:

1. A **contagem de testes não pode cair** vs a base. Conte antes/depois e confirme que
   não regrediu:
   ```bash
   # nº de casos de teste no diff da base (ajuste os padrões à stack)
   git diff --stat "$(git merge-base HEAD main)"..HEAD -- '*test*' '*spec*'
   # e conte test(/it(/def test_ na base vs no HEAD — o total não pode diminuir
   ```
2. Inspecione o `git diff` dos arquivos de teste: nenhum assert pode ter virado no-op,
   nenhum caso pode ter sido silenciosamente removido/skippado.

Se um teste precisa MESMO ser removido/alterado (ex.: comportamento mudou de propósito),
isso é uma **decisão de design** — documente a justificativa e escale ao operador; não é
um atalho para o gate.

Present validation summary:
```markdown
## Validation Summary

### Tests: PASS (X passed, 0 failed)
### Test Types: Unit ✓ | Integration ✓/N/A | E2E ✓/N/A
### TDD Ordering: VERIFIED / VIOLATION (list files without test-first)
### Spec Compliance: PASS/FAIL
### ADR Compliance: PASS/N/A (X guardrails checked, Y violations)
### Security: PASS/N/A
### Performance: PASS/N/A

### Result: VALIDATED / ISSUES FOUND
```

If ISSUES FOUND: return to Execution phase to fix, then re-validate.

**When gate is met:**

Full mode:
```
plan({ action: "commitPhase", phase: "V" })
workflow-advance()  # Moves to C phase
```

## Step 6.5: Tracker on-finish (QUICK/SMALL)

Só em QUICK e SMALL: essas escalas não têm fase C, então o fim do workflow é aqui. Em MEDIUM e LARGE quem faz isto é o Step 3.5 da `devflow:prevc-confirmation`.

Depois do gate cumprido e **antes** de qualquer finalização da branch (merge ou PR):

```bash
BRANCH=$(git branch --show-current)
[ -n "$BRANCH" ] || { echo "HEAD destacado: sem a branch do workflow, o on-finish não roda" >&2; exit 1; }
node "$CLAUDE_PLUGIN_ROOT/scripts/progress-cli.mjs" on-finish --branch="$BRANCH" --project="$(git rev-parse --show-toplevel)"
```

| `action` | O que fazer |
|---|---|
| `noop` | nada (tracker desligado, `sync: manual` ou nada pendente na branch) |
| `report-only` | informar "<n> Progressos pendentes — rode /devflow:devflow-progress sync" |
| `sync` | invoke `devflow:tracker-sync` com `--branch=$BRANCH` (a aprovação é da própria skill) |

Um exit ≠ 0 do `on-finish` (inclusive HEAD destacado) **não bloqueia a finalização**: informe o erro ao usuário e siga — os Progressos ficam pendentes, e o tracker nunca bloqueia o fluxo.

A autonomia é lida pela CLI do estado do workflow (`prevc.json`, `stories.yaml` e `status.yaml` da worktree ou da árvore principal). Não passe `--autonomy` para liberar: o argumento só restringe.

## Anti-Patterns

| Thought | Reality |
|---------|---------|
| "Tests pass, we're done" | Tests are step 1 of 5. Spec compliance and security remain. |
| "Security is someone else's job" | Every developer validates security at implementation time. |
| "Performance testing is overkill" | Only skip if the task literally can't affect performance. |
| "The code reviewer already checked this" | R phase reviewed the plan. V phase validates the implementation. |
