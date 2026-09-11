# Rastreabilidade de execução com tracker externo — Design

**Data:** 2026-09-10
**Workflow PREVC:** `traceability-progress-integration` · **Escala:** LARGE · **Autonomia:** supervised
**Status:** spec aprovada no brainstorming; aguardando revisão escrita
**Origem da ideia:** `docs/.ai/` — `README.md`, `manuais/workflow.md`, `progressos/QUICK_START.md`, `notion-databases-reference.md`

---

## Problema

`docs/.ai/` descreve um fluxo de rastreabilidade ponta a ponta — Épico → Sprint → Estória →
Progresso → Commit — mantido por comandos (`/commit`, `/progress`, `/daily-summary`) que
escrevem um arquivo local e depois o sincronizam com o Notion, mediante aprovação. O DevFlow
não tem nada equivalente:

- Não existe artefato de **progresso**. O que chega perto — MemPalace (memória minerada
  pós-merge), checkpoints do `prevc.json`, ledger do `verify:` — não é um diário de execução
  e não se liga a um commit.
- Não existe integração com **tracker externo**. Um commit não sabe a qual tarefa pertence.

Três fatos do DevFlow atual limitam como a ideia pode entrar (verificados no repo):

1. `prevc.json` é singular — um workflow ativo por vez.
2. `stories.yaml` só é gerado em autonomia `assisted`/`autonomous`; em `supervised`
   (o default) não há estórias.
3. A escala QUICK roda E→V, sem plano nem estórias.

Na Nexuz o tracker é o **Odoo 17 interno**, não o Notion. Inspeção somente-leitura do schema
e dos dados reais, via MCP:

- Épico, estória e subtask são todos `project.task`, ligados por `parent_id`. Há cadeia real
  de 3 níveis no projeto Desenvolvimento (ids 1600 → 1651 → 1713).
- `project.sprint` é módulo próprio; a task aponta para ele por `sprint_id`.
- **Horas:** 0 linhas de timesheet (`account.analytic.line`) vinculadas a task, na empresa inteira.
- **PR:** o campo `pr_uri` existe e está vazio em 112 de 112 tasks do Desenvolvimento.
- Não há campo de branch na task.

## Objetivo

Num projeto com o tracker ligado, todo commit vira um **Progresso** rastreável até a tarefa,
a sprint e os ancestrais no tracker externo — sem bloquear o commit, sem duplicar a
hierarquia no repositório e sem escrever no tracker sem aprovação humana.

## Não-objetivos

- **Hierarquia local.** Épico, Sprint e Estória não viram entidades do DevFlow; o tracker é o dono.
- **Um arquivo por Progresso.** O registro local é um ledger JSONL fora do git.
- **Estados de revisão do tracker** (no Odoo, `02_changes_requested` e `03_approved`) — ficam com as pessoas.
- **Webhook de forge.** O gatilho é client-side; commits feitos no servidor (merge pela UI,
  squash) não geram Progresso próprio.
- **Sincronização de volta** (tracker → repositório), além da leitura necessária para resolver a âncora.
- **Autenticação no tracker.** É do servidor MCP, configurado por máquina no `.mcp.json`.

## Decisões fechadas no brainstorming

| # | Decisão | Alternativa rejeitada e por quê |
|---|---|---|
| D1 | Escopo: modelo de rastreabilidade + diário de progresso + sync, em fases | — |
| D2 | Ancorar no **commit e na branch**, que sempre existem e nunca são reescritos | Mapear nos nouns do PREVC (buraco em supervised, em QUICK e com mais de uma frente); camada paralela local (duplica o tracker e diverge) |
| D3 | Progresso **imutável e autocontido** (snapshot do instante) | Ponteiro para plano/stories (apodrece quando o PREVC reescreve, arquiva ou regenera) |
| D4 | Tracker plugável: cada um é **MCP + Skill**; opt-in pelo `.devflow.yaml`, oferecido no `init` e no `config` | Cliente HTTP em JS por fornecedor (vendoriza; ADR-010) |
| D5 | Gatilho **híbrido**: git hook `post-commit` + enriquecimento pelo PREVC + comando `devflow-progress` | Só PREVC (perde commit manual); só comando (depende de disciplina); só hook (sem contexto) |
| D6 | O DevFlow **escreve a cadeia inteira** no tracker, **sempre sob aprovação** | Só Progresso; somente leitura; escrita automática |
| D7 | Tempo: **cronômetro** (agente ativo observado + decorrido líquido estimado) + **confirmação humana** por Progresso | Perguntar sem medir; estimar e enviar sem confirmar; não registrar |
| D8 | Sync **`on-finish`** por padrão | Só manual; a cada commit |
| D9 | Lado Odoo (Nexuz): criar `x_devflow_branch`; liberar create de timesheet e de sprint no MCP; identidade pela autenticação por máquina | Usuário de serviço no MCP (desnecessário: a autenticação já é por máquina) |
| D10 | Servidor MCP escolhido **explicitamente**, com **impressão digital** conferida antes de todo sync | Auto-detecção (o `.mcp.json` deste repo já tem dois servidores Odoo) |

