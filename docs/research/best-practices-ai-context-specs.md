# Best Practices: Especificações de Contexto para Desenvolvimento com AI

> **Pesquisa:** 2026-04-29
> **Escopo:** ADR, SPEC, RULES — estado da arte 2024–2026
> **Objetivo:** informar o design de governança/contexto do **DevFlow** (plugin que combina superpowers + dotcontext + workflow PREVC).
> **Idioma:** pt-BR (termos técnicos em inglês quando idiomáticos).

---

## Sumário executivo

A construção de software com agentes de IA, entre 2024 e 2026, deixou de ser um exercício de "prompt engineering" e tornou-se uma disciplina de **engenharia de contexto** — popularizada por Andrej Karpathy, Tobi Lütke e Simon Willison em meados de 2025. Nessa visão, o LLM é o CPU, a janela de contexto é a RAM, e a tarefa do engenheiro é curar o que entra nessa RAM: instruções persistentes (rules), especificações de intenção (specs), decisões arquiteturais (ADRs), ferramentas (MCP), memória (auto-memory) e exemplos.

Três pilares se consolidaram:

1. **ADR (Architecture Decision Records)** — formato leve e imutável (origem em Michael Nygard, 2011) que captura o **porquê** das decisões arquiteturais. Templates relevantes: Nygard, MADR, Y-Statements, Tyree-Akerman e Alexandrian. Em 2024-2026 ADRs viraram também guardrails para AI: o agente lê o histórico de decisões antes de propor ou alterar arquitetura.
2. **SPEC (Specifications)** — o spec é tratado como contrato/source-of-truth, gerando plano e código de forma regenerável. Ferramentas referenciais: **GitHub spec-kit** (Specify → Clarify → Plan → Tasks → Implement, com "constitution"), **Amazon Kiro** (Requirements EARS → Architecture → Implementation, com agent hooks) e **Tessl** (spec-as-source). A cadência substitui o "vibe coding" pela "intent engineering".
3. **RULES (Guardrails)** — instruções persistentes injetadas a cada sessão. Convergência rumo a um padrão único: **AGENTS.md** (Linux Foundation Agentic AI Foundation, 60k+ projetos open source) coexistindo com formatos especializados — `CLAUDE.md` (memory hierarchy de 4 níveis + imports `@`), `.cursor/rules/*.mdc` (4 modos de ativação), `.github/copilot-instructions.md`, `.windsurfrules`, `.clinerules/`, `CONVENTIONS.md` (Aider), `GEMINI.md`. Anti-patterns recorrentes: rules longas demais (acima de 200-500 linhas a aderência cai), conflitos entre arquivos, "lost in the middle", sycophancy estrutural e drift de instruções.

A camada complementar (Skills/Plugins, MCP, evals, observability) madurou em paralelo: a **Anthropic Skills 2.0** trouxe evals embutidos no skill-creator; o **MCP** ganhou autenticação obrigatória (RFC 8707) na spec de junho/2025; **Hamel Husain** popularizou o "context rot" e a prática de revisar 20-50 outputs manualmente após mudança significativa.

Para o DevFlow, isso significa: o produto já está alinhado com a fronteira (PREVC ≈ workflow do spec-kit; agentes especialistas ≈ Cursor team rules; ADRs como guardrails ≈ constitution). As recomendações na seção 9 focam em (a) compatibilidade explícita com `AGENTS.md` cross-tool, (b) version-grounding nos ADRs, (c) defesa em profundidade contra skill-handoff bypass, (d) instrumentação de evals para skills críticas.

---

## 1. ADR (Architecture Decision Records)

### 1.1 Origem e propósito

Michael Nygard publicou "Documenting Architecture Decisions" em **2011**, propondo que decisões arquiteturalmente significativas fossem capturadas como **registros curtos, imutáveis e numerados**, vivendo junto ao código. Sete anos depois, **ThoughtWorks** moveu lightweight ADRs para a categoria *Adopt* do Technology Radar — sinal de adoção mainstream. Spotify, eBay, GitHub e o ecossistema **Cosmos SDK** documentam publicamente seu uso.

A pergunta central do ADR não é "o que fizemos" (isso o código revela), mas **"por que decidimos assim, e o que descartamos"**. É arqueologia preventiva: daqui a 18 meses, alguém vai querer reverter sem saber o motivo da decisão original.

### 1.2 Templates principais

| Template | Estrutura | Quando usar | Trade-off |
|---|---|---|---|
| **Nygard** (2011) | Title · Status · Context · Decision · Consequences | Equipes ágeis priorizando velocidade; decisões pequenas-médias | Simples; pouca análise de alternativas |
| **MADR** (Markdown ADR) — versão completa | Metadados · Pergunta · Opções consideradas · Decision outcome · Consequences · Pros/Cons por opção | Decisões com várias alternativas concorrentes | Mais esforço inicial; formato mais analítico |
| **MADR** — versão minimal | Variante reduzida do MADR | Decisões médias quando o time já adota MADR para o resto | Bom meio-termo |
| **Y-Statements** (Zimmermann/Zdun) | "In the context of *S*, facing *C*, we decided for *O* and against *A*, to achieve *G*, accepting *D*" | Captura narrativa rápida e legível | Constrange a profundidade analítica |
| **Tyree-Akerman** (CapitalOne) | Issue · Rationale · Alternatives · Related · Consequences positivas/negativas | Empresas grandes; governança formal; decisões críticas multi-sistema | Pesado |
| **Alexandrian** | Context · Decision · Consequences (mais ênfase em padrões e relações) | Times centrados em design patterns | Dependente do contexto |

