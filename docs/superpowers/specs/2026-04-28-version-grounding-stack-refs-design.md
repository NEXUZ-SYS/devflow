---
title: Version Grounding e Stack-Refs para ADRs
date: 2026-04-28
status: Proposto
authors: [walterfrey, claude-opus-4-7]
relates_to:
  - docs/adr-version-grounding-problem.md
  - docs/superpowers/specs/2026-04-24-adr-system-v2-design.md
scale: MEDIUM
phase_target: P→R
---

# Version Grounding e Stack-Refs para ADRs

> **Problema diagnosticado em** `docs/adr-version-grounding-problem.md`. Esta spec implementa a recomendação consolidada (Opção A + B + C) com a evolução proposta pelo usuário: stack-refs como documentação de primeira classe em vez de cache.

---

## 1. Contexto

A skill `devflow:adr-builder` valida ADRs com 12 checks deterministicos via `scripts/adr-audit.mjs`. Os checks cobrem **estrutura do documento** (frontmatter, ordem de seções, presença de Guardrails/Enforcement, alternativas mínimas, fontes oficiais por allowlist) — não cobrem **veracidade técnica** das afirmações sobre stack/versão.

Quando uma ADR fixa versão específica (`TypeScript 5.9.x`, `React 19.2.x`, `Next.js 16.2.x`, `Tauri 2.10.x`, `FastAPI 0.135.x`), a IA tende a:

- Confabular features atribuídas à versão fixada
- Inventar números de versão de alternativas (`Litestar 2.13`, `Vue 3.5`)
- Afirmar suporte oficial de plataformas a versões que podem não existir

O resultado **passa o gate de 12 checks** mas o conteúdo arquitetural pode estar parcialmente fabricado.

A diferença entre o `cutoff` declarado pelo runtime (jan/2026) e o `cutoff` confiável real (~Q3 2024 para detalhes feature-versão) é onde mora o problema.

---

## 2. Decisão

Adicionar um subsistema de **version grounding** ao adr-builder, composto por seis peças:

| # | Componente | Camada | Responsabilidade |
|---|---|---|---|
| 1 | **Calibração de confiança** | Skill (Claude) | Auto-avaliação anti-confabulação na escala de 7 níveis |
| 2 | **Verificação de existência** | Lib Node (stdlib) | `fetch()` em registries públicos (npm, PyPI, crates.io, GitHub releases) |
| 3 | **Stack-refs versionadas** | Skill + Lib | Documento por stack@versão em `.context/docs/stack-refs/<stack>/<version>.md` |
| 4 | **Hard Rule de grounding** | Skill (prompt) | Proíbe atribuir feature específica à versão sem evidência citada |
| 5 | **Check 13 (opt-in)** | Lib Node | Valida deterministicamente: stack-ref existe, fresh, claims marcados, registry confirma versão |
| 6 | **Importer manual** | Tool (script) | Popula stack-refs a partir de coleção externa (preparado, sem auto-execução) |

A combinação garante que **toda ADR com versão específica de stack** seja:

- Calibrada (skill declara confiança)
- Substanciada (stack-ref com quotes verbatim de fontes oficiais quando confiança é média-alta ou pior)
- Auditável (Check 13 valida sem precisar de rede em CI, pois stack-refs são commitadas no git)

---

## 3. Arquitetura

### 3.1 Boundary lib/skill (não-negociável)

A lib Node não consegue introspectar o conhecimento do modelo. Toda ação que **depende do modelo** (auto-avaliar confiança, decidir o que extrair, sumarizar release note) é da skill. Toda ação **determinística** (fetchar JSON de registry, parsear frontmatter, verificar presença de arquivo, validar TTL) é da lib.

| Operação | Lib (Node, stdlib, CI-runnable) | Skill (Claude, sessão interativa) |
|---|---|---|
| Calibração de confiança | — | ✓ |
| Verificar versão no registry público | ✓ | — |
| WebFetch de release notes | — | ✓ |
| Extrair claims do corpo do ADR | — | ✓ |
| Match claim × source | — | ✓ |
| Escrever stack-ref `.md` | ✓ helper | ✓ orchestra |
| Validar stack-ref (Check 13) | ✓ | — |
| Validar `version_verified` fresh | ✓ | — |
| Interview de unverified | — | ✓ |
| Importar coleção externa | ✓ tool | — (manual) |

