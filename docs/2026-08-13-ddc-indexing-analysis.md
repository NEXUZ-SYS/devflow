# Indexamento: o que aprender do DDC Framework — e o que corrigir no DevFlow

**Data:** 2026-08-13
**Fonte analisada:** `framework_ddc/` (DDC Framework v1.1.1) — 5 hooks, 22 rules, 47 skills, 16 agents, 70 contextos
**Alvo:** mecanismos de indexamento do DevFlow (`context-index.mjs`, `knowledge-loader.mjs`, `edit-nudge.mjs`, hook `session-start`)

---

## 1. Como o DDC indexa

O DDC resolve indexamento com **artefatos escritos à mão** e uma separação de camadas explícita.

### 1.1 `CLAUDE.md` é índice, nunca manual

46 linhas. Três blocos:

- **Sempre-ativo** — `@.contexts/business/vision.md`, `@product/persona.md` etc. via `@`-import.
- **Sempre-ativo implícito** — as rules sem `paths` no frontmatter (14 nomeadas por extenso).
- **On-demand** — catálogo nomeado de skills agrupado por categoria, com os nomes exatos.

Fecha com o princípio operacional: *"Não duplique nada. Sempre referencie via `@.contexts/...`."*

Um hook `Stop` (`check-claude-md-size.cjs:14`) avisa quando o arquivo passa de 200 linhas: *"deve ser índice + imports @, não manual."* O orçamento é mecânico, não uma boa intenção.

### 1.2 Duas camadas com ponteiro explícito no rodapé

Todo `.claude/rules/X.md` (doutrina genérica, 29–46 linhas) termina com:

```
**Detalhes específicos deste projeto:** `@.contexts/engineering/rules/X.md`
```

A rule `governance.md` declara o contrato: *"`.contexts/...` é fonte de verdade do projeto; `.claude/...` é a interface compilada para LLM."*

**Esse rodapé é o achado mais importante da análise.** É uma aresta de grafo escrita no corpo do documento — o LLM que carregou a doutrina genérica descobre, sem busca, onde está a especialização do projeto.

### 1.3 `MEMORY.md` — índice estático navegável

`.contexts/engineering/MEMORY.md` lista os 70 contextos em uma linha cada, agrupados por categoria com contagem (`## Rules — 17 contextos imperativos`), e fecha com o total. Exemplo:

```
- [migration](rules/migration.md) — Expand-and-contract, CONCURRENTLY, dual-write, runbook
```

É commitado, diffável em PR, legível por humano e por qualquer runtime — não depende de executar nada.

### 1.4 Ativação declarativa por glob

```yaml
---
paths: ["**/*.ts","**/*.tsx"]
---
# Development — ativa em TypeScript
```

Sem `paths` = sempre-ativa. Um único campo de frontmatter decide o custo de token por turn.

### 1.5 Índice reverso via hook (`suggest-skills.cjs`)

Dual-mode, não-bloqueante:

- **PostToolUse(Edit|Write)** — path → skills (`/\.test\.|\.spec\./` → `vitest, tdd`)
- **UserPromptSubmit** — keyword no prompt → skills (`/\badr|decisão arquitetural\b/` → `decisions`)

### 1.6 Agents declaram o que preload e o que não redundar

`tech-lead.md` traz `skills: [decisions, ddd, clean-architecture, hexagonal, sdd]` no frontmatter, uma seção **Always-reads** com `@`-refs, e a nota:

> *(`business/vision.md` já é import global no CLAUDE.md — não redundar.)*

O agent conhece o índice global e evita duplicar carga.

---

## 2. O que o DevFlow já faz melhor

Não é assimetria de qualidade — é de estratégia. O DDC **escreve** o índice; o DevFlow **deriva** o índice.

| Capacidade | DDC | DevFlow |
|---|---|---|
| Índice de standards | manual no CLAUDE.md | `buildContextIndex()` — deriva `id`/`applyTo`/`hasLinter`/`version`/`origin` do frontmatter |
| Índice de knowledge | manual no MEMORY.md | `loadKnowledgeIndex()` — varre 4 camadas, respeita `activation: always\|on-demand` |
| Índice de ADRs | README com 4 linhas | tabela de 14 colunas gerada por `adr-update-index.mjs` |
| Filtragem por task | nenhuma — carrega o catálogo inteiro | `adr-filter`, `knowledge-filter`, `stack-filter` |
| Enforcement | prosa ("checklist a aplicar") | linter executável por standard (`run-linter.mjs`) |
| Nudge por path | regex hard-coded de 10 linhas | `findApplicableStandards()` por glob real + injeção de Princípios/Anti-patterns |

**O que NÃO copiar do DDC:** os catálogos hard-coded. `session-start-announce.cjs:9-10` tem a lista de rules e agents como string literal; `suggest-skills.cjs:42-60` tem o mapa keyword→skill fixo no código; e `tech-lead.md:125` carrega um path Windows morto (`C:\Projetos\.contexts\...`) — a prova de que o índice escrito à mão deriva. A derivação do DevFlow é a resposta certa para isso.

---

## 3. Achados no DevFlow (verificados, não inferidos)

### A1 — O nudge não enxerga os standards default `[BUG, alto impacto]`

`edit-nudge.mjs:29` chama `loadStandards(projectRoot)`, que lê **apenas** o diretório do projeto (`standards-loader.mjs:17-22`). O índice de sessão (`context-index.mjs:52`) e o linter (`run-linter.mjs:139`) usam `loadStandardsMerged`, que inclui os defaults do plugin.

