# Apêndice A — Regras do DDC × Standards do DevFlow (comparação 1 a 1)

**Data:** 2026-10-09 · Apêndice de `2026-10-09-context-sources-per-asset-design.md` (§7.5)
**Status (revisão 4 da spec):** o operador decidiu que o DDC é a fonte de verdade e que as regras
DDC viram o default do plugin. A coluna **"Ação proposta" está obsoleta**: em todas as linhas o
texto do DDC vence, os itens "Só DevFlow" sem conflito entram como `### Complemento DevFlow` e os
itens em **Conflito** saem do DevFlow. Este apêndice segue como a lista desses complementos e
conflitos.

## Método

- **Lado DDC:** o digest de cada regra (versão curta usada como regra sempre-ativa ou por glob)
  do repositório de contextos de referência, e o doc completo quando não há digest
  (`code-review`). O repositório de referência é privado: aqui só entram as diferenças de
  doutrina, sem nomes, URLs, versões de baseline nem números de ADR dele.
- **Lado DevFlow:** `assets/standards/std-*.md` (corpo) e `assets/standards/machine/*.js` (o que
  o linter de fato barra).
- **Enforcement:** os linters dos stds em conflito só barram padrões que o DDC também proíbe
  (`TIMESTAMP` sem TZ, `float`/`VARCHAR(n)`, `catch {}`, `enum`, `isNot…`, `z.any()`,
  `.passthrough()`, verbo no path, `console.log`, `process.env.X!`). **Todo conflito abaixo é de
  texto, não de linter**: trocar o corpo do std não enfraquece nem contradiz o linter.
- **Ativação:** no DDC, 13 das 22 regras são sempre-ativas; no DevFlow, só o `std-security` é
  `always` e os demais são `on-demand` por `applyTo`. Seis stds do DevFlow não têm linter
  (`linter: null`): `caching`, `code-review`, `commit-hygiene` (hook de commit), `grounding`,
  `pre-commit-hygiene` (verificação de repo), `state-management`.

## Legenda de situação e de ação

| Situação | Significado |
|---|---|
| **Equivalente** | mesmo texto de origem ou mesma doutrina; diferenças cosméticas |
| **Alinhado** | mesma doutrina; cada lado tem itens que o outro não tem |
| **Complementar** | cobrem facetas diferentes do tema (pouca interseção) |
| **Conflito** | os dois mandam fazer coisas diferentes sobre o mesmo ponto |
| **Parcial** | o tema está espalhado em mais de um std, ou só em parte |
| **Sem std** | o DevFlow não tem std para o tema |

| Ação | O que o importador faz |
|---|---|
| `manter` | o std existente fica como está; o doc DDC entra como knowledge `engineering` relacionado |
| `substituir-corpo` | o corpo do std do projeto passa a ser o digest DDC; frontmatter (`enforcement`, `level`, `applyTo`, `source`) preservado |
| `mesclar` | o std fica como está até um curador (`engineering-context`) escrever o corpo unificado; o relatório marca `needs-merge` |
| `criar` | cria std de projeto (sem linter, `weakStandardWarning: true`) |
| `skill` | não vira std: vira skill do dotcontext (tema que o DevFlow governa por outro mecanismo) |

## A.1 As 23 regras normativas do DDC

