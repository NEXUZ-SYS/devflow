---
type: stack-ref
name: <stack>-<version>
description: Referência técnica <stack> <version> — features, notas, claims auditáveis
scaffoldVersion: "2.0.0"
stack: <stack>
version: "<major.minor>"
schema_version: "1.0"
fetched: <YYYY-MM-DD>
ttl_until: <fetched + 90 dias>
sources: [<url-oficial-1>, <url-oficial-2>]
adr_refs: []
status: complete
---

# <Stack> <Version> — Referência Técnica

## Versões exatas
- <Stack>: <version>.x (última patch: <patch>, lançada <YYYY-MM>)
- <Outras versões pinadas, ex: Node mínimo, lib mínima>

## Features exclusivas v<version>

### `<feature-name>` (<status: estabilizada | nova | depreciada>)
> "<quote verbatim do release note oficial>"

Fonte: <URL com âncora exata>

```<linguagem>
// exemplo concreto da feature (15-30 linhas)
```

## Notas de implementação
- SEMPRE <regra acionável>
- NUNCA <padrão proibido>
- QUANDO <gatilho>, ENTÃO <ação>

## Mudanças vs versão anterior (<v-1> → <v>)
- <breaking change ou deprecation>
- <feature removida>

## Alternativas consideradas (no momento da geração)
- **<alt>** — <tradeoff curto>
- **<alt>** — <tradeoff curto>
- **<escolhida>** ✓ — <razão curta>

## Claims auditáveis

> Tabela gerada/atualizada pela skill. Cada linha é match entre uma claim feature-versão citada em algum ADR e a presença/ausência dela na release note oficial.

| Claim citado em ADR | Fonte | Status |
|---|---|---|
| `<claim>` | <link com âncora> | verified |
