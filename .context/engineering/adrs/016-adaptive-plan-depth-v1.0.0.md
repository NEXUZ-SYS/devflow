---
type: adr
name: adaptive-plan-depth
description: Cada tarefa do plano PREVC sai em completo, contrato ou esboço, escolhido por regra determinística sobre sinais avaliados pela IA e conferido por um verificador de plano.
scope: organizational
source: local
stack: universal
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-09-16
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
summary: "Plano PREVC com profundidade por tarefa: completo onde errar custa caro, contrato no resto, esboço atrás de gate não concluído. Nível decidido por plan-depth.mjs e conferido por plan-depth-check.mjs; escape planning.depth: full."
---

# ADR — Profundidade do plano por risco da tarefa (completo, contrato, esboço)

- **Data:** 2026-09-16
- **Status:** Proposto
- **Escopo:** Organizacional
- **Stack:** universal (skills PREVC + libs Node `node:test`)
- **Categoria:** Arquitetura

---

## Contexto

O `prevc-planning` delega o plano ao `superpowers:writing-plans`, que exige código completo em todo passo ("No Placeholders"). Num projeto NestJS/Drizzle, o plano da Fase 0 saiu com 14,6 mil linhas e 21 tarefas com código: revisão humana inviável em supervised, código escrito antes do spike que valida as versões, custo alto de planejar e revisar.

A fase R daquele plano achou defeitos de dois tipos. Uma corrida no backoff de login só apareceu porque havia código. Uma exceção de RLS fora da ADR apareceria num plano só com contrato. Tirar o código de todo plano perderia a primeira classe.

## Drivers

- revisão humana viável em supervised
- nada de código antes do gate que o valida
- defeito de concorrência só aparece com código
- custo de planejar e revisar

## Decisão

Cada tarefa declara um nível: **completo** (código final), **contrato** (assinaturas exatas, casos de teste e aceite, sem corpo) ou **esboço** (objetivo e entregável atrás de um gate não concluído, detalhado na fase E quando o gate conclui). A IA avalia quatro sinais por tarefa: `touchesCriticalGuardrail`, `subtleRuntimeSemantics`, `definesSharedContract` e `blockedByGate`. A regra vive em `scripts/lib/plan-depth.mjs`, e `scripts/plan-depth-check.mjs` confere o markdown do plano. Em supervised, o usuário aprova o mapa antes do detalhamento. Ligado por padrão; `planning.depth: full` restaura o comportamento anterior.

## Alternativas Consideradas

- **Código completo em todo plano (status quo)** — revisão inviável; código antes do spike
- **Campo `criticality` obrigatório no frontmatter** — muda contratos, audits e 26 standards
- **Profundidade por path no `.devflow.yaml`** — tira a decisão da IA; ADR-013 D2 rejeita
- **Sinais inferidos dos artefatos + lib determinística** ✓ — sem mudar frontmatter; regra testável

## Consequências

**Positivas**
- tarefa não crítica em contrato → plano revisável por humano
- gate não concluído → nada de código especulativo
- tema crítico ou semântica sutil → código no plano, defeito visível na fase R
- nível recalculável dos sinais → `LEVEL_MISMATCH` pega plano editado à mão

**Negativas**
- fase E pausa a cada gate para detalhar e aprovar
- executor escreve o corpo das tarefas em contrato
- verificador acoplado ao formato `### Task N:` do `writing-plans`
- projeto com AO roda plano novo em sequência (escape: `planning.depth: full`)

**Riscos aceitos**
- sinal mal avaliado no SMALL, sem fase R → tema crítico no pedido já sobe o nível
- projeto sem ADRs nem knowledge → base contrato, registrada no plano

## Guardrails

- SEMPRE decidir o nível por `scripts/lib/plan-depth.mjs`, nunca em prosa da skill
- NUNCA inferir sinal ou nível pelo path dos arquivos tocados
- NUNCA executar nem despachar tarefa em esboço; detalhar antes
- NUNCA usar o modo paralelo do AO com stories que têm `depth`: `ao spawn --prompt` tira quebras de linha e limita a 4096 caracteres (v1)
- QUANDO a autonomia for supervised, ENTÃO o usuário aprova o mapa antes do detalhamento
- QUANDO um bloco for detalhado após gate em supervised ou assisted, ENTÃO o usuário aprova antes de executar
- QUANDO um gate for reprovado ou um contrato `strict` precisar mudar, ENTÃO escalar ao usuário e voltar à fase P
- NUNCA derivar `requiredSignals` da profundidade (ADR-013)
- NUNCA escrever texto do plano como literal dentro de comando de shell
- SEMPRE ler `planning.depth` via `devflow-config.mjs`; valor desconhecido vale `full` (ADR-011)

## Enforcement

- [ ] Teste: `tests/validation/test-plan-depth-decision.mjs` — precedência e invariantes nas 48 combinações
- [ ] Teste: `tests/lib/test-plan-depth-check.mjs` — um plano de fixture por código de achado
- [ ] Teste: `tests/e2e/plan-depth.e2e.test.mjs` — CLIs reais; flag ausente sai com 2
- [ ] Teste: `tests/orchestrator/orchestrator-waves.test.mjs` — esboço e gate fora de `readyStories`; `gate` não booleano lança
- [ ] Gate PREVC E (AO): `orchestrator-dispatch.mjs count-with-depth` > 0 força `sequential`
- [ ] Gate PREVC P: Step 5.5 exige `plan-depth-check.mjs check --require-map` com saída 0
- [ ] Gate PREVC R: a revisão de viabilidade roda o verificador; `LEVEL_MISMATCH` vira REVISE
- [ ] Gate PREVC E: `plan-depth-check.mjs check --end-of-execution` com saída 0

## Evidências / Anexos

Design: `docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md` · Regra de código em todo passo: `superpowers/skills/writing-plans/SKILL.md` ("No Placeholders") · Execução sem pausa: `superpowers/skills/subagent-driven-development/SKILL.md` ("Execute all tasks from the plan without stopping")

```markdown
### Task 7: Repositório de sessões

**Agent:** backend-specialist
**Profundidade:** esboço → completo · sinais: touchesCriticalGuardrail, blockedByGate · motivo: isolamento por tenant
**Destrava com:** Task 2

**Objetivo:** persistir sessões por tenant na versão que o spike aprovar
**Entregável:** repositório com testes de isolamento passando contra Postgres real
```
