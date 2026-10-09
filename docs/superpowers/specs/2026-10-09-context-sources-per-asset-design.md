# Fontes de contexto por escopo e compilação por asset — Design

**Data:** 2026-10-09
**Workflow PREVC:** `context-engineering-nxz` · **Escala:** LARGE · **Autonomia:** autonomous
**Status:** aprovado em modo autônomo (o operador pediu execução sem interrupção; as decisões
que caberiam a ele estão registradas em §9 como premissas, para revisão no PR).

---

## 1. Pedido

> Analisar o repositório de contextos que é o padrão de projeto novo da NXZ, importar esse
> contexto para o DevFlow e defini-lo como padrão. Manter a forma de fazer: contexto gerado por um
> git de contexto por company, time, projeto ou user. Melhorar a engenharia de contexto atual do
> DevFlow, que não está correta, inclusive fazendo por asset.

## 2. O que o repositório de referência faz

O repositório de referência segue o **DDC Framework v1.1.1**. Ele separa duas coisas:

1. **`.contexts/`** é a fonte única (SSOT). 89 docs em markdown com frontmatter
   (`title`, `type`, `scope`, `status`, `last_updated`, `related`), organizados em
   `business/` (6), `product/` (5) e `engineering/` com as categorias `rules/` (18),
   `architecture/` (6), `practices/` (5), `stacks/<concern>/` (25), `contracts/` (8),
   `processes/` (8) e `decisions/` (ADRs MADR + índice `MEMORY.md`).
2. **`.claude/`** só operacionaliza. Um briefing de construtor (`ddc-builder`) classifica **cada
   contexto num asset nativo do Claude Code** e gera:
   - `CLAUDE.md` com imports `@` dos docs que valem em todo turno (visão, glossário, compliance,
     visão de produto, tom de voz, design system, persona);
   - `.claude/rules/<nome>.md`: regras sempre-ativas (sem `paths`) ou com escopo de arquivo
     (`paths:`), cada uma um **digest** de 40–80 linhas que termina apontando o doc completo;
   - `.claude/skills/<nome>/SKILL.md`: um por stack, arquitetura, prática, contrato e processo
     situacional, com `description` que dispara a descoberta;
   - `.claude/agents/`: papéis com skills pré-carregadas e contextos de leitura obrigatória;
   - hooks só para gatilhos determinísticos (bootstrap no SessionStart, guarda de commit).

A heurística da classificação (`ddc-builder` §2.1) é a parte reaproveitável:

| Pergunta | Asset |
|---|---|
| A LLM sempre erra sem este contexto, em qualquer task? | rule sempre-ativa |
| Erra só quando o arquivo bate um glob? | rule com `paths` |
| Precisa disto só quando o problema toca aquela tech/método? | skill |
| Existe gatilho determinístico? | hook |
| Existe papel com escopo, tools e tom próprios? | agent |

Os docs-fonte de `engineering/rules/` medem de 4,7 KB a 24 KB. Por isso o repositório mantém o
digest em `.claude/rules/` (2–3,5 KB cada) e o doc completo em `.contexts/`.

## 3. O que está errado no DevFlow hoje

**3.1 Canal único e acima do teto.** Todo o contexto entra por `additionalContext` de hook. O
SessionStart emite um campo de ~27 mil caracteres; acima de 10 mil o Claude Code grava em arquivo
e entrega ao modelo uma prévia de 2 KB. Nesta própria sessão o bloco chegou como
`persisted-output` (26,2 KB). Knowledge e standards dependem de hooks (`pre-tool-use`,
`edit-nudge`) para chegar ao modelo. Nenhum dos mecanismos nativos é usado: o DevFlow não gera
`CLAUDE.md` com imports, não gera `.claude/rules/` (nem com `paths`) e não transforma contexto em
skill descobrível.

**3.2 Fonte plana.** O contexto vem do bundle do plugin, de um único repositório standalone de
standards e do `.context/` do projeto. Não existe como uma empresa, um time ou uma pessoa manter
o próprio git de contexto e vê-lo chegar aos projetos.

**3.3 Taxonomia divergente e invisível.** O loader de knowledge só indexa docs com
`type: knowledge`; um doc no formato de referência (`type: rules`, `type: business`) fica
invisível. O DevFlow não tem as categorias `architecture/`, `practices/`, `contracts/`,
`processes/` nem a classificação por asset.

