# PREVC Skill Handoff Bypass — problema de orquestração e direções de fix

> Contexto de origem: sessão real de planning de feature LARGE (Electron desktop wrapper para projeto Next.js). Bug observado pelo usuário com a pergunta "você está executando como /devflow o plano?" depois que a execução saiu silenciosamente do trilho PREVC.

## TL;DR

Quando uma skill PREVC (ex: `devflow:prevc-planning`) invoca uma skill superpowers como sub-tool (ex: `superpowers:writing-plans`), a sub-skill termina com um **handoff próprio** ("Plan complete. Two execution options: 1. Subagent-Driven / 2. Inline. Which approach?"). Esse handoff foi desenhado para uso standalone da skill superpowers, **não para uso aninhado dentro do PREVC**.

O executor:

1. Trata o prompt da sub-skill como autoridade ("o último prompt diz o próximo passo").
2. Esquece de voltar à skill pai para concluir os steps remanescentes do checklist.
3. Pula gate check + advance de fase.
4. Cai diretamente em `superpowers:subagent-driven-development`, **fora** do PREVC.

Resultado: usuário invoca `/devflow`, vê uma fase P bem-feita, e silenciosamente perde tudo que vem depois — fase R (multi-agent review), specialist agent matching da fase E, gates de V e C.

---

## Reprodução observada

### Sessão concreta

```
1. /devflow:devflow continue o plano @docs/superpowers/specs/...
2. → devflow:prevc-flow                          ✅ correto
3.   → devflow:prevc-planning                    ✅ correto (continuação de brainstorm mid-flow)
4.     → apresentação seções 3, 4, 5             ✅ feito
5.     → self-review da spec                     ✅ feito
6.     → superpowers:writing-plans               ✅ Step 4 do checklist prevc-planning
7.       → escreveu Plan A + Plan B              ✅ feito
8.       → handoff próprio:                      ⚠️  "1. Subagent-Driven / 2. Inline?"
9. usuário: "1."                                 ⚠️  natural — respondeu o último prompt
10.    → superpowers:subagent-driven-development ❌ saiu do PREVC
11.    → setup worktree + 23 todos + ...         ❌ executando fora do trilho
```

### O que devia ter acontecido

```
6.     → superpowers:writing-plans
7.       → escreveu Plan A + Plan B
[handoff suprimido ou ignorado]
8.     ← retorno pra prevc-planning
9.       Step 5: handoff dotcontext (plan link)
10.      Step 5.5: validar TDD ordering (HARD-GATE)
11.      Step 6: gate check da fase P
12.    ← retorno pra prevc-flow
13.      workflow-advance() → fase R
14.      → devflow:prevc-review (multi-agent review do plano)
15.      → fase E via devflow:prevc-execution (que internamente dispara subagents COM specialist matching)
16.      → fase V → fase C
```

---

## O que foi perdido

| Item bypassed | Skill | Impacto |
|---|---|---|
| Plan link em dotcontext | prevc-planning Step 5 | Plano não rastreável via `plan({ action: "link" })` em modo Full |
| Validação TDD ordering | prevc-planning Step 5.5 | HARD-GATE pulado; plano poderia ter implementação antes de teste e ninguém pegaria |
| Gate check da fase P | prevc-planning Step 6 | Avanço de fase sem confirmar requisitos |
| Multi-agent review do plano | prevc-review (R) | Plano LARGE tocando migrations + endpoints sem backend-specialist + security-auditor passar olho |
| Specialist agent matching | prevc-execution (E) | Implementer genérico vs. backend-specialist pra API, database-specialist pra migration, frontend-specialist pra UI |
| Autonomy mode handling | prevc-execution (E) | Sempre supervised por default, em vez de respeitar `autonomy:assisted/autonomous` |
| Gate de validação | prevc-validation (V) | Security audit + spec compliance + test gate manuais |
| Confirmation orchestration | prevc-confirmation (C) | Branch finalize, docs sync, PR creation manuais |

---

## Mecanismo do bug

### Causa imediata: prompt do último skill ganha

Skills compõem hierarquicamente:

```
prevc-flow (autoridade externa)
└─ prevc-planning (autoridade intermediária)
   └─ superpowers:writing-plans (sub-tool)
```