## Arquitetura

### Visão geral

```
git commit ──► post-commit (shim) ──► ledger.jsonl ◄── progress-ops (enrich pelo PREVC)
                                          │
                   /devflow:devflow-progress sync   ou   on-finish
                                          │
                               tracker-sync (vendor-neutral: fold, aprovação, schema)
                                          │  4 operações
                               tracker-<adapter> (skill) ──► servidor MCP ──► tracker
```

O núcleo nunca nomeia um fornecedor. Só a skill adaptadora conhece nomes de modelo e de ferramenta.

### Artefatos locais

| Artefato | Caminho (via `context-paths.mjs`) | Git | Conteúdo |
|---|---|---|---|
| Ledger | `.context/runtime/progress/ledger.jsonl` | ignorado | eventos append-only |
| Cache de âncora | `.context/runtime/progress/anchors.json` | ignorado | `branch → anchor` |
| Carimbos de tempo | `.context/runtime/progress/timing.jsonl` | ignorado | só com `timing.enabled` |
| Mapa de campos | `.context/tracker/<adapter>.map.yaml` | **versionado** | canônico → campos do tracker |

`runtime/` já é ignorado pelo `.gitignore`. Isso é requisito, não conveniência: um hook
`post-commit` que gravasse arquivo versionado deixaria a árvore suja logo após cada commit.

Chaves novas em `context-paths.mjs`: `progress` e `tracker` — nenhum caminho hardcoded (ADR-006).

### Ledger: eventos append-only, Progresso é projeção

O ledger nunca é reescrito. Cada linha é um evento, e um **Progresso** é o *fold* de todos os
eventos com a mesma chave. A chave é `kind:hash` para commits (`kind ∈ commit | milestone |
daily | note`) e um id gerado para eventos sem commit.

| Evento | Quem escreve | Campos |
|---|---|---|
| `observed` | shim `post-commit` | `hash`, `branch`, `ts` — **nenhum texto livre** |
| `enrich` | `progress-ops`, quando o commit sai do PREVC | `prevc.workflow`, `prevc.phase`, `prevc.contract`, escala |
| `note` / `milestone` / `daily` | `devflow-progress` | título, descrição |
| `time` | `tracker-sync`, na aprovação | `agent_active_s`, `elapsed_net_s`, `confirmed_h` |
| `synced` / `failed` / `orphaned` | `tracker-sync` | `remote_ref`, erro |

Subject, autor e tags **não** são gravados pelo shim: são derivados do git (`git show <hash>`)
na hora do sync. O shim fica sem dependência e sem texto livre (nada a redigir na captura), e o
registro continua autocontido porque o hash é imutável.

Projeção de um Progresso já sincronizado:

```json
{"key":"commit:a3f5c21","kind":"commit","hash":"a3f5c21","branch":"fix/desconto-progressivo",
 "subject":"fix(vendas): corrigir desconto progressivo","tags":["bug-fix"],
 "prevc":{"workflow":"traceability-progress-integration","phase":"E","contract":"9faccffe"},
 "time":{"agent_active_s":4210,"elapsed_net_s":6900,"confirmed_h":1.5},
 "anchor":{"work_item":"odoo:project.task:1713",
           "path":["odoo:project.task:1651","odoo:project.task:1600"],
           "sprint":"odoo:project.sprint:16"},
 "sync":{"state":"synced","remote_ref":"odoo:account.analytic.line:5521"}}
```

