---
type: plan
name: Rastreabilidade de execução com tracker externo
description: Todo commit num projeto com o tracker ligado vira um Progresso rastreável até a tarefa, a sprint e os ancestrais num tracker externo, via porta MCP + Skill (ADR-015), sem bloquear o commit e sem escrever no tracker sem aprovação.
planSlug: traceability-progress-integration
summary: "Porta de tracker MCP + Skill (ADR-015 v1.1.0). Núcleo vendor-neutral valida por schema o contrato de 4 operações (describe, resolve, create_anchor, push). Ledger append-only em .context/runtime/progress/ da árvore principal, fora do git e contido (sem symlink, sob a raiz, recusa se versionado), alimentado por shim post-commit + post-rewrite instalado só em .git/hooks (D12). Aprovação e impressão digital viram eventos amarrados a servidor e banco, frescos e de uso único; o approve emite uma permissão e um hook PreToolUse nega a escrita no servidor do tracker sem ela (D11). On-finish antes do merge (D13); cronômetro opt-in com gate por env (D14). Fase 1 (tasks 1-16) é núcleo testável sem ERP; fase 2 (tasks 17-19) é o adaptador Odoo 17 e spikes em cópia de teste. 19 tasks, 18 test-first e 1 spike manual; código das 19 tasks validado em sandbox (483 testes + regressão do auto-mine) depois de três rodadas de revisão (revisão, re-revisão e confirmação), com as PoCs dos revisores convertidas em testes."
agents:
  - type: "backend-specialist"
    role: "Libs do Progresso, CLI, protocolo de sync, doctor, registro de hashes e mapa do Odoo"
  - type: "devops-specialist"
    role: "Shim de git hook, instalador com core.hooksPath, hooks do plugin e spikes em cópia de teste"
  - type: "test-writer"
    role: "Adaptador falso e e2e do ciclo completo sem duplicata"
  - type: "documentation-writer"
    role: "Skills progress-ops, tracker-sync, tracker-fake, tracker-odoo e o comando devflow-progress"
  - type: "feature-developer"
    role: "Fiação em config, project-init e nas fases V e C"
  - type: "security-auditor"
    role: "Gate de aprovação, impressão digital, contenção de dado do tracker e redação"
  - type: "performance-optimizer"
    role: "Custo por chamada nos hooks post-tool-use e session-start"
  - type: "code-reviewer"
    role: "Revisão do plano e das 18 tasks contra a spec e a ADR-015"
docs:
  - "project-overview.md"
  - "development-workflow.md"
  - "testing-strategy.md"