Mas o executor (LLM) não tem mecanismo nativo de **stack de skills**. Ele segue o último prompt visto. Quando writing-plans termina com "1. Subagent-Driven / 2. Inline", esse prompt está em primeiro plano. Os Steps 5-6 do prevc-planning estão fora do contexto imediato.

### Causa raiz: handoffs standalone não foram desenhados pra composição

`superpowers:writing-plans` foi escrita pra ser usada **diretamente** (`/superpowers:writing-plans`). Seu handoff final ("Plan complete. Two execution options...") faz sentido no fluxo standalone: usuário acabou de escrever o plano, próximo passo é executar.

Quando devflow chama writing-plans como sub-tool, o handoff fica **descontextualizado**: a próxima decisão não é "como executar agora?", é "voltar pro PREVC e seguir os gates". Mas a skill superpowers não sabe disso.

### Múltiplas oportunidades de correção que falharam

Eu (executor) tinha **três** pontos para flagar a divergência:

1. Antes de invocar `writing-plans`: notar que estou em devflow PREVC e que writing-plans tem handoff standalone — preparar pra ignorar.
2. Quando writing-plans termina com seu prompt: reconhecer que esse prompt é da sub-skill, não da skill governante.
3. Quando usuário responde "1.": confirmar com ele se quer cortar o trilho devflow ou seguir.

Os três pontos passaram batido. Não é falha de prompt isolado — é falha estrutural de composição.

---

## Outras skills com mesmo padrão (suspeitas)

Toda skill superpowers que tem handoff de execução final é candidata ao mesmo bug quando invocada por devflow:

| Skill | Handoff suspeito | Invocada por |
|---|---|---|
| `superpowers:writing-plans` | "1. Subagent-Driven / 2. Inline" | `devflow:prevc-planning` Step 4 |
| `superpowers:brainstorming` | "Ready to write the plan? Say go." | `devflow:prevc-planning` Step 2 |
| `superpowers:executing-plans` | "All tasks done. Run finishing-a-development-branch?" | `devflow:prevc-execution` (provavelmente) |
| `superpowers:subagent-driven-development` | "Done! Use finishing-a-development-branch." | `devflow:prevc-execution` (provavelmente) |
| `superpowers:requesting-code-review` | possível handoff sobre fixes | `devflow:prevc-review` ou `prevc-validation` |

Cada uma precisa ser validada caso-a-caso.

---

## Soluções — direções de design

### Opção A — Flag de invocação suprimindo handoff (mínima, viável agora)

**Mecanismo:** skills superpowers leem um arg/env-var `SUPPRESS_HANDOFF=1` (ou `args="--no-handoff"`) e, se setado, terminam silenciosamente em vez de prompting. Devflow skills setam essa flag ao invocar.

**Implementação:**

```markdown
<!-- superpowers:writing-plans -->
## Execution Handoff

After saving the plan, offer execution choice **UNLESS** invoked with `--no-handoff`:

If args contain `--no-handoff`:
  Just announce "Plan complete and saved to <path>. Returning to caller." and stop.
Otherwise:
  Show execution options as before.
```

```markdown
<!-- devflow:prevc-planning Step 4 -->
**REQUIRED SUB-SKILL:** Invoke `superpowers:writing-plans` with `args="--no-handoff"`
```

**Custo:** baixo (edição de prompt em ~5 skills).
**Cobertura:** previne o handoff. NÃO previne outros tipos de divergência.
**Risco:** depende do executor honrar o flag — bom enforcement em LLM moderno mas não 100%.

---

### Opção B — Wrappers devflow encapsulando skills superpowers (média)

**Mecanismo:** devflow cria wrappers próprios (`devflow:writing-plans`, `devflow:brainstorming`, etc.) que delegam para superpowers internamente mas controlam o fluxo de retorno.

```markdown
<!-- devflow:writing-plans -->
1. Run superpowers:writing-plans logic inline (copy-pasta ou via tooling).
2. After plan written, do NOT prompt for execution choice.
3. Return control to caller skill.
```

