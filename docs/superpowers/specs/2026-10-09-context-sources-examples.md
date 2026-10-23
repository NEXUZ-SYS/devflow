# Apêndice B — Exemplos por regra e por ação (para revisão e aprovação)

**Data:** 2026-10-09 · Apêndice de `2026-10-09-context-sources-per-asset-design.md`
**Base:** Apêndice A (`2026-10-09-context-sources-ddc-vs-standards.md`).
**Status: OBSOLETO na revisão 4 da spec.** Os modos `substituir-corpo`, `mesclar`, `manter` e
`criar` deixaram de existir: o DDC é o default do plugin e o texto das regras chega pelo
`.claude/rules/` nativo (spec §7.1–7.2). Mantido só como registro da revisão 3.

Os trechos de corpo são ilustrativos: mostram as linhas que mudam (principalmente as de conflito),
não o texto inteiro. Caminhos são do projeto-cliente.

---

## B.0 O que vale para todas as regras

### Duas versões da regra no repositório de contexto (DDC)

| Versão | Onde fica na fonte | Tamanho típico | Para onde vai |
|---|---|---|---|
| Doc completo (SSOT) | `.contexts/engineering/<categoria>/<nome>.md` | 4–24 KB | knowledge de consulta no projeto |
| Digest (versão curta) | `.claude/rules/<nome>.md` | 1,6–3,5 KB | corpo do std (quando a ação escreve std) |

### Em toda regra, o doc completo vira knowledge de consulta

```
.context/engineering/rules/error-handling.md
---
type: knowledge
layer: engineering
name: engineering-rules-error-handling
description: "Regras de Tratamento de Erros"
activation: on-demand
owner: engineering-context
version: 1.0.0
relatedStandards: ["std-error-handling"]
---
<!-- devflow:imported scope=company doc=engineering/rules/error-handling.md -->
# Regras de Tratamento de Erros
… (doc completo, ~11 KB, verbatim; `@.contexts/` reescrito para `.context/`) …
```

Não é carregado em toda sessão: aparece no índice de knowledge e é lido no planejamento
(`knowledge-filter`) ou quando o agente abre o arquivo.

### Conversão do digest para o formato do std (ajuste proposto, pendente de aprovação)

O motor do DevFlow só entrega ao modelo duas seções do std: `## Princípios` e `## Anti-patterns`.
O digest do DDC tem quatro. Proposta de conversão:

| Seção do digest DDC | Vai para |
|---|---|
| texto de abertura (1–2 linhas) | `description` do frontmatter, só quando o std é criado |
| `## Princípios` | `## Princípios` |
| `## Checklist (aplicar a todo turn)` | fim de `## Princípios`, cada item sem `[ ]` |
| `## Anti-patterns` | `## Anti-patterns` (lista; o DevFlow aceita lista ou tabela) |
| `## Mini-exemplo` | **fica só no knowledge** (não chega na edição) |

### Quando o modelo vê o texto do std

- **Na edição** de arquivo que casa o `applyTo` do std: Princípios + Anti-patterns, emoldurados,
  até 9.000 caracteres no total (`pre-edit-context`).
- **No início da sessão**: só stds de nível `block` ou `review`. Os defaults materializados ficam em
  `warn`, e os stds criados pelo importador também; por isso, por padrão, nenhum deles entra no
  início da sessão.
- **Diferença de ativação:** no DDC, 13 regras são sempre-ativas (valem em todo turno). Aqui elas
  passam a valer na edição do arquivo. Para uma regra valer desde o início da sessão, o nível do
  std teria de subir para `review` (decisão separada; subir nível não enfraquece enforcement).

---

## B.1 Ação `substituir-corpo` (6 regras)

O std do projeto mantém o frontmatter byte a byte (inclusive `applyTo` e `linter`); só o corpo
passa a ser o digest DDC convertido (B.0). Exige o std materializado no projeto; se não estiver,
nada é escrito e o relatório marca `materialize-first`.

### B.1.1 `validation` → `std-runtime-validation`

