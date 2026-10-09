# Fontes de contexto por escopo, importadas por asset para o motor do DevFlow — Design

**Data:** 2026-10-09 · **Revisão 3** (mesmo dia)
**Workflow PREVC:** `context-engineering-nxz` · **Escala:** LARGE · **Autonomia:** autonomous
**Status:** aprovado em modo autônomo. As decisões que caberiam ao operador estão em §9 como
premissas, para revisão no PR.

> **Por que existe a revisão 2.** A revisão 1 compilava o contexto direto para `.claude/`
> (bloco gerenciado no `CLAUDE.md`, `.claude/rules/devflow-context/`, `~/.claude/` no escopo
> user). Isso criava um **segundo motor** ao lado do motor de contexto do DevFlow, que vem do
> dotcontext e já exporta para o Claude Code. O operador pediu que o motor existente prevaleça,
> sem duplicação. Na revisão 2 o importador **só escreve no `.context/`**, no formato de cada
> motor, e a entrega para o Claude Code continua com quem já a faz.
>
> **Revisão 3.** A comparação 1 a 1 das 23 regras normativas do DDC com os standards do DevFlow
> (Apêndice A, `2026-10-09-context-sources-ddc-vs-standards.md`) mostrou que "std existente →
> não tocar" estava errado: há conflitos de doutrina (envelope de erro, IDs, idioma do Zod) e o
> doc DDC deixado como knowledge on-demand praticamente não chega à sessão. A decisão passa a
> ser **por regra** (§7.5) e confirmada pelo operador. A análise dos canais de contexto da sessão
> (§7.8) acrescentou pré-requisitos de segurança e de orçamento.

---

## 1. Pedido

> Analisar o repositório de contextos que é o padrão de projeto novo da NXZ, importar esse
> contexto para o DevFlow e defini-lo como padrão. Manter a forma de fazer: contexto gerado por um
> git de contexto por company, time, projeto ou user. Melhorar a engenharia de contexto atual do
> DevFlow, que não está correta, inclusive fazendo por asset.
>
> (Correção do operador) Analisar como é feita a engenharia de contexto do DevFlow para não
> criar coisas duplicadas — deve prevalecer o motor de engenharia de contexto do DevFlow, que
> vem do dotcontext.

## 2. O que o repositório de referência faz

O repositório de referência segue o **DDC Framework v1.1.1** e separa duas coisas:

1. **`.contexts/`** é a fonte única (SSOT): 89 docs markdown com frontmatter (`title`, `type`,
   `scope`, `status`, `last_updated`, `related`) em `business/` (6), `product/` (5) e
   `engineering/{rules (18), architecture (6), practices (5), stacks/<concern>/ (25),
   contracts (8), processes (8), decisions (ADRs MADR + índice)}`.
2. **`.claude/`** só operacionaliza. Um briefing de construtor (`ddc-builder`) classifica **cada
   doc num asset** pela heurística:

| Pergunta | Asset |
|---|---|
| A LLM sempre erra sem este contexto, em qualquer task? | regra sempre-ativa |
| Erra só quando o arquivo bate um glob? | regra com escopo de arquivo |
| Precisa disto só quando o tema aparece? | skill |
| Visão/linguagem que valem em todo turno? | sempre carregado (`CLAUDE.md`) |
| Gatilho determinístico? | hook |
| Papel com escopo próprio? | agent |

Os docs-fonte de `engineering/rules/` medem de 4,7 KB a 24 KB; o repositório guarda um
**digest** curto de cada regra em `.claude/rules/<nome>.md` e o doc completo em `.contexts/`.

## 3. O motor de contexto do DevFlow hoje

**Quem escreve e quem entrega.** A SSOT do projeto é o `.context/`:

| Parte | Dono | Entrega ao Claude Code |
|---|---|---|
| `.context/docs/` | dotcontext | `sync exportRules/exportDocs` → `CLAUDE.md` (arquivo único) |
| `.context/skills/<slug>/SKILL.md` | dotcontext | `sync exportSkills` → `.claude/skills/<slug>/SKILL.md` (frontmatter reduzido a `name`/`description`) |
| `.context/agents/` | dotcontext | `sync exportAgents` → `.claude/agents/` |
| `.context/{business,product,operations}/`, knowledge de `engineering/` | DevFlow (ADR-006) | knowledge-loader (`always`) e knowledge-filter (`on-demand`) |
| `.context/engineering/standards/` | DevFlow (ADR-002/007/015) | índice, nudge por `applyTo`, linter, catraca |
| `.context/engineering/adrs/`, `stacks/` | DevFlow | guardrails de ADR; stack-filter + docs-mcp |

