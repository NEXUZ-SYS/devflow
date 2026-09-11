# Rastreabilidade de execução com tracker externo — Design

**Data:** 2026-09-10 · **Revisão:** 2026-09-11 (depois da fase R)
**Workflow PREVC:** `traceability-progress-integration` · **Escala:** LARGE · **Autonomia:** supervised
**Status:** spec revisada depois da fase R. Cinco revisores independentes (arquitetura, segurança, devops, performance, código) — ver "Resultado da fase R". Decisões D11–D14 acrescentadas pelo operador.
**Origem da ideia:** `docs/.ai/` — `README.md`, `manuais/workflow.md`, `progressos/QUICK_START.md`, `notion-databases-reference.md`

---

## Problema

`docs/.ai/` descreve um fluxo de rastreabilidade ponta a ponta — Épico → Sprint → Estória →
Progresso → Commit — mantido por comandos (`/commit`, `/progress`, `/daily-summary`) que
escrevem um arquivo local e depois o sincronizam com o Notion, mediante aprovação. O DevFlow
não tem nada equivalente: não existe artefato de **progresso**, e um commit não sabe a qual
tarefa de **tracker externo** pertence.

Três fatos do DevFlow atual limitam como a ideia pode entrar (verificados no repo):

1. `prevc.json` é singular — um workflow ativo por vez.
2. `stories.yaml` só é gerado em autonomia `assisted`/`autonomous`.
3. A escala QUICK roda E→V, sem plano nem estórias.

Na Nexuz o tracker é o **Odoo 17 interno**. Inspeção somente-leitura via MCP: épico, estória e
subtask são todos `project.task` ligados por `parent_id` (cadeia real 1600 → 1651 → 1713);
`project.sprint` é módulo próprio; 0 linhas de timesheet na empresa; `pr_uri` vazio em 112 de 112
tasks do Desenvolvimento; não há campo de branch na task.

## Objetivo

Num projeto com o tracker ligado, todo commit vira um **Progresso** rastreável até a tarefa,
a sprint e os ancestrais no tracker externo — sem bloquear o commit, sem duplicar a hierarquia
no repositório e sem escrever no tracker sem aprovação humana.

## Não-objetivos

- **Hierarquia local.** Épico, Sprint e Estória não viram entidades do DevFlow.
- **Um arquivo por Progresso.** O registro local é um ledger JSONL fora do git.
- **Estados de revisão do tracker** (`02_changes_requested`, `03_approved`) — ficam com as pessoas.
- **Webhook de forge.** O gatilho é client-side; commits feitos no servidor não geram Progresso.
- **Sincronização de volta** (tracker → repositório), além da leitura para resolver a âncora.
- **Autenticação no tracker.** É do servidor MCP, configurado por máquina no `.mcp.json`.
- **Instalar em gerenciador de hooks.** Com husky, lefthook ou `core.hooksPath`, o DevFlow imprime o trecho; não escreve (D12).

## Decisões

| # | Decisão | Alternativa rejeitada e por quê |
|---|---|---|
| D1 | Escopo: rastreabilidade + diário de progresso + sync, em fases | — |
| D2 | Ancorar no **commit e na branch** | Nouns do PREVC (buraco em supervised, QUICK, frentes paralelas); camada local espelhada (diverge) |
| D3 | Progresso **imutável e autocontido** | Ponteiro para plano/stories (apodrece) |
| D4 | Tracker plugável: **MCP + Skill**; opt-in por `.devflow.yaml` | Cliente HTTP por fornecedor (ADR-010) |
| D5 | Gatilho **híbrido**: git hook + enriquecimento pelo PREVC + comando | Só PREVC; só comando; só hook |
| D6 | Escreve a cadeia inteira no tracker, **sempre sob aprovação** | Só Progresso; somente leitura; automático |
| D7 | Tempo: cronômetro + confirmação humana | Não medir; estimar sem confirmar |
| D8 | Sync `on-finish` por padrão | Manual; a cada commit |
| D9 | Lado Odoo: `x_devflow_branch`, create de timesheet e sprint liberados; identidade pela auth por máquina | Usuário de serviço no MCP |
| D10 | Servidor MCP explícito + impressão digital | Auto-detecção |
| **D11** | **Gate mecânico na chamada ao ERP**: um hook `PreToolUse` nega as escritas do servidor do tracker sem permissão válida criada pelo `approve` | Só declarar que a barreira é o prompt (garantia menor) |
| **D12** | **Hooks só em `.git/hooks` local.** Com `core.hooksPath` (qualquer escopo), husky, lefthook ou diretório versionado: não escrever; imprimir o trecho protegido | Suporte automático a cada gerenciador (mais código, mais superfície) |
| **D13** | **On-finish da fase C roda antes do merge**, filtrado pela branch do workflow | Depois do merge (squash + branch apagada deixa os commits inalcançáveis; a worktree já foi removida) |
| **D14** | **Cronômetro mantido**, com gate por profile (ADR-005), marcador em segundo plano e limite de tempo interno | Adiar o cronômetro |