Medição neste repo:

```
loadStandards (o nudge usa):        0
loadStandardsMerged (index+linter): 26
aplicáveis a um .ts — projeto:       0
aplicáveis a um .ts — merged:       19
```

E o disparo real do nudge:

```
$ echo '{"tool_name":"Edit","tool_input":{"file_path":"scripts/lib/foo.ts"}}' \
    | node scripts/lib/edit-nudge-cli.mjs
(saída vazia)
```

**Efeito:** num projeto que não ejetou standards — o caso normal, já que os defaults são live-loaded — o LLM é anunciado de 26 standards no SessionStart, é punido por 19 deles pelo linter, e **nunca recebe os Princípios/Anti-patterns antes de escrever o código**. As Camadas 2 e 3 estão mortas por padrão.

Correção: trocar `loadStandards` por `loadStandardsMerged` em `edit-nudge.mjs`. O cache por sessão (`session-injected.json`) já protege contra spam de 19 nudges.

### A2 — O índice aponta para o caminho v1 `[BUG, baixo custo]`

`context-index.mjs:160-161` renderiza:

```
- legacy .md: read .context/stacks/refs/<lib>@<ver>.md
- standards: read .context/standards/<id>.md
```

Mas `context-paths.mjs:26-28` define o canônico DDC v2 como `.context/engineering/standards/` e `.context/engineering/stacks/`. Neste repo `.context/standards/` **não existe**. O índice é o mapa entregue ao LLM, e o mapa aponta para uma rua que foi renomeada. Deve derivar de `contextPaths()`, não ser literal.

### A3 — Não existe canal `UserPromptSubmit`

`hooks/hooks.json` não registra nenhum. Todo roteamento de capacidade depende de o LLM decidir invocar a skill a partir da `description`. Os filtros (`adr-filter`/`knowledge-filter`/`stack-filter`) são mais precisos que o regex do DDC, mas só rodam **quando invocados no Planning** — fora do PREVC, não há nada.

### A4 — O índice só existe em tempo de execução

O DevFlow nunca materializa o índice: ele vive no stdout do hook. Consequências:

- não é diffável em PR (uma mudança de standards não aparece no review);
- não é legível por humano sem rodar `node`;
- **não alcança os outros runtimes** — worker do AO em worktree efêmero, `omp`, OpenCode: nenhum executa o hook do Claude Code.

O DDC tem `MEMORY.md`. O DevFlow tem todos os dados (`buildContextIndex` + `loadKnowledgeIndex` + tabela de ADRs) e não os materializa.

### A5 — Nenhum orçamento para o contexto injetado

O DDC corta em 200 linhas de CLAUDE.md. O SessionStart do DevFlow empilha `DEVFLOW_CONTEXT` + `ADR_GUARDRAILS` + índice de standards/stacks + índice de knowledge + instincts + estado do PREVC, sem teto. **Nesta sessão o `additionalContext` do hook foi persistido em disco por exceder o limite de inline: 21,5 KB.** É o custo fixo de todo turn inicial.

### A6 — As camadas DDC estão vazias no próprio repo

`business/`, `product/` e `operations/` não existem em `.context/`; zero docs com `type: knowledge`. `print-knowledge-index.mjs` retorna vazio. O subsistema de índice de knowledge nunca é exercitado no repo que o produz — os bugs A1/A2 sobreviveram exatamente por isso.

---

## 4. Recomendações, por relação custo/benefício

| # | Ação | Origem | Custo |
|---|---|---|---|
| **R1** | `edit-nudge` usar `loadStandardsMerged` | bug A1 | trivial — 1 linha + teste |
| **R2** | Pointers do render derivarem de `contextPaths()` | bug A2 | trivial |
| **R3** | Rodapé de ponteiro em todo std default: "Especialização deste projeto: `.context/engineering/standards/<id>.md` · Justificado por: ADR-00X" | DDC §1.2 | baixo — gerar no render, não no `.md` (evita drift) |
| **R4** | Materializar `.context/INDEX.md` gerado (standards + knowledge + ADRs + stacks), commitado, regenerado no `context-sync` | DDC §1.3 (`MEMORY.md`) | médio — dados já existem; resolve A4 e o multi-runtime |
| **R5** | Orçamento de contexto no SessionStart: teto + corte por prioridade + aviso quando estourar | DDC §1.1 (`check-claude-md-size`) | médio — precisa definir a ordem de prioridade |
| **R6** | `applyTo` (glob) no frontmatter de knowledge, alinhando ao vocabulário de standards | DDC §1.4 (`paths:`) | médio — unifica ativação dos 3 subsistemas |
| **R7** | Hook `UserPromptSubmit` leve que dispare os filtros existentes fora do Planning | DDC §1.5 | alto — risco de ruído; avaliar depois de R1–R4 |

**R1 e R2 são correções de defeito**, não features: hoje o índice promete 26 standards, o linter cobra 19 e a injeção entrega 0. Fazem parte do trilho normal de bugfix.

**R3 e R4 são a lição real do DDC.** O DDC acertou que o índice precisa ser *um artefato*, não *um efeito colateral de execução* — e que a aresta entre a camada genérica e a específica do projeto precisa estar **escrita**, não inferida. O DevFlow acertou que o índice precisa ser *derivado*, não escrito à mão. As duas coisas são compatíveis: derivar e materializar.
