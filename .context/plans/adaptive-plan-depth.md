---
type: plan
name: "Profundidade adaptativa dos planos"
description: "Cada tarefa do plano PREVC sai em completo, contrato ou esboço, decidido por regra determinística (plan-depth.mjs) e conferido por um verificador de plano (plan-depth-check.mjs)."
planSlug: adaptive-plan-depth
summary: "O writing-plans exige código completo em todo passo; num projeto real isso gerou 14,6 mil linhas e revisão inviável. A profundidade passa a variar por tarefa: completo onde errar custa caro (guardrail crítico ou semântica sutil de runtime), contrato no resto e esboço atrás de gate não concluído. A IA julga 4 sinais, a lib decide, o supervised aprova o mapa antes do detalhamento, a fase E executa em blocos delimitados por gate e detalha o bloco seguinte com floor. Escape: planning.depth full. Spec e plano canônicos em docs/superpowers; este arquivo é rastreio. 13 tasks TDD, a 12 em esboço atrás do gate da 8."
agents:
  - type: "backend-specialist"
    role: "Libs e CLIs de decisão, verificador, config e orquestrador (Tasks 1-8)"
  - type: "documentation-writer"
    role: "Skills de fase, schema de stories e CHANGELOG (Tasks 9-13)"
  - type: "test-writer"
    role: "Casos de teste de cada contrato em RED antes da implementação"
  - type: "code-reviewer"
    role: "Fase R e revisão curta do bloco detalhado depois do gate"
  - type: "security-auditor"
    role: "Prompt do worker fora do shell e falha fechada das ondas (Tasks 6-8, 12)"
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
        description: "Plano: mapa aprovado pelo usuário e 13 tasks detalhadas por nível"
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
      - "veredito do security-auditor sobre as Tasks 6, 7, 8 e 12"
    steps:
      - order: 1
        description: "Conferir a coerência entre sinais, nível e mapa em cada tarefa, e se algum sinal foi mal avaliado"
        assignee: "code-reviewer"
        deliverables:
          - "achados ou PROCEED"
      - order: 2
        description: "Revisar o contrato das CLIs que falham fechado e o prompt do worker gravado em arquivo"
        assignee: "security-auditor"
        deliverables:
          - "achados ou PROCEED"
  - id: "phase-3"
    name: "Execução — bloco 1 (Tasks 1 a 8)"
    prevc: "E"
    required_sensors: ["unit", "e2e", "lint"]
    summary: "Libs, CLIs e o gate da entrega do prompt ao ao spawn. Termina no gate da Task 8."
    deliverables:
      - "scripts/lib/plan-depth.mjs e scripts/plan-depth-decision.mjs"
      - "scripts/lib/plan-depth-check.mjs e scripts/plan-depth-check.mjs"
      - "readPlanningDepth, readyGates, storiesToDetail, workerPrompt"
      - "Resultado do gate registrado na Task 8"
    steps:
      - order: 1
        description: "Task 1 — lib e CLI de decisão de profundidade"
        assignee: "backend-specialist"
        deliverables:
          - "test-plan-depth-decision e E2E verdes"
      - order: 2
        description: "Task 2 — parser de plano com cercas CommonMark"
        assignee: "backend-specialist"
        deliverables:
          - "parsePlan e extractTask"
      - order: 3
        description: "Task 3 — regras do verificador e planBlocks"
        assignee: "backend-specialist"
        deliverables:
          - "22 códigos cobertos por fixture"
      - order: 4
        description: "Task 4 — CLI check, extract e blocks"
        assignee: "backend-specialist"
        deliverables:
          - "E2E do verificador verde"
      - order: 5
        description: "Task 5 — planning.depth no parser único"
        assignee: "backend-specialist"
        deliverables:
          - "readPlanningDepth e read-planning-depth"
      - order: 6
        description: "Task 6 — ondas do orquestrador com esboço e gate"
        assignee: "backend-specialist"
        deliverables:
          - "ready, ready-gates e to-detail"
      - order: 7
        description: "Task 7 — prompt do worker em arquivo"
        assignee: "backend-specialist"
        deliverables:
          - "worker-prompt --out"
      - order: 8
        description: "Task 8 — gate: entrega do prompt ao ao spawn confirmada no docs-mcp"
        assignee: "backend-specialist"
        deliverables:
          - "Resultado do gate no plano canônico"
  - id: "phase-4"
    name: "Execução — bloco 2 (Tasks 9 a 13)"
    prevc: "E"
    required_sensors: ["unit", "e2e", "lint"]
    summary: "Detalhar a Task 12 com o resultado do gate e aprová-la; depois skills de fase, CHANGELOG e verificação final."
    deliverables:
      - "Task 12 detalhada, verificada e aprovada pelo usuário"
      - "skills prevc-planning, prevc-review, prevc-execution, autonomous-loop e demais atualizadas"
      - "plano canônico passa em check --require-map --autonomy=supervised --end-of-execution"
    steps:
      - order: 1
        description: "Depois do gate: detalhar a Task 12 com floor completo, verificador, commit próprio, revisão curta e aprovação"
        assignee: "documentation-writer"
        deliverables:
          - "docs(plan): detalha o bloco pós-Task 8"
      - order: 2
        description: "Task 9 — skill prevc-planning, schema de stories e teste de ligação"
        assignee: "documentation-writer"
        deliverables:
          - "test-plan-depth-skill-wiring verde"
      - order: 3
        description: "Task 10 — skills de revisão, fluxo, dispatch e config"
        assignee: "documentation-writer"
        deliverables:
          - "testes existentes das skills verdes"
      - order: 4
        description: "Task 11 — skill prevc-execution: blocos, gate e detalhamento"
        assignee: "documentation-writer"
        deliverables:
          - "security-escalation e tdd-enforcement verdes"
      - order: 5
        description: "Task 12 — skill autonomous-loop: esboço, gate e polling"
        assignee: "documentation-writer"
        deliverables:
          - "test-autonomous-loop-omp-branch verde"
      - order: 6
        description: "Task 13 — CHANGELOG e verificação final"
        assignee: "documentation-writer"
        deliverables:
          - "unit, e2e e lint com exit 0"
  - id: "phase-5"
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
progress: 0
scaffoldVersion: "2.0.0"
---

