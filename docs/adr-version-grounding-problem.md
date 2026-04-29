# ADR Version Grounding — problema e direções para automação

> Contexto de origem: sessão de geração em batch de 120 ADRs para o monorepo `nxz.one`, em modo `prefilled` da skill `devflow:adr-builder`. Problema descoberto via pergunta de calibração feita pelo usuário ("Qual a versão do TypeScript você tem como conhecimento?").

## TL;DR

A skill `devflow:adr-builder` aplica **TEMPLATE-ADR v2.1.0** com gate de auditoria de 12 checks. O gate valida **estrutura** (frontmatter, ordem de seções, presença de Guardrails/Enforcement, alternativas mínimas, fontes oficiais por allowlist). Não valida **veracidade técnica das afirmações**.

Quando um briefing prefilled fixa versões específicas (`TypeScript 5.9.x`, `React 19.2.x`, `Next.js 16.2.x`, `Tauri 2.10.x`, `FastAPI 0.135.x`...), a IA tende a:

1. **Confabular features** atribuídas à versão fixada que não existem ou pertencem a outra versão.
2. **Inventar alternativas** com números de versão plausíveis mas não verificáveis (ex: "Litestar 2.13", "Remix 3", "Vue 3.5").
3. **Afirmar suporte oficial** de plataformas a versões que podem não existir (ex: "Firebase App Hosting suporta Node 24").

O resultado **passa o gate** (12/12 PASS), mas o conteúdo arquitetural pode estar parcialmente fabricado.

---

## Calibração observada (TypeScript como caso-teste)

Quando perguntada diretamente sobre conhecimento de versões TypeScript, sem busca externa, a IA respondeu:

| Versão | Lançamento | Confiança | Lembrança concreta |
|---|---|---|---|
| 5.0 | 2023-03 | alta | decorators, const type params, `moduleResolution: bundler` |
| 5.1 | 2023-06 | alta | implicit returns relaxados |
| 5.2 | 2023-08 | alta | `using` declarations |
| 5.3 | 2023-11 | alta | import attributes |
| 5.4 | 2024-03 | alta | `NoInfer`, `Object.groupBy` |
| 5.5 | 2024-06 | média-alta | inferred type predicates, `isolatedDeclarations` |
| 5.6 | 2024-09 | média | iterator helpers (memória vaga) |
| 5.7 | 2024-11 | baixa | path rewrites (lembrança vaga) |
| 5.8 | 2025 | muito baixa | suspeita de `--erasableSyntaxOnly` |
| **5.9** | **suposta** | **nenhuma** | **provavelmente confabulado** |

**Cutoff de sistema:** `January 2026` (declarado pelo runtime).
**Cutoff confiável real:** ~2024-Q3 para detalhes feature-versão.

A diferença entre "cutoff declarado" e "cutoff confiável" é onde mora o problema.

---

## Casos concretos no batch atual (ADRs 001-015 já geradas)

| ADR | Versão fixada no briefing | Afirmações que podem ser confabuladas |
|---|---|---|
| 001-003 | TypeScript 5.9.x | `--erasableSyntaxOnly`, `deferred imports`, `verbatimModuleSyntax estável` |
| 004-005 | Python 3.13.x | free-threaded build (✓ verificável: PEP 703 GA em 3.13) |
| 006-008 | Node.js 24 LTS | "Active LTS desde 2025-10" (verificável); "App Hosting suporta nodejs24" (precisa confirmar) |
| 009 | Rust 1.83+ | edition 2024, async fn in trait (verificável até 1.75; 1.83 plausível mas não vouchsafe) |
| 010-011 | React 19.2.x | "use() hook em 19.2", "Server Actions polidas em 19.2" |
| 012-013 | Next.js 16.2.x | "Turbopack stable em build (16.2)", "PPR stable (16.2)" |
| 014 | Tauri 2.10.x | "capabilities granulares (2.10)" — Tauri 2 GA foi 2024-10, 2.10 não verifico |
| 015 | FastAPI 0.135.x | número de versão sequencial mas não confirmo |

**Os 15 passaram audit gate 12/12 mesmo assim.** O gate atual não tem como detectar este tipo de erro.

---

## Por que o gate não detecta

Audit checks atuais (`adr-audit.mjs`):

| # | Check | O que valida |
|---|---|---|
| 1 | Frontmatter estrutural | 14 campos obrigatórios |
| 2 | Título e voz | formato `# ADR — ...` + voz ativa |
| 3 | Foco em stack | sem palavras de domínio (food service, etc) |
| 4 | Alternativas mínimas | ≥ 2 + escolhida |
| 5 | Guardrails acionáveis | regex `\b(SEMPRE\|NUNCA\|QUANDO\s.+ENTÃO)\b` |
| 6 | Enforcement concreto | checkboxes GFM |
| 7 | Sem seção Relacionamentos | proibido `## Relacionamentos` em prosa |
| 8 | Evidências oficiais | allowlist de domínios (npm, github oficiais, etc) |
| 9 | Densidade | 80-120 linhas (180 com tabela) |
| 10 | Código minimal | bloco fenced presente |
| 11 | Padrões catalogados | match contra `patterns-catalog.md` |
| 12 | Grafo | `supersedes` + `refines` válidos |

