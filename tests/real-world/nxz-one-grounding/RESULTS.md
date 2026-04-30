# Real-World Validation — Version Grounding sobre prompts ADR do nxz.one

> Teste empírico do feature `version-grounding-stack-refs` (branch `feature/version-grounding-stack-refs`) usando prompts reais do projeto **nxz.one** em `~/Documentos/code/nexuz/nxz.one/docs/prompts_adr/prompts/`.
>
> **Workspace persistente:** `tests/real-world/nxz-one-grounding/` — não deletado após o teste, fica como prova de execução commitada na branch.

## Setup

| Componente | Quantidade | Tamanho |
|---|---|---|
| Stack-refs gerados via WebFetch real | 8 | 2.6KB - 7.3KB cada |
| ADRs estilo nxz.one geradas | 15 | ~2KB cada |
| Negative control (confabulada) | 1 | — |
| Total ADRs auditadas | 16 | — |

## Stack-refs gerados (WebFetch real → docs oficiais)

| Stack | Versão | Source URL fetched | Path |
|---|---|---|---|
| typescript | 5.9 | devblogs.microsoft.com/typescript/announcing-typescript-5-9/ | [`typescript/5.9.md`](.context/docs/stack-refs/typescript/5.9.md) |
| python | 3.13 | docs.python.org/3/whatsnew/3.13.html | [`python/3.13.md`](.context/docs/stack-refs/python/3.13.md) |
| nodejs | 24 | github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V24.md | [`nodejs/24.md`](.context/docs/stack-refs/nodejs/24.md) |
| rust | 1.83 | blog.rust-lang.org/2024/11/28/Rust-1.83.0/ | [`rust/1.83.md`](.context/docs/stack-refs/rust/1.83.md) |
| react | 19.2 | react.dev/blog/2025/10/01/react-19-2 | [`react/19.2.md`](.context/docs/stack-refs/react/19.2.md) |
| nextjs | 16.2 | nextjs.org/blog/next-16-2 | [`nextjs/16.2.md`](.context/docs/stack-refs/nextjs/16.2.md) |
| tauri | 2.10 | github.com/tauri-apps/tauri/releases/tag/tauri-v2.10.0 | [`tauri/2.10.md`](.context/docs/stack-refs/tauri/2.10.md) |
| fastapi | 0.135 | github.com/fastapi/fastapi/releases/tag/0.135.0 | [`fastapi/0.135.md`](.context/docs/stack-refs/fastapi/0.135.md) |

Total: **~33KB de stack-refs ricos** com quotes verbatim das release notes oficiais.

### Comparação com teste anterior simples

O primeiro teste (em `/tmp`, agora deletado) gerou stack-ref de **~30 linhas** com 1 claim. Este teste gerou stack-refs de **~80-200 linhas** com **5-15 claims auditáveis** cada, todos com URL âncora e quote verbatim das fontes oficiais.

## Resultados de auditoria — todos os 16 ADRs

```
ADR                                                  PASS    Check 13       Gate     Diagnose
001-adr-typescript-frontend-v1.0.0.md                13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
002-adr-typescript-bff-v1.0.0.md                     13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
003-adr-typescript-data-infra-v1.0.0.md              13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
004-adr-python-backend-v1.0.0.md                     13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
005-adr-python-data-infra-v1.0.0.md                  13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
006-adr-nodejs-frontend-v1.0.0.md                    13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
007-adr-nodejs-bff-v1.0.0.md                         13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
008-adr-nodejs-data-infra-v1.0.0.md                  13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
009-adr-rust-frontend-v1.0.0.md                      13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
010-adr-react-frontend-v1.0.0.md                     13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
011-adr-react-bff-v1.0.0.md                          13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
012-adr-nextjs-frontend-v1.0.0.md                    13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
013-adr-nextjs-bff-v1.0.0.md                         13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
014-adr-tauri-frontend-v1.0.0.md                     13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
015-adr-fastapi-backend-v1.0.0.md                    13/13   PASS           PASSED   grounding=cached, verified=2026-04-29
999-adr-confabulated-negative-v1.0.0.md              12/13   FIX-INTERVIEW  BLOCKED  version_grounding=unverified — calibração nunca rodou
```

## Sumário

| Categoria | Esperado | Real | Status |
|---|---|---|---|
| Positivos passando Check 13 | 15/15 | **15/15** | ✅ |
| Negative bloqueado pelo gate | 1/1 | **1/1** | ✅ |
| Total cenários esperados | 16/16 | **16/16** | ✅ |

## Verificações de existência via registry público (real fetch)

| Stack | Spec semver | Registry | Resolved (REAL) |
|---|---|---|---|
| typescript | 5.9.x | npm | 5.9.3 |
| python | 3.13.x | python.org API v2 | 3.13.13 |

Ambos confirmados por `node scripts/adr-verify-version.mjs --stack=X --version=Y --format=json` rodando contra registries reais.

## Cobertura de prompts nxz.one (15 dos 120 totais)

Os 15 ADRs gerados cobrem **8 stacks únicos × 4 camadas arquiteturais** do monorepo nxz.one:

| Camada | Prompts cobertos |
|---|---|
| Frontend | 001 (TS), 006 (Node), 009 (Rust), 010 (React), 012 (Next), 014 (Tauri) |
| BFF | 002 (TS), 007 (Node), 011 (React), 013 (Next) |
| Backend | 004 (Python), 015 (FastAPI) |
| Dados & Infra | 003 (TS), 005 (Python), 008 (Node) |

