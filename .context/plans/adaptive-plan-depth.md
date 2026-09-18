---
type: plan
name: "Profundidade adaptativa dos planos"
description: "Cada tarefa do plano PREVC sai em completo, contrato ou esboço, decidido por regra determinística (plan-depth.mjs) e conferido por um verificador de plano (plan-depth-check.mjs)."
planSlug: adaptive-plan-depth
summary: "O writing-plans exige código completo em todo passo; num projeto real isso gerou 14,6 mil linhas e revisão inviável. A profundidade passa a variar por tarefa: completo onde errar custa caro (guardrail crítico ou semântica sutil de runtime), contrato no resto e esboço atrás de gate não concluído. A IA julga 4 sinais, a lib decide, o supervised aprova o mapa antes do detalhamento, a fase E executa em blocos delimitados por gate e detalha o bloco seguinte com floor. Escape: planning.depth full. Spec e plano canônicos em docs/superpowers; este arquivo é rastreio. 11 tasks TDD num bloco só; na v1 o AO paralelo só roda com stories legadas."
agents:
  - type: "backend-specialist"
    role: "Libs e CLIs de decisão, verificador, config e stories (Tasks 1-6)"
  - type: "documentation-writer"
    role: "Skills de fase, schema de stories e CHANGELOG (Tasks 7-11)"
  - type: "test-writer"
    role: "Casos de teste de cada contrato em RED antes da implementação"
  - type: "code-reviewer"
    role: "Fase R e revisão curta do bloco detalhado depois do gate"
  - type: "security-auditor"
    role: "Falha fechada das stories, leitura segura do plano e trava do AO (Tasks 4, 6 e 10)"
docs:
  - "architecture.md"
  - "development-workflow.md"
  - "testing-strategy.md"
  - "security.md"