O DevFlow já chama o export do dotcontext na fase C (`sync({ action: "exportContext" })`). O
registro de ferramentas do dotcontext não tem alvo `.claude/rules/` para o Claude Code.

**O que está errado.**
1. **Sem fonte por escopo.** O contexto vem do bundle do plugin, de um único repositório
   standalone de standards e do `.context/` do projeto. Não existe como uma empresa, um time ou
   uma pessoa manter o próprio git de contexto e vê-lo chegar aos projetos.
2. **O formato DDC não entra em nenhum motor.** O knowledge-loader só indexa `type: knowledge`;
   um doc no formato de referência (`type: business`, `type: rules`) é invisível. Regra DDC não
   vira Standard. Arquitetura, prática, contrato, processo e stack não viram skill.
3. **Canal de entrega acima do teto.** O SessionStart injeta ~27 mil caracteres num campo (teto
   de 10 mil). Isso já tem spec própria (2026-10-08, orçamento do SessionStart) e fica fora daqui:
   o importador alimenta os motores existentes e se beneficia quando aquela correção entrar.

## 4. Fatos do dotcontext usados no desenho

Conferidos no código do `@dotcontext/cli` 1.1.1 (`shared/registry/toolRegistry.js`,
`harness/application/exchange/export/*`, `harness/domain/workflow/skills/frontmatter.js`):

- Claude Code: `rulesExport: CLAUDE.md` (single), `skillsExport: .claude/skills`,
  `agentsExport: .claude/agents`.
- `exportSkills` descobre `.context/skills/*/SKILL.md` e escreve
  `generatePortableFrontmatter(name, description)` + corpo. Arquivo de destino existente só é
  sobrescrito com `force`.
- O parser de frontmatter de skill do dotcontext lê só `name`, `description`, `phases`, `mode`,
  `disable-model-invocation`.

## 5. Objetivo e não-objetivos

**Objetivo.** O DevFlow passa a ler **repositórios git de contexto no formato DDC**, empilhados
por escopo, e a **importar cada doc para o asset certo do motor existente**: knowledge,
Standard ou skill do dotcontext. A classificação do repositório de referência vira o padrão.

**Não-objetivos desta entrega** (backlog em §10):
- Escrever qualquer coisa em `.claude/` ou no `CLAUDE.md` (é do export do dotcontext).
- Orçamento do SessionStart (spec própria).
- Atualizar o conteúdo default do plugin (stacks `node@24`/`typescript@6` → baseline novo).
- Agents (do dotcontext — ADR-008) e ADRs MADR das fontes.

## 6. Abordagens consideradas

**A. Importador para o `.context/`, entrega pelos motores existentes (escolhida).** Busca as
fontes por escopo, mescla, e escreve cada doc no formato do motor dono do asset. Nenhum caminho
novo de entrega; o export do dotcontext e os motores do DevFlow seguem como estão. Agentes:
`architect`, `backend-specialist`, `test-writer`, `security-auditor`, `documentation-writer`.

**B. Compilar direto para `.claude/` (revisão 1).** Bloco no `CLAUDE.md` e
`.claude/rules/devflow-context/`. Rejeitada: duplica o export do dotcontext e o motor de
Standards, e dois escritores no mesmo `CLAUDE.md` brigam.

**C. Estender o dotcontext com alvo `.claude/rules/`.** Seria o lugar certo para rules com
`paths`, mas é mudança no upstream. Fica no backlog; enquanto isso o motor de Standards cobre
regra com escopo de arquivo (`applyTo`).

## 7. Desenho

### 7.1 Escopos e precedência

Quatro escopos: `company` < `team` < `user` < `project`. Um doc com o mesmo caminho relativo
num escopo mais específico substitui o do mais amplo (regra "mais específico vence" do DDC).

`user` é **aditivo**: um doc de `user` só entra se nenhum outro escopo tem o mesmo caminho. Os
arquivos que ele cria vão para `.git/info/exclude` (bloco gerenciado), então ficam só na máquina
da pessoa e nunca entram no repositório.

### 7.2 Configuração