## Arquitetura

### Visão geral

```
git commit / --amend / rebase ──► shim post-commit + post-rewrite ──► ledger.jsonl (árvore principal)
                                                                        ▲
                                     post-tool-use: enrich-auto (Bash com git commit) + carimbo
                                                                        │
                           /devflow:devflow-progress sync   ou   on-finish (antes do merge)
                                                                        │
                                  tracker-sync ──► progress-cli (plano, describe, approve, record)
                                                                        │  approve cria a permissão
                                  tracker-<adapter> (skill) ──► MCP ──► tracker
                                          ▲
                   tracker-write-gate (PreToolUse, mcp__.*) nega escrita sem permissão válida
```

O núcleo nunca nomeia um fornecedor. Só a skill adaptadora e o mapa conhecem modelos e ferramentas.

### Raiz do Progresso: sempre a árvore principal

Worktrees são o padrão das frotas de agentes e do `git-strategy`. O ledger mora na **árvore
principal**, resolvida por `git rev-parse --path-format=absolute --git-common-dir` (o diretório
pai do `.git` comum). Shim, hooks do plugin e CLI chegam à mesma resposta (`progressRoot` e `progress-lib.sh`). Assim
um commit feito numa worktree cai no ledger principal, e `git worktree remove` não apaga nada.
O estado do PREVC continua sendo lido da raiz da worktree corrente. Layouts sem `*/.git` (bare +
worktree, submódulo, `--separate-git-dir`) e git < 2.31 não são suportados: shim e hooks ficam
inertes, a CLI recusa, o gate nega o servidor do tracker e o doctor avisa. Uma exceção: com git
< 2.31 na raiz da árvore principal, o atalho da `progress-lib.sh` ainda responde, mas o instalador e
a §4.8 recusam antes.

### Contenção do estado local

`.context/runtime/progress/` é **dado não-confiável** quando vem de fora: um repositório hostil
pode commitar symlinks ou um ledger forjado ali (`git add -f`), e o `.gitignore` não é fronteira
(ADR-014). Por isso toda leitura e escrita desse diretório passa por contenção:

- nenhum componente (`.context`, `runtime`, `progress`, o arquivo) pode ser symlink;
- o caminho real precisa ficar sob o caminho real da raiz;
- escrita com `O_NOFOLLOW` (append) e `O_CREAT|O_EXCL|O_NOFOLLOW` (marcador e permissão);
- se qualquer arquivo sob `runtime/progress` estiver **rastreado pelo git**, a CLI recusa operar ("estado de runtime versionado — clone não confiável");
- o shim e os hooks do plugin fazem a mesma recusa de symlink com builtins (`[ -h ]`), sem fork;
- `readEvents` revalida cada evento com o schema do `appendEvent`; evento inválido é descartado.

### Ledger: eventos append-only, Progresso é projeção

Um **Progresso** é o fold dos eventos com a mesma chave (`kind:hash`, com o **primeiro** hash
observado; eventos `rewritten` ligam o hash novo ao antigo).