**Nenhum check confronta `stack: <X>` + `version: <Y>` + claims do corpo contra fonte autoritativa.**

---

## Solução automatizada — direções de design

### Opção A — Verificação de existência da versão (mínima)

**Mecanismo:** ao auditar, parsear `stack` e número de versão do frontmatter; consultar registry público correspondente; falhar se versão não existe.

**Registries por stack:**

| Stack | Registry | Endpoint |
|---|---|---|
| TypeScript, React, Next.js, Tauri (JS), Vercel AI SDK, Zod, Vitest, Storybook, MSW, Tailwind, Biome, pnpm, Changesets, etc. | npm | `https://registry.npmjs.org/<package>` |
| Python | PyPI | `https://pypi.org/pypi/<package>/json` |
| FastAPI, Pydantic, dbt-core, ruff, pytest, factory-boy, testcontainers | PyPI | idem |
| uv | PyPI ou GitHub releases | `https://api.github.com/repos/astral-sh/uv/releases` |
| Rust toolchain | rust-lang releases | `https://forge.rust-lang.org/infra/channel-layout.html` ou GitHub |
| Tauri (Rust crate) | crates.io | `https://crates.io/api/v1/crates/tauri` |
| Node.js | nodejs.org | `https://nodejs.org/dist/index.json` |
| Cloud Run, Cloud Functions, Firestore, BigQuery, Pub/Sub, Firebase, Secret Manager | docs GCP/Firebase (sem API estável) | scraping versionado de release notes |
| GitHub Actions | github | `https://api.github.com/repos/actions/runner/releases` |
| dbt Core | PyPI ou Slack docs | idem PyPI |

**Pseudocódigo:**

```javascript
async function checkVersionExists(adrFrontmatter) {
  const { stack, version } = adrFrontmatter
  const registry = REGISTRY_MAP[normalizeStack(stack)]
  if (!registry) return { status: 'unknown', reason: 'no registry mapped' }

  const versions = await fetchVersions(registry)
  const matched = matchSemver(version, versions) // 5.9.x → match any 5.9.*
  if (!matched) return { status: 'fail', reason: `no published version matches ${version}` }
  return { status: 'pass', resolved: matched.exact }
}
```

**Custo:** baixo (1 fetch por ADR, cacheável por 24h).
**Cobertura:** detecta versões inventadas. NÃO detecta features-versão erradas.

### Opção B — Verificação de claims feature-versão (média)

**Mecanismo:** extrair claims técnicos do corpo (regex ou LLM-assisted) e cruzar com release notes oficiais.

**Fontes:**

- **Release notes estruturadas:** TypeScript devblogs, React blog, Next.js blog, Tauri GitHub releases. Maioria tem RSS/atom.
- **Changelogs em GitHub:** padrão `CHANGELOG.md` no repo canônico.
- **Knowledge base local:** baixar e indexar release notes em `.context/cache/release-notes/<stack>/<version>.md` por stack relevante.

**Pseudocódigo:**

```javascript
async function checkFeatureClaims(adrBody, stack, version) {
  const claims = extractFeatureClaims(adrBody) // ex: ["--erasableSyntaxOnly", "Partial Prerendering stable", "use() hook"]
  const releaseNotes = await loadReleaseNotes(stack, version)
  const unverified = []
  for (const claim of claims) {
    if (!releaseNotes.mentions(claim)) unverified.push(claim)
  }
  if (unverified.length > 0)
    return { status: 'fix-interview', diagnosis: `claims not found in release notes: ${unverified.join(', ')}` }
  return { status: 'pass' }
}
```

**Custo:** alto (extração de claims é fuzzy; manter cache de release notes; LLM-assisted matching).
**Cobertura:** detecta features atribuídas à versão errada.

### Opção C — Grounding obrigatório no briefing (preventiva, sem audit)

**Mecanismo:** alterar `_generator.mjs` (ou skill prefilled flow) para **proibir** o agente de citar features específicas de versão. O ADR menciona apenas:

- O que a versão garante em nível arquitetural (type safety, RSC, async, Pydantic v2 nativo) — coisas estáveis há ≥ 1 ano antes do cutoff.
- Sem lista de features novas ("X agora suporta Y").
- Fontes oficiais nas Evidências, mas o **corpo não cita features-versão**.

**Implementação no prompt:**