### 3.2 Por que `docs/stack-refs/` em vez de `cache/`

Decisão do usuário: stack-refs são **documentação de primeira classe**, comitadas no git. Implicações:

- Stack-refs têm README index gerado automaticamente (mirrors o padrão das ADRs)
- CI valida presença determinística — sem WebFetch necessário em pipeline
- Stack-refs acumulam valor: cada ADR nova de `typescript@5.9.x` reusa o stack-ref existente
- TTL ainda existe (90 dias), mas regeneração é **manual** (via skill em sessão), não automática
- Stack-refs viram artefato auditável humanamente — revisão de PR pode questionar quote

### 3.2.1 Compatibilidade com modos DevFlow

Toda funcionalidade roda em **Full, Lite e Minimal**:

| Capacidade | Full | Lite | Minimal |
|---|---|---|---|
| Lib `adr-audit.mjs` Check 13 | ✓ | ✓ | ✓ (Node, sem deps) |
| Skill `adr-builder` Step 4.5/A1.5 | ✓ | ✓ | ✓ |
| Skill `stack-refs-builder` (NEW/IMPORT/REFRESH/AUDIT) | ✓ | ✓ | ✓ |
| WebFetch (geração de stack-ref) | ✓ | ✓ | ✓ (tool nativo Claude) |
| Index `stack-refs/README.md` gerado | ✓ | ✓ | ✓ (script Node) |
| Sem dependência do MCP dotcontext | — | — | — |

Nenhum componente novo exige Full mode. dotcontext MCP fica opcional (apenas para semantic context durante geração — não muda outputs).

### 3.3 Novos artefatos

```
devflow/
├── scripts/
│   ├── adr-verify-version.mjs              [NOVO] Registry verification (lib utility)
│   ├── stack-refs-update-index.mjs         [NOVO] Gera .context/docs/stack-refs/README.md
│   ├── stack-refs-import.mjs               [NOVO] Importer manual (preparado, não executado)
│   └── lib/
│       ├── stack-refs.mjs                  [NOVO] I/O, schema validation, freshness check
│       └── source-map.mjs                  [NOVO] Lookup table: stack → registry + release-note URL pattern
│
├── skills/
│   ├── adr-builder/
│   │   ├── SKILL.md                        [MOD] +Step 4.5 (CREATE), +Step A1.5 (AUDIT), +Hard Rule 13
│   │   ├── assets/TEMPLATE-ADR.md          [MOD] +stack_version, +version_verified, +version_grounding, +stack_ref
│   │   └── references/
│   │       └── version-grounding.md        [NOVO] Procedimento de calibração + interview
│   │
│   └── stack-refs-builder/                 [NOVO SKILL]
│       ├── SKILL.md                        Modos: NEW / IMPORT / REFRESH / AUDIT
│       ├── assets/
│       │   └── TEMPLATE-STACK-REF.md       Template canônico
│       └── references/
│           ├── source-resolution.md        Como resolver URL oficial por stack
│           └── extraction-rules.md         Como extrair quotes verbatim sem editorialização
│
├── tests/validation/
│   ├── test-adr-audit-check13.mjs          [NOVO] Check 13 unit tests
│   ├── test-adr-verify-version.mjs         [NOVO] Registry fetch tests (com mock fetch)
│   ├── test-stack-refs-lib.mjs             [NOVO] I/O + freshness
│   └── test-stack-refs-import.mjs          [NOVO] Importer determinístico
│
└── commands/
    └── (atualizar /devflow help para incluir /devflow stack-ref:*)
```

### 3.4 Mudanças em artefatos existentes

| Arquivo | Mudança |
|---|---|
| `scripts/adr-audit.mjs` | +Check 13 (opt-in via `--enforce-version-grounding`); imports `stack-refs.mjs` e `adr-verify-version.mjs` |
| `skills/adr-builder/SKILL.md` | +Step 4.5 (CREATE), +Step A1.5 (AUDIT), +Hard Rule 13, referencias a `references/version-grounding.md` |
| `skills/adr-builder/assets/TEMPLATE-ADR.md` | +4 campos no frontmatter |
| `skills/adr-builder/references/auditoria.md` | +descrição da Check 13 |
| `commands/devflow.md` (ou novo) | Comandos `/devflow stack-ref:new`, `/devflow stack-ref:import`, `/devflow stack-ref:refresh`, `/devflow stack-ref:audit` |

