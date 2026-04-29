<!-- EXPECTED:
13: PASS
-->
---
type: adr
name: ts-strict-grounded
description: TS strict com grounding válido
scope: project
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: 2026-04-28
version_grounding: cached
stack_ref: docs/stack-refs/typescript/5.9.md
---

# ADR — TypeScript strict mode

## Contexto
Stack TypeScript. Strict mode reduz bugs.

## Decisão
Usar TypeScript 5.9.x com strict habilitado.

## Alternativas Consideradas
- **TS sem strict** — bugs em runtime
- **Flow** — fragmentação
- **TypeScript strict** ✓ — escolhida

## Consequências
**Positivas**
- Bugs detectados em compile-time

**Negativas**
- Curva de aprendizado

**Riscos aceitos**
- Refatoração inicial maior

## Guardrails
- SEMPRE habilitar strict no tsconfig.json
- NUNCA usar `any` sem comentário justificando
- QUANDO migrar arquivo legado, ENTÃO manter strict desabilitado em arquivo isolado

## Enforcement
- [ ] Lint: tsc --strict
- [ ] CI: build falha em erros TS
- [ ] Code review: sem any sem justificativa

## Evidências / Anexos
**Fontes oficiais:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)

```typescript
const x: number = 1;
```