| Evento | Quem escreve | Campos |
|---|---|---|
| `observed` | shim `post-commit` | `hash`, `branch`, `ts` — nenhum texto livre; commit de merge não gera evento |
| `rewritten` | shim `post-rewrite` | pares `from → to` |
| `enrich` | `enrich-auto` / `progress-ops` | workflow, fase, contrato, escala |
| `note` / `milestone` / `daily` | `devflow-progress` | título, corpo |
| `time` | `approve` | `agent_active_s`, `elapsed_net_s`, `confirmed_h` |
| `described` | `record describe` | `planId`, `database`, `mcpServer`, `user`, mapa resolvido |
| `approved` | `approve` | `planId`, `database`, `mcpServer`, `keys` |
| `anchor_pending` | antes de `create_anchor` | `planId`, `branch` |
| `synced` / `failed` / `orphaned` | `record` / `sync-plan` | `remote_ref`, erro |

Reescrita muitos-para-um (squash no `rebase -i`): cada origem continua sendo um Progresso próprio
(trabalho distinto), com a mesma ponta; a tela os agrupa pelo `patch-id`. Medido no git 2.43: um
`fixup` dispara `post-rewrite` duas vezes (`amend` e depois `rebase`, que repete o par); o fold é
idempotente, então o par repetido é inofensivo.

### Âncora: árvore, não slots fixos

`{ work_item, path[], sprint }`, com IDs `adapter:model:id`. O cache local guarda também o
`firstOrigin` (primeiro commit da branch quando a âncora foi criada): se os itens do plano não
descendem dele, a branch foi recriada com o mesmo nome e a âncora é descartada. A tela de
aprovação mostra, por branch, o `work_item` de destino. Âncora só é criada para **commits em
branch não protegida**; nota, marco e daily vinculam a uma âncora existente ou ficam pendentes. O `approve` grava o destino de cada branch
exatamente como a tela mostrou; depois dele o destino não muda (`resolve` recusado, `create_anchor`
só onde a tela disse "VAI CRIAR", `push` só para o destino aprovado — e, em "VAI CRIAR", só para a tarefa criada pelo próprio lote).

### Contrato do tracker: 4 operações

`describe` · `resolve` · `create_anchor` · `push`, executadas pela skill adaptadora. A CLI valida
todo retorno por schema antes de gravar. `describe` devolve também o mapa resolvido e os modelos,
e é isso que a tela mostra como "modelo e campos exatos".

### Gate: o que é mecânico e o que não é

| Barreira | Garante | Como |
|---|---|---|
| Ledger | nenhum registro `synced` sem `approved`; nenhum `approved` sem `described` **fresco** | `described` e `approved` amarrados a `{planId, mcpServer, database}` e ao destino de cada branch; toda escrita reconfere a config atual; `described` precisa ser posterior à última falha do plano |
| **Chamada ao ERP** (D11) | escrita nos modelos do tracker só com permissão válida | o `approve` grava `write-permit.json` (plano, servidor, banco, validade de 15 min); o hook `tracker-write-gate` (PreToolUse, matcher `mcp__.*`) nega a ferramenta de escrita do servidor do tracker sem permissão válida |
| Idempotência | retry não duplica | chave `devflow:<origem>:<kind>` procurada antes de criar |

Regra do gate, para as ferramentas `mcp__<tracker.mcpServer>__*`: as liberadas no mapa
(`gate.allowTools`, tipicamente as de leitura) passam; uma escrita cujo argumento de modelo
(`gate.modelArg`) aponta um modelo **fora** de `models` passa, e o usuário continua usando o mesmo
MCP para outras tarefas; o resto (modelo do tracker, nome fora da forma canônica — espaço, maiúscula, quebra de linha —,
mapa sem `models`, ou sem modelo identificável) exige permissão. O gate também nega o servidor do
tracker quando há estado de runtime versionado (permissão forjada por clone) ou o layout do
repositório não é suportado, e recusa permissão com validade acima dos 15 minutos.
Mapa ausente ou inválido nega todo o servidor. Ferramentas de outros servidores nunca são tocadas.

Custo: numa sessão na raiz da árvore principal de um projeto sem tracker, o hook roda builtins e
um `grep` por chamada MCP; fora da raiz, mais um `git rev-parse`. O node só roda em projeto que
pode ter o tracker ligado (diretório do Progresso presente ou bloco `tracker:` no `.devflow.yaml`,
o que cobre um `git clean -xdf`), olhando tanto o `$PWD` do hook quanto o `cwd` do payload. Com o
tracker ligado, o custo medido é de cerca de 45 ms por chamada MCP; o ledger só é lido quando a
decisão depende dele.