| # | Regra DDC (ativação) | Std DevFlow (ativação · enforcement) | Situação | Diferenças principais | Ação proposta |
|---|---|---|---|---|---|
| 1 | `security` (sempre) | `std-security` (always · linter) | Alinhado | **Só DDC:** defense in depth, CSP/HSTS/X-Content-Type-Options/Referrer-Policy, CSRF (SameSite + double-submit), rate-limit/`Idempotency-Key` em endpoint sensível, scan de CVE no CI. **Só DevFlow:** `Math.random()` para token, algoritmos fracos (MD5/SHA-1/DES/RC4), `timingSafeEqual`, `rejectUnauthorized:false`, chave de IA só no servidor, tool-call de LLM com allowlist. Núcleo igual (borda hostil, authz na 1ª linha, escape no sink, segredo fora do repo). | `mesclar` |
| 2 | `validation` (sempre) | `std-runtime-validation` (on-demand · linter `process.env.X!`) | Alinhado + **conflito** | **Só DDC:** Zod 4 explícito (`z.strictObject()`, `z.looseObject()` com justificativa; proíbe `.passthrough()`, `.strict()`, `.merge()`, `errorMap`), erro `VALIDATION_FAILED` com `details:[{field, issue}]`, Server Action devolve `{ ok:false, error }`, locais de schema por camada. **Só DevFlow:** env validado no boot e `requireEnv`, proíbe `process.env.X ‖ 'default'`. **Conflito:** formato do envelope de erro (ver #3). | `substituir-corpo` (+ manter o item de env no boot) |
| 3 | `error-handling` (sempre) | `std-error-handling` (on-demand · linter `catch {}`) | **Conflito** | **Envelope:** DDC `{ error: { code, message, details?, requestId } }` × DevFlow `{ code, message, details?, traceId }` (sem o invólucro `error`, `traceId` no lugar de `requestId`). **Discriminador:** DDC `code` estável em SCREAMING_SNAKE × DevFlow `kind`. **Só DevFlow:** circuit breaker, `maxElapsedTime`. **Só DDC:** não misturar `Result` e `throw` na mesma função; erro de prod sem path absoluto. | `substituir-corpo` (DDC vence; manter circuit breaker) |
| 4 | `observability` (sempre) | `std-observability` (on-demand · linter `console.*`) | Alinhado + **conflito menor** | **Só DDC:** nomes de campo canônicos (`durationMs`; proíbe `ts`, `msg`, `duration_ms`), `requestId` atribuído na borda e devolvido no erro, nome de métrica `<dominio>_<medida>_<unidade>`. **Só DevFlow:** W3C `traceparent`, alerta pageável só por SLO e com runbook, span em chamada de LLM. **Conflito:** assinatura do logger — DDC `logger.info("evento", { … })` × DevFlow `logger.info({ … }, "evento")`. | `mesclar` (escolher a assinatura do logger) |
| 5 | `migration` (sempre) | `std-migration` (on-demand · linter) | Alinhado | **Só DDC:** `schemaVersion` em evento/documento, evento quebrado vira v2 mantendo v1, dry-run em staging. **Só DevFlow:** DDL idempotente (`IF NOT EXISTS`), migração nunca no boot, proíbe `VACUUM FULL`/`TRUNCATE`/`REINDEX` sem `CONCURRENTLY`. | `manter` |
| 6 | `data-modeling` (sempre) | `std-data-modeling` (on-demand · linter tipos de coluna) | **Conflito** | **IDs:** DDC = `uuid DEFAULT uuidv7()` gerado no Postgres, ID automático no Firestore, ULID **só** em `eventId`/`Idempotency-Key`/`X-Request-Id` × DevFlow = "prefira ULID ou UUID v4, **gere no domínio** antes de persistir". **Dinheiro:** DDC `amount_minor bigint` + `currency text` com CHECK, `numeric` só para taxa × DevFlow aceita `numeric(18,4)`. **Só DDC:** naming por camada (camelCase em TS/JSON/Firestore/evento, snake_case em Postgres/BigQuery), `tenant_id`, enum persistido minúsculo. **Só DevFlow:** entidade × value object, vários booleanos → enum único. | `substituir-corpo` |
| 7 | `testing` (sempre) | `std-test-discipline` (on-demand · linter) | Alinhado | **Só DDC:** troféu (integração primeiro), teste colocado `foo.test.ts`, e2e em `e2e/*.spec.ts`, banco real efêmero (nunca query mockada), factory em vez de fixture compartilhada, sem `__tests__/`. **Só DevFlow:** quarentena de flaky ≤ 7 dias, `.only` proibido. | `mesclar` |
| 8 | `api-design` (sempre) | `std-api-conventions` (on-demand · linter verbo no path) | **Conflito** | **Envelope de erro** (#3). **Só DDC:** sucesso `{ data, meta? }` (nunca array na raiz), `422` para regra de negócio, `429` + `Retry-After`, `meta.page: { cursor, hasMore, limit }`, `?sort=-createdAt`, deprecação com `Deprecation`/`Sunset` e janela ≥ 6 meses, `Idempotency-Key` (ULID) obrigatório em pedidos/pagamentos/reembolsos, OpenAPI **gerado do Zod**. **Só DevFlow:** offset permitido para UI com salto de página. | `substituir-corpo` |
| 9 | `grounding` (sempre) | `std-grounding` (on-demand · sem linter) | Equivalente | Mesmo texto de origem. **Só DevFlow:** conferir env no schema/`.env.example`, modo doc-grounding. Referência `@.contexts/` × `@contexts/`. | `manter` |
| 10 | `development` (`**/*.ts(x)`) | `std-typescript-strict` + `std-naming-conventions` (on-demand · linters) | Parcial | **Só DDC:** flags do compilador (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`), sem `namespace`/parameter property, `@ts-ignore` proibido, `const` arrow por padrão, use case/adapter como função/factory (classe só para erro), `index.ts` só como API pública sem `export *`, side effect só em `composition.ts`, sem `.then` encadeado, identificadores em inglês, retorno explícito em export. **Comum:** sem `any`/`enum`, named export, alias `@/`. | `substituir-corpo` de `std-typescript-strict` (mesmo `applyTo`); `std-naming-conventions` fica |
| 11 | `documentation` (`**/*.ts(x)`) | `std-documentation` (on-demand · linter) | Alinhado | **Só DDC:** TSDoc só em export consumido por outro módulo, README só em pacote publicável/app executável, código aponta `// see ADR NNNN`, ADR aceito não se edita. **Só DevFlow:** `HACK`/`FIXME`/`TODO` com issue e dono, não duplicar doc de lib. | `manter` |
| 12 | `performance` (`**/*.ts(x)`, `next.config.*`) | `std-performance` (on-demand · linter) | Complementar | **Só DDC (front-end):** LCP < 2,5 s, INP < 200 ms, CLS < 0,1, bundle inicial < 200 KB, `next/image` + `fetchPriority`, `dynamic()`, memo só com profile, RSC. **Só DevFlow (dados/LLM):** N+1, `SELECT *`, `LIMIT`, índice, streaming de LLM, `AbortSignal`, modelo mais barato, `key` estável. | `mesclar` |
| 13 | `accessibility` (`**/*.tsx`, `**/*.jsx`) | `std-accessibility` (on-demand · linter) | Alinhado | **Só DDC:** `lang` em `<html>` e trechos, `prefers-reduced-motion`, dialog com focus-trap, primitives acessíveis da biblioteca de UI. **Só DevFlow:** skip link, `aria-live`, hierarquia de headings, `tabindex` positivo. | `mesclar` |
| 14 | `caching` (server/app) | `std-caching` (on-demand · sem linter) | Complementar | **Só DDC:** API de cache do framework (`'use cache'`, `cacheTag`, `updateTag`, `revalidateTag(tag,"max")`), chave com tenant/locale/role, negative cache, `Cache-Control: private` para dado privado. **Só DevFlow:** medir antes, TTL com jitter, single-flight, PII na chave, cache-aside. | `mesclar` |
| 15 | `state-management` (UI/store) | `std-state-management` (on-demand · sem linter) | Alinhado | **Só DDC:** store global (double call, selector, `useShallow`, `reset`), form uncontrolled + `FormData` + Server Action + `useActionState`, `persist` versionado, `useOptimistic`. **Só DevFlow:** derivar em vez de armazenar, normalização `byId`/`allIds`. | `mesclar` |
| 16 | `internationalization` (i18n/UI) | `std-internationalization` (on-demand · linter) | Alinhado | **Só DDC:** locale por subpath, fallback `pt-BR → pt → en`, dinheiro como `amountMinor` + `currency`, e-mail no locale do destinatário, prompt de LLM declara o locale. **Só DevFlow:** NFC, CSS logical properties (RTL), expansão de texto, `hreflang`. | `mesclar` |
| 17 | `governance` (`.claude/**`, contexto, `CLAUDE.md`) | — | Sem std | ADR antes de virar regra, dono (CODEOWNERS), sem duplicação entre regras, revisão trimestral, regra sempre-ativa ≤ 80 linhas, conflito entre docs → vence o mais específico. | `criar` (`applyTo: [".context/**"]`) |
| 18 | `code-review` (só agente revisor) | `std-code-review` (on-demand · sem linter) | Equivalente | Mesmo texto de origem. **Só DDC:** > 800 linhas obriga dividir; **duas** aprovações em auth/billing/migração destrutiva/decisões/CI; SLA de 1 dia útil; PR de IA com label `ai-generated` e prompt no corpo. | `mesclar` |
| 19 | `ai-friendly-code` (sempre) | — (pedaços em `typescript-strict`/`naming`) | Sem std | Arquivo 150–500 linhas, função 30–50, uma responsabilidade por arquivo, sem side effect no import, sem meta-programação. | `criar` |
| 20 | `schemas` (sempre) | `std-schemas` (on-demand · linter `z.any()`/`.passthrough()`) | **Conflito** | **Idioma do Zod:** DDC = Zod 4 (`z.strictObject()`/`z.looseObject()`, `.extend()` em vez de `.merge()`, opção `error` em vez de `errorMap`) × DevFlow = `.strict()` em input externo e `.strip()` interno. **Só DDC:** wire em camelCase, schema por tipo de ID (`z.uuid()` só para uuidv7, `z.ulid()` para eventId), local de schema por camada, OpenAPI gerado do Zod, erro vira `VALIDATION_FAILED`. | `substituir-corpo` |
| 21 | `git` (sempre) | — (o DevFlow governa por `.devflow.yaml` + skill `git-strategy`) | Sem std / **conflito de mecanismo** | DDC fixa trunk-based (sem `develop`), branch `<type>/<desc>`, rebase, squash merge, `--force-with-lease`, hotfix a partir da tag. O DevFlow já decide estratégia por projeto (`git.strategy`, `protectedBranches`), e o padrão deste repo é `branch-flow` com `develop` protegido. Um std global brigaria com a config do projeto. | `skill` (não std) |
| 22 | `commits` (sempre) | `std-commit-hygiene` (on-demand · hook `commit-msg`) | Equivalente | **Só DDC:** header inteiro ≤ 72, scope kebab-case de um nível e obrigatório quando a área é clara (proíbe `app`/`core`/`misc`), `Co-Authored-By` quando há IA. **Só DevFlow:** `.gitignore`/`.env`, squash de wip. | `mesclar` |
| 23 | `environments` (sempre) | — (um item em `runtime-validation`) | Sem std | Quatro ambientes fixos (`local`/`dev`/`staging`/`prod`), paridade, `APP_ENV` × `NODE_ENV`, sem `if (env === "prod")` em domínio, credencial isolada por ambiente, sem tráfego entre ambientes. | `criar` |

**Resumo:** 3 equivalentes · 9 alinhados (dois com conflito pontual: #2 envelope, #4 logger) ·
2 complementares · 4 em conflito (#3, #6, #8, #20) · 1 parcial · 4 sem std = 23.

**Contagem por ação proposta:** `manter` 3 · `substituir-corpo` 6 · `mesclar` 10 · `criar` 3 ·
`skill` 1.

## A.2 Stds do DevFlow sem regra DDC correspondente

| Std DevFlow | Correspondente no DDC | Observação |
|---|---|---|
| `std-design-antipatterns`, `std-visual-quality` | — (design system é knowledge de produto) | ficam como estão |
| `std-domain-events` | skill `contracts/events` | o DDC usa `eventId` ULID e envelope próprio; conferir na importação da skill |
| `std-layer-boundaries` | skills de arquitetura (`fsd`, `hexagonal`, …) | ficam como estão |
| `std-naming-conventions` | `development` + `data-modeling` | **conflito:** o std pede `snake_case` em payload de evento; o DDC pede `camelCase` (só `eventName` em SCREAMING_SNAKE) |
| `std-pre-commit-hygiene` | — | fica como está |
| `std-secret-conventions` | skill `contracts/secrets` | conferir na importação da skill |
| `std-typescript-strict` | `development` (#10) | recebe o corpo do `development` |

## A.3 O que confirmar

1. A ação de cada linha de A.1 (principalmente os 5 conflitos: qual doutrina vence).
2. Assinatura do logger (#4).
3. `git` como skill, não std (#21).
4. O conflito de `std-naming-conventions` em payload de evento (A.2).
