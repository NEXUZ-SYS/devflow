# Handoff — profundidade adaptativa dos planos (feature/adaptive-plan-depth)

> **Estado:** PREVC fase P, no Step 2 (brainstorming) do `devflow:prevc-planning`. O design está na Seção 1 de 5, aguardando aval do usuário.
> **Worktree:** `.claude/worktrees/feature+adaptive-plan-depth` · **Branch:** `feature/adaptive-plan-depth`, criada de `origin/main` (`e1552d9`).
> **Escala:** MEDIUM · **Autonomia:** supervised · **Modo:** Lite (ver "Por que Lite" abaixo).
> **Data:** 2026-09-15.

## Como retomar nesta janela

1. Abra uma sessão do Claude Code com o diretório de trabalho neste worktree.
2. Cole:

   ```
   /devflow retome o handoff .context/workflow/handoff-adaptive-plan-depth.md
   ```

3. A sessão deve continuar no Step 2 do `devflow:prevc-planning`, apresentando a Seção 2 do design (ou reapresentando a Seção 1, se o usuário pedir ajuste).

**Por que Lite:** o handoff foi gerado de uma sessão cujo dotcontext MCP estava preso ao repositório projeto real, que tem outro workflow ativo. Numa sessão iniciada aqui, o MCP passa a apontar para o DevFlow e o modo Full fica disponível. Antes de rodar `workflow-init`, confira com `workflow-status` que não existe workflow ativo neste repositório, porque o checkout principal tem o `feature/traceability-progress-integration` em andamento (o estado fica em `.context/runtime/`, que é ignorado pelo git e não é compartilhado entre worktrees).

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

### Abordagens descartadas

- **B pura** (campo `criticality` obrigatório no frontmatter de ADRs, standards e knowledge): mexe em contratos de frontmatter, audits S1–S7 e K1–K5, loaders, materialização e nos 26 standards default. Escala LARGE. Fica para depois, se a inferência se mostrar fraca.
- **C** (política por caminho no `.devflow.yaml`): tira da IA a decisão pedida e a ADR-013 já rejeitou inferir sinal por path ("heurística frágil", D2).

## Design

### Seção 1 — Os três níveis (apresentada, aguardando aval)

- **Completo:** código final em cada passo, como hoje. Reservado a onde errar sai caro: guardrail de segurança ou isolamento de dados, criptografia e autenticação, migração de dados, e contrato público consumido por várias tarefas.
- **Contrato:** arquivos tocados, interfaces com assinaturas exatas (Consumes/Produces), casos de teste com entrada e resultado, critérios de aceite e nomes já fixados (rotas, códigos de erro, tipos). Sem corpo de implementação. Trecho de referência só quando a API é obscura, com até dez linhas e rótulo de referência.
- **Esboço:** objetivo, entregável observável, dependências e qual gate destrava. Tarefa em esboço não pode ser executada: a fase E detalha antes.

Regras comuns aos três níveis:

- **TDD continua.** No contrato, o executor escreve o teste a partir dos casos antes de implementar. O gate test-first do Planning passa a aceitar "casos de teste" como teste declarado.
- **Cada tarefa declara** `**Profundidade:** <nível> · motivo: <sinais>`, logo abaixo do agente.
- **O cabeçalho do plano ganha o mapa**: tabela tarefa → nível → motivo curto.
- **A fase V não muda:** `requiredSignals` continua declarado à mão (ADR-013), nunca inferido da profundidade.

**Pontos em aberto nesta seção:** o tamanho do trecho de referência permitido no contrato, e se toda tarefa que cria contrato compartilhado deve ser sempre completa.

### Seções pendentes

| # | Seção | Escopo |
|---|---|---|
| 2 | Sinais e regra de decisão | Sinais booleanos julgados pela IA por tarefa; a lib aplica a regra e devolve `{level, reasons[]}`; precedência entre sinais; campo opcional de criticidade; fallback sem contexto |
| 3 | Fluxo por fase | P: mapa de profundidade e aprovação em supervised · R: revisão da escolha de nível · E: pausa de detalhamento no checkpoint pós-gate · V: sem mudança |
| 4 | Configuração e rollout | Bloco `planning:` no `.devflow.yaml` lido pelo parser único; escape `full`; comportamento em QUICK e SMALL; efeito no `stories.yaml` e no worker do AO |
| 5 | Testes e enforcement | Testes unitários da lib, doc-tests das skills e os testes existentes que precisam continuar verdes |

Depois das seções: escrever o spec em `docs/superpowers/specs/AAAA-MM-DD-adaptive-plan-depth-design.md`, rodar a autorrevisão do spec, pedir revisão do usuário e só então chamar o `superpowers:writing-plans`. O Step 3.5 do Planning deve disparar (decisão arquitetural, com alternativas e guardrails), então provavelmente cabe **ADR nova** neste repositório, com o índice regenerado por `scripts/adr-update-index.mjs`.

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

## Pendências fora deste worktree

O projeto real está com a fase R aberta e **11 decisões do usuário** pendentes (evoluções de ADR e escopo), além de 6 achados bloqueantes. Isso não bloqueia o trabalho aqui, mas é a fila do outro repositório.
