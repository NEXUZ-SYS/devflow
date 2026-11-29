---
type: plan
name: "Fontes de contexto por escopo e compilação por asset"
description: "Fontes git DDC por escopo (company/team/project/user) mescladas por precedência, SSOT materializada em .context/ e compilada por asset nativo do Claude Code (CLAUDE.md, .claude/rules, .claude/skills), com lock e procedência."
planSlug: context-sources-per-asset
summary: "Spec docs/superpowers/specs/2026-10-09-context-sources-per-asset-design.md; plano TDD docs/superpowers/plans/2026-10-09-context-sources-per-asset.md (10 tasks)."
agents:
  - type: "backend-specialist"
    role: "Libs context-sources/merge/assets/compile e CLI devflow-context"
  - type: "test-writer"
    role: "E2E com git real em tmpdir"
  - type: "security-auditor"
    role: "Revisão de context-sources (git/execFile) e applyArtifacts (contenção, symlink)"
  - type: "documentation-writer"
    role: "ADR-018, guia docs/context-sources.md, skills context-sync/project-init"
  - type: "code-reviewer"
    role: "Revisão das fases R e V"
docs:
  - "architecture.md"
  - "testing-strategy.md"
  - "security.md"
phases:
  - id: "phase-1"
    name: "Planejamento"
    prevc: "P"
    summary: "Análise do repositório de referência DDC v1.1.1 e do estado atual do DevFlow; spec e plano."
    deliverables:
      - "docs/superpowers/specs/2026-10-09-context-sources-per-asset-design.md"
      - "docs/superpowers/plans/2026-10-09-context-sources-per-asset.md"
    steps:
      - order: 1
        description: "Spec com diagnóstico, abordagens e desenho"
        assignee: "architect"
        deliverables:
          - "spec"
      - order: 2
        description: "Plano TDD de 10 tasks"
        assignee: "architect"
        deliverables:
          - "plano"
  - id: "phase-2"
    name: "Revisão"
    prevc: "R"
    summary: "Revisão do spec e do plano por agentes (arquitetura e segurança)."
    deliverables:
      - "parecer de revisão"
    steps:
      - order: 1
        description: "Revisão de design e segurança do plano"
        assignee: "code-reviewer"
        deliverables:
          - "parecer"
  - id: "phase-3"
    name: "Execução"
    prevc: "E"
    required_sensors: [unit, e2e, lint]
    summary: "Tasks 1–10 do plano em TDD."
    deliverables:
      - "scripts/lib/context-*.mjs, scripts/devflow-context.mjs, assets/context/asset-map.yaml, testes, ADR-018, docs"
    steps:
      - order: 1
        description: "Task 1 — readContextSources no parser único"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/devflow-config.mjs"
      - order: 2
        description: "Task 2 — validação de fonte e config do usuário"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/context-sources.mjs"
      - order: 3
        description: "Task 3 — leitura de árvore git/local e lock"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/context-sources.mjs"
      - order: 4
        description: "Task 4 — mescla por escopo"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/context-merge.mjs"
      - order: 5
        description: "Task 5 — mapa de assets, classificação e nomes"
        assignee: "backend-specialist"
        deliverables:
          - "assets/context/asset-map.yaml, scripts/lib/context-assets.mjs"
      - order: 6
        description: "Task 6 — render de rule, skill e bloco do CLAUDE.md"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/context-compile.mjs"
      - order: 7
        description: "Task 7 — plano de compilação e aplicação com procedência"
        assignee: "backend-specialist"
        deliverables:
          - "scripts/lib/context-compile.mjs"
      - order: 8
        description: "Task 8 — CLI devflow-context e E2E"
        assignee: "test-writer"
        deliverables:
          - "scripts/devflow-context.mjs, tests/e2e/context-sources.e2e.test.mjs"
      - order: 9
        description: "Task 9 — ADR-018"
        assignee: "documentation-writer"
        deliverables:
          - ".context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md"
      - order: 10
        description: "Task 10 — docs e integração nas skills"
        assignee: "documentation-writer"
        deliverables:
          - "docs/context-sources.md, README.md, CHANGELOG.md, skills"
  - id: "phase-4"
    name: "Validação"
    prevc: "V"
    summary: "Sinais unit, e2e e lint observados; auditoria de segurança; rodada contra cópia temporária do repositório de referência (só agregados)."
    deliverables:
      - "ledger do verify, relatório de validação"
    steps:
      - order: 1
        description: "verify-run unit/e2e/lint + revisão de segurança + rodada real"
        assignee: "security-auditor"
        deliverables:
          - "evidências"
  - id: "phase-5"
    name: "Confirmação"
    prevc: "C"
    summary: "PR, merge e sinalização de release (versioning pipeline)."
    deliverables:
      - "PR mergeado"
    steps:
      - order: 1
        description: "Finalização da branch"
        assignee: "documentation-writer"
        deliverables:
          - "PR"
generated: "2026-10-09"
status: filled
progress: 0
scaffoldVersion: "2.0.0"
lastUpdated: "2026-10-09T20:28:54.478Z"
---

# Fontes de contexto por escopo e compilação por asset

- **Spec:** `docs/superpowers/specs/2026-10-09-context-sources-per-asset-design.md`
- **Plano TDD (fonte de verdade das tasks):** `docs/superpowers/plans/2026-10-09-context-sources-per-asset.md`
- **Workflow:** `context-engineering-nxz` · LARGE · autonomous · worktree `feature/context-engineering-nxz`

## Resumo

O DevFlow passa a ler repositórios git de contexto no formato DDC por escopo (company, team,
project, user), mesclar por precedência (o mais específico vence), materializar a SSOT em
`.context/` e compilar cada doc no asset nativo do Claude Code: imports no `CLAUDE.md`, rules em
`.claude/rules/devflow-context/` (sempre-ativas ou com `paths`), skills em `.claude/skills/`.
Corrige o canal único por hook (acima do teto de 10 KB) e a falta de fonte por escopo.

## Sinais exigidos na fase V

`requiredSignals: [unit, e2e, lint]`

## Riscos principais

| Risco | Mitigação |
|---|---|
| Fonte comprometida injeta regra sempre-ativa | só o operador configura; ref fixo + lock com SHA; nada executado; allowlist de frontmatter |
| `CLAUDE.md` compartilhado | bloco com marcadores; fora dele nada muda |
| Rules grandes gastam contexto | orçamento de 6.000 caracteres; stub `needs-digest` |
| omp/OpenCode não leem `.claude/rules` | seguem pela injeção por hook atual |

## Execution History

> Last updated: 2026-10-09T20:28:54.478Z | Progress: 0%