phases:
  - id: "phase-1"
    name: "Planning"
    prevc: "P"
    required_sensors: ["lint"]
    summary: "Design aprovado seção a seção, revisado pelo arquiteto, ADR-016 criada e plano escrito com a profundidade aplicada à mão."
    deliverables:
      - "docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md"
      - ".context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md"
      - "docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md"
    steps:
      - order: 1
        description: "Brainstorming em 5 seções e revisão do arquiteto (18 achados incorporados)"
        assignee: "architect-specialist"
        deliverables:
          - "spec aprovado pelo usuário"
      - order: 2
        description: "Step 3.5: ADR-016 criada, audit 13/13"
        assignee: "architect-specialist"
        deliverables:
          - "ADR-016 no índice"
      - order: 3
        description: "Plano: mapa aprovado pelo usuário e tasks detalhadas por nível (13 na fase P, 11 depois da fase R)"
        assignee: "architect-specialist"
        deliverables:
          - "plano canônico commitado"
  - id: "phase-2"
    name: "Review"
    prevc: "R"
    required_sensors: ["lint"]
    summary: "Revisar o plano, inclusive a escolha de nível de cada tarefa, antes de escrever código."
    deliverables:
      - "veredito do code-reviewer"
      - "veredito do security-auditor"
    steps:
      - order: 1
        description: "Conferir a coerência entre sinais, nível e mapa em cada tarefa, e se algum sinal foi mal avaliado"
        assignee: "code-reviewer"
        deliverables:
          - "achados ou PROCEED"
      - order: 2
        description: "Revisar os contratos que falham fechado, a leitura segura do plano e a trava do AO"
        assignee: "security-auditor"
        deliverables:
          - "achados ou PROCEED"
  - id: "phase-3"
    name: "Execution"
    prevc: "E"
    required_sensors: ["unit", "e2e", "lint"]
    summary: "11 tasks num bloco só (sem gate nem esboço depois da fase R): libs e CLIs, falha fechada nas stories, skills de fase e verificação final."
    deliverables:
      - "scripts/lib/plan-depth.mjs, scripts/plan-depth-decision.mjs"
      - "scripts/lib/plan-depth-check.mjs, scripts/plan-depth-check.mjs"
      - "readPlanningDepth, readyGates, storiesToDetail, countWithDepth"
      - "skills prevc-planning, prevc-review, prevc-execution, autonomous-loop e demais atualizadas"
      - "plano canônico passa em check --require-map --autonomy=supervised --end-of-execution"
    steps:
      - order: 1
        description: "Task 1 — lib e CLI de decisão de profundidade"
        assignee: "backend-specialist"
        deliverables:
          - "test-plan-depth-decision e E2E verdes"
      - order: 2
        description: "Task 2 — parser de plano (CRLF, marcações ancoradas, cercas CommonMark, sem retrocesso)"
        assignee: "backend-specialist"
        deliverables:
          - "parsePlan e extractTask"
      - order: 3
        description: "Task 3 — regras do verificador e planBlocks"
        assignee: "backend-specialist"
        deliverables:
          - "23 códigos cobertos por fixture"
      - order: 4
        description: "Task 4 — CLI check, extract e blocks com leitura segura"
        assignee: "backend-specialist"
        deliverables:
          - "E2E do verificador verde"
      - order: 5
        description: "Task 5 — planning.depth no parser único"
        assignee: "backend-specialist"
        deliverables:
          - "readPlanningDepth e read-planning-depth"
      - order: 6
        description: "Task 6 — stories com profundidade: ondas, dispatch e runner"
        assignee: "backend-specialist"
        deliverables:
          - "ready, ready-gates, to-detail, count-with-depth; falha fechada"
      - order: 7
        description: "Task 7 — skill prevc-planning, schema de stories e teste de ligação"
        assignee: "documentation-writer"
        deliverables:
          - "test-plan-depth-skill-wiring verde"
      - order: 8
        description: "Task 8 — skills de revisão, fluxo, dispatch e config"
        assignee: "documentation-writer"
        deliverables:
          - "testes existentes das skills verdes"
      - order: 9
        description: "Task 9 — skill prevc-execution: blocos, gate e detalhamento"
        assignee: "documentation-writer"
        deliverables:
          - "security-escalation e tdd-enforcement verdes"
      - order: 10
        description: "Task 10 — skill autonomous-loop: seleção por profundidade e trava do AO"
        assignee: "documentation-writer"
        deliverables:
          - "test-autonomous-loop-omp-branch verde"
      - order: 11
        description: "Task 11 — CHANGELOG e verificação final"
        assignee: "documentation-writer"
        deliverables:
          - "unit, e2e e lint com exit 0"
  - id: "phase-4"
    name: "Validation"
    prevc: "V"
    required_sensors: ["unit", "e2e", "lint"]
    summary: "Sinais observados no ledger e validação da regra contra o plano real da Fase 0 de um projeto real (só leitura)."
    deliverables:
      - "unit, e2e e lint observados com exit 0"
      - "Task 12 da part-C1 sai completo por subtleRuntimeSemantics"
      - "tarefas de RLS saem completo por touchesCriticalGuardrail"
      - "linhas economizadas medidas"
    steps:
      - order: 1
        description: "Rodar os três runners e registrar no ledger do contrato verify"
        assignee: "test-writer"
        deliverables:
          - "três sinais observados"
      - order: 2
        description: "Aplicar a lib às 21 tarefas do plano da Fase 0 e conferir as duas previsões"
        assignee: "code-reviewer"
        deliverables:
          - "relatório de validação"
generated: "2026-09-16"
status: filled
progress: 61
scaffoldVersion: "2.0.0"
lastUpdated: "2026-09-18T14:32:46.701Z"
---

# Profundidade adaptativa dos planos

> Arquivo de rastreio do dotcontext. O conteúdo canônico está no spec e no plano abaixo; em caso de divergência, eles prevalecem.

## Task Snapshot