phases:
  - id: "phase-1"
    name: "Planning"
    prevc: "P"
    required_sensors: ["lint"]
    summary: "Spec aprovada e enriquecida pela revisão de viabilidade, ADR-015 criada e plano de 18 tasks escrito contra o código real da v3.4.0."
    deliverables:
      - "docs/superpowers/specs/2026-09-10-traceability-progress-integration-design.md"
      - "docs/superpowers/plans/2026-09-10-traceability-progress-integration.md"
      - ".context/engineering/adrs/015-tracker-mcp-skill-port-v1.1.0.md"
      - "18 tasks: 17 test-first e 1 spike manual; sem placeholder proibido"
    steps:
      - order: 1
        description: "Brainstorming: 10 decisões fechadas (D1-D10) e schema real do Odoo 17 inspecionado em somente leitura"
        assignee: "architect-specialist"
        deliverables:
          - "spec aprovada"
      - order: 2
        description: "Revisão de viabilidade contra o código e o git (sonda de hooks no git 2.43.0) e ADR-015 enxuta"
        assignee: "architect-specialist"
        deliverables:
          - "spec enriquecida; ADR-015 com audit 13/13"
      - order: 3
        description: "Plano de 18 tasks com código real, interfaces por task e cobertura da spec"
        assignee: "architect-specialist"
        deliverables:
          - "plano aprovado pelo operador"
  - id: "phase-2"
    name: "Review"
    prevc: "R"
    required_sensors: ["lint"]
    summary: "Revisar o plano contra os pontos de risco antes de escrever código."
    deliverables:
      - "veredito do security-auditor sobre o gate de aprovação e a contenção"
      - "veredito do devops-specialist sobre shim e instalador"
      - "veredito do code-reviewer sobre cobertura e desvios"
    steps:
      - order: 1
        description: "Gate: o encadeamento described → approved → escrita é suficiente? Existe caminho de escrita no tracker que escape do ledger?"
        assignee: "security-auditor"
        deliverables:
          - "decisão registrada"
      - order: 2
        description: "Shim e instalador: exit 0 em todos os caminhos, core.hooksPath, encadeamento com hook alheio e a mudança de destino do post-merge sob husky"
        assignee: "devops-specialist"
        deliverables:
          - "veredito sobre o shim e a regressão do auto-mine"
      - order: 3
        description: "Contenção: moldura UNTRUSTED_TRACKER_DATA, allowlist, redação do subject; nome vindo do tracker nunca vira instrução"
        assignee: "security-auditor"
        deliverables:
          - "veredito sobre contenção e redação"
      - order: 4
        description: "Custo nos hooks: post-tool-use a cada chamada (grep, date, git) e session-start (timeout 1 node)"
        assignee: "performance-optimizer"
        deliverables:
          - "decisão sobre custo e limites"
      - order: 5
        description: "Cobertura da spec e os 4 desvios declarados no plano"
        assignee: "code-reviewer"
        deliverables:
          - "tabela de cobertura conferida"
  - id: "phase-3"
    name: "Execution"
    prevc: "E"
    required_sensors: ["lint", "unit"]
    summary: "Implementar as 19 tasks em ordem (cadeia blocked_by no plano), RED-GREEN-REFACTOR, um commit por task, por pathspec. A Task 19 depende da cópia de teste do Odoo 17 fornecida pelo operador."
    deliverables:
      - "scripts/lib/progress-{fs,ledger,classify,timing,contract,git,local,sync}.mjs, tracker-map.mjs, tracker-gate.mjs, workflow-autonomy.mjs, mcp-config.mjs"
      - "scripts/progress-cli.mjs, scripts/tracker-gate.mjs e scripts/tracker-fake.mjs"
      - "assets/tracker/hooks/devflow-progress-hook.sh; install-git-hook.sh com a política D12; uninstall-git-hook.sh"
      - "hooks/tracker-write-gate (PreToolUse mcp__.*) e hooks/progress-lib.sh"
      - "readTracker() e readProtectedBranches() no parser único; chaves progress e tracker no context-paths"
      - "checks tracker-mcp e tracker-hook; git-hooks pela política D12"
      - "skills progress-ops, tracker-sync, tracker-fake, tracker-odoo; comando devflow-progress"
      - "assets/tracker/odoo.map.yaml (com a política do gate) validado contra o schema real"
    steps:
      - order: 1
        description: "Tasks 1-6: config, contenção + ledger, classificação, cronômetro, contrato + mapa, fatos do git em lote"
        assignee: "backend-specialist"
        deliverables:
          - "libs puras com guard de fornecedor e de pureza; PoC de symlink da fase R reproduzida e barrada"
      - order: 2
        description: "Task 7: shim post-commit/post-rewrite e instalador só em .git/hooks (trecho impresso sob core.hooksPath)"
        assignee: "devops-specialist"
        deliverables:
          - "amend, rebase, squash, merge pós-conflito e worktree provados; regressão do auto-mine verde"
      - order: 3
        description: "Tasks 8-12: CLI, protocolo de sync, gate PreToolUse, adaptador falso com e2e e hooks do plugin"
        assignee: "backend-specialist"
        deliverables:
          - "ciclo completo e2e sem duplicata; aprovação de uso único; gate nega escrita sem permissão"
      - order: 4
        description: "Tasks 13-16: doctor, registro de hashes, skills, comando e fiação (on-finish antes do merge)"
        assignee: "feature-developer"
        deliverables:
          - "guards de menu e de manifesto verdes; §4.8 executada de verdade no e2e"
      - order: 5
        description: "Tasks 17-19: mapa do Odoo 17, skill tracker-odoo e spikes em cópia de teste (inclui o gate numa sessão real)"
        assignee: "backend-specialist"
        deliverables:
          - "resultado dos spikes registrado na spec"
  - id: "phase-4"
    name: "Validation"
    prevc: "V"
    required_sensors: ["lint", "unit", "integration", "e2e"]
    summary: "Os quatro sinais observados no ledger e as invariantes da ADR-015 provadas."
    deliverables:
      - "run-lint, run-unit, run-integration e run-e2e observados com exit 0"
      - "nenhuma escrita registrada sem approved; nenhum approved sem described"
      - "núcleo sem nome de fornecedor; shim sem config e sem node"
    steps:
      - order: 1
        description: "Rodar os quatro runners e registrar no ledger do contrato verify"
        assignee: "test-writer"
        deliverables:
          - "quatro sinais observados"
      - order: 2
        description: "Conferir a cobertura da spec e os desvios declarados contra as tasks entregues"
        assignee: "code-reviewer"
        deliverables:
          - "tabela de cobertura conferida"
      - order: 3
        description: "Auditar a implementação contra os guardrails e o enforcement da ADR-015"
        assignee: "security-auditor"
        deliverables:
          - "veredito de segurança"
  - id: "phase-5"
    name: "Confirmation"
    prevc: "C"
    required_sensors: ["lint"]
    summary: "Finalizar a branch, atualizar a documentação e sinalizar o release pela pipeline."
    deliverables:
      - "README e CHANGELOG atualizados"
      - "PR mergeado"
      - "sinalização do release (versioning: pipeline)"
    steps:
      - order: 1
        description: "Documentação e changelog da feature"
        assignee: "documentation-writer"
        deliverables:
          - "README e CHANGELOG"
      - order: 2
        description: "Finalizar a branch conforme o autoFinish do .devflow.yaml"
        assignee: "devops-specialist"
        deliverables:
          - "merge e sinalização do release"
