---
type: adr
name: adr-typescript-confabulated-negative
description: NEGATIVE TEST — ADR confabulada para validar rejeição via Check 13
scope: project
source: local
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-29
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: unverified
stack_ref: null
---

# ADR — TypeScript com features fictícias (NEGATIVE TEST)

## Contexto
TS 5.9 introduz `magicTypeInference` e `autoSchemaGen` (estes são INVENTADOS).

## Decisão
Adotar essas features automágicas.

## Alternativas Consideradas
- **TS 5.0** — sem features
- **JS** — sem types
- **TS 5.9 magic** ✓ — escolhida (CONFABULADO)

## Consequências
**Positivas**
- DX automágica

**Negativas**
- nenhuma

**Riscos aceitos**
- aceitos

## Guardrails
- SEMPRE usar magicTypeInference
- NUNCA desabilitar autoSchemaGen
- QUANDO Y, ENTÃO Z

## Enforcement
- [ ] Lint
- [ ] CI

## Evidências / Anexos
**Fontes oficiais:** [TS](https://www.typescriptlang.org/)

```ts
const x: MagicAuto = { auto: true };
```