```
.context/engineering/standards/std-runtime-validation.md
---                                                        ┐
id: std-runtime-validation                                 │ não muda
applyTo: ["**/*.{ts,tsx,js,jsx,py,go}"]                    │
enforcement:                                               │
  linter: machine/std-runtime-validation.js                ┘
---
<!-- devflow:imported scope=company doc=engineering/rules/validation.md -->
## Princípios
- Validate at the boundary, trust inside: handler/Server Action/consumer valida; interno confia.
- Zod 4: `z.strictObject()` para input externo; nada de `.passthrough()`, `.strict()`, `.merge()`, `errorMap`.
- Erro: `code: "VALIDATION_FAILED"`, `details: [{ field, issue }]`, envelope de `error-handling`.
- Toda rota/handler/action valida input antes de qualquer side effect.        ← veio do Checklist
- Output de LLM, webhook, fila e env vars também passam por schema.           ← veio do Checklist
## Anti-patterns
- `as unknown as Foo` para escapar do schema → corrija o schema.
- `z.any()` em campo crítico → declarar shape.
```

- **Sai do DevFlow:** env validado no boot com `requireEnv`; proibição de `process.env.X || 'default'`.
  O linter continua barrando `process.env.X!`, mas o texto deixa de explicar.
- **Para aprovar:** substituir, ou `mesclar` para manter o item de env no boot.

### B.1.2 `error-handling` → `std-error-handling`

```
.context/engineering/standards/std-error-handling.md
---  (frontmatter igual; linter: machine/std-error-handling.js)  ---
<!-- devflow:imported scope=company doc=engineering/rules/error-handling.md -->
## Princípios
- Taxonomia: domínio esperado · infra transitória · bug.
- Domínio → `Result<T, E>`; `throw` só em adapter/boundary e para bug. Não misturar na mesma função.
- Erro de domínio é classe com `code` estável (SCREAMING_SNAKE) e `cause` ao re-lançar.   ← era `kind`
- Envelope HTTP: `{ error: { code, message, details?, requestId } }`.                       ← era `{ code, message, details?, traceId }`
- Retry só em operação idempotente + erro transitório, backoff+jitter, `maxAttempts`.
## Anti-patterns
- `catch (e) { console.log(e) }` → logger estruturado + map ou rethrow com `cause`.
- 200 com `{ ok: false }` → status HTTP correto.
```

- **Sai do DevFlow:** circuit breaker, `maxElapsedTime`.
- **O linter não muda:** continua barrando `catch {}` e `catch` que só faz `console.log`.
- **Para aprovar:** DDC vence no envelope (`error` + `requestId`) e no `code`.

### B.1.3 `data-modeling` → `std-data-modeling`

```
.context/engineering/standards/std-data-modeling.md
---  (frontmatter igual; applyTo: ["**/*.{sql,ts,tsx,js,jsx,py,go}"]; linter: machine/std-data-modeling.js)  ---
<!-- devflow:imported scope=company doc=engineering/rules/data-modeling.md -->
## Princípios
- Naming por camada: camelCase em TS/JSON/Firestore/evento; snake_case em Postgres/BigQuery.
- IDs: Postgres `uuid DEFAULT uuidv7()`; Firestore ID automático; ULID só em `eventId`,
  `Idempotency-Key`, `X-Request-Id`.                         ← era "prefira ULID/UUIDv4 gerado no domínio"
- Dinheiro: `amount_minor bigint` + `currency text` com CHECK; `numeric` só para taxa.   ← era "aceita numeric(18,4)"
- `timestamptz`, `text`, FK com índice e `ON DELETE` explícito.
## Anti-patterns
- `float` para dinheiro → `amount_minor bigint` + `currency`.
- `varchar(255)` por hábito → `text`.
```

- **Sai do DevFlow:** entidade × value object; vários booleanos → enum único.
- **O linter não muda:** continua barrando `TIMESTAMP` sem fuso, `VARCHAR(n)` e `FLOAT`/`REAL`.
- **Para aprovar:** DDC vence em IDs e dinheiro.

### B.1.4 `api-design` → `std-api-conventions`