- **Spec:** `docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md`
- **Plano canônico:** `docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md` (11 tasks após a fase R; mapa revisado aprovado pelo usuário em 2026-09-16)
- **ADR:** `.context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md`
- **Handoff:** `.context/workflow/handoff-adaptive-plan-depth.md`
- **Sucesso:** o próprio plano canônico passa em `plan-depth-check.mjs check --require-map --autonomy=supervised --end-of-execution`, e a regra acerta as duas previsões contra a revisão da fase R do projeto real.

## Restrições globais

- Zero dependências; `node --test`; teste novo precisa de `git add` antes do `run-unit.sh`.
- `.devflow.yaml` só pelo parser único (ADR-011); `devflow-config.mjs` sem import novo.
- Skill não chama lib com `node -e` interpolado (SI-1).
- Texto de plano nunca vira literal dentro de comando de shell.
- `requiredSignals: [unit, e2e, lint]`.

## Revisão da fase R

REVISE nas revisões de viabilidade e segurança, com todos os achados incorporados em 2026-09-16. Decisão do usuário: na v1 o modo paralelo do AO só roda com stories legadas (`ao spawn --prompt` tira quebras de linha e limita a 4096 caracteres). Saíram o prompt do worker e o gate da entrega; o plano ficou com 11 tasks num bloco só.

## Fora de escopo

- Campo `criticality` obrigatório no frontmatter (abordagem B).
- Política por path no `.devflow.yaml` (abordagem C).
- Override de profundidade por execução.
- Divergência DevFlow × dotcontext sobre a fase C.
- Canal de contrato para workers do AO (ponteiro + hash ou entrega por arquivo).

## Execution History

> Last updated: 2026-09-18T14:32:46.701Z | Progress: 61%

### phase-3 [DONE]
- Started: 2026-09-17T00:46:15.212Z
- Completed: 2026-09-18T14:32:46.179Z

- [x] Step 1: Task 1 — lib e CLI de decisão de profundidade *(2026-09-17T00:55:34.641Z)*
  - Output: scripts/lib/plan-depth.mjs, scripts/plan-depth-decision.mjs, tests/validation/test-plan-depth-decision.mjs, tests/e2e/plan-depth.e2e.test.mjs (commit 21f19d9)
  - Notes: TDD RED→GREEN com evidência; 17 unit + 8 E2E; run-unit 2276/2276; lint ok; run-e2e exit 0 (conferido pelo revisor). Revisão da tarefa: spec ✅, qualidade aprovada. Menores adiados: lista de sinais booleanos duplicada no CLI (derivar de SIGNAL_CODES); relatório sem run-e2e.sh.
- [x] Step 2: Task 2 — parser de plano (CRLF, marcações ancoradas, cercas CommonMark, sem retrocesso) *(2026-09-18T11:38:13.527Z)*
  - Output: scripts/lib/plan-depth-check.mjs (parsePlan, extractTask), tests/lib/test-plan-depth-check.mjs, tests/fixtures/plan-depth/{valid-adaptive,legacy,nested-fence}.md (commit 3e89deb)
  - Notes: 21 casos do brief, TDD RED→GREEN; run-unit 2297/2297, run-e2e e run-lint exit 0. Revisão: spec ✅, qualidade aprovada; fixtures conferidas linha a linha (consumidas pela Task 3); levelText preserva (strict); parser linear (sem regex com retrocesso). Sessão caiu no meio; implementador retomado por SendMessage para fechar runners, commit e relatório. Menores adiados: dupla normalização em extractTask, aritmética duplicada na cerca sem fechamento, falta assert direto de levelText e de testCases populado.