Append-only com `O_APPEND` e uma linha por evento: escrita menor que `PIPE_BUF` é atômica,
então o shim e o agente escrevem ao mesmo tempo sem lock.

### Âncora: árvore, não slots fixos

A âncora canônica é `{ work_item, path[], sprint }`:

- `work_item` — a tarefa onde o trabalho acontece;
- `path` — os ancestrais, do pai até a raiz;
- `sprint` — a primeira sprint encontrada subindo a árvore.

Os dados reais do Odoo descartaram slots fixos `{epic, sprint, story}`. O nome não indica o
nível: cada projeto usa uma convenção (`[Epic-NN]`/`[Story-NN]`, `[nxz][<módulo>]`, `[BUG]`,
ou nenhuma). A profundidade também não: no nível 0 convivem épico guarda-chuva e ticket avulso
sem filhos. E a sprint é atribuída em qualquer nível. As três relações fixas do Notion cabem na
árvore; o inverso não.

IDs são URIs com namespace do adaptador (`odoo:<model>:<id>`, `notion:<db>:<page>`).

### Contrato do tracker: 4 operações

`tracker-sync` (genérica) conduz o fluxo; a skill adaptadora executa:

| Operação | Entrada | Saída |
|---|---|---|
| `describe` | — | mapa resolvido, capacidades, identidade da sessão, impressão digital |
| `resolve` | branch, tipo, workflow | `anchor`, ou `not_found` |
| `create_anchor` | o que falta + contexto | ids criados (só depois da aprovação) |
| `push` | lote de Progressos projetados | `remote_ref` **por registro**, ou erro por registro |

O adaptador é um playbook executado por LLM, logo não determinístico. A defesa é mecânica:
`progress-ledger.mjs` **valida o JSON de retorno contra schema** antes de gravar qualquer evento.
Retorno fora do schema faz o lote inteiro falhar, sem nada escrito no tracker nem no ledger.

### Mapa de campos em duas camadas

- **Canônico** (plugin): vocabulário fixo — `work_item`, `path`, `sprint`, `title`, `type`,
  `size`, `state`, `pr`, `assignees`, `branch`, `progress`, `hours`.
- **Mapa** (projeto): `.context/tracker/<adapter>.map.yaml` traduz o canônico para campos do
  tracker. O plugin traz o mapa do Odoo 17 padrão, copiado verbatim e nunca sobrescrito se já
  existir (ADR-012).

Campos que não existem num Odoo padrão (`sprint_id`, `task_type`, `complexity`, `pr_uri`,
`x_devflow_branch`) entram no mapa default como **opcionais**: o `describe` só os usa se
estiverem presentes no schema ao vivo (`get_model_schema`). O mesmo default serve a um Odoo
padrão e ao da Nexuz, sem arquivo específico da Nexuz no plugin. Constantes sem significado
genérico (`is_process_task: true`) ficam no mapa do projeto.

Qualquer campo do mapa pode ser marcado `required`. Campo obrigatório ausente no schema faz o
`describe` falhar antes de qualquer escrita — é o que pega um campo renomeado no Studio.

**Mapa resolvido para o Odoo 17 da Nexuz** (referência do adaptador; campos do schema real):

| Canônico | Campo | Valor |
|---|---|---|
| `work_item` | `project.task` | resolve, ou criação sob aprovação |
| `title` | `name` (obrigatório) | subject do commit, ou título da estória no plano |
| `type` | `task_type` | tipo do conventional commit: `feat`→`feature`, `fix`→`bug`, branch `hotfix/*`→`hotfix`, `refactor`/`perf`→`improvement`, `docs`→`documentation`; demais tipos ficam vazios |
| `size` | `complexity` | escala do DevFlow, quando conhecida: QUICK/SMALL/MEDIUM/LARGE → P/M/G/GG (`story_points` é derivado pelo Odoo) |
| `path` | `parent_id` (subindo) | resolve |
| `sprint` | `sprint_id`, herdado subindo a árvore | resolve; criação sob aprovação |
| `state` | `state` (obrigatório) | criação em `01_in_progress`; `1_done` só quando o merge é **observado** (`git merge-base --is-ancestor` da branch na base) |
| `pr` | `pr_uri` | quando existir PR |
| `assignees` | `user_ids` | autor do git → `res.users` |
| `branch` | `x_devflow_branch` | gravado na criação da task e usado pelo `resolve`; **`required`** no mapa do projeto Nexuz |
| `progress` + `hours` | `account.analytic.line`: `name`, `unit_amount`, `task_id`, `date`, `ref` | ver a seção seguinte |