No `.context/.devflow.yaml` (parser único, ADR-011):

```yaml
context:
  sources:
    - scope: company
      repo: https://github.com/<org>/<repo-de-contexto>.git
      ref: v2026.10          # tag ou SHA recomendado; branch é aceito
      path: .contexts        # raiz DDC dentro do repositório (default: .contexts)
    - scope: team
      repo: git@github.com:<org>/<time>-context.git
      ref: main
    - scope: project
      path: .contexts        # SSOT do próprio projeto, sem repo
```

Escopo `user` em `~/.devflow/context.yaml` (lista `sources:` só com `scope: user`).

Validação fail-closed: `scope` ∈ `company|team|user|project` (`user` só no arquivo do usuário);
`repo` `https://…` (sem credencial na URL), `ssh://…`, `user@host:path` ou caminho absoluto,
nunca começa com `-`, sem `::` nem espaço; `ref` `^[A-Za-z0-9._/-]+$` sem `..` e sem `-`
inicial; `path` relativo, sem `..`, espaço ou `#`, e nunca `.context` (a fonte não pode ser o
próprio destino). Comentário inline (`\s+#.*$`) é removido antes do parse, como no resto do
parser único (ADR-011).

### 7.3 Busca e lock

`git` por `execFile` (sem shell), com `-c protocol.ext.allow=never -c protocol.fd.allow=never
-c core.hooksPath=/dev/null` e `--` antes dos posicionais. Clone sem checkout num cache
(`~/.cache/devflow/context-sources/<sha256(repo)>`); leitura por `ls-tree` + `cat-file`, só
blobs regulares `.md` (e `asset-map.yaml`). Symlink e submódulo são ignorados; nada é executado.
O ambiente passado ao `git` não herda `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`,
`GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_COMMON_DIR` nem
`GIT_NAMESPACE`; clone local usa `--no-local`. Caminho com caractere de controle é ignorado e
reportado. O SHA de cada fonte vai para `.context/context-sources.lock.json` (fontes `user`
ficam fora do lock; a chave inclui `ref`). `--frozen` usa o SHA do lock. Sem rede (`--offline`
ou fetch falhando), o sync usa **primeiro o SHA do lock** no cache — nunca a ponta do ref que
outro projeto buscou — e reporta `fromCache`. Sem cache, sai 3 sem escrever nada.

### 7.4 Classificação por asset

Mapa default em `assets/context/asset-map.yaml`, derivado da heurística do `ddc-builder`
traduzida para os assets do motor. A primeira entrada que casa vence. Os `asset-map.yaml` das
fontes (na raiz DDC) são consultados antes do default, do escopo mais específico ao mais amplo.
O frontmatter `devflow:` (em bloco, não inline) vence tudo. `MEMORY.md`, `VERSIONS.md` e
`README.md` são `none` por nome de arquivo, no código.