```
.context/engineering/standards/std-api-conventions.md
---  (frontmatter igual; linter: machine/std-api-conventions.js)  ---
<!-- devflow:imported scope=company doc=engineering/rules/api-design.md -->
## Princípios
- Handler: auth → validate → authorize → act.
- Sucesso `{ data, meta? }`, nunca array na raiz; erro `{ error: { code, message, details?, requestId } }`.
- Status: 400 input · 401 · 403 · 404 · 409 · 422 regra de negócio · 429 + `Retry-After`.
- Paginação cursor, `meta.page: { cursor, hasMore, limit }`; `?sort=-createdAt`.
- `Idempotency-Key` (ULID) obrigatório em pedidos, pagamentos e reembolsos.
- Breaking → `/v{N+1}`; OpenAPI gerado a partir do Zod.
## Anti-patterns
- `GET /deleteOrder?id=...` → `DELETE /v1/orders/:orderId`.
- `Accept: application/vnd.x.v1+json` para versionar → `/v1/` no path.
```

- **Sai do DevFlow:** offset permitido para UI com salto de página.
- **O linter não muda:** continua barrando verbo no path.
- **Para aprovar:** DDC vence.

### B.1.5 `development` → `std-typescript-strict`

```
.context/engineering/standards/std-typescript-strict.md
---  (frontmatter igual; applyTo: ["**/*.{ts,tsx}"]; linter: machine/std-typescript-strict.js)  ---
<!-- devflow:imported scope=company doc=engineering/rules/development.md -->
## Princípios
- TS strict + `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`,
  `erasableSyntaxOnly`: sem `enum`, `namespace` runtime nem parameter properties.
- Sem `any`; `@ts-expect-error` só com comentário; nunca `@ts-ignore`.
- Use case/adapter/repository = função ou factory; classe só para erro de domínio.
- Named exports; `index.ts` só como API pública, sem `export *`; alias `@/`.
- `async/await`, sem `.then` encadeado; nenhuma promise solta; retorno explícito em export.
## Anti-patterns
- `enum Color { Red, Blue }` → `type Color = "red" | "blue"`.
- `class PlaceOrderUseCase` → `makePlaceOrder` em `place-order.ts`.
```

- **Sai do DevFlow:** nada; o std atual é subconjunto (any, enum, named export, alias).
- **O linter não muda:** continua barrando `: any`, `enum` e `export default function`.
- **Para aprovar:** usar `std-typescript-strict` como destino do `development`.

### B.1.6 `schemas` → `std-schemas`

```
.context/engineering/standards/std-schemas.md
---  (frontmatter igual; linter: machine/std-schemas.js)  ---
<!-- devflow:imported scope=company doc=engineering/contracts/schemas.md -->
## Princípios
- Schema-first; tipo é `z.infer`. Wire format JSON em camelCase.
- Zod 4: `z.strictObject()`/`z.looseObject()`, `.extend()` (não `.merge()`), opção `error` (não `errorMap`).   ← era `.strict()`/`.strip()`
- IDs com `.brand<>()`; `z.uuid()` só para uuidv7; `z.ulid()` para `eventId`.
- Constante `UserSchema` em `user.schema.ts`; OpenAPI gerado dos schemas.
## Anti-patterns
- `interface Foo` + `z.object({...})` mantidos à mão → inferir do schema.
- Campo obrigatório novo em schema existente → opcional + migração.
```

- **O linter não muda:** continua barrando `z.any()` e `.passthrough()`.
- **Para aprovar:** DDC (Zod 4) vence.

---

## B.2 Ação `mesclar` (10 regras)

**Na importação nada muda no std.** O relatório marca `needs-merge` e o curador
`engineering-context` escreve o corpo unificado, que passa pela revisão normal. Abaixo, a proposta
de corpo unificado que seria entregue ao curador (`[DDC]`, `[DevFlow]` e `[ambos]` só para a
revisão; não vão para o arquivo).

### B.2.1 `security` → `std-security`

```
.context/engineering/standards/std-security.md
---  (frontmatter igual; activation: always; linter: machine/std-security.js)  ---
## Princípios
- [ambos] Todo input externo é hostil até ser validado; authz na 1ª linha; escape no sink; segredo fora do repo.
- [DDC] Defense in depth; CSP, HSTS, X-Content-Type-Options, Referrer-Policy; CSRF (SameSite + double-submit).
- [DDC] Rate-limit ou `Idempotency-Key` em endpoint sensível; scan de CVE no CI.
- [DevFlow] Nunca `Math.random()` para token; nada de MD5/SHA-1/DES/RC4; `timingSafeEqual`.
- [DevFlow] Chave de IA só no servidor; tool-call de LLM com allowlist + validação.
```