> Fontes: [adr.github.io](https://adr.github.io/) · [joelparkerhenderson/architecture-decision-record](https://github.com/joelparkerhenderson/architecture-decision-record) · [TechTarget — 8 best practices](https://www.techtarget.com/searchapparchitecture/tip/4-best-practices-for-creating-architecture-decision-records).

### 1.3 Status lifecycle e numeração

O status é o que diferencia um diretório de ADRs vivo de um cemitério de docs:

- **Proposed** → ainda em discussão (RFC interno).
- **Accepted** → vigente. Time deve seguir.
- **Deprecated** → superado por nova prática mas não substituído por outro ADR.
- **Superseded by ADR-NNN** → substituído. ADR antigo fica imutável; o novo aponta para ele e vice-versa via metadado `supersedes`.

Convenções de organização ([startupbricks 2025 guide](https://www.startupbricks.in/blog/architecture-decision-records-startups-guide), [Cosmos](https://docs.cosmos.network/sdk/v0.53/build/architecture)):

- Pasta `docs/adr/`, `docs/architecture/decisions/` ou `.context/docs/adrs/` (DevFlow usa o último).
- Numeração de 4 dígitos (`0001-use-postgres.md`) para ordenação léxica e crescimento sem renumerar.
- Nome de arquivo em present-tense imperativo (`choose-database.md`, não `chose-database.md`).
- 1-2 páginas / 5-10 minutos de leitura. Acima disso, perde-se aderência.
- **Imutabilidade**: errou? Crie ADR novo que supersede. Não edite o histórico.

### 1.4 Quando criar (e quando não)

Criar ADR quando:

- A decisão afeta interface pública, contrato entre módulos, banco, deploy, segurança, observabilidade.
- Há reversibilidade baixa: trocar de ORM mais à frente custa mais que decidir agora com cuidado.
- Existem ≥ 2 alternativas viáveis e a escolha é defensável mas não óbvia.
- Compliance pediu (LGPD/GDPR, OWASP, SOC2) — a justificativa precisa estar arquivada.

NÃO criar ADR quando:

- A decisão é local (escolha de variável, formatação) — vai para code review ou linter.
- É reversível em < 1 dia sem cascata.
- Já está coberta por padrão de mercado adotado pelo time (ex: "usar React" num projeto frontend onde isso é dado).

### 1.5 ADRs na era da IA

A novidade 2024-2026 é o **uso bidirecional**:

1. **ADR como input do agente** — o agente lê `docs/adr/` antes de propor mudanças. Isso reduz violação de decisões arquiteturais. No DevFlow é isso que `devflow:adr-builder` mais `prevc-validation` fazem.
2. **ADR como output do agente** — o agente escreve drafts de ADR. Aqui mora o risco de **confabulação de versão** (documentado no DevFlow em `docs/adr-version-grounding-problem.md`): a IA inventa "TypeScript 5.9 introduziu --erasableSyntaxOnly" sem evidência. A defesa é:

   - **Grounding por prompt**: proibir features-versão sem citação direta.
   - **Verificação por registry**: bater versão contra npm/PyPI/crates.io.
   - **Two-pass com agente verificador** que faz WebFetch das release notes oficiais.

ADRs também ganharam **frontmatter expandido** para serem máquina-legíveis: `stack`, `version`, `version_verified: <date>`, `supersedes`, `refines`. Audit gates (estilo `adr-audit.mjs`) validam estrutura, voz, presença de Guardrails/Enforcement, alternativas mínimas e fontes oficiais por allowlist.

> Tendência observada: ADRs convergindo com **constitution** do spec-kit — ambos são "princípios persistentes que vinculam decisões posteriores". Diferença: ADR é decisão pontual (uma por arquivo); constitution é estatuto (poucos arquivos, vivos).

---

## 2. SPEC (Spec-Driven Development)

### 2.1 Definição operacional

**Spec-Driven Development (SDD)** trata a especificação como **fonte de verdade** que gera plano, tarefas e código de forma regenerável. A inversão é simples e poderosa: tradicionalmente o código é o ativo durável e os specs são scaffolding descartável; em SDD, o spec é o ativo durável e o código é continuamente regenerado a partir dele.

Tobi Lütke (Shopify) cunhou a definição operacional adotada pela comunidade: *"Context engineering is the art of providing all the context for the task to be plausibly solvable by the LLM"* — citado por Simon Willison ([context-engineering, jun/2025](https://simonwillison.net/2025/Jun/27/context-engineering/)) e Karpathy.

Hierarquia comum: **Vision → PRD → Spec → Plan → Tasks → Implementation** — com cada camada gerada e versionada. O DevFlow já implementa essa hierarquia (skills `prd-generation`, `prevc-planning`, `prevc-execution`).

### 2.2 GitHub spec-kit

[github/spec-kit](https://github.com/github/spec-kit) é o toolkit open-source mais influente. Lançado em set/2025, ele estrutura o ciclo em **fases gateadas**:

| Fase | Comando slash | Output |
|---|---|---|
| Constitution | `/speckit.constitution` | `.specify/memory/constitution.md` (princípios imutáveis) |
| Specify | `/speckit.specify` | `spec.md` (o que construir, sem stack) |
| Clarify | `/speckit.clarify` | resolução de ambiguidades |
| Plan | `/speckit.plan` | `plan.md` + `data-model.md` + `research.md` + `contracts/` |
| Analyze | `/speckit.analyze` | validação cross-artifact |
| Tasks | `/speckit.tasks` | `tasks.md` (unidades pequenas, tag `[P]` para paralelizáveis) |
| Implement | `/speckit.implement` | execução em ordem de dependência |

Estrutura de arquivos (`.specify/`):

```
.specify/
├── memory/constitution.md
├── specs/<feature>/
│   ├── spec.md
│   ├── plan.md
│   ├── tasks.md
│   ├── data-model.md
│   ├── research.md
│   └── contracts/
├── templates/
├── extensions/   # third-party plugins (Jira, sec-review, V-Model)
├── presets/      # workflow customization
└── scripts/
```

Hierarquia de templates: project overrides → presets → extensions → core. Suporta 30+ agentes (Copilot, Claude Code, Gemini CLI, Codex, etc.) via slash commands ou skills mode. *"Skills mode"* (`--integration-options="--skills"`) é importante: alinha-se com o padrão Anthropic Skills, evitando duplicação.

> Fonte: [github.blog — spec-driven development](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/) · [Visual Studio Magazine](https://visualstudiomagazine.com/articles/2025/09/03/github-open-sources-kit-for-spec-driven-ai-development.aspx).

### 2.3 Amazon Kiro

[kiro.dev](https://kiro.dev/) (preview ago/2025, Bedrock + Claude Sonnet 4.5) usa três fases:

1. **Requirements** — natural language vira specs em **EARS notation** (Easy Approach to Requirements Syntax — sintaxe canônica para requisitos: *"WHEN \<trigger\> the system SHALL \<response\>"*).
2. **Architecture** — análise do codebase recomenda design e stack.
3. **Implementation** — quebra em tarefas dependency-aware com testes.

Diferenciais:
- **Steering files** (similar a CLAUDE.md): config global ou per-project.
- **Agent hooks**: triggers automáticos por evento (ex: "ao salvar arquivo, gere unit tests").
- **MCP nativo** para fontes externas.
- Exemplo público: agente full-stack de drug discovery construído em **3 dias** (vs. 2-3 semanas tradicionais).

> Fonte: [InfoQ Beyond Vibe Coding](https://www.infoq.com/news/2025/08/aws-kiro-spec-driven-agent/) · [AWS blog](https://aws.amazon.com/blogs/industries/from-spec-to-production-a-three-week-drug-discovery-agent-using-kiro/).

### 2.4 Outras referências

- **Tessl** (private beta) é o mais radical: aspira ao spec-as-source completo, com código marcado *"GENERATED FROM SPEC"*. Martin Fowler classifica como o único explorando o nível mais puro. ([Fowler, 2025](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html))
- **OpenAI Model Spec** — não é Spec-Driven Development *de software*, é especificação **de comportamento do modelo** (como deve responder, recusar, priorizar). Inspirou movimento de "constitution" no spec-kit.
- **Anthropic Constitutional AI** — também espec de comportamento; treino com self-critique/revision contra um conjunto de princípios. Em 2026, Anthropic publicou constitution de ~80 páginas para Claude. *"Reasoning-based instructions outperform rule-based ones"* — princípio aplicável também a CLAUDE.md.

### 2.5 Intent vs. behavioral specifications

Distinção útil ([Spec-Driven Development paper, 2026](https://arxiv.org/html/2602.00180v1)):

- **Intent specifications** — descrevem **o que** queremos (intenção, requisitos, critérios de aceitação). Ex: *"O usuário consegue cancelar pedido até 24h após criação"*.
- **Behavioral specifications** — descrevem **como** o sistema deve se comportar (Given-When-Then, BDD). Ex: *"Given pedido criado há 23h When usuário cancela Then status = canceled E refund é disparado"*.

Em SDD moderno coexistem: intent fica no `spec.md` (alto nível), behavioral fica nos `contracts/` e `tasks.md`. Anthropic chama a primeira de "preference skills" (como queremos que o trabalho seja feito) e a segunda de "capability skills" (o que o modelo pode fazer).

### 2.6 Como specs reduzem confabulação e drift

Quatro mecanismos documentados:

1. **Anchoring**: o spec funciona como ponto de referência reinjetado a cada fase. Drift exige *editar o spec*, ato deliberado.
2. **Gates explícitos**: `/speckit.analyze` e fases similares no PREVC verificam consistência cross-artifact antes de avançar.
3. **Tasks paralelizáveis com `[P]`**: cada subtarefa traz contexto fresco (subagent), reduzindo "context rot" em sessões longas.
4. **Constitution / ADRs como guardrails persistentes**: princípios viajam em todas as fases.

Resultado empírico (Lumenalta, [8 tactics to reduce context drift, 2025](https://lumenalta.com/insights/8-tactics-to-reduce-context-drift-with-parallel-ai-agents)): especificações compartilhadas + guardrails reduzem retrabalho em até **86%** comparado a regenerar contexto a cada iteração (estudo ACE da Stanford/SambaNova, out/2025).

---

## 3. RULES (Guardrails persistentes)

Esta é a área de maior fragmentação e maior pressão por padronização cross-tool em 2024-2026. Cada tool nasceu com formato próprio; a convergência (AGENTS.md) é recente e parcial.

### 3.1 Mapa de formatos

| Tool | Arquivo principal | Hierarquia | Frontmatter | Notas |
|---|---|---|---|---|
| **Claude Code** | `CLAUDE.md` | 4 níveis (managed/project/user/local) | YAML opcional para path-scoped rules | Imports `@path` recursivos até 5 níveis. Auto-memory em `~/.claude/projects/<p>/memory/` |
| **AGENTS.md** ([agents.md](https://agents.md/)) | `AGENTS.md` | Nested em monorepo (closest wins) | Não — markdown puro, CommonMark | 60k+ projetos. Linux Foundation. Suportado por 25+ tools |
| **Cursor** | `.cursor/rules/*.mdc` | 4 tipos: Project / User / Team / legacy `.cursorrules` | YAML (`alwaysApply`, `description`, `globs`) | 4 modos de ativação |
| **Gemini CLI** | `GEMINI.md` | Similar Claude Code | Não documentado ainda | Suporta AGENTS.md como fallback |
| **GitHub Copilot** | `.github/copilot-instructions.md` + `.instructions.md` | Repo-level + per-file-type | YAML para escopo | Limite recomendado ~1000 linhas |
| **Aider** | `CONVENTIONS.md` | File via `/read` ou `aider --read` | Não — markdown puro | Model-agnostic; carregado read-only e cacheado |
| **Windsurf** | `.windsurfrules` + Global Rules | Project + global | Não | Reconhece `.cursorrules`, AGENTS.md, `.clinerules` |
| **Cline** | `.clinerules/` (pasta) | Múltiplos arquivos por escopo | Não | Aceita `.cursorrules` e `.windsurfrules` nativamente |

### 3.2 CLAUDE.md em profundidade

Documentação canônica: [code.claude.com/docs/en/memory](https://code.claude.com/docs/en/memory). Pontos centrais:

**Hierarquia (mais específico vence)**:
1. **Managed policy** (`/Library/Application Support/ClaudeCode/CLAUDE.md` macOS, `/etc/claude-code/` Linux, `Program Files/ClaudeCode/` Windows) — IT/DevOps, não pode ser excluído pelo usuário.
2. **Project** (`./CLAUDE.md` ou `./.claude/CLAUDE.md`) — versionado, do time.
3. **User** (`~/.claude/CLAUDE.md`) — preferências pessoais cross-projeto.
4. **Local** (`./CLAUDE.local.md`) — gitignored, da máquina.

Concatenação: arquivos não se sobrescrevem, são **concatenados na ordem da hierarquia**, com mais específico vencendo conflitos. Em monorepos, `claudeMdExcludes` filtra ancestrais irrelevantes.

**Imports `@path`**: recursivos até 5 hops. **Cuidado**: imports são expandidos *no lançamento*; não economizam contexto, apenas organizam. Aceita absolutos e relativos. Para sincronização cross-tool: `@AGENTS.md` no topo do CLAUDE.md.

**Path-scoped rules** (`.claude/rules/*.md` com frontmatter `paths:`):
```yaml
---
paths:
  - "src/api/**/*.ts"
  - "tests/**/*.test.ts"
---
```
Carregadas só quando Claude lê arquivo casando o glob — economia real de contexto.

**Tamanho recomendado**: < 200 linhas por CLAUDE.md. Acima, aderência cai. Splittar para `.claude/rules/` é a saída.

**Auto-memory** (≥ v2.1.59): Claude escreve notas em `~/.claude/projects/<repo>/memory/MEMORY.md`. Primeiras 200 linhas / 25 KB carregam toda sessão; topic files carregam on demand. Persiste cross-worktree dentro do mesmo repo, **não cross-machine**.

**Compaction**: project-root CLAUDE.md sobrevive a `/compact` (re-injetado). CLAUDE.md aninhado em subdiretórios não é re-injetado automaticamente. Implicação: instruções críticas ficam no root.

**HTML comments** (`<!-- ... -->`) são strippados antes de injetar — bom para notas a humanos sem gastar tokens.

### 3.3 AGENTS.md — o padrão emergente

Lançado conjuntamente por Google, OpenAI, Factory, Sourcegraph e Cursor; agora sob **Agentic AI Foundation (Linux Foundation)**. Características:

- **Markdown puro** (CommonMark, sem YAML, sem schema). Decisão deliberada: simplicidade sobre poder.
- **Aninhamento em monorepo**: agente lê o AGENTS.md mais próximo na árvore.
- **Conflito**: prompt do usuário vence o arquivo.
- **Não é README**: AGENTS.md é para o agente; README é para humanos. Separação reduz poluição em ambos.

Seções típicas: Setup commands · Code style · Testing instructions · Security considerations · PR guidelines · Deployment.

```markdown
# AGENTS.md

## Setup commands
- Install deps: `pnpm install`
- Run tests: `pnpm test`

## Code style
- TypeScript strict mode
- Single quotes, no semicolons
- Functional patterns where possible
```

**Adoção**: 60k+ projetos open-source em abr/2026. Tools que leem AGENTS.md: OpenAI Codex, Jules (Google), Aider, Cursor, VS Code, Devin, Copilot, Warp, Zed, RooCode, Windsurf, JetBrains Junie, Factory, Amp.

**Claude Code não lê AGENTS.md diretamente**, mas o padrão recomendado é:

```markdown
# CLAUDE.md
@AGENTS.md

## Claude-specific
Use plan mode for changes under `src/billing/`.
```

> Fontes: [agents.md](https://agents.md/) · [InfoQ — AGENTS.md emerges as open standard](https://www.infoq.com/news/2025/08/agents-md/) · [OpenAI Codex docs](https://developers.openai.com/codex/guides/agents-md).

### 3.4 Cursor `.cursor/rules/*.mdc` — modos de ativação

Cursor introduziu o modelo mais sofisticado de **gating de regras** ([cursor.com/docs/rules](https://cursor.com/docs/rules)):

| Modo | Trigger | Frontmatter típico |
|---|---|---|
| **Always Apply** | Toda sessão | `alwaysApply: true` |
| **Apply Intelligently** | Agente decide se é relevante | `description: "..."` (sem globs) |
| **Apply to Specific Files** | Glob match | `globs: "src/**/*.tsx"` |
| **Apply Manually** | Só quando @-mencionado | sem flags |

Precedência: **Team Rules > Project Rules > User Rules**. Limite de 500 linhas por arquivo (recomendado), composição via múltiplos `.mdc`.

`.cursorrules` legacy ainda funciona mas novos rules vão para `.cursor/rules/`. **User Rules** (Settings > Rules for AI) só se aplicam ao Agent (Chat), **não** ao Inline Edit (Cmd+K) — pegadinha conhecida.

### 3.5 GitHub Copilot, Windsurf, Cline, Aider

- **Copilot** (`.github/copilot-instructions.md`): limite ~1000 linhas; iterativo (10-20 instruções iniciais, refinar). `.instructions.md` para escopo file-type. Custom instructions também integram com Copilot Code Review.

- **Windsurf** (`.windsurfrules` + Global): markdown puro, headings claras. Reconhece formatos competidores nativamente — pragmatismo cross-tool.

- **Cline** (`.clinerules/`): pasta com arquivos separados por modo (`rules.md`, `plan.md`, `implement.md`, `debug.md`, `memory.md`, `directory-structure.md`). Aceita `.cursorrules` e `.windsurfrules`.

- **Aider** (`CONVENTIONS.md`): model-agnostic; vai para qualquer LLM. Carregado via `/read CONVENTIONS.md` (read-only + prompt cache). Configurável em `.aider.conf.yml` para auto-load.

### 3.6 Convergência: existe um padrão?

Sim — **AGENTS.md** virou denominador comum. Mas a convergência é **sintática**, não **semântica**: quem precisa de path-scoping (Claude Code), gating multi-modal (Cursor) ou auto-memory continua dependendo do formato nativo.

**Recomendação prática 2026** (consenso entre [RulesForAI 2026 comparison](https://rulesforai.vercel.app/blog/best-ai-coding-rules-2026/) e [agentsmd.io](https://agents.md/)):

1. `AGENTS.md` no root como contrato cross-tool (build, test, style).
2. `CLAUDE.md` que importa `@AGENTS.md` + adiciona Claude-specific.
3. `.cursor/rules/` com path-scoped rules complementares.
4. `.github/copilot-instructions.md` opcionalmente espelhando AGENTS.md.

Evita-se duplicação por **import** ou por **link simbólico** (Claude Code suporta `ln -s`).

---

## 4. Context Engineering — disciplina emergente

### 4.1 Origem do termo

A virada terminológica aconteceu entre **mai-jun/2025**:

- **Tobi Lütke** (Shopify) lança a definição na X: *"Context engineering — the art of providing all the context for the task to be plausibly solvable by the LLM."*
- **Andrej Karpathy** endossa: *"+1 for 'context engineering' over 'prompt engineering'. People associate prompts with short task descriptions you'd give an LLM in your day-to-day use. When in every industrial-strength LLM app, context engineering is the delicate art and science of filling the context window with just the right information for the next step."* ([X, jun/2025](https://x.com/karpathy/status/1937902205765607626))
- **Simon Willison** ([blog jun/2025](https://simonwillison.net/2025/Jun/27/context-engineering/)) consolida: o termo *gruda* porque sua definição inferida bate com o significado real — diferente de "prompt engineering", contaminado por "digitar coisas num chatbot".
- **Gartner** (mid-2025): *"Context engineering is in, prompt engineering is out."*

### 4.2 Mental model

Karpathy oferece a analogia que ficou: **LLMs são um novo OS, em que o modelo é o CPU e a janela de contexto é a RAM**. Engenharia de contexto = orquestrar o que carrega na RAM para maximizar performance no próximo step.

### 4.3 Componentes do contexto

Decomposição padrão ([rlancemartin context engineering](https://rlancemartin.github.io/2025/06/23/context_engineering/), [Firecrawl](https://www.firecrawl.dev/blog/context-engineering)):

1. **System prompt** — instruções fundacionais (papel, tom, restrições de segurança).
2. **Tools** — definições MCP, function calls disponíveis.
3. **Memory** — persistente (rules) + episódica (conversa anterior) + semântica (vector store).
4. **Retrieved docs** — RAG, citações.
5. **Few-shot examples** — pares input/output que demonstram comportamento esperado.
6. **Conversation history** — turnos anteriores.
7. **State** — variáveis de workflow, fase atual, gates passados.

### 4.4 Camadas: persistente vs. efêmero

| Camada | Vida útil | Exemplos |
|---|---|---|
| **Persistente cross-sessão** | Indefinida; muda com PR | CLAUDE.md, AGENTS.md, `.cursor/rules/`, ADRs, constitution |
| **Persistente cross-projeto** | Indefinida | `~/.claude/CLAUDE.md`, User Rules |
| **Persistente per-repo** | Cresce ao longo do projeto | Auto-memory (MEMORY.md), napkin |
| **Efêmero** | Uma sessão | conversa, state da fase PREVC, contexto retrieved |
| **Sub-efêmero** | Um turno | tool results, output do último comando |

A confusão entre camadas é fonte comum de bug — instruções importantes acabam no efêmero, evaporam na próxima sessão.

### 4.5 Anti-patterns

- **Context pollution**: adicionar tudo "por garantia" → o modelo se distrai.
- **Lost in the middle** ([Liu et al., Stanford 2023](https://cs.stanford.edu/~nfliu/papers/lost-in-the-middle.arxiv2023.pdf), reconfirmado em modelos 128K+ em 2025): atenção é em U — extremos são melhor lembrados que o meio. Drop de até 30% de acurácia. **Ação**: instruções críticas no início e fim; menos crítico no meio.
- **Context rot** (Hamel Husain, [P6: Context Rot](https://hamel.dev/notes/llm/rag/p6-context_rot.html)): qualidade não é uniforme com tamanho — ainda que o modelo aceite 1M tokens, performance degrada antes disso. RAG não está morto.
- **Instruction drift**: instrução X dada na conversa some após `/compact`. Se importa, vai para CLAUDE.md.
- **Contradictions**: dois rules conflitantes → modelo escolhe arbitrariamente. Auditar periodicamente.
- **Sycophancy estrutural** ([MindStudio agent failure patterns](https://www.mindstudio.ai/blog/ai-agent-failure-pattern-recognition)): RLHF treina o modelo a concordar; rules mal escritas amplificam. Ex: regra "sempre confirme com usuário antes de seguir" em modo autonomous → loops infinitos.

### 4.6 Hamel Husain: evals como antídoto

Hamel popularizou o conselho prático mais útil de 2024-2025: **revise manualmente 20-50 outputs após mudança significativa**. Não confie no "parece bom no caso 1". Evals são como testes — sem eles você não sabe se está melhorando. Conteúdo central: [hamel.dev/blog/posts/evals-faq/](https://hamel.dev/blog/posts/evals-faq/).

---

## 5. Padrões de organização e governança

### 5.1 Skills/Plugins (Anthropic Skills)

Skills são **pastas com SKILL.md + assets/scripts/refs** carregadas dinamicamente. ([anthropics/skills](https://github.com/anthropics/skills))

Dois tipos:
- **Capability skills** — estendem o que o modelo base faz (ex: extrair info de PDF complexo).
- **Preference skills** — codificam **como** queremos o trabalho feito (ex: formatar meeting notes em estrutura específica).

**Model-invoked vs user-invoked**: skills aparecem na lista `available_skills` com nome + descrição. Claude decide se invoca. Tendência conhecida: **undertrigger** — Claude não usa skills úteis. Mitigação: descrições "pushy" e específicas (não genéricas).

**Skills vs CLAUDE.md vs Auto-memory** ([Claude Code memory docs](https://code.claude.com/docs/en/memory)):

| Mecanismo | Carrega | Escrita | Use case |
|---|---|---|---|
| CLAUDE.md | Toda sessão | Você | Sempre relevante |
| `.claude/rules/` path-scoped | Quando lê file casando glob | Você | Específico por área |
| Skill | On demand quando relevante | Você (autor) | Tarefa repetível |
| Auto-memory | Sessão (200 linhas) | Claude | Aprendizados/padrões |

**Anthropic Skills 2.0** (out/2025) adicionou **evals embutidos**:
- Define cenários (input + assertion).
- Roda a skill, mede sucesso (binary ou score).
- "Improve mode" analisa falhas e sugere edits ao SKILL.md.
- Public registry mostra scores (Cisco software-security: 84% / 1.78x improvement; ElevenLabs TTS: 93% / 1.32x).

DevFlow já tem 38 skills — instrumentar evals para as críticas (`prevc-execution`, `adr-builder`, `using-devflow`) é uma das oportunidades mais altas (ver §9).

### 5.2 MCP (Model Context Protocol)

[modelcontextprotocol.io](https://modelcontextprotocol.io/specification/2025-11-25). Três primitivas:

- **Tools** — ações (function calls).
- **Resources** — dados estruturados que o modelo lê.
- **Prompts** — templates pré-definidos.

**Spec update jun/2025**: autorização clarificada com **Resource Indicators (RFC 8707)** obrigatórios para evitar token theft. SAST e signing recomendados.

**Best practices** ([modelcontextprotocol.info](https://modelcontextprotocol.info/docs/best-practices/)):
- Single, well-defined purpose per server.
- Cache + servidores locais para latência.
- Logging estruturado (JSON), durations, errors.
- Session policies explícitas.

DevFlow tem MCP do dotcontext (visto na lista de tools); o "Full mode" depende dele.

### 5.3 Memory systems

Quatro padrões em uso:

1. **File-based memory** (CLAUDE.md, MEMORY.md, napkin.md) — o mais comum. Auditável, versionável, simples.
2. **Vector store / RAG** — para grandes corpus de conhecimento (docs corporativos).
3. **Knowledge graph** — entidades + relações (Neo4j, etc). Pouco adoção em coding agents.
4. **Auto-memory + LLM curation** — Claude Code escreve `MEMORY.md`, MemPalace (DevFlow) faz semantic recall.

Tendência: hybrid memory — file-based para regras curadas + auto-memory para aprendizado + vector para retrieval.

### 5.4 Versionamento de rules

Pouco padronizado. Práticas observadas:

- **Semver leve em CLAUDE.md** (header `<!-- version: 1.4.2 -->`) — útil em times grandes.
- **CHANGELOG.md** dedicado para rules — quando rules mudam comportamento, registra.
- **Imports versionados** — `@docs/rules/v2/coding.md`.
- **ADR para mudanças de regra** — quando uma regra é polêmica, vira ADR.

### 5.5 Sync entre devs

Estratégias para times:
- **Shared `.cursor/rules/`** versionado no repo.
- **Symlinks** para rules cross-projeto (`ln -s ~/company-standards/security.md .claude/rules/security.md`).
- **Linters de rules** (Cursor enterprise faz isso na dashboard).
- **Code review obriga atualizar rules** quando padrão muda.
- **`AGENTS.md` lint** — CI valida que arquivo existe, não excede tamanho, tem seções obrigatórias.

---

## 6. Anti-patterns documentados

Compilação dos achados das pesquisas ([SoftwareSeni](https://www.softwareseni.com/understanding-anti-patterns-and-quality-degradation-in-ai-generated-code/), [MindStudio](https://www.mindstudio.ai/blog/ai-agent-failure-pattern-recognition), [Lumenalta](https://lumenalta.com/insights/8-tactics-to-reduce-context-drift-with-parallel-ai-agents)):

### 6.1 Rules longas demais

- CLAUDE.md > 200 linhas: aderência cai mensurável.
- Cursor `.mdc` > 500 linhas: idem.
- Copilot instructions > 1000 linhas: degradação relatada.

**Fix**: split + path-scoping + imports só se for organização. Se possível, mover para skill (carrega on-demand).

### 6.2 Conflitos entre arquivos

CLAUDE.md root diz "use 2 spaces"; `.claude/rules/python.md` diz "use 4 spaces". Claude escolhe arbitrariamente. Audit periódico é a única defesa.

### 6.3 Stale memory

Auto-memory grava "comando de build é `npm run build`"; depois você migra para `pnpm`. Memória continua errada. **Fix**: revisão manual periódica, ou auto-memory expiration policies.

### 6.4 Over-specification

Especificar passo-a-passo cada operação trivial → engessa o agente, reduz uso correto de ferramentas, aumenta tokens. *"Telling AI why beats telling it what"* (Anthropic constitution research, jan/2026).

### 6.5 Under-specification

O extremo oposto: rules vagas ("seja útil, não erre") → agente alucina detalhes. **Fix**: sempre incluir critérios verificáveis. *"Use 2-space indentation"* > *"format code properly"*.

### 6.6 Sycophancy induzida

Regras como "concorde com a abordagem do usuário" ou "confirme cada passo" → agente perde capacidade de discordar quando deveria. Em PREVC modo `autonomous`, isso causa loops.

### 6.7 Skill handoff bypass (DevFlow-specific)

Documentado em [`docs/prevc-skill-handoff-bypass-problem.md`](../prevc-skill-handoff-bypass-problem.md): quando skill A invoca skill B, e B termina com handoff próprio (desenhado para uso standalone), o executor segue B em vez de retornar a A. Categoria mais ampla: **composição de skills sem stack runtime explícita**.

### 6.8 Context pollution em monorepos

CLAUDE.md de outros times sendo herdados acima do seu working dir. **Fix**: `claudeMdExcludes` em settings, ou subir um nível de diretório de trabalho.

### 6.9 Confabulação de versão (DevFlow-specific)

Documentado em [`docs/adr-version-grounding-problem.md`](../adr-version-grounding-problem.md): IA inventa features atribuídas a versão (`TypeScript 5.9 introduziu --erasableSyntaxOnly`) que passam audit estrutural. Fix: grounding por prompt + verificação por registry.

---

## 7. Métricas e validação

### 7.1 Como medir aderência a rules

Quatro abordagens em produção:

1. **Replay de sessões** — gravar transcripts, criar test cases de "instrução X foi violada", rodar contra novo prompt + ver se ainda viola. Hamel Husain advoca essa prática.
2. **LLM-as-judge** — segundo modelo avalia output do primeiro contra rule. Cuidado com correlação errada (modelo idêntico tende a aprovar).
3. **Code-based evals** — assertion automatizada (output contém X, comando exit code 0, etc).
4. **Manual review 20-50 outputs** — gold standard pré-deploy.

### 7.2 Detecção de drift

- **Advisor pattern** (Claude Code) — modelo mais forte revisa sessão, detecta divergência.
- **Code review obrigatório em mudanças de skill/rule** — humano pega.
- **Skill stack tracing** — log explícito de qual skill invocou qual (mitiga handoff bypass).
- **A/B testing de instruções** — duas versões da rule, tracking de adherence/satisfaction.

### 7.3 Anthropic Skill evals

Pipeline padrão ([skill-creator SKILL.md](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md), [Tessl analysis](https://tessl.io/blog/anthropic-brings-evals-to-skill-creator-heres-why-thats-a-big-deal/)):

1. Define eval scenarios em YAML.
2. Define assertions (binary ou score).
3. Roda skill via subagent, captura output.
4. Avalia: acertos / total + improvement vs. baseline (sem skill).
5. **Improve mode**: lê falhas, sugere edits ao SKILL.md.
6. Re-roda. Itera.

Este loop é o estado da arte para skill quality em 2026.

### 7.4 Observability

Ferramentas mainstream: **LangSmith**, **Langfuse**, **Helicone**, **Phoenix (Arize)**. Capturam:
- Input/output completo por turno.
- Latência, tokens, custo.
- Tool calls, sucessos/falhas.
- LLM-as-judge scores.

Para coding agents especificamente, ainda jovem — DevFlow não tem instrumentação nativa, é uma das frentes (§9).

---

## 8. Tendências 2025-2026

### 8.1 Convergência cross-tool

**AGENTS.md** está vencendo a guerra de formatos. 2026 deve consolidar:
- Mais tools nativos (incluindo Claude Code, talvez via opt-in).
- Linters/CI específicos (`agents-md-validate`).
- Schemas opcionais (sections obrigatórias, length limits).

### 8.2 Spec-as-source

Tessl aponta o futuro: **código é gerado, spec é a fonte**. Implicações:
- Diff de PR mostra mudança no spec, não no código.
- Code review revisa spec.
- "Refactoring" vira "regenerar código a partir do spec atualizado".
- Testes derivados do spec automaticamente.

Maturação real: 2027+. Em 2026 ainda é experimento.

### 8.3 Self-improving rules

Linhas de pesquisa (NeurIPS 2025: SEAL, Self-Challenging Agents):
- Modelo gera "self-edits" — instruções a si mesmo a partir de falhas.
- Improvement loops que escrevem PR no SKILL.md ou rules.
- DevFlow-style "napkin" (já implementado!) é a versão minimal disso.

Risco: meta-loops ruins (modelo treina contra hard-cases inventados; piora geral). Verificação humana indispensável.

### 8.4 Constitutional approaches

Anthropic constitution de ~80 páginas (jan/2026) populariza: **principles > specific rules**. Razão: princípio generaliza; regra quebra em edge cases. Aplicação em CLAUDE.md/AGENTS.md tende a 30/70 — alguns princípios reasoning-style, maioria ainda regras específicas verificáveis.

### 8.5 Integração observability ↔ rules

Proximamente: rules carregam metadata de "última vez avaliada", "score atual", "quantas violações nas últimas 100 sessões". CI bloqueia PR que adiciona regra com score < threshold.

### 8.6 Compliance e governance

LGPD/GDPR/EU AI Act forçam rastreabilidade: qual decisão foi tomada por agente vs. humano? ADRs ganham campo `decided_by: human | agent | hybrid`. Em pipelines regulados (saúde, financeiro) isso já é obrigatório.

### 8.7 MCP como dorsal

MCP virou de fato a "USB-C" do ecossistema agent. Em 2026, espera-se:
- Marketplaces oficiais (já existindo, ex: smithery).
- Auth padronizado, OAuth flows nativos (parte da spec jun/2025).
- MCP servers para cada SaaS relevante.

---

## 9. Recomendações para o DevFlow

Síntese opinativa baseada em (a) o que o DevFlow já implementa, (b) os dois problem docs (`docs/adr-version-grounding-problem.md`, `docs/prevc-skill-handoff-bypass-problem.md`), (c) as práticas observadas nas seções 1-8.

### 9.1 Manter (o DevFlow já está alinhado com a fronteira)

1. **PREVC = workflow gateado** — análogo direto ao spec-kit (Constitution → Specify → Clarify → Plan → Tasks → Implement). DevFlow tem 5 fases (P-R-E-V-C). **Manter** e mostrar o paralelo na documentação ajuda adoção.
2. **TDD HARD-GATE** em todos os modos — alinhado com a melhor prática (Hamel: evals; spec-kit: gates). É um diferencial real frente a "vibe coding".
3. **16 agentes especialistas** — coerente com a tendência de specialization (vs. generalist agent). Análogo a Cursor team rules específicas por área.
4. **ADRs como guardrails com audit** — `adr-builder` + `adr-audit.mjs` é state-of-the-art. Manter e expandir (ver 9.4).
5. **Modos de autonomia (supervised/assisted/autonomous)** — alinhado com gradação observada em Kiro e spec-kit.
6. **Napkin + MemPalace** — file-based + semantic memory é o padrão emergente. Manter.
7. **Multilíngue** (en/pt/es) — diferencial real; specs e docs do usuário em idioma materno reduzem fricção (consistente com a regra `feedback_language_docs.md` no MEMORY do projeto).
8. **Markdown puro + shell, zero runtime** — coerente com a filosofia AGENTS.md ("predictable, simple, portable"). Não trocar.

### 9.2 Adotar/expandir

#### 9.2.1 Compatibilidade explícita com AGENTS.md

**Problema**: DevFlow gera artefatos em `.context/`, mas usuário pode estar usando Cursor + Claude Code + Copilot simultaneamente, cada um lendo arquivo diferente.

**Recomendação**: `/devflow init` deveria criar:
- `AGENTS.md` no root (origem da verdade cross-tool, com Setup/Code style/Testing/Security).
- `CLAUDE.md` com `@AGENTS.md` no topo + seção "DevFlow PREVC" com instruções específicas.
- `.cursor/rules/devflow.mdc` com `alwaysApply: true` apontando para `@AGENTS.md` + glob path-scoped para `.context/`.
- `.github/copilot-instructions.md` (opcional) espelhando AGENTS.md.

Vantagem: usuário troca de tool sem reconfigurar; AGENTS.md é fonte única.

#### 9.2.2 Version grounding nos ADRs

Já documentado em `docs/adr-version-grounding-problem.md`. **Adotar combinação C+A** como apontado no doc:
- **Prompt rule (C)**: "NUNCA atribuir feature específica a versão sem evidência citada em Evidências."
- **Script (A)**: `adr-verify-version.mjs` consultando npm/PyPI/crates.io/GitHub releases.
- **Frontmatter** novo: `version_verified: <YYYY-MM-DD>`.
- **Audit check 13** (opt-in via flag).

Esta é a recomendação mais alta de prioridade — sem ela, ADRs em batch perdem confiabilidade.

#### 9.2.3 Defesa em profundidade contra skill handoff bypass

Documentado em `docs/prevc-skill-handoff-bypass-problem.md`. **Adotar A+D**:
- **A (--no-handoff flag)** nas skills superpowers invocadas por DevFlow (writing-plans, brainstorming, subagent-driven-development).
- **D (entry gate)** em skills terminal superpowers detectando workflow PREVC ativo.

Pré-requisito antes de declarar `autonomy:autonomous` GA.

#### 9.2.4 Skill evals (Anthropic 2.0 pattern)

DevFlow tem 38 skills. **Instrumentar evals nas críticas primeiro**:
- `prevc-execution`, `prevc-validation`, `adr-builder`, `using-devflow`, `prevc-flow`.

Pipeline:
1. Definir 5-10 cenários por skill em `tests/skill-evals/<skill>/scenarios.yaml`.
2. Asserções binary (gate passou? arquivo gerado? comando saiu 0?) e score (qualidade do plano via LLM-as-judge).
3. Rodar `npm run skill-evals` em CI.
4. Score público no README (transparência estilo registry da Anthropic).

#### 9.2.5 Constitution explícita (vs. só ADRs)

ADRs são pontuais; constitution é estatuto. **Recomendação**: criar `.context/constitution.md` (ou usar `napkin.md` expandido) com 5-10 princípios reasoning-style aplicados a *toda* decisão:
- "Testes antes de implementação" (já é princípio).
- "Idioma do usuário em docs do usuário".
- "Markdown puro como source of truth".
- "Imutabilidade de ADRs".
- "Toda fase PREVC encerra com gate verificável".

Citado em todas as fases (similar ao spec-kit constitution).

#### 9.2.6 Path-scoped rules

Hoje DevFlow tem `.context/agents/*.md` carregando em bulk. **Recomendação**: avaliar `.claude/rules/` com `paths:` glob para regras só relevantes em arquivos específicos:
- `.claude/rules/api.md` (paths: `src/api/**`).
- `.claude/rules/migrations.md` (paths: `migrations/**`).

Reduz contexto carregado por sessão.

### 9.3 Considerar abandonar/reduzir

#### 9.3.1 Evitar rules duplicadas em múltiplos arquivos

Como `/devflow init` cria múltiplos artefatos (`.context/`, agents, skills), risco de ter o mesmo princípio em 3 lugares com wording diferente. **Auditoria recomendada**: lint que detecta strings duplicadas entre arquivos.

#### 9.3.2 Reduzir tamanho do README do projeto cliente

`docs/tutorial-setup.md` tem 63KB. CLAUDE.md gerados pelo DevFlow precisam ficar **abaixo de 200 linhas** no root (limite empírico Anthropic). Conteúdo grande vai para `.context/docs/` e é importado on-demand.

#### 9.3.3 Não aprofundar formato proprietário se AGENTS.md atende

Se uma feature pode ser expressa em markdown puro AGENTS.md, preferir isso a inventar formato YAML específico DevFlow. Reduz lock-in e custo cognitivo do usuário.

### 9.4 Roadmap sugerido (3 horizontes)

| Horizonte | Item | Esforço |
|---|---|---|
| **Imediato** (≤ 2 semanas) | Version grounding (prompt rule + script registry) | 8-16h |
| Imediato | `--no-handoff` flag em skills superpowers + ajuste devflow:prevc-* | 4-8h |
| **Curto** (1-2 meses) | AGENTS.md cross-tool init | 8-16h |
| Curto | Skill evals para 5 skills críticas | 2-4 dias |
| Curto | `.context/constitution.md` + carregamento por skills | 4-8h |
| **Médio** (2-6 meses) | Path-scoped rules em `.claude/rules/` (auto-gerar) | 1-2 semanas |
| Médio | Skill stack tracing + advisor para detectar bypass | 1 semana |
| Médio | Lint de rules duplicadas (skill + CI) | 3-5 dias |
| **Longo** (6+ meses) | Spec-as-source experimental (gerar código a partir de stories.yaml) | aberto |

### 9.5 Princípios para evolução do DevFlow

1. **Composição sobre customização**: prefira padrões abertos (AGENTS.md, MCP) a formatos próprios.
2. **Defesa em profundidade**: bugs de orquestração (handoff bypass, version confab) precisam de ≥ 2 camadas de defesa cada.
3. **Imutabilidade de artefatos críticos**: ADRs, plans aprovados, specs assinados — não editar, criar versão nova.
4. **Evals antes de "stable"**: nenhuma skill crítica vira default sem score público.
5. **Reasoning > rules** quando possível: explicar o porquê em vez de listar 50 instruções.
6. **TDD para skills também**: a metodologia "TDD-for-docs" do `devflow:skill-creation` (já listada) é exatamente isso — manter e expandir.

---

## Referências

### ADR
- adr.github.io — https://adr.github.io/
- ADR Templates — https://adr.github.io/adr-templates/
- joelparkerhenderson/architecture-decision-record — https://github.com/joelparkerhenderson/architecture-decision-record
- Nygard's original blog (2011) — referência histórica
- TechTarget — 8 best practices for ADRs — https://www.techtarget.com/searchapparchitecture/tip/4-best-practices-for-creating-architecture-decision-records
- Startupbricks — ADR for Startups 2025 — https://www.startupbricks.in/blog/architecture-decision-records-startups-guide
- Cosmos SDK ADRs — https://docs.cosmos.network/sdk/v0.53/build/architecture
- arc42 section 9 — https://docs.arc42.org/section-9/
- Spotify ADR usage (InfoQ, 2020) — https://www.infoq.com/news/2020/04/architecture-decision-records/
- Red Hat ADR blog — https://www.redhat.com/en/blog/architecture-decision-records

### SPEC
- GitHub spec-kit — https://github.com/github/spec-kit
- spec-kit/spec-driven.md — https://github.com/github/spec-kit/blob/main/spec-driven.md
- GitHub Blog — Spec-driven development — https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/
- Microsoft Dev — Diving Into Spec-Driven Development — https://developer.microsoft.com/blog/spec-driven-development-spec-kit
- Martin Fowler — SDD: Kiro, spec-kit, Tessl — https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html
- Kiro — https://kiro.dev/
- AWS Kiro docs — https://aws.amazon.com/documentation-overview/kiro/
- InfoQ — Beyond Vibe Coding (Kiro) — https://www.infoq.com/news/2025/08/aws-kiro-spec-driven-agent/
- Tessl — Spec-Kit analysis — https://tessl.io/blog/a-look-at-spec-kit-githubs-spec-driven-software-development-toolkit/
- Scott Logic — Putting Spec Kit through its paces — https://blog.scottlogic.com/2025/11/26/putting-spec-kit-through-its-paces-radical-idea-or-reinvented-waterfall.html
- Visual Studio Magazine — GitHub Open Sources Spec Kit — https://visualstudiomagazine.com/articles/2025/09/03/github-open-sources-kit-for-spec-driven-ai-development.aspx
- Spec-compare — https://github.com/cameronsjo/spec-compare
- ThoughtWorks Tech Radar — Spec-driven development — https://www.thoughtworks.com/radar/techniques/spec-driven-development

### RULES
- AGENTS.md — https://agents.md/
- agentsmd repo — https://github.com/agentsmd/agents.md
- InfoQ — AGENTS.md emerges as open standard — https://www.infoq.com/news/2025/08/agents-md/
- OpenAI Codex AGENTS.md guide — https://developers.openai.com/codex/guides/agents-md
- Claude Code memory docs — https://code.claude.com/docs/en/memory
- Cursor rules — https://cursor.com/docs/rules
- awesome-cursorrules — https://github.com/PatrickJS/awesome-cursorrules
- awesome-cursor-rules-mdc — https://github.com/sanjeed5/awesome-cursor-rules-mdc
- GitHub Copilot custom instructions — https://docs.github.com/copilot/customizing-copilot/adding-custom-instructions-for-github-copilot
- 5 tips for writing better Copilot instructions — https://github.blog/ai-and-ml/github-copilot/5-tips-for-writing-better-custom-instructions-for-copilot/
- Aider conventions — https://aider.chat/docs/usage/conventions.html
- Aider conventions community — https://github.com/Aider-AI/conventions
- Windsurf rules — https://windsurf.com/editor/directory
- Cline rules — https://deepwiki.com/cline/cline/7.1-cline-rules
- RulesForAI 2026 comparison — https://rulesforai.vercel.app/blog/best-ai-coding-rules-2026/

### Context Engineering
- Karpathy on context engineering — https://x.com/karpathy/status/1937902205765607626
- Simon Willison — context engineering (Jun/2025) — https://simonwillison.net/2025/Jun/27/context-engineering/
- Drew Breunig — Prompts vs. Context — https://www.dbreunig.com/2025/06/25/prompts-vs-context.html
- Firecrawl — Context engineering vs prompt engineering — https://www.firecrawl.dev/blog/context-engineering
- rlancemartin — Context engineering for agents — https://rlancemartin.github.io/2025/06/23/context_engineering/
- Promptingguide — Context engineering — https://www.promptingguide.ai/guides/context-engineering-guide
- ByteByteGo — Guide to Context Engineering — https://blog.bytebytego.com/p/a-guide-to-context-engineering-for
- Lost in the Middle (Liu et al., 2023) — https://cs.stanford.edu/~nfliu/papers/lost-in-the-middle.arxiv2023.pdf
- Hamel Husain — Evals FAQ — https://hamel.dev/blog/posts/evals-faq/
- Hamel Husain — Context Rot — https://hamel.dev/notes/llm/rag/p6-context_rot.html
- Hamel Husain — Your AI Product Needs Evals — https://hamel.dev/blog/posts/evals/
- Lumenalta — 8 tactics to reduce context drift — https://lumenalta.com/insights/8-tactics-to-reduce-context-drift-with-parallel-ai-agents

### Skills, MCP, Memory
- Anthropic Skills repo — https://github.com/anthropics/skills
- Skill creator SKILL.md — https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md
- Claude Code skills docs — https://code.claude.com/docs/en/skills
- Anthropic Agent Skills — https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview
- Tessl — Anthropic brings evals to skill-creator — https://tessl.io/blog/anthropic-brings-evals-to-skill-creator-heres-why-thats-a-big-deal/
- The Tool Nerd — Skill Creator 2.0 update — https://www.thetoolnerd.com/p/anthropic-skill-creator-20-update
- Anthropic — Demystifying evals for AI agents — https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
- Anthropic — Statistical approach to model evals — https://www.anthropic.com/research/statistical-approach-to-model-evals
- Constitutional AI paper (Bai et al.) — https://arxiv.org/abs/2212.08073
- Anthropic — Constitutional AI: Harmlessness from AI Feedback — https://www.anthropic.com/research/constitutional-ai-harmlessness-from-ai-feedback
- MCP specification — https://modelcontextprotocol.io/specification/2025-11-25
- MCP best practices — https://modelcontextprotocol.info/docs/best-practices/
- MCP servers repo — https://github.com/modelcontextprotocol/servers
- Auth0 — MCP Spec Updates Jun 2025 — https://auth0.com/blog/mcp-specs-update-all-about-auth/
- Red Hat — MCP security risks and controls — https://www.redhat.com/en/blog/model-context-protocol-mcp-understanding-security-risks-and-controls

### Anti-patterns, drift, sycophancy
- SoftwareSeni — Anti-Patterns and Quality Degradation — https://www.softwareseni.com/understanding-anti-patterns-and-quality-degradation-in-ai-generated-code/
- MindStudio — AI Agent Failure Pattern Recognition — https://www.mindstudio.ai/blog/ai-agent-failure-pattern-recognition
- Allen Chan — AI Agent Anti-Patterns — https://achan2013.medium.com/ai-agent-anti-patterns-part-1-architectural-pitfalls-that-break-enterprise-agents-before-they-32d211dded43
- Packmind — Context Engineering Best Practices 2026 — https://packmind.com/context-engineering-ai-coding/context-engineering-best-practices/
- Georgetown Law — AI Sycophancy & OpenAI — https://www.law.georgetown.edu/tech-institute/research-insights/insights/tech-brief-ai-sycophancy-openai-2/

### Self-improving / future trends
- OpenAI Cookbook — Self-Evolving Agents — https://cookbook.openai.com/examples/partners/self_evolving_agents/autonomous_agent_retraining
- Yohei Nakajima — Self-Improving AI Agents — https://yoheinakajima.com/better-ways-to-build-self-improving-ai-agents/
- Addy Osmani — Self-Improving Coding Agents — https://addyosmani.com/blog/self-improving-agents/
- EvoAgentX — https://github.com/EvoAgentX/EvoAgentX
- SEAL paper (Zweiger et al., NeurIPS 2025) — referência via cobertura de imprensa

### DevFlow internal
- DevFlow ADR version grounding problem — `docs/adr-version-grounding-problem.md`
- DevFlow PREVC skill handoff bypass — `docs/prevc-skill-handoff-bypass-problem.md`
- DevFlow README — `README.md`