Resíduos declarados:
- quem tem escrita local em `.context/runtime/progress` pode forjar ledger e permissão — isso é
  acesso à máquina, não um vetor por clone (que a contenção fecha);
- o gate confia na configuração versionada do projeto (`.devflow.yaml` e mapa): protege contra erro
  do agente e contra instrução injetada por dado do tracker, não contra quem já controla o repositório;
- com a config ilegível o gate não decide; o sync falha fechado no mesmo caso, então nenhuma
  aprovação é possível;
- o `approve` é um comando que o próprio agente executa; a confirmação humana é a tela da skill.
  A documentação do Claude Code consultada na re-revisão não traz um `ask` para hooks, então uma
  injeção que convença o agente a pular a tela não é barrada mecanicamente. O destino fica amarrado
  no ledger e na CLI; o gate só limita a escrita à janela de 15 minutos de um lote aprovado;
- o gate só existe no Claude Code (`PreToolUse`); em outros runtimes a aprovação é só a tela da skill;
- repositório aninhado (addon com git próprio, sem config do tracker): coberto quando o runtime
  fornece `CLAUDE_PROJECT_DIR` ao hook; sem ele, uma sessão aberta dentro dele escapa do gate;
- uma worktree com checkout anterior à config do tracker fica sem gate (o gate lê a config da
  worktree corrente).

**Evidência:** sonda empírica no Claude Code 2.1.268 — um hook `PreToolUse` com matcher
`mcp__docsprobe__.*` recebeu `tool_name: mcp__docsprobe__list_libraries` (com `tool_input` e
`cwd`) e o `permissionDecision: deny` impediu a chamada.

### Mapa de campos em duas camadas

Canônico no plugin; mapa por projeto em `.context/tracker/<adapter>.map.yaml`, copiado verbatim e
nunca sobrescrito (ADR-012). Campos que não existem num Odoo padrão (`sprint_id`, `task_type`,
`complexity`, `pr_uri`, `x_devflow_branch`) são opcionais e resolvidos pelo schema ao vivo.
O mapa declara também a política do gate: `gate.allowTools` (ferramentas liberadas sem permissão)
e `gate.modelArg` (o argumento que carrega o modelo — `model` no MCP do Odoo 17, conferido no schema
das ferramentas `create_record`, `update_record`, `execute_method` e `search_records`).
Responsáveis: o autor do git é mapeado para `res.users` pelo e-mail; sem correspondência, fica
o usuário da sessão, e a tela mostra qual foi usado.

### Onde o Progresso mora: decidido por capacidade

Com horas e timesheet disponível → linha de `account.analytic.line` com `ref` = chave de
idempotência. Sem horas, ou sem timesheet → mensagem no chatter. Nota, marco e daily levam o
corpo (redigido) junto.

### Seleção do servidor MCP e impressão digital

`tracker.mcpServer` explícito (charset `[A-Za-z0-9_-]`), `expect.database` gravado pelo `init`
depois de confirmado. Sem auto-detecção.

### Gatilhos

**Shim** (`post-commit` + `post-rewrite`): POSIX `sh`, só builtins no caminho quente, raiz pela
árvore principal, recusa symlink, pula commit de merge (`HEAD^2`), escrita com `|| :` (sai 0
mesmo sob `sh -e`), nunca lê config.

**Instalação** (D12): só em `.git/hooks` da árvore principal, e só se `core.hooksPath` não estiver
definido em nenhum escopo. Em qualquer outro caso, nada é escrito no diretório de hooks: o
instalador imprime o trecho protegido para o gerenciador detectado (husky v9: script do usuário
em `.husky/<hook>`; lefthook: entrada no `lefthook.yml`; genérico). O trecho chama a cópia
estável em `<git-common-dir>/devflow-hooks/`, que não é versionada, e é inofensivo numa máquina
sem ela. O instalador decide o que é "seu" pelo conteúdo (cópia idêntica, ou marcador sem o
trecho): um hook alheio que recebeu o trecho nunca é sobrescrito, e o uninstall remove só as
linhas do trecho. O lefthook é detectado (ele regenera `.git/hooks`) e cai no caso do trecho
impresso.