- **Para aprovar:** a união acima.

### B.2.2 `observability` → `std-observability`

```
## Princípios
- [ambos] Logs JSON com `timestamp`, `level`, `message`, `service`, `env`, `requestId`/`traceId`.
- [DDC] `durationMs` (nunca `ts`, `msg`, `duration_ms`); métrica `<dominio>_<medida>_<unidade>`.
- [DDC] `requestId` atribuído na borda e devolvido no envelope de erro.
- [DevFlow] W3C `traceparent`; span em chamada de LLM; alerta só por SLO e com runbook.
- [DECIDIR] Assinatura do logger: `logger.info("evento", { … })` (DDC) ou `logger.info({ … }, "evento")` (DevFlow).
```

- **O linter não muda:** continua barrando `console.log/debug/info` em runtime.
- **Para aprovar:** a assinatura do logger.

### B.2.3 `testing` → `std-test-discipline`

```
## Princípios
- [ambos] Comportamento observável; AAA; nome descreve comportamento; independente; determinístico.
- [DDC] Troféu: integração primeiro; teste ao lado do código (`foo.test.ts`); e2e em `e2e/*.spec.ts`.
- [DDC] Banco real efêmero, nunca query mockada; factory em vez de fixture compartilhada.
- [DevFlow] Flaky em quarentena ≤ 7 dias com issue; `.only`/`.skip` nunca em main.
```

- **Para aprovar:** layout de teste colocado como regra (afeta projetos com `tests/` separado).

### B.2.4 `performance` → `std-performance`

```
## Princípios
- [ambos] Medir antes de otimizar; `Promise.all` para independentes.
- [DDC] LCP < 2,5 s, INP < 200 ms, CLS < 0,1; JS inicial < 200 KB; `next/image` + `fetchPriority`; `dynamic()`; memo só com profile.
- [DevFlow] N+1, `SELECT *`, `LIMIT`, índice; streaming de LLM; `AbortSignal`; modelo mais barato; `key` estável.
```

### B.2.5 `accessibility` → `std-accessibility`

```
## Princípios
- [ambos] WCAG 2.2 AA; HTML semântico antes de ARIA; teclado; foco visível; contraste 4.5:1 / 3:1.
- [DDC] `lang` em `<html>` e trechos; `prefers-reduced-motion`; dialog com focus-trap.
- [DevFlow] skip link; `aria-live`; headings sem pular nível; sem `tabindex` positivo.
```

- **O linter não muda** (regras JSX e de headings).

### B.2.6 `caching` → `std-caching` (sem linter)

```
## Princípios
- [ambos] Chave determinística; TTL ou tag explícito; invalidação planejada; stampede protegido.
- [DDC] API de cache do framework (`'use cache'`, `cacheTag`, `updateTag`, `revalidateTag(tag,"max")`).
- [DDC] Chave inclui tenant/locale/role; dado privado com `Cache-Control: private`; negative cache curto.
- [DevFlow] Medir antes; TTL com jitter; PII nunca em claro na chave; cache-aside.
```

- **Para aprovar:** se os itens específicos do Next ficam aqui ou só na skill `next-16`.

### B.2.7 `state-management` → `std-state-management` (sem linter)

```
## Princípios
- [ambos] Categorias de estado; server state nunca copiado para store cliente; URL state para filtros.
- [DDC] Form uncontrolled + `FormData` + Server Action + `useActionState`; store global com selector, `useShallow`, `reset`.
- [DDC] `persist` só com shape versionado; `useOptimistic` reverte em erro.
- [DevFlow] Derivar em vez de armazenar; normalização `byId`/`allIds`; menor escopo possível.
```

### B.2.8 `internationalization` → `std-internationalization`

```
## Princípios
- [ambos] Nada hard-coded; keys hierárquicas; ICU para plural; `Intl.*`; sem concatenação.
- [DDC] Locale por subpath; fallback `pt-BR → pt → en`; dinheiro como `amountMinor` + `currency`; e-mail no locale do destinatário; prompt de LLM declara o locale.
- [DevFlow] NFC; CSS logical properties (RTL); expansão de texto; `hreflang`.
```

### B.2.9 `code-review` → `std-code-review` (sem linter)

```
## Princípios
- [ambos] PR com um objetivo; < 400 linhas; severidade `blocker:`/`issue:`/`suggestion:`/`nit:`; propor alternativa.
- [DDC] > 800 linhas: dividir é obrigatório.
- [DDC] Duas aprovações em auth, billing, migração destrutiva, decisões e CI/CD.
- [DDC] PR de IA com label `ai-generated`, agente/modelo e prompt no corpo; autor humano revisa cada linha.
- [DDC] SLA de 1 dia útil para review.
```

- **Para aprovar:** as duas aprovações e o SLA (são regras de processo do time).

### B.2.10 `commits` → `std-commit-hygiene` (enforcement pelo hook `commit-msg`)

```
## Princípios
- [ambos] Conventional Commits; tipos; imperativo, minúscula, sem ponto; `!`/`BREAKING CHANGE:`.
- [DDC] Header inteiro ≤ 72; scope kebab-case de um nível, obrigatório quando a área é clara (nada de `app`/`core`/`misc`).
- [DDC] `Co-Authored-By` quando houve assistência de IA.
- [DevFlow] `.env` nunca; squash de wip antes do merge.
```

- **Enforcement:** o hook `commit-msg` do DevFlow já barra header acima de 72 caracteres; as
  regras de scope do DDC (kebab-case, um nível, sem `app`/`core`/`misc`) ficam só no texto.

---

## B.3 Ação `manter` (3 regras)

O std fica exatamente como está. Só o knowledge de consulta é criado (B.0).

### B.3.1 `migration` → `std-migration`

```
.context/engineering/standards/std-migration.md      (sem mudança)
.context/engineering/rules/migration.md              (novo: knowledge, relatedStandards: ["std-migration"])
```

- **Fica de fora do std (só no knowledge):** `schemaVersion` em evento/documento; evento quebrado
  vira v2 mantendo v1; dry-run em staging.
- **Para aprovar:** manter, ou `mesclar` se esses três itens devem chegar na edição.

### B.3.2 `grounding` → `std-grounding`

```
.context/engineering/standards/std-grounding.md      (sem mudança — mesmo texto de origem)
.context/engineering/rules/grounding.md              (novo: knowledge)
```

### B.3.3 `documentation` → `std-documentation`

```
.context/engineering/standards/std-documentation.md  (sem mudança)
.context/engineering/rules/documentation.md          (novo: knowledge)
```

- **Fica de fora do std:** TSDoc só em export consumido por outro módulo; README só em pacote
  publicável/app; `// see ADR NNNN`; ADR aceito não se edita.
- **Para aprovar:** manter, ou `mesclar`.

---

## B.4 Ação `criar` (3 regras)

Std novo de projeto, sem linter. `applyTo` vem do `paths:` do digest da fonte; sem `paths:`,
`["**/*"]` (e então `activation: always`). Nível efetivo `warn`: entra na edição, não no início
da sessão.