- [x] Step 3: Task 3 — regras do verificador e planBlocks *(2026-09-18T12:02:20.431Z)*
  - Output: FINDING_CODES (23), checkPlan e planBlocks em scripts/lib/plan-depth-check.mjs; 23 fixtures em tests/fixtures/plan-depth/ (commit babd18e)
  - Notes: TDD por grupo de regra; 39 casos no arquivo; run-unit 2315/2315, e2e e lint exit 0. Revisão: spec ✅, qualidade aprovada; revisor simulou 13 fixtures contra as regras e todas bateram com o conjunto declarado; decideLevel/signalsFromCodes reusados (sem reimplementar a regra); ordenação por FINDING_CODES é sort explícito. Menores adiados: módulo com 770 linhas (parser + checker), MAP_MISMATCH (a)/(b) sem fixture isolada, byId colapsa ids duplicados, mensagens são prosa livre (consumidores devem casar por code).
- [x] Step 4: Task 4 — CLI check, extract e blocks com leitura segura *(2026-09-18T12:20:15.863Z)*
  - Output: scripts/plan-depth-check.mjs (check/extract/blocks com leitura segura) e casos E2E em tests/e2e/plan-depth.e2e.test.mjs (commit c5c2932)
  - Notes: 14 casos do brief em subprocesso; run-unit 2315, run-e2e e run-lint exit 0. Revisão: spec ✅, qualidade aprovada. Riscos conferidos pelo revisor: contenção por path.relative (recusa diretório irmão), symlink resolvido antes da comparação, FIFO recusado por fstat com O_NONBLOCK (testado ao vivo), descritor fechado em todo caminho, TypeError da lib vira saída 2. Menores adiados: Buffer.alloc de 1 MiB por chamada; dois estilos de erro (fail direto × CliError).
- [x] Step 5: Task 5 — planning.depth no parser único *(2026-09-18T12:34:56.058Z)*
  - Output: readPlanningDepth e subcomando read-planning-depth em scripts/lib/devflow-config.mjs; tests/lib/test-devflow-config-planning-depth.mjs e casos E2E (commit 9b16e3c)
  - Notes: 9 casos unit + 3 E2E; run-unit 2324, e2e e lint exit 0; pureza e paridade do parser único verdes (nenhum import novo). Revisão: spec ✅, qualidade aprovada; revisor conferiu no CLI em execução: aspas malformadas caem em full com aviso, depth de outro bloco não vaza, arquivo ausente devolve adaptive. Menor adiado: trim redundante no valor já trimado.
- [x] Step 6: Task 6 — stories com profundidade: ondas, dispatch e runner *(2026-09-18T12:54:56.238Z)*
  - Output: readyStories sem esboço/gate, readyGates, storiesToDetail e validateStoriesDepth em orchestrator-waves.mjs; countWithDepth e CLIs ready/ready-gates/to-detail/count-with-depth em orchestrator-dispatch.mjs; getNextStory ignora esboço em runner-lib.mjs (commit 78cbbbf)
  - Notes: 90 casos focados; run-unit 2352, e2e e lint exit 0. Revisão: spec ✅, qualidade aprovada; revisor verificou ao vivo gate:'true', gate:1, depth null/''/'Esboço' e esboço em NFD (todos falham fechado), ids por Set (toString não colide), legado byte-idêntico, CLI com exit 2 em subcomando desconhecido e guard por realpath (corrige bug pré-existente do symlink). Menor adiado: payload não-objeto (ex.: null) vira TypeError cru no stderr, sem erro de domínio.
- [x] Step 7: Task 7 — skill prevc-planning, schema de stories e teste de ligação *(2026-09-18T13:24:04.917Z)*
  - Output: skills/prevc-planning/SKILL.md (Steps 4a/4b/4c, gramática, Step 4.5, 5.5 e 6), templates/stories-schema.yaml, scripts/lib/path-resolver.mjs (saída 2), tests/validation/test-plan-depth-skill-wiring.mjs (commits c966d23, 5b1edf5)
  - Notes: run-unit 2359, e2e e lint exit 0; sete testes de skill verdes. Revisão reprovou na 1ª volta com 2 importantes (comando do Step 5.5 com variáveis indefinidas; frase contradizendo a gramática sobre a linha de profundidade); rodada de correção 1/5 resolveu os dois, confirmado por revisão escopada sem quebra nova. Falso positivo do revisor sobre ADR-016 inexistente (ela está commitada). Desvio de processo: implementador usou git stash apesar da proibição; stash list vazio, sem dano.
