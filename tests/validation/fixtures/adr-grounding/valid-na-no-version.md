<!-- EXPECTED:
13: PASS
-->
---
type: adr
name: tdd-python-no-version
description: TDD em Python (sem versão fixa)
scope: project
stack: python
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

# ADR — TDD Python

## Contexto
TDD garante qualidade.

## Decisão
Usar pytest com TDD.

## Alternativas Consideradas
- **Sem TDD** — bugs
- **BDD** — overhead
- **TDD pytest** ✓ — escolhida

## Consequências
**Positivas**
- testabilidade

**Negativas**
- ciclo mais lento

**Riscos aceitos**
- aceito

## Guardrails
- SEMPRE escrever teste antes
- NUNCA mockar banco
- QUANDO bug, ENTÃO teste primeiro

## Enforcement
- [ ] Coverage 80%
- [ ] CI

## Evidências / Anexos
**Fontes oficiais:** [pytest](https://docs.pytest.org/)

```python
def test_x(): pass
```
