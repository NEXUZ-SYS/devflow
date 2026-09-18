# Handoff — profundidade adaptativa dos planos (feature/adaptive-plan-depth)

> **Estado:** PREVC fase E **concluída** (11/11 tasks commitadas) e Task 11 (CHANGELOG e verificação final) feita: entrada em `CHANGELOG.md` `## [Unreleased]`, este handoff atualizado, e os cinco casos de verificação do brief da Task 11 confirmados (unit 2359/0 falhas, e2e exit 0, lint exit 0, `plan-depth-check.mjs check --require-map --autonomy=supervised --end-of-execution` exit 0 sem achados, `adr-audit.mjs 016-... --enforce-gate` PASSED). **Próximo passo: fase V** (`devflow:prevc-flow` → `prevc-validation`) — inclui a validação com evidência real no projeto real (fora deste worktree; ver "Pendências fora deste worktree").
> **Worktree:** `.claude/worktrees/feature+adaptive-plan-depth` · **Branch:** `feature/adaptive-plan-depth`, criada de `origin/main` (`e1552d9`).
> **Escala:** MEDIUM · **Autonomia:** supervised · **Modo:** Full.
> **Workflow ativo:** `adaptive-plan-depth`, iniciado por `workflow-init` em 2026-09-15 (estado em `.context/runtime/workflows/prevc.json`, fora do git).
> **Data:** 2026-09-18 (atualizado ao fechar a Task 11 — fim da fase E).

## Como retomar nesta janela

1. Abra uma sessão do Claude Code com o diretório de trabalho neste worktree.
2. Cole:

   ```
   /devflow retome o handoff .context/workflow/handoff-adaptive-plan-depth.md
   ```