generated: "2026-09-11"
status: filled
progress: 6
scaffoldVersion: "2.0.0"
lastUpdated: "2026-09-14T20:42:42.712Z"
---

# Rastreabilidade de execução com tracker externo

> **Plano detalhado (fonte da verdade para execução):** `docs/superpowers/plans/2026-09-10-traceability-progress-integration.md`
> **Spec:** `docs/superpowers/specs/2026-09-10-traceability-progress-integration-design.md`
> **Decisão:** ADR-015 (`.context/engineering/adrs/015-tracker-mcp-skill-port-v1.1.0.md`, `status: Proposto`)

## Task Snapshot

- **Objetivo:** num projeto com o tracker ligado, todo commit vira um Progresso rastreável até a tarefa, a sprint e os ancestrais no tracker externo.
- **Sinal de sucesso:** no e2e com o adaptador falso, 3 commits + um `--amend` viram 3 Progressos, sobem aprovados e ficam `synced`. Repetir o push não cria registro novo, e um amend depois do sync não reabre nada. Com impressão digital divergente, nada é aprovado nem escrito.
- **Origem:** o fluxo de `docs/.ai/` (Épico → Sprint → Estória → Progresso → Commit), com o Odoo 17 interno no lugar do Notion.

## Restrições globais

| Restrição | Por quê |
|---|---|
| Nada é registrado como escrita no tracker sem `approved` do mesmo plano | a aprovação vira fato no ledger, não só prosa na skill |
| `approved` exige `described` (impressão digital) | um servidor MCP errado nunca chega a escrever |
| Núcleo sem nome de fornecedor | trackers novos entram como skill, sem mudar o núcleo (ADR-015) |
| Shim: exit 0, sem node, sem config, sem texto livre | um bug na rastreabilidade não pode impedir um commit |
| Ledger em `.context/runtime/`, fora do git | hook que grava arquivo versionado suja a árvore a cada commit |
| Chave de idempotência pelo hash original, seguida por `rewritten` | amend e rebase disparam `post-commit` de novo (provado no git 2.43.0) |
| `.devflow.yaml` só pelo parser único | ADR-011 |
| Testes de git em tmpdir, com HOME e GIT_CONFIG_* isolados | nunca mutar diretório versionado |
| Tasks não fazem `gh`, PR, push nem merge | isso é da fase C |

## Fora de escopo

- Adaptador Notion (fase 3, ciclo próprio).
- `state → 1_done` no merge e `pr_uri`, que ficam na camada de finalização.
- Auto-update do mapa pelo context-sync; poda de `anchors.json`; rotação do ledger.
- `contract` do harness no `enrich-auto`.

## Evidência a coletar

- Quatro runners com exit 0, registrados no ledger do contrato `verify:`.
- O e2e `tests/e2e/progress-cycle.e2e.test.mjs` verde, provando zero duplicata.
- A seção "Resultado dos spikes" na spec, com a evidência literal de cada spike.

## Execution History

> Last updated: 2026-09-14T20:42:42.712Z | Progress: 6%

### phase-1 [DONE]
- Started: 2026-09-11T19:04:30.300Z
- Completed: 2026-09-11T19:04:30.300Z