| Origem | Asset | Campos |
|---|---|---|
| `**/{MEMORY,VERSIONS,README}.md`, `engineering/decisions/**` | `none` | — |
| `business/{vision,glossary,compliance}`, `product/{vision,tone-of-voice,design-system,persona}` | `knowledge` | `activation: always` |
| `{business,product,operations}/**` restantes | `knowledge` | `activation: on-demand` |
| `engineering/rules/*` | `standard` | `standard`, `mode` e `applyTo` por regra (Apêndice A) |
| `engineering/practices/ai-friendly-code`, `contracts/schemas`, `processes/{commits,environments}` | `standard` | idem |
| `engineering/processes/git` | `skill` | o DevFlow governa git por `.devflow.yaml` + skill `git-strategy` (A.1 #21) |
| `engineering/{architecture,practices,contracts,processes,stacks}/**` restantes | `skill` | — |

O `standard:` de cada regra é **explícito** no mapa (não fuzzy): `validation` →
`std-runtime-validation`, `testing` → `std-test-discipline`, `api-design` →
`std-api-conventions`, `development` → `std-typescript-strict`, `commits` →
`std-commit-hygiene` etc. Regra sem `standard:` usa `std-<basename>`. Cada entrada de regra
carrega também `mode` (`manter` | `substituir-corpo` | `mesclar` | `criar`), com os valores do
Apêndice A **depois de confirmados pelo operador**; até lá o default é `mesclar` (não escreve
std, só reporta).

`applyTo` de regra com escopo de arquivo vem, em ordem: do `paths:` do digest da fonte; do mapa;
do `applyTo` do std existente. (Os digests do repositório de referência têm globs diferentes do
briefing do construtor em `caching`, `governance`, `internationalization` e
`state-management` — o digest é o que vale.)

### 7.5 Importação por asset

**knowledge** → `.context/<docRel>`, com o frontmatter do motor de knowledge
(`type: knowledge`, `layer`, `name`, `description`, `activation`, `owner`, `version`) seguido do
corpo do doc. `layer` = primeiro segmento (`business`/`product`/`operations`/`engineering`);
`name` = `<layer>-<basename>` (ex.: `business-vision`, igual aos ids da taxonomia de knowledge);
`owner` = curador da camada (orçamento de `always` mais abaixo).

**standard** → em todos os modos, o doc DDC completo entra como knowledge `engineering`,
`on-demand`, `name` derivado do caminho (ex.: `engineering-rules-security`), com
`relatedStandards: [std-…]`. O que muda por modo é o std:

| Modo | Std existe | Std não existe |
|---|---|---|
| `manter` | intocado | igual a `criar` |
| `substituir-corpo` | o **corpo** do std do projeto passa a ser o digest DDC, entre marcadores `devflow:imported`; o frontmatter (`enforcement`, `level`, `rules`, `applyTo`, `source`) fica **byte a byte** | igual a `criar` |
| `mesclar` | intocado; relatório marca `needs-merge` para o curador `engineering-context` escrever o corpo unificado | igual a `criar` |
| `criar` | intocado (std existente nunca é sobrescrito por este modo) | cria `.context/engineering/standards/std-<id>.md` |

Regras de segurança do `substituir-corpo`:
- Só age sobre std que **já é arquivo do projeto** (default materializado pela ADR-007 ou std de
  projeto). Std que só existe no bundle do plugin → não escreve; relatório marca
  `materialize-first`. O importador **nunca** cria arquivo em `machine/` nem mexe em linter: o
  gate da ADR-015 trata `machine/` novo como violação da catraca.
- Como só o corpo muda, o enforcement efetivo não enfraquece (o guard da ADR-015 só pede
  confirmação humana para mudança de nível, regra, `applyTo`, `source`, `linter` etc.). Os
  linters dos stds em conflito barram padrões que o DDC também proíbe (Apêndice A, método).
- O sync de standards da ADR-007 passa a ver esse std como `edited` e o preserva — esperado e
  reportado. Reverter = remover o bloco `devflow:imported`.

`criar` grava `id`, `description`, `version: 1.0.0`, `source: context-<scope>`, `applyTo`,
`activation` (`always` com `applyTo: ["**/*"]`; senão `on-demand`), `relatedAdrs: []`,
`weakStandardWarning: true`. Corpo: digest da fonte (`.claude/rules/<basename>.md` do repo)
ou o doc, se couber em 6.000 caracteres; senão só o knowledge e `needs-digest`.

**Por que o conteúdo da regra precisa estar no std, não só no knowledge.** O knowledge
`on-demand` só chega a uma edição quando o caminho editado contém a camada ou o nome do doc
(`knowledge-ondemand.mjs`); `engineering-rules-security` praticamente nunca casa. O que chega à
edição é o resumo do std aplicável (`pre-edit-context.mjs`). Deixar a doutrina DDC só como
knowledge significa a sessão seguir a doutrina do std default — inclusive nos conflitos.

**skill** → `.context/skills/<slug>/SKILL.md` no formato do dotcontext: frontmatter `name`,
`description` (entre aspas, ≤ 250 caracteres; vem do digest da fonte, do `description` do doc
ou de "Use quando a tarefa envolver <título>.") e corpo (digest `.claude/skills/<slug>/SKILL.md`
da fonte, ou o doc se ≤ 500 linhas, ou stub `needs-digest`). Nomes: basename sem extensão, `@` →
`-`; colisão entre skills → todos os colidentes recebem a categoria-folha como prefixo
(`database-postgres`, `contracts-postgres`). A entrega para `.claude/skills` é do
`sync exportSkills` do dotcontext.

**Imports.** Skills e knowledge aceitam `@path` no Claude Code. Linha cujo conteúdo começa com
`@` e não aponta para `.context/` é neutralizada (vira código entre crases) e reportada em
`neutralizedImports`. Uma fonte não consegue puxar `.env` ou arquivo fora do contexto.

**Digest e precedência.** O digest só é usado se vier de um escopo igual ou mais específico que
o do doc; um digest da `company` nunca reveste um doc que o `team` sobrescreveu.

**Ponteiros.** No corpo importado, `<path da fonte>/` (ex.: `@.contexts/`) vira `.context/`.
Todo arquivo gerado leva `<!-- devflow:imported scope=<escopo> doc=<caminho> -->` logo após o
frontmatter.

**Orçamento de knowledge `always`.** Corpo ≤ 2.000 caracteres (os sete docs `always` do
repositório de referência têm 0,8–1,1 KB). Acima disso entra como `on-demand` + `needs-digest`.
O campo de normas onde eles chegam tem teto de 9.000 e já está perto disso em projetos com
muitos std/ADR (§7.8).

### 7.6 Procedência e idempotência

Manifesto `.context/.context-import.json` (entradas de `user` em
`.context/.context-import.local.json`, também no exclude). Decisão por hash (`decideArtifact`
do `provenance-sync`):

| Estado | Ação |
|---|---|
| destino não existe | escreve (`added`) |
| hash igual ao novo | nada (`current`) |
| igual ao registrado (intocado) | atualiza (`updated`) |
| editado localmente | **preserva** e reporta (`edited`) |
| existe e não está no manifesto | **não sobrescreve** e reporta (`unowned`) |
| registrado mas não mais produzido | preserva e reporta (`orphan`); `--prune` remove só intocados |

Escrita contida na raiz do projeto, recusada (com motivo no relatório) se algum componente do
caminho for symlink. O bloco do `.git/info/exclude` só é reescrito com marcadores íntegros (um
BEGIN seguido de um END); marcador quebrado → não escreve e reporta.
Rodar duas vezes sem mudança nas fontes não altera nenhum arquivo.

### 7.7 Interface e integração

```
node scripts/devflow-context.mjs sync   [--project=<raiz>] [--home=<dir>] [--frozen] [--offline] [--prune] [--cache=<dir>] [--json]
node scripts/devflow-context.mjs status [--project=<raiz>] [--json]
```

Saída: fontes (escopo, SHA), ações por artefato e relatório (`needs-digest`,
`covered-by-standard`, `none`, erros). Códigos: 0 ok; 2 config inválida; 3 fonte indisponível
sem cache.

As skills `context-sync` e `project-init` rodam o `sync` quando há `context.sources` e, em
seguida, pedem ao dotcontext o export das skills
(`sync({ action: "exportSkills", preset: "claude", force: true })`) — o mesmo motor que a fase C
já usa.

### 7.8 Segurança do contexto da sessão

Como cada asset chega ao modelo, medido neste repositório em 2026-10-09:

| Canal | O que leva | Teto / moldura | Medido | Risco com a importação | Ajuste |
|---|---|---|---|---|---|
| SessionStart principal | `<KNOWLEDGE_INDEX>` (uma linha `[layer] name — description` por doc), índice de std/stack, estado do PREVC | **nenhum teto**; índice de knowledge **sem moldura** e com `description` crua | **28.342** caracteres (acima de 10 mil o modelo vê só uma prévia de 2 KB) | cada doc importado soma uma linha; a `description` vem da fonte e entra sem moldura, como se fosse do plugin | **pré-requisito:** `print-knowledge-index` passa cada campo por `inlineSafe` (sem `<`/`>`, controle, bidi; ≤ 200) e o bloco ganha teto (2.500 caracteres, com "+N docs omitidos — ver `.context/`"); o importador grava `description` já limpa |
| SessionStart normas (`session-start-norms`) | stds block/review, guardrails de ADR, knowledge `always` | 9.000, moldura com nonce + `sanitizeSnippet`, ponteiro "leia …" quando não cabe | **8.696** de 9.000 | knowledge `always` vem por último: em projeto cheio vira ponteiro | orçamento de 2.000 por doc `always` (§7.5); o relatório avisa quando o campo já passa de 80% |
| PreToolUse (edição) | resumo dos stds aplicáveis + knowledge on-demand do arquivo | 9.000, emoldurado | — | knowledge de regra quase nunca casa | regra relevante vai no std (`substituir-corpo`/`mesclar`) |
| Skills nativas (`.claude/skills`, export do dotcontext) | `name` + `description` de **toda** skill em toda sessão; corpo quando invocada | sem moldura do DevFlow (canal nativo); confiança de instrução, como `CLAUDE.md` | — | ~35 skills importadas ≈ até 8,7 KB de descrições; o export do dotcontext escreve `description:` **sem aspas** — `: ` ou indicador YAML no início quebra o frontmatter | `safeDescription` também troca `: ` por ` — ` e remove indicador YAML inicial; total de descrições importadas ≤ 8.000 caracteres (regra do construtor DDC), excedente reportado; `@` fora de `.context/` neutralizado (§7.5) |
| Assets do plugin (`assets/standards`, `assets/context/asset-map.yaml`) | defaults live-loaded em todo projeto | revisados no PR do DevFlow; corpos de std passam pela mesma moldura dos canais de hook | — | atualizar o `asset-map` no plugin muda a classificação em todos os clientes | a procedência trata: intocado atualiza, editado e órfão são preservados e reportados |

**Fronteira de confiança.** Skill nativa e `CLAUDE.md` são instrução de primeira classe para o
Claude Code: o conteúdo de uma fonte de contexto passa a ter a mesma confiança que um arquivo
versionado no projeto. Por isso: só o operador configura fontes (no `.devflow.yaml` versionado ou
no próprio HOME); `ref` fixo + lock com SHA; o diff do sync aparece no PR; nada é executado. A
moldura de dado não-confiável continua valendo nos canais de hook (normas e edição).

### 7.9 Unidades

| Arquivo | Responsabilidade |
|---|---|
| `scripts/lib/devflow-config.mjs` | `readContextSources(src)` no parser único |
| `scripts/lib/context-sources.mjs` | validar fonte, config do usuário, git sem checkout, árvore local, lock |
| `scripts/lib/context-merge.mjs` | docs/digests/mapa por camada; mescla por precedência; `user` aditivo |
| `scripts/lib/context-assets.mjs` | parse do mapa (com `mode`), classificação, nomes de skill |
| `scripts/lib/context-import.mjs` | render knowledge/std/skill, modos de std, plano de importação, procedência, exclude do git, orçamentos |
| `scripts/lib/print-knowledge-index.mjs` | **pré-requisito:** campos com `inlineSafe` e teto do bloco |
| `scripts/devflow-context.mjs` | CLI |
| `assets/context/asset-map.yaml` | classificação default, com `mode` por regra |

## 8. Testes (TDD)

- **Unit:** validação de fonte; leitura do bloco `context:`; mesclagem e precedência (`user`
  aditivo); classificação (frontmatter > mapa da fonte > default > none); nomes e colisões;
  render de knowledge/std/skill (frontmatter de cada motor, reescrita de ponteiro, orçamento →
  `needs-digest`, digest da fonte); modos de std (`manter` não toca; `substituir-corpo` troca só o
  corpo e preserva o frontmatter byte a byte; `substituir-corpo` sem std no projeto →
  `materialize-first` e nada escrito; `mesclar` → `needs-merge` e nada escrito; `criar` nunca
  sobrescreve); `description` com `: `, aspas, `<`/`>` e controle sai limpa e sobrevive ao
  frontmatter portátil do dotcontext (escrito sem aspas); teto de descrições de skill; orçamento
  de knowledge `always` (2.000); procedência
  (`added`/`current`/`updated`/`edited`/`unowned`/`orphan`/`pruned`/`refused`); bloco no
  `.git/info/exclude`.
- **Integração com os motores:** o doc importado aparece em `loadKnowledgeIndex`; o std criado
  aparece em `loadStandardsMerged`; o std com `substituir-corpo` mantém `enforcement.linter` e
  nível, e o `pre-edit-context` entrega o corpo DDC na edição; `<KNOWLEDGE_INDEX>` com
  `description` hostil sai sanitizado e dentro do teto; a skill é
  descoberta como `.context/skills/<slug>/SKILL.md` e o frontmatter passa pelo parser de skill
  do dotcontext (lido como texto: `name`, `description`).
- **E2E (git real em tmpdir):** fontes `company` e `team` com árvore DDC sintética + fonte
  `user`; materialização, sobrescrita de `team`, lock, idempotência, edição preservada,
  `--frozen`, `--offline`, arquivo do usuário não sobrescrito, `user` no exclude e não no lock,
  config inválida (2), fonte inacessível (3), nada escrito em `.claude/` nem no `CLAUDE.md`.
- **Fase V, manual:** `sync` contra uma cópia temporária do repositório de referência; relatar
  só agregados.

`requiredSignals: [unit, e2e, lint]`

## 9. Premissas assumidas em modo autônomo

1. "Git de contexto por company, time, projeto ou user" = cada escopo é um repositório git no
   formato DDC; o projeto também pode ter a SSOT no próprio repositório.
2. "Por asset" = classificar cada doc no asset do motor existente (knowledge, Standard, skill
   do dotcontext), com a heurística do `ddc-builder`.
3. "Motor do DevFlow prevalece" = o importador só escreve no `.context/`; `.claude/` e
   `CLAUDE.md` são do export do dotcontext; regra vira Standard, o modo de cada regra é
   confirmado pelo operador (Apêndice A) e nenhum modo enfraquece enforcement.
4. "Definir como padrão" = o layout DDC e a classificação viram o default do DevFlow; trocar o
   conteúdo default do plugin fica para a próxima entrega.
5. O repositório de referência é privado: nenhum nome, URL ou conteúdo dele entra no DevFlow.
6. `user` é aditivo e local (exclude), abaixo de `project`.

## 10. Backlog

1. **Alvo `.claude/rules/` no dotcontext** (upstream) para regra com `paths` nativa.
2. **Conteúdo default:** atualizar `assets/stacks` e digests de std para o baseline do
   repositório de referência (tensão com a ADR-003).
3. **Orçamento do SessionStart** (spec de 2026-10-08).
4. **Agents:** skills importadas pré-carregadas nos agents do dotcontext.
5. **Decisões:** ADRs MADR das fontes no mecanismo de ADR.
6. **Curador de digest e de merge:** fluxo para o `engineering-context` escrever os
   `needs-digest` e os `needs-merge`.
7. **Conflitos do Apêndice A no conteúdo default do plugin:** depois de decidida a doutrina
   (envelope de erro, IDs, idioma do Zod, logger, payload de evento), corrigir também os
   `assets/standards/std-*.md` default, para clientes sem fonte DDC.

## 11. ADR

**Antes de qualquer código** (Task 0 do plano): nova ADR `018-context-sources-per-asset` com
`refines` a 006, e evolução minor da 006 com as duas emendas abaixo como guardrails
`QUANDO … ENTÃO`, para que as duas ADRs não fiquem contraditórias. Registra duas refinações
explícitas de guardrails da 006:
- "NUNCA escrever direto em `knowledge/` sem curador": o importador escreve **espelho** com
  procedência; autoria nova continua pelo curador.
- "NUNCA criar arquivos em `docs/`, `agents/`, `skills/`, `plans/` via DevFlow": o importador cria
  skills em `.context/skills/` **no formato do dotcontext**, para o dotcontext gerenciar e
  exportar; nunca sobrescreve skill que não importou.

A ADR-018 também registra: o modo `substituir-corpo` como única via de uma fonte alterar um std
existente (só o corpo, nunca o frontmatter de enforcement, nunca `machine/`), e a fronteira de
confiança de §7.8.

## 12. Riscos

- **Fonte comprometida vira contexto.** Mitigação: só o operador configura fontes; `ref` fixo +
  lock com SHA; nada é executado; o export do dotcontext reduz o frontmatter da skill; std
  existente só muda de corpo e por decisão confirmada; o diff do sync aparece no PR do projeto.
- **Doutrina dupla durante a transição.** Enquanto uma regra estiver em `mesclar`, a sessão
  segue o std default, inclusive nos pontos de conflito. Mitigação: o relatório lista os
  `needs-merge`; os conflitos do Apêndice A devem ser decididos antes de ligar o sync num
  projeto.
- **`exportSkills` com `force`** sobrescreve `.claude/skills/<slug>` editado à mão. Mitigação: a
  skill de sync usa `force` só para slugs que o importador gerou (lista do relatório).
- **Knowledge `always` cresce o SessionStart.** Mitigação: orçamento de 2.000 por doc, canal de
  normas com teto e ponteiro, teto novo no `<KNOWLEDGE_INDEX>`; o orçamento do campo principal
  tem spec própria.
- **omp/OpenCode:** consomem `.context/` pelo mesmo motor; nada muda para eles.