## 4. Fatos do Claude Code em que o desenho se apoia

Conferidos na cópia da documentação oficial do Claude Code (`memory`, `features-overview`,
`hooks`, `plugins-reference`):

- `CLAUDE.md` importa arquivos com `@path`; caminho relativo resolve a partir do arquivo que
  importa; até cinco saltos.
- `.claude/rules/*.md` é descoberto **recursivamente**. Sem `paths`, carrega no início com a
  prioridade do `.claude/CLAUDE.md`. Com `paths:` no frontmatter, carrega quando o Claude lê um
  arquivo que casa o glob.
- `~/.claude/rules/` vale para todos os projetos da máquina e carrega **antes** das rules do
  projeto, que portanto têm prioridade maior.
- Skills de projeto vivem em `.claude/skills/<nome>/SKILL.md`, layout plano.
- Plugin não entrega `CLAUDE.md` nem rules. Logo a compilação precisa **materializar** no projeto
  (e, no escopo user, em `~/.claude/`).
- O evento `InstructionsLoaded` informa quais `CLAUDE.md`/rules foram carregados (útil para a
  verificação manual da fase V).

## 5. Objetivo e não-objetivos

**Objetivo.** O DevFlow passa a tratar contexto como **repositórios git de contexto no formato
DDC**, empilhados por escopo, e a **compilar cada doc no asset nativo certo**. O layout e a
classificação do repositório de referência viram o padrão do DevFlow.

**Não-objetivos desta entrega** (backlog em §10):
- Atualizar o conteúdo default do plugin (stacks `node@24`/`typescript@6` → baseline novo).
- Mexer no orçamento do SessionStart (spec própria de 2026-10-08, ainda em rascunho).
- Gerar agents (criar agente de projeto é do dotcontext — ADR-008).
- Unificar as ADRs MADR das fontes com o mecanismo de ADR do DevFlow.
- Entregar para omp/OpenCode por outro canal além do que já existe.

## 6. Abordagens consideradas

**A. Compilador nativo com fontes git empilhadas (escolhida).** Busca as fontes por escopo,
vendoriza a SSOT mesclada em `.context/`, compila por asset em `.claude/` e num bloco gerenciado
do `CLAUDE.md`, com lock e procedência. Reprodutível para o time inteiro (o resultado é
versionado), funciona offline com o lock, e cada asset chega pelo canal que o Claude Code carrega
sozinho. Agentes: `architect`, `backend-specialist`, `test-writer`, `security-auditor`,
`documentation-writer`. Reaproveita `provenance-sync` (decisão por hash), `path-guard`,
`frontmatter`, `devflow-config`. Escala LARGE.

**B. Symlinks e diretórios adicionais.** Clonar as fontes num cache e apontar por symlink em
`.claude/rules/` ou por `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD`. Zero cópia, mas os
caminhos ficam fora do repositório: não é reprodutível para o time, quebra em CI e worktree, e
não resolve digest nem classificação. Rejeitada.

**C. Manter a injeção por hook e só trocar a fonte.** Carregar as fontes git e continuar
injetando por `additionalContext`. Preserva o defeito de §3.1 (teto de 10 mil, sem escopo por
arquivo). Rejeitada.

## 7. Desenho

### 7.1 Escopos e precedência

Quatro escopos, do mais amplo ao mais específico: `company` < `team` < `user` < `project`. Um
doc com o mesmo caminho relativo num escopo mais específico **substitui** o do mais amplo (regra
"mais específico vence" do próprio DDC). `user` fica abaixo de `project` porque é o que o Claude
Code faz nativamente (rules de usuário carregam antes e perdem para as do projeto).

- `company`, `team` e `project` são mesclados e compilados **no projeto** (versionado, vale para
  todo o time).
- `user` é compilado **no diretório do usuário** (`~/.claude/rules/devflow-context/`,
  `~/.claude/skills/<nome>/`). Nunca entra no repositório.

### 7.2 Configuração

No `.context/.devflow.yaml` (lido pelo parser único, ADR-011):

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

Escopo `user` em `~/.devflow/context.yaml`, com a mesma lista `sources:` (só `scope: user`).