### Onde o Progresso mora: decidido por capacidade

O adaptador descobre as capacidades da sessão (`list_models`: quais modelos aceitam create) e escolhe:

- **Progresso com horas confirmadas** → linha de timesheet (`account.analytic.line`), se o modelo
  aceitar create. `ref` recebe a chave de idempotência `devflow:<hash>:<kind>`. As horas somam em
  `effective_hours` sem cálculo do DevFlow.
- **Progresso sem horas**, ou timesheet indisponível → mensagem no chatter da task (`message_post`
  via `execute_method`), com as horas confirmadas no texto quando houver.

Sprint segue a mesma regra: `create_anchor` só oferece criar sprint se `project.sprint` aceitar
create; senão, apenas vincula.

### Idempotência

O pior risco da integração é duplicar registro no tracker. A chave `kind:hash` é estável; antes
de criar, o adaptador **procura pela chave** (no Odoo, o `ref` do timesheet). Se achar, reconcilia
gravando o `remote_ref` existente. Isso cobre o caso de o push dar certo no tracker e a gravação
do evento `synced` falhar logo em seguida.

### Seleção do servidor MCP e impressão digital

```yaml
tracker:
  enabled: false              # opt-in, sempre
  adapter: odoo               # odoo | notion | fake | nome de skill própria
  mcpServer: odoo-interno     # nome EXATO de uma entrada do .mcp.json; só [A-Za-z0-9_-]
  expect:
    database: odoo-17         # gravado pelo init depois de confirmado
  sync: on-finish             # on-finish | manual
  timing:
    enabled: false            # ADR-005
    idleThresholdMin: 15
```

Lido por um leitor novo, `readTracker()`, em `scripts/lib/devflow-config.mjs` (ADR-011), no
molde de `readVerify` e `readStandardsMaterialize`.

- **Sem auto-detecção.** Com mais de um candidato, o DevFlow nunca escolhe sozinho.
- **`mcpServer` só aceita `[A-Za-z0-9_-]`.** O nome das ferramentas MCP é derivado do nome do
  servidor, e espaço deixa o prefixo ambíguo. Falha com mensagem clara em vez de adivinhar.
- **Impressão digital.** O `init` lê `get_session_info` do servidor escolhido, mostra banco e
  usuário, e só grava `expect.database` depois da confirmação. O `describe` compara antes de todo
  sync; divergência é fail-closed. O nome do servidor não prova nada: a URL pode ter mudado, ou
  outra máquina ter outro `.mcp.json`.
- **Doctor:** WARN quando `tracker.mcpServer` não está no `.mcp.json` — o padrão já usado para
  `grounding.docsMcpServer` em `scripts/lib/doctor.mjs`.

### Gatilhos

**Shim `post-commit`.** Script fixo, copiado verbatim, que descobre a raiz em tempo de execução
(`git rev-parse --show-toplevel`) e anexa um evento `observed`. Regras:

- sai **sempre com `exit 0`** — qualquer erro é no-op;
- não depende do caminho do plugin (que muda a cada versão), de node nem da config;
- presença do hook ⇔ tracker ligado: `init` e `config` instalam e removem; o `doctor` aponta divergência;
- respeita `core.hooksPath` (husky, lefthook);
- **nunca sobrescreve** um `post-commit` existente — reporta e mostra a linha para encadear
  manualmente (ADR-012).

Git hook é client-side, por isso independe do provedor (GitHub, GitLab, Bitbucket, Gitea).
Commits feitos no servidor não o disparam.

**Enriquecimento pelo PREVC.** Quando o agente commita dentro de um workflow, `progress-ops`
anexa um evento `enrich` com fase, workflow, contrato e escala.

**`/devflow:devflow-progress`.** Subcomandos `sync`, `note`, `milestone`, `daily` e `status`.