### phase-2 [DONE]
- Started: 2026-09-11T19:04:31.163Z
- Completed: 2026-09-11T19:04:31.163Z

### phase-3 [IN PROGRESS]
- Started: 2026-09-11T19:04:29.176Z
- Completed: 2026-09-11T22:22:20.181Z

- [x] Step 1: Tasks 1-6: config, contenção + ledger, classificação, cronômetro, contrato + mapa, fatos do git em lote *(2026-09-11T22:22:20.181Z)*
  - Output: Tasks 1-6: libs puras com guard de fornecedor e de pureza; PoC de symlink da fase R reproduzida e barrada
  - Notes: Tasks 1 a 6 concluídas, cada uma com revisão independente.

| Task | Commits |
|---|---|
| 1 readTracker | 376ca05 |
| 2 contenção + ledger | e6da840, e9b525c |
| 3 classify | b1334dd |
| 4 timing | 5e61285, 45f2a0c |
| 5 contrato + mapa | ccfae57, 238af7a, 2e2c777, 61b837b |
| 6 progress-git | e596da2, 5864c1b, 68b1e70 |

Defeitos que vieram do plano e foram corrigidos nas rodadas de revisão:
- `validateEvent` aceitava campo ausente, tipo trocado e campo desconhecido;
- a poda do cronômetro truncava tudo em qualquer erro de E/S;
- o contrato aceitava array no lugar de URI, e o mapa perdia campo obrigatório;
- `gate.allowTools` aceitava ferramenta de escrita;
- ambiente de git herdado furava a contenção do `trackedRuntime`;
- `commitsInfo` aceitava registro forjado;
- o patch-id mudava com a config do usuário.

Sensores do contrato E, todos verdes: lint, unit 2384/2384, integration 192/192 e e2e.
- [ ] Step 2: Task 7: shim post-commit/post-rewrite e instalador só em .git/hooks (trecho impresso sob core.hooksPath) *(in progress)*
  - Notes: Task 7 CONCLUÍDA (commits d690d67, a4093c4, 782820a), com revisão e duas rodadas de correção. O passo fica como "em andamento" de propósito: marcar como concluído dispara commit automático sem pathspec no dotcontext, e o índice tem 22 renames do operador. A fonte real de estado é o ledger SDD.

Entregue: shim post-commit/post-rewrite (saída zero em 4 shells, 2 processos git, recusa symlink) e instalador só em .git/hooks. Corrigido na revisão: backup do hook do usuário que se autodestruía no upgrade, escrita através de symlink no install e no uninstall, detecção de lefthook por glob, erro de I/O com código próprio e mensagens em pt-BR.

Regressão do post-merge: 17/17 antes e depois. Unit 2384, integration 226.
- [ ] Step 3: Tasks 8-12: CLI, protocolo de sync, gate PreToolUse, adaptador falso com e2e e hooks do plugin *(in progress)*
  - Notes: Grupo "Tasks 8-12" concluído. O status fica em "em andamento" de propósito: marcar como concluído dispara um commit automático sem pathspec, e o índice tem 22 renames do operador.

- **Task 8 (CLI local):** concluída. Commits d4ac694 e c016b86.
- **Task 9 (protocolo de sync):** concluída após 5 rodadas. Commits 75c721a, f7a0914, be06be9, 3cf7fc3, 8fade02 e c0c4e73.
  - Entregas: evento `push_pending` e recorte do lote aberto pelo último fechamento.
  - A redação de segredos foi redesenhada para reconhecer o token antes de decidir. Ela continua best-effort por denylist; a garantia é o portão humano D11. No checkpoint 2, o operador aceitou a redação como best-effort declarada.
- **Task 10 (gate de escrita D11 no PreToolUse):** concluída após 4 rodadas. Commits c91883a, 0d7fadc, da606c0, 8318c14 e 477ec37.
  - Fechados: $PWD fora dos candidatos, falha do node virando allow, executor genérico, bypass por symlink e falso negativo do pré-filtro.
  - A rodada 2 passou a emitir `permissionDecision: allow`, que pula o prompt de permissão. A rodada 3 corrigiu: o gate nunca mais emite allow, e abster-se é stdout vazio.
  - `allowTools` virou allowlist de leitura, com uma camada por segmento contra nomes compostos. Na ambiguidade, o parser do shell escolhe o lado seguro.
  - Entrou um teste de propriedade com node falso, 2376 saídas enumeradas pelo revisor.