Validação (fail-closed, a fonte inválida é recusada com motivo):
- `scope` ∈ `company|team|user|project`; `user` só no arquivo do usuário.
- `repo`: `https://…`, `ssh://…`, `git@host:caminho` ou caminho absoluto local. Nunca começa
  com `-`; nunca `ext::`/`fd::`.
- `ref`: `^[A-Za-z0-9._/-]+$`, não começa com `-`, sem `..`.
- `path`: relativo, sem `..`, sem começar com `/`.

### 7.3 Busca e lock

`git` roda por `execFile` (sem shell) com `-c protocol.ext.allow=never -c protocol.fd.allow=never`
e `--` antes dos posicionais. Cache em `~/.cache/devflow/context-sources/<sha256(repo)>`. O SHA
resolvido de cada fonte vai para `.context/context-sources.lock.json`. Com `--frozen`, o sync usa
o SHA do lock. Sem rede, o sync usa o cache no SHA do lock; sem cache, a fonte é pulada com aviso
e o comando sai com código 3.

Só arquivos `.md` regulares são lidos das fontes. Symlink, binário e script são ignorados: nada
de uma fonte é executado (mesma linha anti-RCE da ADR-007).

### 7.4 Materialização da SSOT

Os docs mesclados de `company`/`team`/`project` são copiados para `.context/` preservando o
caminho relativo à raiz DDC da fonte (`business/vision.md` → `.context/business/vision.md`,
`engineering/rules/security.md` → `.context/engineering/rules/security.md`). Frontmatter e corpo
vão verbatim. Exceção: a fonte `project` cuja raiz já é `.context/` não é copiada sobre si mesma.

Colisão com subsistemas do DevFlow: `engineering/adrs|standards|templates|machine` de uma fonte
nunca são materializados (são do DevFlow). `engineering/stacks/<concern>/*.md` vai para o mesmo
lugar que os stacks do DevFlow já usam; o loader de stacks só anota `mdPath`, sem efeito
colateral.

### 7.5 Classificação por asset

Mapa default em `assets/context/asset-map.yaml`, derivado da classificação do `ddc-builder`
v1.1.1. Cada entrada casa um caminho relativo (glob) e define `asset` e, para rules, `paths`:

| Origem | Asset |
|---|---|
| `business/{vision,glossary,compliance}`, `product/{vision,tone-of-voice,design-system,persona}` | `claude-md` |
| `business/*`, `product/*`, `operations/*` restantes | `skill` |
| `engineering/rules/{security,validation,error-handling,observability,migration,data-modeling,testing,api-design,grounding}` | `rule` sempre-ativa |
| `engineering/rules/{development,documentation}` | `rule` `paths: ["**/*.ts","**/*.tsx"]` |
| `engineering/rules/{performance,accessibility,state-management,caching,internationalization,governance}` | `rule` com o `paths` do builder |
| `engineering/rules/code-review` | `none` (leitura do agente revisor) |
| `engineering/practices/ai-friendly-code`, `engineering/contracts/schemas`, `engineering/processes/{git,commits,environments}` | `rule` sempre-ativa |
| `engineering/{architecture,practices,contracts,processes,stacks}/**` restantes | `skill` |
| `engineering/decisions/**`, `**/MEMORY.md`, `**/VERSIONS.md`, `**/README.md` | `none` |

Ordem de resolução, do mais forte ao mais fraco:
1. frontmatter do doc: `devflow: { asset, paths, name }`;
2. `asset-map.yaml` na raiz DDC da fonte mais específica que o tiver;
3. mapa default do plugin;
4. sem casamento → `none` (reportado).

**Nome.** Basename sem extensão, `@` vira `-` (`next@16` → `next-16`). Se dois skills colidem no
nome, **todos** os colidentes recebem a categoria-folha como prefixo (`database-postgres`,
`contracts-postgres`). A regra é genérica; o caso do repositório de referência é só um exemplo.

### 7.6 Compilação

**Corpo do asset**, em ordem:
1. **Digest da fonte:** se a fonte tem `repo`, procura `<raiz do repo>/.claude/rules/<nome>.md`
   (rule) ou `<raiz do repo>/.claude/skills/<nome>/SKILL.md` (skill) e usa o corpo dele.