---

## 4. Modelo de Dados

### 4.1 Frontmatter ADR (4 campos novos)

```yaml
---
type: adr
name: typescript-strict
description: ...
scope: project
stack: typescript                          # mantido — token único
stack_version: "5.9.x"                     # NOVO — opcional, trigger para Check 13
category: arquitetura
status: Aprovado
version: 1.0.0                             # mantido — versão SEMVER do documento
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: 2026-04-28               # NOVO — data da última calibração (null = nunca)
version_grounding: cached                  # NOVO — verified | cached | unverified | n/a
stack_ref: docs/stack-refs/typescript/5.9.md   # NOVO — path relativo a .context/, null se n/a
---
```

**Regras de validação:**

| Campo | Tipo | Default | Quando obrigatório |
|---|---|---|---|
| `stack_version` | string \| null | null | Não obrigatório. Trigger para Check 13 quando presente. |
| `version_verified` | YYYY-MM-DD \| null | null | Obrigatório se `stack_version != null` (escrito pela skill após calibração) |
| `version_grounding` | enum | `n/a` | Sempre presente. Valores: `verified`, `cached`, `unverified`, `n/a` |
| `stack_ref` | path \| null | null | Obrigatório se `version_grounding == cached` |

**Interpretação de `version_grounding`:**

- `verified` — calibração retornou confiança `alta` em **todos** os claims do corpo. Stack-ref não foi gerado (não foi necessário). Registry verificou existência da versão. Auditoria passa em CI sem ler stack-ref.
- `cached` — calibração retornou < `alta` em pelo menos um claim. Stack-ref foi gerado e cobre todos os claims (cada um marcado ✓ verified ou ✗ unverified-aceito-pelo-usuário). Auditoria lê o stack-ref.
- `unverified` — calibração disse "não sei" mas stack-ref não pôde ser gerado: falha de rede, stack sem source mapeado, ou usuário aceitou aceitar pendente. Check 13 emite INFO, não bloqueia.
- `n/a` — `stack: universal` ou `stack_version: null`. Versão não se aplica.

### 4.2 Frontmatter Stack-ref

```yaml
---
type: stack-ref
name: typescript-5.9
description: Referência técnica TypeScript 5.9 — features, notas, claims auditáveis
scaffoldVersion: "2.0.0"                   # dotcontext v2 compliance
stack: typescript
version: "5.9"                             # versão major.minor (não patch)
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28                      # +90 dias
sources:
  - url: https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/
    title: Announcing TypeScript 5.9
    fetched_status: 200
  - url: https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html
    title: TypeScript 5.9 Release Notes
    fetched_status: 200
adr_refs:                                  # lista de ADRs que referenciam este stack-ref
  - 001-typescript-strict-v1.0.0.md
status: complete                           # complete | partial (algumas URLs falharam) | stale (TTL expirado)
---
```

### 4.3 Estrutura do corpo do Stack-ref

Mirrors o padrão das referências existentes do usuário em `~/Documentos/code/references/references/`. Tamanho-alvo: 40-200 linhas para infra/config; 200-3000 linhas para SDKs grandes.

```markdown
# TypeScript 5.9 — Referência Técnica

## Versões exatas
- TypeScript: 5.9.x (última patch: 5.9.2, lançada 2025-MM-DD)
- Node mínimo recomendado: 20+
- Lib mínima: es2022

## Features exclusivas v5.9
### `--erasableSyntaxOnly` (estabilizada)
> "TypeScript 5.9 stabilizes the `--erasableSyntaxOnly` flag, which restricts code to syntax that can be erased without runtime emit changes."

Fonte: <https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/#erasable-syntax-only>

```typescript
// exemplo concreto da feature
```

### <outras features...>

## Notas de implementação
- SEMPRE <regra acionável>
- NUNCA <padrão proibido>
- QUANDO <gatilho>, ENTÃO <ação>

## Mudanças vs versão anterior (5.8 → 5.9)
- <breaking change ou deprecation>

## Alternativas consideradas (no momento da geração)
- <alternativa> — <tradeoff curto>

## Claims auditáveis
> Tabela gerada pela skill — usada pela Check 13 para verificação determinística.

| Claim citado em ADR | Fonte | Status |
|---|---|---|
| `--erasableSyntaxOnly estável em 5.9` | <link com âncora> | ✓ verified |
| `verbatimModuleSyntax estável em 5.9` | — | ✗ unverified |
```