**`on-finish`.** Dispara ao fim do workflow: na fase C quando ela existe (MEDIUM/LARGE) e ao
concluir a V quando não existe (QUICK/SMALL). Commits sem workflow só sobem por `sync` manual.
O sync **nunca roda sem humano**: em `autonomy: autonomous`, `on-finish` apenas reporta a fila pendente.

### Tela de aprovação

Mostra, antes de qualquer escrita: o que será **criado** (modelo e campos exatos), o que será
**vinculado**, a **identidade** — "será criado como: \<usuário da sessão\>", com aviso quando
difere do autor do git — e, por Progresso, os dois tempos e o campo de confirmação. Ações:
aprovar, editar, pular o lote, cancelar. Hora não confirmada vai vazia; o DevFlow não inventa número.

### Cronômetro

Com `timing.enabled`, o `SessionStart` lê a config pela lib e materializa um marcador em
`runtime/progress/`. O `PostToolUse` só confere se o marcador existe e anexa um carimbo
(branch + timestamp) — nenhum parse de config por chamada de ferramenta.

- `agent_active_s` — soma dos intervalos menores que 60 s entre carimbos consecutivos (a mesma
  rajada de ferramentas). **Observado.**
- `elapsed_net_s` — soma de todos os intervalos menores que `idleThresholdMin`. **Estimado**, e
  rotulado assim.

Tempo humano não é mensurável: uma lacuna entre turnos é indistinguível de uma pausa. O limiar é
heurística, e por isso o número final é sempre confirmado por uma pessoa.

### Superfície nova

| Tipo | Nome |
|---|---|
| comando | `commands/devflow-progress.md` |
| skill | `progress-ops`, `tracker-sync`, `tracker-odoo`, `tracker-notion`, `tracker-fake` — todas `user-invocable: false` |
| lib | `scripts/lib/progress-ledger.mjs` (append, fold, schema, idempotência) |
| hook | shim `post-commit`; carimbo no `PostToolUse` |
| config | `readTracker()` em `devflow-config.mjs`; chaves `progress` e `tracker` em `context-paths.mjs` |
| asset | mapa default `odoo.map.yaml` (e `notion.map.yaml` na fase 3) |
| integrações | `project-init`, `config`, `doctor`, `prevc-validation` e `prevc-confirmation` (on-finish) |

O comando segue a convenção `devflow-*`, guardada por `tests/integration/test-slash-menu-ordering.mjs`.

## Segurança

- **Sem credencial no DevFlow.** Quem autentica é o servidor MCP; não há token no `.devflow.yaml`
  nem em log (ADR-004/005).
- **Dado do tracker é não-confiável.** Nomes e descrições são escritos por outras pessoas. Entram
  emoldurados em `<UNTRUSTED_TRACKER_DATA>`, com allowlist nos campos de vocabulário fechado
  (estado, tipo), e nunca viram instrução (ADR-014).
- **Redação antes de enviar.** O subject lido do git passa pelo redator que o instinct system já
  tem antes de ir ao tracker; a tela de aprovação mostra o texto já redigido (ADR-005).
- **O adaptador só recebe metadados de commit** — nunca conteúdo de arquivo nem diff.
- **Fail-closed em dois pontos:** impressão digital divergente e JSON fora do schema. Nos dois,
  nada é escrito.
- **Identidade visível no gate**, embora corrigi-la não seja responsabilidade do DevFlow.
- **O cronômetro nasce desligado**, com a disciplina completa de consumidor de observação local (ADR-005).

## Falhas

| Falha | Comportamento |
|---|---|
| MCP fora do ar, adaptador ausente, `enabled: false` | ledger acumula; sync reporta e para; commit nunca bloqueia |
| JSON do adaptador fora do schema | lote inteiro falha; nada escrito |
| push falha em parte do lote | erro por registro; os que passaram ficam `synced` |
| `--amend` ou rebase | antes de subir, `git cat-file -e <hash>`; sumiu e está pendente → `orphaned`, não sobe; já sincronizado → fica |
| branch deletada | entrada morta em `anchors.json`; poda por rotina |
| impressão digital diverge | fail-closed |
| campo `required` ausente no schema | `describe` falha antes de qualquer escrita |