3. A sessão deve continuar na fase V (`devflow:prevc-validation`, via `devflow:prevc-flow`): as 11 tasks da fase E estão commitadas, o CHANGELOG tem a entrada `### Changed — Profundidade adaptativa dos planos (ADR-016)` e o gate `plan-depth-check.mjs check --end-of-execution` passa sem achados. A ADR-016 segue `status: Proposto` (aprovação é humana, depois de revisão — `adr-builder` Hard Rule #5); `adr-audit.mjs --enforce-gate` já dá PASSED nela. O spec é a fonte de verdade do design; as seções abaixo são o histórico do brainstorming (fases P/R) e ficam como registro — o spec e o código já implementado prevalecem onde divergirem.

**Modo Full, resolvido na sessão 2:** o handoff original nasceu Lite porque o dotcontext MCP estava preso ao projeto real. Numa sessão iniciada neste worktree o MCP aponta para o DevFlow; `workflow-status` confirmou que não havia workflow aqui (o `feature/traceability-progress-integration` do checkout principal vive no `.context/runtime/` dele, que é gitignored e não é compartilhado entre worktrees) e o `workflow-init` rodou.

## O problema

O DevFlow delega o plano ao `superpowers:writing-plans`, que exige código completo em todo passo ("No Placeholders", "code blocks required for code steps"). Num projeto real, o plano da Fase 0 saiu com **14,6 mil linhas e 21 tarefas com código quase pronto**. Consequências observadas:

- revisão humana inviável, justamente com autonomia supervised;
- código escrito antes do spike que valida as versões (NestJS 12, Drizzle 1.0 RC, TypeScript 7);
- custo alto de planejamento e de revisão.

**Evidência a favor de variar a profundidade, não de abandonar o código:** as três revisões da fase R daquele plano acharam defeitos dos dois tipos. Alguns só apareceram porque havia código (condição de corrida no backoff de login), e outros eram de desenho e apareceriam num plano só com contrato (exceção de RLS fora da ADR-003). Relatório consolidado: `<projeto-real>/.context/plans/implementation/_rascunho-fase-0/revisao-fase-r.md`.

## Decisões do usuário (já tomadas)

| # | Pergunta | Decisão |
|---|---|---|
| 1 | O que a melhoria precisa resolver | Os quatro: revisão humana viável, nada de código antes do spike, execução confiável por agentes e custo de planejamento |
| 2 | Quem decide a profundidade | Conforme a autonomia. Supervised: a IA mostra o mapa tarefa → nível → motivo e espera aprovação antes de detalhar. Assisted e autonomous: a IA decide, registra o motivo e a fase R revisa |
| 3 | O que entra no nível intermediário | Interfaces exatas + casos de teste (nome, entrada, resultado esperado) + critérios de aceite. O executor escreve o teste antes de implementar |
| 4 | Quando o esboço vira detalhe | No checkpoint da fase E: ao concluir a tarefa de gate (ex.: spike), a execução pausa e o DevFlow detalha o bloco seguinte. Em supervised, o usuário aprova esse detalhamento |
| 5 | Projeto sem sinais de contexto | Padrão contrato. A IA sobe para completo quando o próprio pedido toca tema crítico (autenticação, isolamento de dados, criptografia, migração, pagamentos), e o plano registra que decidiu sem contexto |
| 6 | Rollout | Ligada por padrão, com `planning.depth: full` no `.devflow.yaml` como escape. Entra no CHANGELOG como mudança de comportamento |
| 7 | Abordagem | **A agora, B depois**: inferir dos artefatos existentes com uma lib de decisão, e a lib já lê um campo opcional de criticidade para quem quiser declarar |
| 8 | Quem aprova o bloco detalhado na fase E em assisted | O usuário (assisted promete humano em P e R, e o bloco é plano que ninguém leu) |
| 10 | AO paralelo com planos que têm profundidade | Na v1, só com stories legadas (fase R, achado R1: `ao spawn --prompt` tira quebras de linha e limita a 4096 caracteres). Canal de contrato para workers fica no backlog |
| 9 | Profundidade no SMALL | Varia por tarefa, com a mesma regra (SMALL é ajuste pouco maior que um bug e não precisa de plano detalhado). Risco aceito: SMALL não tem fase R, então em assisted/autonomous ninguém revisa o nível |

### Abordagens descartadas

- **B pura** (campo `criticality` obrigatório no frontmatter de ADRs, standards e knowledge): mexe em contratos de frontmatter, audits S1–S7 e K1–K5, loaders, materialização e nos 26 standards default. Escala LARGE. Fica para depois, se a inferência se mostrar fraca.
- **C** (política por caminho no `.devflow.yaml`): tira da IA a decisão pedida e a ADR-013 já rejeitou inferir sinal por path ("heurística frágil", D2).

## Design

### Seção 1 — Os três níveis (aprovada)

- **Completo:** código final em cada passo, como hoje. Reservado a onde errar sai caro: guardrail de segurança ou isolamento de dados, criptografia e autenticação, migração de dados, e contrato público consumido por várias tarefas.
- **Contrato:** arquivos tocados, interfaces com assinaturas exatas (Consumes/Produces), casos de teste com entrada e resultado, critérios de aceite e nomes já fixados (rotas, códigos de erro, tipos). Sem corpo de implementação. Trecho de referência só quando a API é obscura, com até dez linhas e rótulo de referência.
- **Esboço:** objetivo, entregável observável, dependências e qual gate destrava. Tarefa em esboço não pode ser executada: a fase E detalha antes.

Regras comuns aos três níveis:

- **TDD continua.** No contrato, o executor escreve o teste a partir dos casos antes de implementar. O gate test-first do Planning passa a aceitar "casos de teste" como teste declarado.
- **Cada tarefa declara** `**Profundidade:** <nível> · motivo: <sinais>`, logo abaixo do agente.
- **O cabeçalho do plano ganha o mapa**: tabela tarefa → nível → motivo curto.
- **A fase V não muda:** `requiredSignals` continua declarado à mão (ADR-013), nunca inferido da profundidade.

**Pontos em aberto nesta seção:** o tamanho do trecho de referência permitido no contrato, e se toda tarefa que cria contrato compartilhado deve ser sempre completa.

### Seção 2 — Sinais e regra de decisão (aprovada)

Espelha `scripts/lib/adr-decision.mjs`: a IA julga sinais booleanos por tarefa; a regra determinística vive na lib pura.

```
decideLevel({ blockedByGate, touchesCriticalGuardrail, subtleRuntimeSemantics,
              definesSharedContract, declaredCriticality })
  → { level, targetLevel, strict, reasons[] }
```

| Sinal | `true` quando | Evidência consultada |
|---|---|---|
| `touchesCriticalGuardrail` | errar custa caro | ADR com `category: seguranca`; knowledge `business-compliance`, `product-policies`, `operations-{secret-rotation,rollback,incident-response}`; ou o pedido nomeia auth, isolamento, cripto, migração, pagamentos |
| `subtleRuntimeSemantics` | correção depende de tempo, ordem, concorrência, retry/backoff, falha parcial | o defeito de corrida no backoff só apareceu porque havia código (relatório da fase R) |
| `definesSharedContract` | ≥2 tarefas do mesmo plano consomem a interface | grafo de dependências do plano, nunca o path (ADR-013 D2) |
| `blockedByGate` | a tarefa vem depois de um gate não concluído | ordem declarada no plano |

Regra por precedência: base `contrato` → `touchesCriticalGuardrail` ou `subtleRuntimeSemantics` ou `declaredCriticality === 'alta'` sobem para `completo` → `definesSharedContract` liga `strict` (não sobe nível) → `blockedByGate` torna `level = 'esboço'` e guarda o nível decidido em `targetLevel`. O detalhamento da fase E é rodar a mesma lib com `blockedByGate: false`. `declaredCriticality: 'baixa'` é registrado mas nunca abaixa o nível.

Decisões desta seção:

- **Standards ficam de fora da v1.** Medido neste worktree: `activation: always` é 1 de 26 (só `std-security`) e `enforcement.linter` é 26 de 26 — sinal quase constante e sinal constante. O que diriam já está em `touchesCriticalGuardrail`, e usá-los obrigaria a mudar o Step 1 do planning (que hoje carrega ADRs, knowledge e stacks, não standards).
- **Fecha o ponto em aberto da Seção 1:** tarefa que cria contrato compartilhado **não** vira completo; vira contrato `strict` (todas as assinaturas, todos os códigos de erro, um exemplo de chamada). No nível contrato as assinaturas já *são* o contrato.
- **Fecha o outro ponto em aberto:** trecho de referência em até 10 linhas, rotulado `// referência — não é a implementação`. O enforcement mecânico vai para a Seção 5.
- **Correção à Seção 1:** `esboço` deixa de ser um nível escolhido e passa a ser o estado diferido de um nível já decidido. Para quem lê o plano nada muda.

### Seção 3 — Fluxo por fase (aprovada)

**P.** O Step 4 passa a ter três passos. **4a, esqueleto:** tarefas com objetivo, arquivos, dependências e gates (`**Gate:** <o que valida>`), sem corpo. **4b, profundidade:** a IA julga os sinais por tarefa, a lib decide, o cabeçalho ganha o mapa; supervised para e espera aprovação, assisted/autonomous registram e seguem; sem ADRs nem knowledge, o cabeçalho registra que decidiu sem contexto. **4c, detalhamento:** o `writing-plans` preenche cada tarefa até o nível aprovado; o Step 4 declara que o nível prevalece sobre o "código em todo passo" do `writing-plans` nas tarefas contrato e esboço, e o "No Placeholders" vale para o que o nível exige (contrato com `TBD` numa assinatura é inválido). O mapa é aprovado antes do 4c porque o detalhamento é a parte cara. O Step 5.5 aceita casos de teste nas tarefas contrato; esboço fica isento ali e é cobrado no detalhamento.

**R.** A revisão de viabilidade ganha o critério profundidade: o revisor roda a lib de novo com os sinais registrados na tarefa, e divergência de nível é REVISE (julgar se o sinal foi mal avaliado continua com o revisor). "Granularity 2-5 minutes" vale para completo e contrato, não para esboço. De uma tarefa em esboço o R revisa só objetivo, entregável e gate.

**E.** Ao concluir a tarefa de gate, antes da próxima tarefa em esboço: (1) rejulgar os sinais das tarefas destravadas com o que o gate descobriu e rodar a lib com `blockedByGate: false`; o `targetLevel` aprovado no P é piso (sobe, nunca baixa); (2) reescrever as tarefas no arquivo do plano em commit próprio (`docs(plan): detalha o bloco pós-<gate>`); o plano do dotcontext nasce do spec no Step 5, então a estrutura rastreada não muda; (3) mini-R só do bloco: Step 3 (viabilidade) e Step R.x (conflito com ADR) do `prevc-review`; (4) aprovação: supervised e assisted → usuário; autonomous → agente pelo mini-R, escala em BLOCK. No loop autônomo, story em esboço com dependências concluídas entra no detalhamento em vez de executar. No modo paralelo do AO, story em esboço nunca vira worker; o detalhamento roda na sessão principal, entre ondas. Desvio de contrato: interface vinculante, corpo livre; mudar assinatura de contrato comum exige atualizar o plano antes de codar; mudar contrato `strict` é replanejamento e escala em qualquer autonomia (mesma regra do `autonomous-loop`: "Re-planning happens in P phase"). O gate da fase E exige nenhuma tarefa em esboço.

**V e C.** Não mudam.

### Seção 4 — Configuração e rollout (aprovada)

- **Chave:** `planning.depth` no `.devflow.yaml`, valores `adaptive` (padrão) e `full`. Lida só pelo parser único (ADR-011): função `readPlanningDepth` em `devflow-config.mjs` e subcomando `read-planning-depth`, no molde do `read-versioning`. Ausente ou `adaptive` → varia por tarefa; `full` → tudo completo; qualquer outro valor → `full` com aviso no Step 4 (inverso do `standards.materialize`). Não entra na entrevista do `config` nem no `project-init`; documentada na skill `config` e no CHANGELOG.
- **Escala:** QUICK não tem fase P. SMALL, MEDIUM e LARGE usam a mesma regra; a lib não conhece a escala. Esboço quase nunca aparece no SMALL.
- **`stories.yaml`:** cada story ganha `depth`, `target_depth` (só em esboço) e `plan_task` (ponteiro para a tarefa no plano; hoje o loop sequencial trabalha com um resumo e perde o código). O detalhamento atualiza os três e a `description`.
- **Worker do AO:** nasce da `main` (`defaultBranch: main`) e não vê o plano da branch de feature, então o prompt de spawn leva o texto da tarefa no nível decidido. Como o `ao spawn` recebe texto longo (flag ou arquivo) é fato externo: confirmar no docs-mcp ao escrever o plano (ADR-009). Workers rodam `scale:SMALL` e também planejam em contrato.
- **Compatibilidade:** plano sem mapa = todo completo; workflow em andamento não muda no meio.
- **Rollout:** CHANGELOG em `### Changed` com o escape `planning.depth: full`; versão sai do `release.yml` (`versioning: pipeline`, conferido). Fora da v1: override por execução (`/devflow depth:full`).

### Seção 5 — Testes e enforcement (aprovada)

- **Verificador de plano:** `scripts/plan-depth-check.mjs <plano.md>` com a lógica em `scripts/lib/plan-depth-check.mjs`; JSON de achados; saída 0/1/2. Regras: plano antigo nunca falha; mapa parcial ou divergente; nível diferente do que a lib calcula com os sinais declarados; contrato com bloco > 10 linhas, sem rótulo ou sem casos de teste; esboço sem `**Destrava com:**`, apontando para tarefa inexistente ou não-gate, ou com passos/código; `planning.depth: full` com tarefa não completa; flag de fim da fase E com esboço restante. Roda no Step 5.5, na fase R, após cada detalhamento e no gate da fase E.
- **Testes novos (comportamento, não content check):** `tests/validation/test-plan-depth-decision.mjs` (casos da precedência + laço nas 48 combinações conferindo invariantes); `tests/lib/test-plan-depth-check.mjs` (fixtures em `tests/fixtures/plan-depth/`, só leitura; borda 10/11 linhas); `tests/lib/test-devflow-config-planning-depth.mjs`; testes do orquestrador (esboço fora das prontas; prompt do worker); `tests/e2e/plan-depth.e2e.test.mjs` (scripts reais como subprocesso; `.devflow.yaml` em tmpdir); teste de ligação skill → script.
- **Armadilha:** `run-unit.sh` usa `git ls-files`; teste novo sem `git add` some da execução sem aviso.
- **Continuam verdes:** os cinco testes listados em "Testes que não podem quebrar"; 4a/4b/4c entram como `###` dentro de `## Step 4:`. Linha de base 2259 testes, 0 falhas.
- `requiredSignals: [unit, e2e, lint]`.
- **Validação real (fase V, só leitura no projeto real):** aplicar a lib às 21 tarefas do plano da Fase 0; previsões: `part-C1` Task 12 (backoff, R-1) sai completo por `subtleRuntimeSemantics`; tarefas de RLS (`part-A` Task 3, `part-C1` Task 11) saem completo por `touchesCriticalGuardrail`. Medir as linhas que as tarefas em contrato deixariam de ter. Previsão falha → regra da Seção 2 volta à mesa.

**Próximo:** spec → autorrevisão → revisão do usuário → Step 3.5 (ADR; número 016, porque a 015 está na branch `feature/traceability-progress-integration`) → `writing-plans`.

## Restrições verificadas

### ADRs do DevFlow que pesam nesta mudança

| ADR | Status | O que exige |
|---|---|---|
| 011 | Proposto | Qualquer campo de `.devflow.yaml` é lido por `scripts/lib/devflow-config.mjs`. Nunca re-parsear com grep ou regex |
| 013 | Proposto | `requiredSignals` é declarado, não inferido (D2). A fase V observa o ledger, nunca afirma |
| 006 | Proposto | Paths sempre por `context-paths.mjs`. Não criar arquivos em `docs/`, `agents/`, `skills/`, `plans/` por mecanismos devflow |
| 002 / 007 / 008 | Aprovado / Proposto | Frontmatter de standards é contrato. Mexer nele arrasta audits, loaders e materialização |
| 009 | Aprovado | Fato de biblioteca externa vem do docs-mcp-server, com `blockWeb: true` neste repositório |
| 010 | Proposto | Skill consome knowledge, nunca duplica conteúdo |
| 014 | Proposto | Não injetar conteúdo de entregável no system prompt; handoff é ponteiro |

### Testes que não podem quebrar

- `tests/validation/test-prevc-planning-step3.5.mjs`: exige a ordem `## Step 3` < `## Step 3.5` < `## Step 4:` e o vocabulário do Step 3.5 (4 sinais, heurística 3/4, 4 relações, 3 ações).
- `tests/validation/test-planning-required-signals.mjs`: exige `requiredSignals` e o vocabulário fechado no SKILL.md do planning.
- `tests/validation/test-tdd-enforcement.mjs`: exige HARD-GATE de TDD, RED/GREEN/REFACTOR, gatilhos de e2e e a citação de `superpowers:test-driven-development` no SKILL.md da execução.
- `tests/omp/test-phase-skills-roles.mjs`: planning cita `omp-roles.yaml` e `pi/plan`; review `pi/slow`; execution `pi/smol`.
- `tests/validation/test-structural.mjs`: frontmatter das skills e `name` igual ao diretório.

### Fatos do ambiente (conferidos neste worktree)

- Baseline verde: `bash tests/run-unit.sh` → 2259 testes, 185 suítes, 0 falhas.
- `package.json` sem dependências: nada a instalar.
- Não existe template de `.devflow.yaml`. As skills `config` e `project-init` montam bloco a bloco e aplicam com `scripts/lib/devflow-yaml-merge.mjs` (`mergeSection`).
- Não existe bloco `planning:` em lugar nenhum hoje: sem colisão.
- `readBlockField(src, block, field)` já lê escalar de qualquer bloco de topo — serve para `planning.depth` sem nova mecânica de parse.
- `.context/` do DevFlow não tem as camadas `business/`, `product/` nem `operations/`, e `loadKnowledgeIndex` devolve 0 docs. A funcionalidade precisa ser testada contra um projeto que tenha essas camadas (o projeto real tem).
- Nenhum artefato do DDC tem campo de risco ou criticidade. Os proxies disponíveis são: `category: seguranca` e `decision_kind` nas ADRs, `activation: always` e `enforcement.linter` nos standards, e os tipos `business-compliance`, `product-policies` e `operations-*` na taxonomia.
- O Step 1 do `prevc-planning` carrega ADRs, knowledge e stacks, mas **não** carrega standards. Se standards virarem sinal, esse Step precisa mudar.

## Mapa provável de arquivos

**Skills**
- `skills/prevc-planning/SKILL.md` — Step 1 (sinais de standards), Step 4 (decisão de profundidade e cabeçalho do plano), Step 4.5 (stories) e Step 5.5 (gate test-first aceitando casos de teste).
- `skills/prevc-review/SKILL.md` — o critério "Granularity: 2-5 minutes" e a revisão da escolha de nível.
- `skills/prevc-execution/SKILL.md` — carregar tarefa em esboço, pausa de detalhamento no checkpoint.
- `skills/autonomous-loop/SKILL.md` — prompt do worker do AO, que hoje manda só título e aceite.
- `skills/parallel-dispatch/SKILL.md` — por tarefa exige `Task/Agent/Inputs/Outputs/Verification`.
- `skills/prevc-flow/SKILL.md`, `references/skills-map.md`, `skills/using-devflow/SKILL.md` — menções ao contrato do plano.

**Código e dados**
- Novos `scripts/lib/plan-depth.mjs` (lib pura) e `scripts/plan-depth-decision.mjs` (CLI), no padrão do `adr-decision.mjs`: entrada por flags, saída JSON, zero dependências.
- `scripts/lib/devflow-config.mjs` — leitura do bloco `planning:`.
- `templates/stories-schema.yaml` — campo de profundidade por story.
- `scripts/lib/standards-loader.mjs` — hoje não lê `activation`.
- `CHANGELOG.md` e versão do plugin.

**Testes novos**
- `tests/validation/test-plan-depth-decision.mjs` (lib + CLI, como o `test-adr-decision.mjs`).
- Doc-test do `prevc-planning` para o novo Step de profundidade.

## Material de origem (outro repositório, só leitura)

- Plano que motivou a mudança: `<projeto-real>/.context/plans/implementation/2026-09-14-fase-0-fundacoes.md`.
- Partes editáveis: `.../_rascunho-fase-0/` (`00-header-outline.md`, `01-conventions.md`, `part-A.md` … `part-D.md`, `99-apendice.md`).
- Revisões da fase R consolidadas: `.../_rascunho-fase-0/revisao-fase-r.md`.

## Achados fora do escopo

- **DevFlow e dotcontext divergem sobre a fase C.** O `prevc-flow` roda a Confirmation a partir do MEDIUM (`skills/prevc-flow/SKILL.md`, diagrama), mas o `scaling.js` do dotcontext só inclui C no LARGE (`@dotcontext/cli/dist/harness/domain/workflow/scaling.js`: MEDIUM = `['P','R','E','V']`). Por isso o `workflow-status` deste workflow mostra `C: skipped — Not required for scale MEDIUM`. Não tratado aqui.

## Pendências fora deste worktree

O projeto real está com a fase R aberta e **11 decisões do usuário** pendentes (evoluções de ADR e escopo), além de 6 achados bloqueantes. Isso não bloqueia o trabalho aqui, mas é a fila do outro repositório.