A última seção (**Claims auditáveis**) é o que a Check 13 da lib parseia. As demais são contexto humano/IA.

---

## 5. Fluxos

### 5.1 CREATE — Step 4.5 (novo)

Inserido entre Step 4 (gerar draft) e Step 5b (gravar arquivo + index).

```
┌────────────────────────────────────────────────────────────────┐
│ 4.5.1 CALIBRAÇÃO (skill, anti-confabulação)                    │
│                                                                 │
│  Skill auto-prompta com framing rígido:                         │
│  "Sem busca externa. Sem inventar. Para <stack> <version>:      │
│   - Confiança na existência da versão (escala 7 níveis)         │
│   - Para cada claim do corpo, confiança individual              │
│   - Se não souber, declare 'nenhuma' — NUNCA inventar."         │
│                                                                 │
│  Output (JSON estrito):                                         │
│  {                                                              │
│    "version_confidence": "nenhuma",                             │
│    "claims": {                                                  │
│      "erasableSyntaxOnly": "muito baixa",                       │
│      "verbatimModuleSyntax_estavel": "nenhuma"                  │
│    }                                                            │
│  }                                                              │
│                                                                 │
│  Decisão:                                                       │
│   - Se min(confidence) == "alta" → grounding=verified, pula     │
│   - Senão → segue para 4.5.2                                    │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.2 VERIFICAÇÃO DE EXISTÊNCIA                                 │
│                                                                 │
│  node adr-verify-version.mjs --stack=typescript --version=5.9.x │
│  → fetch('https://registry.npmjs.org/typescript')               │
│  → matchSemver('5.9.x', versions) → '5.9.2' (existe ✓)          │
│                                                                 │
│  Hard fail se versão não existe (provável confabulação)         │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.3 CHECK STACK-REF EXISTENTE                                 │
│                                                                 │
│  Path = .context/docs/stack-refs/typescript/5.9.md              │
│  - Existe + fresh (TTL ok) → cache hit, segue para 4.5.6        │
│  - Existe + stale → re-fetch URLs com TTL vencido               │
│  - Não existe → fluxo completo de geração                       │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.4 RESOLVE SOURCE URLs                                       │
│                                                                 │
│  Lookup em scripts/lib/source-map.mjs:                          │
│   typescript → devblogs.microsoft.com/typescript/...            │
│   react → react.dev/blog/{date}-react-{v}                       │
│   ...                                                           │
│                                                                 │
│  Stacks sem mapeamento → version_grounding=unverified, INFO     │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.5 FETCH OFICIAL (skill via WebFetch — 1-2 chamadas)         │
│                                                                 │
│  WebFetch(url, prompt="Extract structured: versão exata, lista  │
│    de features novas com quote literal e link âncora, notas de  │
│    implementação, breaking changes vs versão anterior. pt-BR.") │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.6 EXTRAI E MATCHA CLAIMS                                    │
│                                                                 │
│  - Parse do corpo do ADR → lista de claims feature-versão       │
│  - Para cada claim: busca match literal/semântico no fetched    │
│  - Marca ✓ verified (com quote+URL) ou ✗ unverified             │
│  - Constrói tabela "Claims auditáveis"                          │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.7 GRAVA STACK-REF                                           │
│                                                                 │
│  Path: .context/docs/stack-refs/<stack>/<version>.md            │
│  Conteúdo: primer estruturado (versões + features + claims)     │
│  Frontmatter completo (sources, ttl_until, adr_refs)            │
│                                                                 │
│  Atualiza adr_refs no stack-ref se já existia                   │
│  Regenera .context/docs/stack-refs/README.md                    │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.8 ATUALIZA FRONTMATTER DO ADR                               │
│                                                                 │
│   stack_version: "5.9.x"                                        │
│   version_verified: 2026-04-28                                  │
│   version_grounding: cached                                     │
│   stack_ref: docs/stack-refs/typescript/5.9.md                  │
└────────────────────────────────────────────────────────────────┘
                            ↓
┌────────────────────────────────────────────────────────────────┐
│ 4.5.9 INTERVIEW SE ALGUM CLAIM UNVERIFIED                       │
│                                                                 │
│  Skill apresenta:                                               │
│  "ADR cita 'verbatimModuleSyntax estável em 5.9' mas a release  │
│   note não confirma. Como seguir?                               │
│   1. Remover o claim                                            │
│   2. Reformular para fato verificável                           │
│   3. Citar fonte direta substancialmente diferente              │
│   4. Aceitar como <a definir> e flagar"                         │
│                                                                 │
│  Aplica escolha → regrava draft + atualiza claim no stack-ref   │
└────────────────────────────────────────────────────────────────┘
                            ↓
              [Step 5 — audit gate normal, agora 13 checks]
```