**Custo:** alto (duplicação inicial; manter sync com superpowers upstream é trabalho).
**Cobertura:** total dentro do trilho devflow.
**Risco:** drift quando superpowers evolui upstream e devflow não acompanha.

---

### Opção C — Detection de contexto na própria skill superpowers (recomendada)

**Mecanismo:** skills superpowers detectam se há um workflow devflow ativo (via `.context/workflow/` presence, env-var devflow, ou stories.yaml). Se sim, suprimem handoff e logam "devflow detected; returning to caller".

```markdown
<!-- superpowers:writing-plans final step -->
## Execution Handoff

Check for active devflow workflow:
- Does `.context/workflow/stories.yaml` exist?
- Is `DEVFLOW_ACTIVE` env var set?
- Is current skill being invoked from a devflow:* parent (check skill stack if available)?

If devflow active → announce "Plan saved. devflow workflow detected — returning control." Stop.
Else → original handoff with "1. Subagent-Driven / 2. Inline" prompt.
```

**Custo:** médio (1 check por skill superpowers; precisa coordenar com devflow runtime).
**Cobertura:** alta — funciona mesmo se devflow esquecer de passar a flag.
**Risco:** detection signal precisa ser confiável (workflow file deve sempre existir quando devflow ativo).

---

### Opção D — Gate de entrada em skills "terminal" (preventiva)

**Mecanismo:** skills que **finalizam** trabalho (subagent-driven-development, executing-plans, finishing-a-development-branch) checam no entry se há devflow workflow ativo. Se sim e a skill **não foi invocada por devflow** (i.e., chamada direta), redirecionam:

```markdown
<!-- superpowers:subagent-driven-development entry check -->
## Pre-flight: devflow workflow detection

If `.context/workflow/stories.yaml` exists AND I was invoked directly (not from devflow:prevc-execution):
  Announce: "Active devflow workflow detected at phase <X>. The PREVC contract expects me to be dispatched by `devflow:prevc-execution`, not invoked directly. Continuing here would skip phases R/V/C and lose specialist matching."
  Ask: "Continue anyway (cuts the devflow trail) or stop and let devflow drive?"
```

**Custo:** baixo (1 check no entry).
**Cobertura:** previne usuário cair no bug mesmo se devflow esquecer Opção A.
**Risco:** false positives se workflow file ficou stale; precisa logic de "is this workflow active vs old".

---

### Opção E — Skill stack runtime (longo prazo, arquitetural)

**Mecanismo:** runtime do Claude Code (ou plugin manager) mantém uma stack explícita de skills ativas. Quando sub-skill termina, parent skill é re-prompted automaticamente com contexto "child returned with output X". Sub-skill handoffs são tratados como **output da skill**, não como prompt direto pro usuário.

**Implementação:** mudança no harness Claude Code — fora do escopo de uma skill individual.

**Custo:** muito alto (mudança em harness ou infra).
**Cobertura:** total, e resolve classe inteira de bugs de composição.
**Risco:** requer coordenação Anthropic ou fork do harness.

---

## Recomendação por horizonte

| Horizonte | Solução | Esforço |
|---|---|---|
| Imediato (esta semana) | **A** — adicionar `--no-handoff` flag em writing-plans, brainstorming, subagent-driven-development; usar nas skills devflow que invocam essas | 2-4h por skill superpowers afetada + edição em devflow skills |
| Curto (1-2 semanas) | **D** — entry gate em skills terminal superpowers detectando devflow workflow ativo | 4-8h |
| Médio (1-2 meses) | **C** — generalizar detecção em todas as skills superpowers que possam ser invocadas por devflow | ~1-2 dias |
| Longo | **E** — propor skill stack runtime ao projeto Claude Code | indeterminado |

**Combinação ideal:** A + D já cobre 90% dos casos.
- **A** previne o bug quando devflow funciona como esperado.
- **D** captura quando devflow esquece de passar flag (defesa em profundidade).
- **C** é o limpo arquitetural quando houver tempo.

---

## Pontos de integração na devflow

1. **`devflow:prevc-planning` Step 2:**
   ```markdown
   **REQUIRED SUB-SKILL:** Invoke `superpowers:brainstorming` with `args="--no-handoff"`
   ```