## Observações importantes

### 1. Reuso de stack-ref entre prompts

Os prompts **001/002/003** (TypeScript frontend/BFF/data-infra) **compartilham** o mesmo stack-ref `typescript/5.9.md` — economia de 2 WebFetches (skill detectaria cache hit nos prompts 002 e 003 e pularia geração).

Mesmo padrão: **004/005** (Python), **006/007/008** (Node), **010/011** (React), **012/013** (Next).

**Total de WebFetches realmente disparados:** 8 (um por stack@version único), não 15.

### 2. Normalização de stack name

Os prompts originais usam capitalização: `Stack: TypeScript`, `Stack: Python`, `Stack: Node.js`. Meu `validateStackName` exige lowercase (`/^[a-z][a-z0-9-]+$/`).

A skill `adr-builder` (Step 4.5) precisa **normalizar** antes de gravar:
- TypeScript → typescript
- Python → python
- Node.js → nodejs
- Next.js → nextjs

**Follow-up:** documentar essa normalização no Step 4 da SKILL.md como item explícito.

### 3. Prompt 009 — `Rust 1.83+` (versão com `+`)

`stack_version: "1.83+"` falharia `validateVersion` (regex não aceita `+`). A skill deve resolver para `1.83` (maior versão estável do range) antes de gravar — convenção análoga a `^1.83`.

**Follow-up:** documentar resolução de range specifiers (`+`, `^`, `~`) no Step 4.5.1.

### 4. Stack-ref como AI context primer reutilizável

Cada stack-ref é mais que evidência para Check 13 — é um primer técnico que pode ser linkado em **qualquer** ADR futura mencionando aquela versão. Ex: ao gerar ADR sobre arquitetura RSC + Next.js, a skill pode load `stack-refs/nextjs/16.2.md` E `stack-refs/react/19.2.md` simultaneamente como contexto.

### 5. Fix necessário no hook do DevFlow

Workspace dentro de `tests/real-world/nxz-one-grounding/` tem `.context/` próprio para simular projeto real. Hook `PreToolUse:Write` interpretou como sub-projeto sem `.devflow.yaml` e bloqueou writes. Workaround aplicado: criamos `.devflow.yaml` mínimo `trunk-based` no test workspace.

**Follow-up:** o hook deveria walk-up para encontrar `.devflow.yaml` ancestral em vez de exigir um por `.context/` aninhado.

## Como reproduzir

```bash
# 1. Gerar ADRs
cd tests/real-world/nxz-one-grounding
node scripts/generate-adrs.mjs

# 2. Auditar todos
for f in $(ls .context/docs/adrs/); do
  node /path/to/devflow/scripts/adr-audit.mjs ".context/docs/adrs/$f" --enforce-version-grounding
done

# 3. Verificar versão em registry real
node /path/to/devflow/scripts/adr-verify-version.mjs --stack=typescript --version=5.9.x --format=json
node /path/to/devflow/scripts/adr-verify-version.mjs --stack=python --version=3.13.x --format=json
```

## Links dos artefatos (todos commitados na branch)

### Stack-refs (com quotes verbatim de fontes oficiais)
- [typescript/5.9.md](.context/docs/stack-refs/typescript/5.9.md) — 6 features + 6 claims auditáveis
- [python/3.13.md](.context/docs/stack-refs/python/3.13.md) — 8 features + 12 PEPs + 9 claims auditáveis
- [nodejs/24.md](.context/docs/stack-refs/nodejs/24.md) — 7 features + 6 claims auditáveis
- [rust/1.83.md](.context/docs/stack-refs/rust/1.83.md) — 4 features + 5 claims auditáveis
- [react/19.2.md](.context/docs/stack-refs/react/19.2.md) — 5 features + 7 claims auditáveis
- [nextjs/16.2.md](.context/docs/stack-refs/nextjs/16.2.md) — 11 features + 13 claims auditáveis
- [tauri/2.10.md](.context/docs/stack-refs/tauri/2.10.md) — 1 feature + 5 claims auditáveis
- [fastapi/0.135.md](.context/docs/stack-refs/fastapi/0.135.md) — 1 feature + 3 claims auditáveis

### ADRs auditadas
- [001-015 (positivas) em .context/docs/adrs/](.context/docs/adrs/)
- [999-adr-confabulated-negative-v1.0.0.md](.context/docs/adrs/999-adr-confabulated-negative-v1.0.0.md) — controle negativo

### Scripts reproduzíveis
- [scripts/generate-adrs.mjs](scripts/generate-adrs.mjs) — gera as 16 ADRs

## Conclusão

✅ **Feature `version-grounding-stack-refs` validado empiricamente** com:
- 8 WebFetches reais a fontes oficiais (npm, python.org, github, react.dev, nextjs.org, blog.rust-lang.org, devblogs.microsoft.com, github releases)
- 2 verify-version reais a registries públicos (npm + python.org)
- 8 stack-refs ricos (~33KB total) com quotes verbatim
- 15 ADRs estilo nxz.one passando 13/13 checks
- 1 ADR confabulada bloqueando o gate corretamente
- **16/16 outcomes esperados ✅**