- **Task 11 (adaptador falso, e2e do ciclo, ataque por clone):** concluída após 2 rodadas. Commits ba159c5, 251f12b e 9576b48.
  - O e2e agora prova por mutação: idempotência do lado do plugin, propagação de progressHome e ausência de write-permit na recusa.
  - O tracker-fake recusa symlink no --remote e no --items, grava via tmp+rename, valida a forma do estado e não ecoa conteúdo no stderr.
  - O guard do finalize-pure passou a cobrir as 11 libs progress-*/tracker-*, com teste de trava.
- **Task 12 (hooks do plugin: marcador, carimbo e enrich-auto):** concluída após 1 rodada. Commits b8c400e e 91101d9.
  - O carimbo do cronômetro recusa runtime versionado por clone: só grava quando `git ls-files` do diretório do Progresso sucede e vem vazio, a mesma regra do trackedRuntime da CLI.

Sensores verdes em 91101d9: unit 2536, integration 282, e2e 79.
- [ ] Step 4: Tasks 13-16: doctor, registro de hashes, skills, comando e fiação (on-finish antes do merge) *(in progress)*
  - Notes: Tasks 13–16 concluídas e revisadas (SDD). T13 doctor (tracker-mcp, tracker-hook, git-hooks D12): f31718b+6ab5b06 (ruling: WARN avisa gate inerte quando mcpServer ≠ prefixo real; rodada 1: contenção via progressDir e bloco inválido sem repair de desinstalar). T14 família assets/tracker no registro de hashes: a4bbf5b (known-hashes.json intocado). T15 skills progress-ops/tracker-sync/tracker-fake + comando devflow-progress: e451fdf+9ec96aa (texto exato + best-effort antes do approve; rodada 1: heredoc para texto de terceiros, resultados por stdin, R absoluto, nada enviável, moldura completa). T16 fiação config §4.8/init/V/C + mcp-servers: 2e29942+d7d0cf3 (contenção [ -h ] no preparo; rodada 1: impressão digital sem record, §5 alcança o tracker, --branch= vazio recusado, helper tira GIT_* herdado de 7 testes). Sensores verdes em d7d0cf3: unit 2561, integration 304, e2e 85. Pendência de CLI parked para a revisão final: approvePlan sem destino enviável e comando de abortar lote.
- [ ] Step 5: Tasks 17-19: mapa do Odoo 17, skill tracker-odoo e spikes em cópia de teste (inclui o gate numa sessão real) *(in progress)*
  - Notes: Tasks 17, 18 e 18b concluídas e revisadas (SDD); Task 19 (spikes na cópia de teste do Odoo 17) pendente, com os dados de conexão a pedir ao operador. O status fica em "em andamento" de propósito: marcar como concluído dispara um commit automático sem pathspec, e o índice tem 22 renames do operador.

- **Task 17 (mapa default do Odoo 17 + resolve-map):** commit e5e1e9a, review aprovada.
  - O comentário do gate foi reescrito coerente com o gate real, e um teste trava modelScopedTools vazio (decisão 2b do operador).
  - O sensor unit falhou uma vez de forma intermitente e não reproduziu em 3 execuções (inclusive com CPU saturada). Levado à revisão final.
- **Task 18 (skill tracker-odoo):** commits 5e1d344 e 7653d92, 1 rodada.
  - resolve-map por stdin com mapa absoluto, nota do atrito para o operador e prefixo claude_ai_.
  - Rodada 1: casos vazios do contrato, create_anchor idempotente com resolveFirst, nomes de campo vindos do mapa, HARD-GATE como allowlist (create_record só em tarefa/timesheet; message_post como mail.mt_note, sem partner_ids), sem criação de sprint, heredoc seguro e moldura nas escolhas.
- **Task 18b (fechar e abortar lote na CLI; acrescentada no checkpoint 3):** commit e481623, review aprovada.
  - approvePlan recusa lote sem destino enviável antes de gravar.
  - O evento aborted fecha o lote por fonte única (BATCH_CLOSE).
  - progress-cli abort --plan apaga a permissão.
  - A tracker-sync oferece o abort depois de PARAR, com confirmação.

Sensores verdes em e481623: unit 2572, integration 324, e2e 86.

Para a revisão final: gate mecânico libera qualquer ferramenta durante a permissão, cópia de projeto com CRUD em modelScopedTools, clearPermit incondicional.
