---
type: adr
name: adr-nodejs-data-infra
description: nodejs 24 como Runtime para Cloud Functions 2nd gen na camada Dados & Infra
scope: organizational
source: local
stack: nodejs
stack_version: "24"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-29
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: 2026-04-29
version_grounding: cached
stack_ref: docs/stack-refs/nodejs/24.md
---

# ADR — nodejs 24 (camada Dados & Infra)

## Contexto
Camada Dados & Infra do monorepo. Type safety + tooling maduro nas fronteiras de contexto.

## Decisão
Adotar nodejs 24 como Runtime para Cloud Functions 2nd gen. Configuração strict, lints rigorosos, contratos versionados.

## Alternativas Consideradas
- **Stack genérico sem tipos** — perda de type safety em boundaries
- **Stack legado da camada anterior** — divergência de tooling
- **nodejs 24** ✓ — escolhida; ecosystem maduro, type safety ponta-a-ponta

## Consequências
**Positivas**
- Type safety em fronteiras
- Ecosystem ferramental maduro

**Negativas**
- Curva de aprendizado para juniors
- Build time inicial maior

**Riscos aceitos**
- Refator inicial para alinhar com strict mode

## Guardrails
- SEMPRE habilitar modo strict do compiler/linter
- NUNCA usar escapes de tipo sem comentário justificando
- QUANDO atravessar boundary de camada, ENTÃO validar via schema (Zod/Pydantic)

## Enforcement
- [ ] Lint: configuração strict default
- [ ] CI: build falha em erros de tipo
- [ ] Code review: rejeitar escapes sem justificativa

## Evidências / Anexos
**Fontes oficiais:** [nodejs docs](https://nodejs.org/)

```typescript
// exemplo neutro — Resource ao invés de entidade de domínio
const r: Resource = { id: '1', kind: 'item' };
```