### 5.2 AUDIT — Step A1.5 (novo)

Inserido entre Step A1 (resolve target) e Step A2 (run audit lib).

```
A1.5.1 — Parsear stack/stack_version do frontmatter
A1.5.2 — Se stack_version null OR stack=universal → grounding=n/a, segue para A2
A1.5.3 — Se version_verified existe e fresh (TTL 90d, mesmo do stack-ref) → segue para A2
A1.5.4 — Senão: rodar fluxo equivalente a CREATE Step 4.5.1-4.5.9 sobre o ADR existente
A1.5.5 — Quando concluir, segue para A2 (audit lib agora roda Check 13 com dados frescos)
```

### 5.3 Importer (preparado, execução manual)

Comando: `/devflow stack-ref:import <path-to-collection>`

Skill `devflow:stack-refs-builder` em modo IMPORT.

```
1. Skill lê diretório alvo (ex: ~/Documentos/code/references/references/)
2. Para cada arquivo .md:
   a. Tenta inferir <stack> e <version> do nome do arquivo e/ou do conteúdo
      - "vercel-ai-sdk-v6.md" → stack=vercel-ai-sdk, version=6
      - "nextjs.md" sem versão no nome → lê primeira linha do corpo
      - Heurística: regex de "Next.js: 16.x", "v3.13", etc.
   b. Apresenta proposta ao usuário: "Importar 'vercel-ai-sdk-v6.md' como stack-refs/vercel-ai-sdk/6.md? [s/n/editar]"
3. Para cada confirmado:
   a. Reformata frontmatter para schema stack-ref v1.0
   b. Tenta enriquecer com fetched URLs se sources mencionadas no corpo
   c. Mantém conteúdo original — apenas ajusta frontmatter e adiciona seção "Claims auditáveis" vazia
   d. Grava em .context/docs/stack-refs/<stack>/<version>.md
4. Regenera README index
5. Reporta sumário: importados / pulados / com avisos
```

**Idempotência:** se stack-ref já existe, importer apresenta diff e oferece merge/replace/skip.

**Importante:** o importer **não roda** automaticamente como parte deste plano. Apenas é construído e disponibilizado. Usuário roda manualmente quando quiser semear o cache.

---

## 6. Source Mapping (registries + release notes)

### 6.1 Registries (Lib `adr-verify-version.mjs`)

Stacks para os quais a lib consegue verificar **existência da versão**:

| Stack | Registry | Endpoint |
|---|---|---|
| typescript, react, nextjs, tauri (JS), vercel-ai-sdk, zod, vitest, storybook, msw, tailwindcss, biome, pnpm, changesets | npm | `https://registry.npmjs.org/<package>` |
| python (interpreter) | python.org | `https://www.python.org/api/v2/downloads/release/?is_published=true` |
| fastapi, pydantic, dbt-core, ruff, pytest, factory-boy, testcontainers, uv | PyPI | `https://pypi.org/pypi/<package>/json` |
| rust (toolchain) | rust-lang | `https://forge.rust-lang.org/infra/channel-layout.html` (HTML — fallback para `https://api.github.com/repos/rust-lang/rust/tags`) |
| tauri (Rust crate) | crates.io | `https://crates.io/api/v1/crates/tauri` |
| node | nodejs.org | `https://nodejs.org/dist/index.json` |

Stacks sem mapeamento → `adr-verify-version.mjs` retorna `{status: 'unknown', reason: 'no registry mapped'}`. Check 13 emite INFO, não bloqueia.

### 6.2 Release notes (Skill via WebFetch)

URLs por stack para fetch oficial:

| Stack | URL pattern |
|---|---|
| typescript | `https://devblogs.microsoft.com/typescript/announcing-typescript-{maj-min-dash}/` |
| react | `https://react.dev/blog` (filter por versão; fallback `https://github.com/facebook/react/releases/tag/v{v}`) |
| nextjs | `https://nextjs.org/blog/next-{maj-min}` |
| python | `https://docs.python.org/3/whatsnew/{maj.min}.html` |
| fastapi | `https://github.com/tiangolo/fastapi/releases/tag/{v}` |
| tauri | `https://github.com/tauri-apps/tauri/releases/tag/v{v}` |
| rust | `https://blog.rust-lang.org/{YYYY}/{MM}/{DD}/Rust-{v}.html` |
| node | `https://nodejs.org/en/blog/release/v{v}` |
| crates genéricos | `https://docs.rs/{crate}/{version}/` + `https://crates.io/crates/{crate}/{version}` |
| pypi genéricos | `https://pypi.org/project/<package>/<version>/` |

Padrões adicionais ficam em `scripts/lib/source-map.mjs` como dado, não código — fácil estender.

---

## 7. Falhas e Degradação

| Cenário | Comportamento da Skill | Comportamento da Lib (Check 13) |
|---|---|---|
| WebFetch retorna 404 | marca claim `unverified`; pergunta ao usuário (Step 4.5.9) | — |
| WebFetch timeout | mesmo do 404; cache gravado com `status: partial` | — |
| Versão não existe no registry | hard fail antes de fetchar; alerta usuário ("provável confabulação") | FAIL imediato |
| Stack sem source mapeado | cache não gerado; ADR fica `version_grounding: unverified` | INFO (não bloqueia) |
| Sem rede em sessão | informa e oferece: aceitar `unverified` ou abortar | — |
| Sem rede em CI | — | `SKIP-OFFLINE` (não bloqueia, a menos que `--require-network`) |
| Stack-ref TTL expirado | oferece refresh ao usuário | INFO, sugere `/devflow stack-ref:refresh <stack> <version>` |
| Stack-ref existe mas claim do ADR não está mapeado nele | marca claim `unverified`; pergunta usuário | FAIL no Check 13 |

---

## 8. Hard Rule 13 — Grounding (novo no SKILL.md)

Adicionada à lista de Hard Rules da skill `devflow:adr-builder`:

> **Hard Rule 13 — Grounding obrigatório de versão.**
> 
> NUNCA atribuir feature específica à versão sem evidência citada na seção Evidências OU presença correspondente no stack-ref linkado por `stack_ref`. NUNCA comparar com versões hiper-específicas de alternativas (ex: "Litestar 2.13"); use range ("Litestar 2.x"). SEMPRE justificar a escolha da versão por **propriedades arquiteturais estáveis** (não features de release recente). QUANDO citar feature específica da versão, ENTÃO `stack_ref` deve apontar para stack-ref que contenha quote-âncora dessa feature.

---

## 9. Migração de ADRs Existentes

ADRs ativas hoje:

| # | Stack | Status atual | Comportamento sob Check 13 |
|---|---|---|---|
| 001 | python | Aprovado | `stack_version` ausente → `version_grounding: n/a` → PASS |
| 002 | universal | Aprovado | `stack: universal` → `version_grounding: n/a` → PASS |

Ambas passam sem modificação.

**Estratégia adotada:** opção (c) do diagnóstico — ADRs sem `stack_version` ficam `n/a` por design. ADRs antigas que **deveriam** ter version grounding podem ser atualizadas via fluxo EVOLVE patch quando relevante; não há backfill obrigatório.

**Efeito colateral positivo:** stack-refs viram artefato pull-based — só são geradas quando alguma ADR realmente referencia uma versão específica.

---

## 10. Comandos novos no `/devflow`

```
/devflow stack-ref:new <stack> <version>      Cria stack-ref novo (skill devflow:stack-refs-builder)
/devflow stack-ref:import <path>              Importa coleção externa (preparado, manual)
/devflow stack-ref:refresh <stack> <version>  Re-fetcha URLs e atualiza
/devflow stack-ref:audit [stack]              Audita stack-refs (TTL, sources status, links vivos)
```

Mais comando opcional:

```
/devflow adr:audit <adr> --enforce-grounding  Roda audit incluindo Check 13
```

(`--enforce-grounding` é alias mais ergonômico para `--enforce-version-grounding`.)

---

## 11. Out of Scope (v1)

Itens explicitamente fora deste plano. Ficam para iterações futuras:

