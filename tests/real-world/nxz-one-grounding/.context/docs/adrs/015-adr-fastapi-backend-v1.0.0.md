---
type: adr
name: adr-fastapi-backend
description: fastapi 0.135.x como Framework HTTP do monolito modular na camada Backend
scope: organizational
source: local
stack: fastapi
stack_version: "0.135.x"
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
stack_ref: docs/stack-refs/fastapi/0.135.md
---

# ADR — fastapi 0.135.x (camada Backend)

## Contexto
Camada Backend do monorepo. Type safety + tooling maduro nas fronteiras de contexto.

## Decisão
Adotar fastapi 0.135.x como Framework HTTP do monolito modular. Configuração strict, lints rigorosos, contratos versionados.

## Alternativas Consideradas
- **Stack genérico sem tipos** — perda de type safety em boundaries
- **Stack legado da camada anterior** — divergência de tooling
- **fastapi 0.135.x** ✓ — escolhida; ecosystem maduro, type safety ponta-a-ponta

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
**Fontes oficiais:** [fastapi docs](https://fastapi.org/)

```typescript
// exemplo neutro — Resource ao invés de entidade de domínio
const r: Resource = { id: '1', kind: 'item' };
```