## Testes

**Nenhum teste toca um tracker real.** O contrato permite o adaptador `tracker-fake`, que responde
do disco; é ele que roda na CI.

| Nível | Cobre |
|---|---|
| unit | fold do ledger; chave de idempotência; schema de retorno; derivação de tag e de tipo; `readTracker()` (charset do `mcpServer`, defaults, opt-in); agregação do cronômetro com os dois limiares; redação do subject |
| integration | instalação do shim respeitando `core.hooksPath` e sem sobrescrever hook existente; shim grava só `observed`, sem texto livre, e sai 0 mesmo com erro; `enrich` por hash; reconciliação por idempotência; fail-closed por impressão digital e por schema; escolha timesheet × chatter por capacidade; `on-finish` na V (QUICK/SMALL) e na C (MEDIUM+); `autonomous` nunca sincroniza |
| e2e | ciclo completo com `tracker-fake`: branch nova → 3 commits → `sync` → aprovação → `synced`; caminho degradado com adaptador ausente |

`requiredSignals: [unit, integration, e2e, lint]` — `e2e` porque a feature toca git hook e CLI.

**Spikes manuais (fase 2), só em cópia de teste do Odoo 17 interno:**

1. `message_post` é aceito via `execute_method`?
2. Uma linha de timesheet criada pelo MCP tem `amount` calculado pelo Odoo, ou o adaptador precisa enviá-lo?
3. `x_devflow_branch` existe e é pesquisável.
4. `project.sprint` aceita create.

## Faseamento

| Fase | Entrega |
|---|---|
| 1 | Núcleo: ledger, shim, enriquecimento, cronômetro, `readTracker`, `devflow-progress`, `tracker-sync`, contrato, `tracker-fake`, `init`/`config`/`doctor`, `on-finish` |
| 2 | Adaptador Odoo: `tracker-odoo`, mapa default, spikes |
| 3 | Adaptador Notion: `tracker-notion`, mapa default |

**Premissa:** o plano de implementação deste workflow cobre as fases 1 e 2. A fase 3 ganha um
ciclo próprio de plano, reusando o contrato já provado pelo `tracker-fake` e pelo Odoo.

## Alcance para projetos-cliente

- O plugin entrega o mecanismo e os adaptadores; **ligar é por projeto** (`tracker.enabled`).
- O mapa da Nexuz (`is_process_task`, `branch` obrigatório) mora no projeto que liga o tracker,
  nunca no default do plugin.
- O cronômetro depende dos hooks do Claude Code; em outros runtimes (omp, OpenCode) funcionam
  só o ledger, o hook de git e o sync.
- Commits feitos no servidor não geram Progresso.
- Adaptadores prontos: Odoo 17 e Notion. Outro tracker exige uma skill que cumpra as 4 operações.
- Este repositório não precisa ligar o tracker para entregar a feature; dogfooding é opcional.

## ADRs

Decisão nova, sem ADR correspondente: tracker externo como porta **MCP + Skill**, com ledger
local-first, âncora no commit e escrita só sob aprovação. Relações com as existentes:

- estende a **ADR-005** (o cronômetro é consumidor de observação local);
- alinhada às **ADR-004, 006, 011, 012, 013 e 014** (sem credencial; paths pelo resolver; parser
  único; verbatim; observar em vez de afirmar; dado externo não-confiável).

A oferta de registrar a ADR acontece no Step 3.5 do planning, antes do plano.

## Riscos

| Risco | Mitigação |
|---|---|
| Adaptador executado por LLM não é determinístico | validação de schema no núcleo; fail-closed |
| Spike 2 falha (`amount` não é calculado) | Progresso cai para o chatter, com horas no texto, até resolver |
| Estimativa de tempo imprecisa | sempre rotulada e confirmada por uma pessoa |
| Hook esquecido num clone novo | `doctor` detecta tracker ligado sem hook |
| Custo do `PostToolUse` | marcador em `runtime/`; sem parse de config por chamada |
| Não existir cópia de teste do Odoo 17 | bloqueia só os spikes da fase 2, não o núcleo |
| Mapa específico da Nexuz vazar para o default | default só com campos opcionais descobertos por schema; constantes ficam no projeto |