```markdown
## Restrições de grounding (NEW Hard Rule)

- NUNCA atribuir feature específica a versão sem evidência citada na seção Evidências.
- NUNCA comparar com versões hipotéticas de alternativas (ex: "Vue 3.5"); use range ("Vue 3.x").
- SEMPRE justificar a escolha da versão por **propriedades arquiteturais estáveis**, não por features de release recente.
- QUANDO citar feature específica da versão, ENTÃO incluir link direto à release note correspondente em Evidências.
```

**Custo:** zero infra; só edição de prompt.
**Cobertura:** previne confabulação ao invés de detectar.

### Opção D — Two-pass com agente verificador (avançada)

**Mecanismo:** após gerar ADR draft, dispatch sub-agente especializado (`devflow:agent-dispatch architect-version-verifier`) que:

1. Extrai assertions de feature-versão.
2. Para cada uma, executa WebFetch da release note oficial.
3. Marca cada assertion com `[VERIFIED]`, `[UNVERIFIED]`, `[FALSE]`.
4. Devolve diff sugerido para reescrever as `[FALSE]` em afirmações grounded.

**Pseudocódigo:**

```javascript
class ADRVersionVerifier {
  async verify(adrPath) {
    const adr = await read(adrPath)
    const { stack, version } = parseFrontmatter(adr)
    const claims = await this.extractClaims(adr.body, stack, version)
    const releaseNote = await this.fetchReleaseNote(stack, version)
    const verdicts = claims.map(c => ({
      claim: c,
      verdict: releaseNote.mentions(c) ? 'verified' : 'unverified',
      evidence: releaseNote.linkFor(c),
    }))
    return { verdicts, suggestedDiff: this.regenerateUnverified(adr, verdicts) }
  }
}
```

**Integração:** rodar como gate adicional `--enforce-version-grounding` em `adr-audit.mjs`, ou como step do PREVC Validation.

**Custo:** alto (web fetch + LLM extraction + LLM rewrite).
**Cobertura:** alta — detecta E corrige.

---

## Recomendação por prazo

| Horizonte | Solução | Esforço |
|---|---|---|
| Imediato (esta semana) | **C** — Hard Rule no prompt + revisar Hard Rule #4 da skill | 1-2h |
| Curto (1-2 semanas) | **A** — script `adr-verify-version.mjs` chamando registries | 4-8h |
| Médio (1-2 meses) | **B** — cache de release notes + extração + match | 2-4 dias |
| Longo | **D** — sub-agente verificador integrado ao PREVC | 1 semana |

Combinação ideal: **C + A** já elimina a maior parte do risco.
**B** é otimização de cobertura.
**D** é o "ouro" mas exige infra de fetch/cache resiliente.

---

## Pontos de integração na skill `devflow:adr-builder`

1. **Common preflight (Step 0.5):** novo check de "knowledge cutoff vs version freshness". Se versão fixada foi lançada após cutoff razoável (~12-18 meses antes do cutoff de sistema), avisar o usuário antes de gerar.

2. **CREATE Step 4.5 (novo):** após gerar draft, antes do audit gate, rodar `adr-verify-version.mjs` se a stack tem registry mapeado.

3. **Audit lib (`adr-audit.mjs`):** adicionar Check 13 — "Version grounding" — opcional via flag `--enforce-version-grounding`.

4. **TEMPLATE-ADR v2.2.0 (proposta):** novo campo de frontmatter `version_verified: <true|false|YYYY-MM-DD>`. Audit grava data da última verificação.

5. **EVOLVE patch flow:** quando upstream lança nova versão, abrir ADR-evolve patch automático para atualizar referências.

---

## Sinais de alerta para humanos revisarem

Mesmo com automação, sinais que merecem revisão manual:

- ADR cita feature com nome muito específico (ex: `--erasableSyntaxOnly`, `streamUI`) → verificar versão exata.
- Comparação com alternativa em versão hiper-específica (ex: "Litestar 2.13") → suspeita de fabricação.
- Afirmação de suporte de plataforma a versão recente ("App Hosting suporta nodejs24") → confirmar em changelog oficial da plataforma.
- Afirmação de comportamento ("p99 reduz 30%", "cold start < 1s") sem fonte → flag manual.

---

## Apêndice — exemplos do batch atual com risco

Trechos extraídos de `.context/docs/adrs/` que precisam validação posterior:

```
001 - "Sintaxe erasable estável (TS 5.9)" — não confirmado
003 - "verbatimModuleSyntax: true" — flag existe, versão de origem é 5.0; "estável em 5.9" é claim sem fonte
006 - "Node 24 e LTS desde 2025-10" — cronograma oficial Node deveria confirmar
007 - "Firebase App Hosting suporta nodejs24" — não verificado contra docs Firebase
012 - "Turbopack stable (16.2)" — Turbopack stabilization timeline não confirmada
015 - "FastAPI 0.135.x integra Pydantic v2 nativamente" — Pydantic v2 GA foi 2023; FastAPI 0.100+ já integra. Versão 0.135 específica não validada
```

Estes não são erros fatais — são **assertions sem prova**. Uma das soluções acima resolve.
