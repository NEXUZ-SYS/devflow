---
type: adr
name: adr-react-frontend
description: react 19.2.x como Library de UI declarativa para o web shell na camada Frontend
scope: organizational
source: local
stack: react
stack_version: "19.2.x"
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
stack_ref: docs/stack-refs/react/19.2.md
---

# ADR — react 19.2.x (camada Frontend)

## Contexto
Camada Frontend do monorepo. Type safety + tooling maduro nas fronteiras de contexto.

## Decisão
Adotar react 19.2.x como Library de UI declarativa para o web shell. Configuração strict, lints rigorosos, contratos versionados.

## Alternativas Consideradas
- **Stack genérico sem tipos** — perda de type safety em boundaries
- **Stack legado da camada anterior** — divergência de tooling
- **react 19.2.x** ✓ — escolhida; ecosystem maduro, type safety ponta-a-ponta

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
**Fontes oficiais:** [react docs](https://react.org/)

```typescript
// exemplo neutro — Resource ao invés de entidade de domínio
const r: Resource = { id: '1', kind: 'item' };
```