- **Multi-stack ADRs.** ADRs com múltiplas stacks (ex: Tauri + Rust + JS) usam apenas o `stack` principal do frontmatter. Outras stacks no corpo não são auditadas.
- **Versionamento patch-level granular.** Stack-refs são por `major.minor` (ex: `5.9.md`), não por patch (`5.9.2.md`). Mudanças em patch não invalidam stack-ref.
- **Two-pass com sub-agente verificador (Opção D do diagnóstico).** O design atual usa a própria skill em sessão; não dispatcha sub-agente separado.
- **Auto-execução do importer.** Importer é tool manual; não roda em hooks ou em CI.
- **Diff visual de stack-refs.** Comparação entre versões (5.8 vs 5.9) fica como sugestão para `stack-ref:diff` futuro.
- **Suporte a stacks sem registry público.** Cloud Run, Firebase, BigQuery — sem registry estável, ficam `unverified` (INFO no Check 13). Workaround: stack-refs podem ser criados via `stack-ref:new` mesmo assim, populados por importer.
- **Auto-refresh de stack-refs em batch.** Refresh é manual por stack/versão; não há job que varra todos os TTLs vencidos automaticamente.

---

## 12. Open Questions / Future Work

- **Trigger de refresh em batch.** Adicionar `/devflow stack-ref:refresh --all-stale` para varrer e atualizar todos com TTL vencido. Útil em maintenance windows.
- **Stack-ref sharing entre projetos.** Stack-refs como `~/.claude/data/devflow/stack-refs/typescript/5.9.md` (cross-project) em vez de `.context/docs/stack-refs/`. Requer dedup e mecanismo de override.
- **Integração com PRD.** PRD em fase de planejamento poderia listar stacks/versões alvo, gerando stack-refs proativamente antes da primeira ADR.
- **Validação de URLs em Check 13.** Adicionar HEAD request opcional para confirmar que sources continuam respondendo 200 (custo: latência em CI).
- **Auto-detecção de versão atual via package.json/pyproject.toml.** Quando ADR é criado num projeto que já usa a stack, pré-popular `stack_version` lendo o lockfile.

---

## 13. Critérios de Sucesso

A implementação está completa quando:

1. ✅ ADR fictícia com claim confabulado (`verbatimModuleSyntax estável em 5.9`) **falha** o gate em CREATE Step 4.5
2. ✅ ADR com claim válido (`--erasableSyntaxOnly em 5.9`) **passa** o gate, com stack-ref gerado
3. ✅ ADRs 001 e 002 continuam passando o gate sem modificação
4. ✅ `node scripts/adr-audit.mjs <adr> --enforce-version-grounding` roda em CI sem rede e produz exit code estável
5. ✅ `/devflow stack-ref:import ~/Documentos/code/references/references/` mostra preview de migration sem aplicar (dry-run por padrão)
6. ✅ Stack-ref regenerado por refresh atualiza `fetched`, `ttl_until` e `adr_refs` corretamente
7. ✅ `.context/docs/stack-refs/README.md` reflete os stack-refs ativos com colunas: stack, versão, ADRs referentes, status, last fetched

---

## 14. Riscos

| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| WebFetch falha em sites com JS-heavy rendering | Média | Médio | Fallback para fetch direto via stdlib + parsing de markdown/text quando possível; release notes oficiais quase sempre são HTML estático |
| Anti-confabulação do prompt de calibração ainda confabula | Média | Alto | Framing explícito + cross-check via registry (existência da versão); claim quote-anchor torna confabulação detectável humanamente |
| Source map fica desatualizado (URLs mudam) | Alta | Baixo | URL pattern é dado externo (`source-map.mjs`); user pode editar sem rebuild |
| Importer encontra arquivos com formato inconsistente | Alta | Baixo | Dry-run por padrão; preview interativo; idempotente |
| Stack-refs viram fonte-de-verdade desatualizada | Alta | Médio | TTL 90d + status `stale` no frontmatter + alerta no audit |

---

## 15. Próximos Passos

1. Esta spec → revisar e aprovar
2. Skill `devflow:writing-plans` gera plano de implementação detalhado em `.context/plans/version-grounding-stack-refs.md`
3. Plano roda como PREVC MEDIUM (P → R → E → V → C)
4. Tests primeiro (TDD): Check 13 unit, source-map, registry verifier, stack-refs lib
5. Skill `devflow:stack-refs-builder` é nova — escrita como skill independente seguindo `devflow:skill-creation`
6. Importer é build-and-document, **execução manual** após merge