2. **`devflow:prevc-planning` Step 4:**
   ```markdown
   **REQUIRED SUB-SKILL:** Invoke `superpowers:writing-plans` with `args="--no-handoff"`
   ```

3. **`devflow:prevc-execution`:**
   - Se invoca `superpowers:executing-plans` ou `superpowers:subagent-driven-development`, passar `--no-handoff`.

4. **`devflow:prevc-review` / `devflow:prevc-validation`:**
   - Validar se invocam `superpowers:requesting-code-review` ou similar; aplicar mesma flag.

5. **Documentação devflow:**
   - Adicionar seção "Composição com superpowers" explicando contrato: skills devflow são autoridade; superpowers são sub-tools cujos handoffs devem ser suprimidos.

---

## Pontos de integração nas skills superpowers (upstream)

Idealmente o projeto superpowers aceita PRs adicionando o suporte a `--no-handoff` (Opção A) e/ou detection de devflow (Opção C). Skills afetadas:

- `superpowers/skills/writing-plans/SKILL.md` — adicionar check no "Execution Handoff" section
- `superpowers/skills/brainstorming/SKILL.md` — adicionar no handoff final
- `superpowers/skills/subagent-driven-development/SKILL.md` — adicionar entry check (Opção D)
- `superpowers/skills/executing-plans/SKILL.md` — idem
- `superpowers/skills/finishing-a-development-branch/SKILL.md` — idem

---

## Sinais de alerta para usuários

Mesmo com fixes parcialmente deployados, sintomas a vigiar:

- Você invocou `/devflow` mas vê outra skill superpowers prompting opções de execução **antes** do agente confirmar gate check da fase atual.
- Você responde a uma pergunta tipo "1 / 2" e o trabalho começa imediatamente em vez de avançar fase com `/devflow:devflow-next` ou re-prompt sobre fase R.
- Você roda `/devflow:devflow-status` e vê fase ainda "P" enquanto trabalho de execução já está acontecendo.
- Workflow file (`stories.yaml`) não foi gerado mas execução está andando — sinal de que não passou por `prevc-execution`.

Defesa do usuário: pergunta direta "estou seguindo /devflow?" ou "/devflow:devflow-status" pra inspecionar fase atual.

---

## Apêndice — diff de exemplo (Opção A em `writing-plans`)

```diff
 ## Execution Handoff

-After saving the plan, offer execution choice:
+After saving the plan, check invocation context:
+
+**If args contain `--no-handoff` OR env `DEVFLOW_ACTIVE=1`:**
+
+Announce: "Plan complete and saved to `<filename>`. Returning to caller skill."
+Stop here. Do NOT prompt for execution choice.
+
+**Otherwise (standalone invocation):**

 **"Plan complete and saved to `docs/superpowers/plans/<filename>.md`. Two execution options:**

 **1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task...
 **2. Inline Execution** - Execute tasks in this session...

 **Which approach?"**
```

E o ajuste correspondente em `devflow:prevc-planning`:

```diff
 ## Step 4: Write Plan

-**REQUIRED SUB-SKILL:** Invoke `superpowers:writing-plans`
+**REQUIRED SUB-SKILL:** Invoke `superpowers:writing-plans` with `args="--no-handoff"`
+
+The `--no-handoff` flag suppresses the standalone-mode execution choice prompt.
+After writing-plans returns, continue here at Step 5 (handoff to dotcontext).
```

---

## Notas finais

Este bug não é catastrófico em sessões com usuário atento — o usuário pode pegar o desvio (foi exatamente o que aconteceu nesta sessão, com a pergunta "você está executando como /devflow o plano?"). É catastrófico em modo `autonomy:autonomous`, onde não há humano pra flagar a divergência e o trabalho prossegue silenciosamente fora do trilho PREVC.

Severity:
- **supervised:** baixa-média (humano pega rápido, se notar).
- **assisted:** média (humano não está olhando E phase).
- **autonomous:** alta (nada pega; pula R/V/C inteiros).

Implicação prática: em modo autonomous, o bug **viola o contrato declarado** do PREVC. Fix das Opções A+D deveria ser pre-requisito antes de declarar `autonomy:autonomous` estável.