**`enrich-auto`**: disparado pelo `post-tool-use` só quando o **comando** Bash é um `git commit`
(regex ancorada em `$BASH_CMD`); exige `observed` do HEAD no ledger e não repete um hash já
enriquecido.

**On-finish** (D13): na fase C, antes de finalizar a branch; na V para QUICK/SMALL. Sempre
filtrado pela branch do workflow. A autonomia é lida do estado real do workflow — o valor mais autônomo entre `prevc.json`
(`settings.autonomous_mode`), `stories.yaml` e `status.yaml`, na worktree e na árvore principal —, não do
argumento: em `autonomous`, só reporta, e o `approve` recusa.

### Tela de aprovação

Por branch: o `work_item` de destino ou "VAI CRIAR" com modelo e campos exatos. Por item: subject
redigido, os dois tempos, a confirmação de horas, os grupos de possível duplicata e os itens
**inalcançáveis** (commit desfeito por `reset`), que ficam fora da aprovação salvo inclusão
explícita. Identidade: "será criado como <usuário>", com o responsável mapeado.

### Cronômetro (D14)

Ligado só com `tracker.enabled` + `timing.enabled` e respeitando o gate por env do ADR-005
(`DEVFLOW_PROGRESS_TIMING=0` ou `DEVFLOW_INSTINCT_PROFILE=off` desligam). O `session-start`
materializa o marcador **em segundo plano**; o limite de tempo é interno ao node (não depende do
`timeout`, ausente no macOS). O carimbo usa builtins. A janela de cada commit começa no commit
anterior da mesma branch em qualquer estado (sem dupla contagem). O `approve` poda, por branch, os carimbos
anteriores à janela mais antiga ainda pendente daquela branch (as outras branches ficam intactas);
um `timing.jsonl` acima de 8 MiB é truncado na poda.

### Performance

Medido na fase R: quem não liga o tracker não paga custo mensurável. Com o tracker ligado, o
`sync-plan` consulta o git **em lote** (existência, dados, patch-id e alcançabilidade em 4
processos no total, e não 4 por commit); o `approve` recalcula o `planId` sem patch-id. Diffs
grandes não perdem o patch-id. O doctor avisa quando o ledger passa de 12 MiB.

## Segurança

- **Sem credencial no DevFlow** (ADR-004/005).
- **Contenção do estado local** (ver acima) — fecha o vetor por clone.
- **Dado não-confiável**: nomes vindos do tracker e subjects de commits de terceiros aparecem só
  dentro de `<UNTRUSTED_TRACKER_DATA>`; mensagens de erro nunca interpolam valor vindo do adaptador.
- **Branch validada** (`[A-Za-z0-9._/+-]`) em todo caminho; skills passam argumentos como argv,
  nunca montam linha de shell com dado do repositório.
- **Redação** antes de enviar ao ERP, incluindo chaves em português (`senha`, `chave`, `segredo`, `usuario`) — best-effort, não é scrubber de dado regulado.
- **Gate mecânico** no ledger e na chamada ao ERP (D11).
- **Cronômetro desligado por padrão**, com gate por env (ADR-005).

## Falhas

| Falha | Comportamento |
|---|---|
| MCP fora do ar, adaptador ausente, `enabled: false` | ledger acumula; sync reporta e para; commit nunca bloqueia |
| JSON do adaptador fora do schema | nada é gravado no ledger; a escrita no ERP já está barrada pelo gate |
| push falha em parte do lote | erro por registro; retry exige `described` novo |
| `--amend` / rebase | `rewritten` mantém a chave original |
| cherry-pick | agrupado por `patch-id` na tela |
| commit de merge | não gera Progresso |
| commit desfeito (`reset`) | `reachable:false`, fora da aprovação salvo inclusão explícita |
| hash sumiu (`filter-repo`) | `orphaned` |
| worktree removida | ledger intacto (mora na árvore principal) |
| branch recriada com o mesmo nome | âncora descartada pelo `firstOrigin` |
| symlink ou estado versionado em `runtime/progress` | recusa, sem tocar nada fora da raiz |
| impressão digital diverge / config trocada | fail-closed; permissão e aprovação antigas não valem |
| `create_anchor` falha depois de criar | `anchor_pending` + busca pelo campo branch antes de recriar |