# Profundidade adaptativa dos planos

> Arquivo de rastreio do dotcontext. O conteúdo canônico está no spec e no plano abaixo; em caso de divergência, eles prevalecem.

## Task Snapshot

- **Spec:** `docs/superpowers/specs/2026-09-16-adaptive-plan-depth-design.md`
- **Plano canônico:** `docs/superpowers/plans/2026-09-16-adaptive-plan-depth.md` (13 tasks; mapa aprovado pelo usuário em 2026-09-16)
- **ADR:** `.context/engineering/adrs/016-adaptive-plan-depth-v1.0.0.md`
- **Handoff:** `.context/workflow/handoff-adaptive-plan-depth.md`
- **Sucesso:** o próprio plano canônico passa em `plan-depth-check.mjs check --require-map --autonomy=supervised --end-of-execution`, e a regra acerta as duas previsões contra a revisão da fase R do projeto real.

## Restrições globais

- Zero dependências; `node --test`; teste novo precisa de `git add` antes do `run-unit.sh`.
- `.devflow.yaml` só pelo parser único (ADR-011); `devflow-config.mjs` sem import novo.
- Skill não chama lib com `node -e` interpolado (SI-1).
- Texto de plano nunca vira literal dentro de comando de shell.
- `requiredSignals: [unit, e2e, lint]`.

## Blocos da execução

| Bloco | Tasks | Termina em |
|---|---|---|
| 1 | 1 a 8 | gate da Task 8 (entrega do prompt ao `ao spawn`) |
| 2 | 9 a 13 | fim do plano; antes dele, a Task 12 é detalhada e aprovada |

## Fora de escopo

- Campo `criticality` obrigatório no frontmatter (abordagem B).
- Política por path no `.devflow.yaml` (abordagem C).
- Override de profundidade por execução.
- Divergência DevFlow × dotcontext sobre a fase C.