- [x] Step 8: Task 8 — skills de revisão, fluxo, dispatch e config *(2026-09-18T13:36:04.291Z)*
  - Output: skills/prevc-review, prevc-flow, parallel-dispatch, config (§3.1), references/skills-map.md, skills/using-devflow e chave de prevc-review no teste de ligação (commit 49498c9)
  - Notes: run-unit 2359, e2e e lint exit 0; wiring 5/5. Revisão: spec ✅, qualidade aprovada; bloco bash do critério Depth liga PLANO/DEPTH/AUTONOMY/REQUIRE_MAP no mesmo bloco e é consistente com o Step 5.5 do planning; sem AskUserQuestion novo no config; sem invasão de prevc-execution/autonomous-loop. Menor adiado: separador dos níveis com barra no config × pipe nos demais.
- [x] Step 9: Task 9 — skill prevc-execution: blocos, gate e detalhamento *(2026-09-18T13:47:52.470Z)*
  - Output: skills/prevc-execution/SKILL.md (plano canônico e blocos, execução em blocos, Depois do gate, desvio de contrato, Minimal Mode, gate da fase E, anti-patterns) e chaves no teste de ligação (commit 3971851)
  - Notes: run-unit 2359, e2e e lint exit 0; 109 casos de skill + shell de escalação de segurança verdes. Revisão: spec ✅, qualidade aprovada; 8 blocos nas âncoras corretas byte a byte; regra de bloco inequívoca nos três modos (reforçada no ponto de invocação do SDD); ordem aprovação → commit → próximo bloco conforme spec; TDD HARD-GATE, seção B6, referência ao autonomous-loop e 'test-first' intactos. Menor adiado: Step 3a ainda diz 'plan description' onde agora é o bloco.
- [x] Step 10: Task 10 — skill autonomous-loop: seleção por profundidade e trava do AO *(2026-09-18T14:05:45.295Z)*
  - Output: skills/autonomous-loop/SKILL.md (trava do AO no Step 1.6, seleção pelas três listas, Step 2.5 idempotente, resultado do gate, desvio de contrato strict, anti-patterns) e chaves no teste de ligação (commits 0ba558f, 0ed397b)
  - Notes: 6 âncoras byte a byte; heredocs validados como JSON e contra o CLI real (count-with-depth 1, to-detail S3, ready-gates S2, ready S4); run-unit 2359, e2e e lint exit 0. Revisão aprovou com 1 importante plan-mandated (Step 2.5 não idempotente entre commit e atualização da story); ruling do controlador corrigiu pelo estado do plano no git e a revisão escopada confirmou os três cenários de retomada. Spec alinhado na seção 7. Menores adiados: 'saída' × 'resultado' no Step 1.6; sem desempate em ready-gates; bloco de motivos de encerramento sem o estado 'só esboço esperando gate'.
- [x] Step 11: Task 11 — CHANGELOG e verificação final *(2026-09-18T14:32:46.179Z)*
  - Output: CHANGELOG.md (### Changed — Profundidade adaptativa dos planos, ADR-016) e .context/workflow/handoff-adaptive-plan-depth.md (commits 8b0a4af, 31da891, 9c1a242)
  - Notes: Cinco casos de verificação verdes: run-unit 2359 (baseline 2259), run-e2e exit 0, run-lint exit 0, plan-depth-check sobre o próprio plano com --require-map --autonomy=supervised --end-of-execution exit 0 e findings [], adr-audit da ADR-016 13/12 PASSED. Revisão: spec ✅; 1 importante (using-devflow fora da lista de skills) e 1 menor corrigidos na rodada 1, com a lista conferida por git diff --stat (8 skills alteradas, 8 citadas). Autorrevisão do implementador pegou erro factual próprio sobre definesSharedContract e corrigiu antes de reportar.