## Testes

Nenhum teste toca um tracker real (`tracker-fake`). Todo repositório de teste nasce em tmpdir,
com `HOME` e `GIT_CONFIG_*` isolados.

| Nível | Cobre |
|---|---|
| unit | fold (com `rewritten` e squash), revalidação de evento, idempotência, schema, classificação, `readTracker`, cronômetro, redação pt-BR, mapa, contenção |
| integration | shim (worktree, `sh -e`, merge, symlink), instalador (hooksPath em todo escopo, trecho impresso), protocolo (impressão digital fresca, config trocada, permissão), alcançabilidade, lote do git, gate PreToolUse, doctor |
| e2e | ciclo completo com `tracker-fake` sem duplicata; §4.8 executada de verdade; hooks do plugin; ataque por clone com symlinks |

`requiredSignals: [unit, integration, e2e, lint]`.

**Spikes manuais (fase 2), só em cópia de teste do Odoo 17:** `message_post`; timesheet sem
`amount`; `x_devflow_branch`; create de sprint; o gate negando `create_record` sem permissão.

## Faseamento

| Fase | Entrega |
|---|---|
| 1 | Núcleo, contenção, shim e instalador, CLI e protocolo, gate PreToolUse, cronômetro, doctor, skills, fiação |
| 2 | Adaptador Odoo, mapa default com `readTools`, spikes |
| 3 | Adaptador Notion (ciclo próprio) |

## Alcance para projetos-cliente

- Ligar é por projeto. O mapa específico de um cliente mora no projeto.
- Com husky, lefthook ou `core.hooksPath`, o operador cola o trecho impresso uma vez.
- Worktrees funcionam (ledger na árvore principal).
- Layouts sem `*/.git` (bare + worktree, submódulo, `--separate-git-dir`) e git < 2.31 não são suportados (inertes; o doctor avisa).
- O gate de escrita só existe no Claude Code; em outros runtimes a aprovação é a tela da skill.
- Cronômetro depende dos hooks do Claude Code; em outros runtimes funcionam ledger, hook de git e sync.
- Commits feitos no servidor não geram Progresso.

## Resultado da fase R

| Revisor | Veredito | Achados que mudaram o desenho |
|---|---|---|
| Segurança | BLOCK | escrita seguindo symlink por clone (truncou `authorized_keys` em PoC); impressão digital reutilizável; gate só no ledger; branch sem validação |
| Código e cobertura | BLOCK | mesmos achados de contenção; cronômetro sem gate por profile (ADR-005); 4 testes do plano falhariam como escritos |
| Arquitetura | REVISE | worktree; commit desfeito por `reset` subia; on-finish depois do merge; autonomia dependente do agente |
| Devops | REVISE | husky v9, lefthook, `core.hooksPath` global, `sh -e`, merge pós-conflito |
| Performance | REVISE | 4 processos git por commit no sync; shim lento em rebase; `timing-mark` bloqueando a sessão; `patchId` perdendo diff > 1 MiB |

**Re-revisão (mesma data, só sobre o que mudou):** código PROCEED; segurança, devops, arquitetura e
performance REVISE, com PoC própria: destino trocável depois da aprovação, permissão forjada por
clone, perda de hook alheio encadeado, autonomia lida de uma fonte que ninguém grava, poda que
apagava carimbos de outras branches, janelas do cronômetro em O(n²). Todos corrigidos; as PoCs
viraram testes (tabela no topo do plano).

## ADRs

ADR-015 evolui (minor): contenção do estado local, impressão digital amarrada a servidor e banco,
gate mecânico na chamada ao ERP e escopo honesto do que é garantia mecânica. Alinhada às ADR-004,
005, 006, 011, 012, 013 e 014.

## Desvios declarados

1. O `enrich-auto` não preenche o contrato do harness (não há API estável).
2. `state → 1_done` e `pr_uri` depois do merge ficam para a camada de finalização.
3. Rotação do ledger fica para depois; o doctor avisa a partir de 12 MiB.
4. Notion é a fase 3.