### B.4.1 `governance` → `std-governance` (novo)

```
.context/engineering/standards/std-governance.md
---
id: std-governance
description: "Mudanças em regras e contexto seguem processo: ADR, dono, sem duplicação"
version: 1.0.0
source: context-company
applyTo: [".claude/**", ".context/**", "CLAUDE.md"]      ← do digest; o DDC usava `.contexts/**`
activation: on-demand
relatedAdrs: []
weakStandardWarning: true
---
<!-- devflow:imported scope=company doc=engineering/rules/governance.md -->
## Princípios
- Decisão arquitetural significativa vira ADR antes de virar regra/skill.
- Regra e skill têm dono identificável (CODEOWNERS).
- Sem duplicação: um arquivo referencia o outro.
- Regra sempre-ativa ≤ 80 linhas; revisão trimestral; conflito entre docs → vence o mais específico.
## Anti-patterns
- Regra sempre-ativa para preferência pessoal → custa tokens em todo turno.
```

- **Para aprovar:** o `applyTo`. O path do DDC (`.contexts/**`) não existe no projeto; a proposta é
  reescrever para `.context/**` (mesma regra de reescrita de ponteiros).

### B.4.2 `ai-friendly-code` → `std-ai-friendly-code` (novo)

```
.context/engineering/standards/std-ai-friendly-code.md
---
id: std-ai-friendly-code
description: "Código navegável por humanos e LLMs: arquivos curtos, funções coesas, dependências explícitas"
version: 1.0.0
source: context-company
applyTo: ["**/*"]
activation: always
relatedAdrs: []
weakStandardWarning: true
---
<!-- devflow:imported scope=company doc=engineering/practices/ai-friendly-code.md -->
## Princípios
- Arquivos de 150–500 linhas; funções de 30–50 linhas (exceções declaradas).
- Um arquivo = uma responsabilidade; nome descreve o que exporta.
- Sem side effect em import; sem estado global escondido; sem meta-programação desnecessária.
## Anti-patterns
- `utils.ts` de 2000 linhas → quebrar por domínio.
- Função com 8 parâmetros → objeto nomeado.
```

- **Atenção:** `applyTo: ["**/*"]` aplica também a Markdown, JSON etc. Proposta alternativa:
  `["**/*.{ts,tsx,js,jsx,py,go}"]`, igual aos demais stds de código.

### B.4.3 `environments` → `std-environments` (novo)

```
.context/engineering/standards/std-environments.md
---
id: std-environments
description: "Quatro ambientes com paridade lógica e isolamento de dados e credenciais"
version: 1.0.0
source: context-company
applyTo: ["**/*"]
activation: always
relatedAdrs: []
weakStandardWarning: true
---
<!-- devflow:imported scope=company doc=engineering/processes/environments.md -->
## Princípios
- Quatro ambientes: `local`, `dev` (preview por PR), `staging` (paridade com prod), `prod`.
- Diferença entre ambientes é configuração, não código; nada de `if (env === "prod")` em domínio.
- `NODE_ENV` governa libs; o ambiente lógico é `APP_ENV`.
- Credenciais isoladas por ambiente; sem tráfego entre ambientes.
## Anti-patterns
- `const API = isDev ? "http://localhost" : "https://api.com"` → `env.API_URL`.
```

- **Atenção:** o digest cita a versão de runtime do baseline da empresa; na importação ela entra
  como está (é conteúdo da fonte, não do DevFlow).
- **Para aprovar:** criar; e o `applyTo` (mesma questão do B.4.2).

---

## B.5 Ação `skill` (1 regra)

### B.5.1 `git` → skill `git` (não vira std)

```
.context/skills/git/SKILL.md                       (formato do dotcontext)
---
name: git
description: "Use ao criar branch, sincronizar, fazer merge ou force-push: trunk-based, rebase, squash merge"
---
<!-- devflow:imported scope=company doc=engineering/processes/git.md -->
# Git
… (digest do DDC: trunk = main, branch `<type>/<desc>`, rebase, squash merge, `--force-with-lease`) …
```

Depois do `sync exportSkills` do dotcontext, vira `.claude/skills/git/SKILL.md`.

- **Por que não std:** o DevFlow decide a estratégia de git por projeto (`git.strategy` e
  `protectedBranches` no `.devflow.yaml`, skill `git-strategy`). Um std global "sem `develop`"
  brigaria com projeto configurado como `branch-flow`.
- **Atenção:** mesmo como skill, o texto do DDC contradiz projetos em `branch-flow`. Alternativa:
  não importar e configurar o projeto com `/devflow config` usando a estratégia trunk-based.
- **Para aprovar:** skill, ou não importar.

---

## B.6 Fora das 23 regras: conflito em std sem regra DDC

### `std-naming-conventions` (payload de evento)

Hoje: "`snake_case` em SQL/event payloads". DDC (`data-modeling`): payload de evento em
`camelCase`; só `eventName` em SCREAMING_SNAKE. Nenhuma regra DDC aponta para este std, então
nenhuma ação acima o altera.

- **Para aprovar:** incluir no mapa uma entrada que aplique `substituir-corpo`/`mesclar` neste
  std a partir do `data-modeling`, ou tratar como correção do conteúdo default do plugin
  (backlog §10.7 da spec).