2. **O próprio doc**, se cabe no orçamento: rule ≤ 6.000 caracteres; skill ≤ 500 linhas.
3. **Stub:** título, descrição e o ponteiro para o doc completo. O relatório marca
   `needs-digest` para o curador escrever o digest.

**Ponteiros.** Ocorrências de `<path da fonte>/` (ex.: `@.contexts/`) no corpo são reescritas
para `.context/`, porque é lá que a SSOT foi materializada. Todo asset termina com
`Detalhes: .context/<caminho do doc>` se o corpo ainda não aponta.

**Frontmatter por allowlist.** Rule: só `paths`. Skill: `name`, `description` (aspas, ≤ 250
caracteres) e `paths`. `allowed-tools`, `hooks`, `model` e qualquer outra chave de uma fonte são
descartados (uma fonte não pode pré-aprovar ferramenta nem registrar hook).

**Destinos.**
- rules → `.claude/rules/devflow-context/<nome>.md` (subpasta própria; a descoberta é
  recursiva);
- skills → `.claude/skills/<nome>/SKILL.md`;
- `claude-md` → bloco gerenciado no `CLAUDE.md` da raiz, entre
  `<!-- devflow:context:begin -->` e `<!-- devflow:context:end -->`, com uma linha
  `@.context/<caminho>` por doc. O que está fora do bloco nunca é tocado. Sem `CLAUDE.md`, ele é
  criado só com o bloco.

Cada arquivo gerado começa com `<!-- devflow:generated scope=<escopo> doc=<caminho> -->`.

### 7.7 Procedência e idempotência

Manifesto `.context/.context-compile.json` com `{dest, hash, scope, doc, kind}` por artefato
(doc materializado ou asset compilado). A decisão reusa `decideArtifact` do `provenance-sync`:

| Estado | Ação |
|---|---|
| destino não existe | escreve |
| hash igual ao novo | nada |
| hash igual ao registrado (intocado) | atualiza |
| editado localmente | **preserva** e reporta |
| existe e não está no manifesto (arquivo do usuário) | **não sobrescreve** e reporta |
| registrado mas não é mais produzido (órfão) | preserva e reporta; `--prune` remove só os intocados |

Rodar o sync duas vezes sem mudança nas fontes não altera nenhum arquivo.

### 7.8 Interface

```
node scripts/devflow-context.mjs sync   [--project=<raiz>] [--frozen] [--prune] [--json]
node scripts/devflow-context.mjs sync   --scope=user [--home=<dir>] [--json]
node scripts/devflow-context.mjs status [--project=<raiz>] [--json]
```

Saída: relatório por fonte (SHA, docs) e por artefato (ação). Códigos: 0 ok; 2 config inválida;
3 fonte indisponível sem cache.

As skills `context-sync` e `project-init` chamam o `sync` quando há `context.sources` no
`.devflow.yaml`.

### 7.9 Unidades

| Arquivo | Responsabilidade |
|---|---|
| `scripts/lib/devflow-config.mjs` | `readContextSources(path)` no parser único |
| `scripts/lib/context-sources.mjs` | validar fonte, ler config do usuário, buscar por git, lock |
| `scripts/lib/context-merge.mjs` | listar `.md` de uma raiz, mesclar escopos por precedência |
| `scripts/lib/context-assets.mjs` | carregar mapas, classificar doc, resolver nomes e colisões |
| `scripts/lib/context-compile.mjs` | renderizar rule/skill/bloco do CLAUDE.md, aplicar procedência |
| `scripts/devflow-context.mjs` | CLI |
| `assets/context/asset-map.yaml` | classificação default |

Cada lib é pura onde dá (entrada → saída) e testável sem rede; só `context-sources` toca `git`.

## 8. Testes (TDD)

- **Unit:** validação de fonte (escopo, URL, ref, path, injeção de opção); leitura do bloco
  `context:`; mesclagem e precedência; classificação (frontmatter > mapa da fonte > default >
  none); nomes e colisões; render de rule e skill (allowlist de frontmatter, reescrita de
  ponteiro, orçamento → stub, digest da fonte); bloco do `CLAUDE.md` (cria, atualiza, preserva o
  que está fora, idempotente); decisões de procedência.
