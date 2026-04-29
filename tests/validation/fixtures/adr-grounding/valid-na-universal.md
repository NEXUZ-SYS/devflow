<!-- EXPECTED:
13: PASS
-->
---
type: adr
name: review-universal
description: Code review checklist universal
scope: project
stack: universal
stack_version: null
category: qualidade-testes
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: n/a
stack_ref: null
---

# ADR — Code Review

## Contexto
Reviews precisam de checklist.

## Decisão
Usar checklist universal.

## Alternativas Consideradas
- **Sem checklist** — inconsistente
- **Por linguagem** — granular demais
- **Universal** ✓ — escolhida

## Consequências
**Positivas**
- consistência

**Negativas**
- baixa granularidade

**Riscos aceitos**
- ok

## Guardrails
- SEMPRE rodar checklist
- NUNCA aprovar sem rodar
- QUANDO PR aberto, ENTÃO checklist

## Enforcement
- [ ] PR template

## Evidências / Anexos
**Fontes oficiais:** [Conventional Comments](https://conventionalcomments.org/)

```text
exemplo
```