- **E2E (git real em tmpdir):** repositórios bare `company` e `team` com uma árvore DDC sintética;
  projeto com `.devflow.yaml`. Verifica: materialização; `team` sobrescreve `company`; rules
  sempre-ativas e com `paths`; skills com nome desambiguado; bloco do `CLAUDE.md`; lock com SHA;
  segundo `sync` sem mudança; rule editada preservada; `--frozen` respeita o lock; `--scope=user`
  escreve só no HOME falso; fonte com `allowed-tools` e `.js` não vaza nada disso.
- **Fase V, manual:** rodar o `sync` contra uma cópia temporária do repositório de referência e
  relatar só agregados (quantos docs, quantos assets por tipo, quantos `needs-digest`).

`requiredSignals: [unit, e2e, lint]`

## 9. Premissas assumidas em modo autônomo

1. "Git de contexto por company, time, projeto ou user" = cada escopo é um repositório git no
   formato DDC; projeto também pode ter a SSOT dentro do próprio repositório.
2. "Por asset" = classificar cada doc no asset nativo do Claude Code, como o `ddc-builder` faz.
3. "Definir como padrão" = o layout DDC e a classificação do repositório de referência viram o
   default do DevFlow. Trocar o **conteúdo** default do plugin (versões de stacks etc.) fica para
   a próxima entrega (§10), porque mexe em ADR-003 e no repositório standalone de standards.
4. O repositório de referência é privado: nenhum nome, URL ou conteúdo dele entra no DevFlow
   (público). Os testes usam uma árvore DDC sintética.
5. `user` abaixo de `project` na precedência, como no Claude Code.

## 10. Backlog (próximas entregas)

1. **Conteúdo default:** atualizar `assets/stacks` e os digests dos standards para o baseline do
   repositório de referência (Node 26, TypeScript 7 etc.), resolvendo a tensão com a ADR-003
   ("não fabricar doc de stack").
2. **Dedupe no SessionStart:** quando o `CLAUDE.md` já importa os docs sempre-ativos, o hook deixa
   de reinjetá-los. Coordenar com a spec de orçamento de contexto de 2026-10-08.
3. **Loader de knowledge:** indexar também o frontmatter DDC de referência (`type: business|…`).
4. **Agents:** pré-carregar skills geradas nos agentes (`skills:`), em coordenação com o
   dotcontext.
5. **Decisões:** unificar ADRs MADR das fontes com o mecanismo de ADR do DevFlow.
6. **Curador de digest:** fluxo para o `engineering-context` escrever os digests marcados
   `needs-digest`.
7. **Escopo company via managed policy:** opção de compilar para o `CLAUDE.md` de política gerenciada.

## 11. ADR

Esta decisão estende a ADR-006 (camada DDC no `.context/`): acrescenta fontes por escopo, as
categorias de engenharia do DDC como conteúdo e a compilação para assets nativos. Registro numa
ADR nova (`018-context-sources-per-asset`) que `refines` a 006.

**Tensão com um guardrail da ADR-006.** A 006 manda "NUNCA escrever diretamente em `knowledge/`
sem passar por um agente-curador". A materialização escreve docs de `business/` e `product/`
vindos de uma fonte. A ADR-018 trata isso como **espelho**, não como autoria: o doc é curado na
fonte (no repositório git do escopo), chega com procedência registrada, e edição local é detectada
e reportada. Autoria de doc novo continua passando pelo curador. A 018 declara essa exceção de
forma explícita.

## 12. Riscos

- **Conteúdo de fonte vira instrução sempre-ativa.** Uma fonte comprometida injeta regra em todo
  projeto. Mitigação: só o operador configura fontes; `ref` fixo e lock com SHA; nada é executado;
  frontmatter por allowlist; o diff do sync aparece no PR do projeto.
- **`CLAUDE.md` compartilhado com outras ferramentas.** O dotcontext ou o usuário podem editar o
  mesmo arquivo. Mitigação: bloco com marcadores; nada fora dele é tocado.
- **Assets grandes.** Rules sempre-ativas grandes gastam contexto em todo turno. Mitigação:
  orçamento de 6.000 caracteres por rule, stub acima disso, relatório `needs-digest`.
- **Runtimes não-Claude.** omp e OpenCode não leem `.claude/rules`. Eles seguem com a injeção por
  hook atual; a entrega não piora nada para eles.
