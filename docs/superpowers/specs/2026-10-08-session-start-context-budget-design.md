# Orçamento de contexto do SessionStart — Design

**Data:** 2026-10-08
**Workflow PREVC:** ainda não aberto · **Escala proposta:** MEDIUM · **Autonomia:** supervised
**Status:** rascunho, salvo para retomar depois. Três decisões do operador em aberto (§6). Ao
retomar, abrir com `/devflow scale:MEDIUM` e levar este documento para a fase P.
**Origem:** `docs/superpowers/2026-10-06-standards-enforcement-pendencias.md` §4 (desvio
registrado na ADR-015: o `session-start` principal injeta as guardrails de ADR sem moldura e
acima do teto)

---

## 1. Problema

O hook `hooks/session-start` emite um único campo `additionalContext` de cerca de 27 mil
caracteres, medidos neste repositório em 2026-10-08. Acima de 10 mil caracteres o Claude Code não
injeta o texto: grava em arquivo e entrega ao modelo uma prévia de uns 2 KB com o caminho. O
sintoma foi observado numa sessão real. O bloco chegou como `persisted-output`, e o modelo não
viu inline as guardrails de ADR, o `GROUNDING_MODE` nem o estado de retomada do PREVC.

A ADR-015 fixa o teto em 9.000 caracteres por campo injetado. O `session-start-norms` foi criado
como campo separado justamente para respeitar esse teto, e entrega as guardrails de ADR
emolduradas. O campo principal nunca foi enxugado. Por isso a mesma informação sai duas vezes:
emoldurada e dentro do teto no campo de normas, crua e acima do teto no principal.

### Composição medida do campo principal

| Bloco | Caracteres | Observação |
|---|---|---|
| `ADR_GUARDRAILS` | 10.319 | duplicata crua do que o `session-start-norms` já entrega emoldurado |
| skill `using-devflow` inteira | ~10.300 | sozinha já passa do teto |
| `DEVFLOW_CONTEXT_INDEX` | 2.349 | cresce com o número de standards e stacks do projeto |
| `GROUNDING_MODE` | 1.055 | |
| `UNTRUSTED_WORKFLOW_STATE` (retomada) | 631 | |
| `NAPKIN_RUNBOOK` | 439 | cresce com o runbook do projeto |
| `DEVFLOW_ENV_CHECKUP` | 378 | |
| `MEMPALACE_CONTEXT` | 373 | |
| instinct, routines, docs-mcp | variável | instinct é limitado a 2.000 |
| **Total** | **27.086** | |

O campo `session-start-norms` mede 8.696 caracteres, dentro do teto.

### Defeito adjacente que a mesma mudança fecha

As pendências registram que o `session-start` morre quando uma ADR aprovada não tem `stack:`, e
a sessão começa sem contexto. Esse código é o da montagem do bloco de ADR, que sai do campo
principal (§3). O teste de regressão fica (§5).

## 2. Objetivo e não-objetivos

**Objetivo:** todo campo de contexto do SessionStart chega inline ao modelo, com no máximo 9.000
caracteres, em qualquer projeto. Isso inclui projetos-cliente cujo napkin e cujo índice de
standards crescem com o tempo.

**Não-objetivos:**
- Mudar o conteúdo do `session-start-norms`.
- Entregar contexto por mod (`prompt.compose`). Isso é otimização posterior e só vale no Claude
  Code. A correção aqui precisa funcionar nos três runtimes: Claude Code, omp e OpenCode.
- Reduzir a latência do hook (~570 ms). É outro item.

## 3. Desenho proposto

Três campos, cada um com até 9.000 caracteres:

1. **`session-start`**: só o estado dinâmico da sessão (modo, retomada do PREVC, napkin, índice
   de contexto, knowledge index, grounding, checkup, mempalace, instinct, routines, recomendação
   do docs-mcp). Sem o bloco de ADR e sem a skill.
2. **Campo novo para a skill `using-devflow`** (nome provisório: `session-start-skill`). A forma
   depende da decisão 1 (§6).
3. **`session-start-norms`**: sem mudança. Passa a ser o único canal das guardrails de ADR.

### Orçamento do campo 1

Uma função de orçamento monta o campo 1 a partir de uma lista de blocos com prioridade. Se a soma
passar do teto, ela retira blocos inteiros, do menos para o mais prioritário, e acrescenta uma
linha curta dizendo o que ficou de fora e onde ler cada um. A política exata depende da
decisão 2 (§6).

Ordem de prioridade proposta (do que nunca sai para o primeiro a sair):

1. modo de operação e retomada do PREVC: nunca cortados
2. grounding
3. napkin
4. índice de contexto e knowledge index
5. checkup de ambiente
6. instinct
7. mempalace
8. routines devidas
9. recomendação do docs-mcp

O teto efetivo deve deixar folga para o escape JSON e para a moldura `<DEVFLOW_CONTEXT>`. O
orçamento conta caracteres do texto já escapado, porque é isso que o Claude Code mede.

## 4. Mudanças previstas

| Arquivo | Mudança |
|---|---|
| `hooks/session-start` | remover a montagem do bloco de ADR; tirar a skill do campo; aplicar o orçamento |
| `hooks/hooks.json` | registrar o hook do campo novo no `SessionStart` |
| `hooks/run-hook.cmd` | conferir se o hook novo é encaminhado no Windows |
| `scripts/omp-launch.mjs` | repassar o campo novo no `--append-system-prompt`; o texto `MINIMAL` cita `<ADR_GUARDRAILS>` e passa a citar `<PROJECT_NORMS>` |
| `skills/using-devflow/SKILL.md` | versão enxuta (decisão 1) |
| `skills/prevc-planning/SKILL.md`, `skills/prevc-review/SKILL.md` | trocar a referência a `<ADR_GUARDRAILS>` por `<PROJECT_NORMS>` |
| ADR-015 | evolve patch: retirar o desvio registrado do `session-start` principal |
| `docs/superpowers/2026-10-06-standards-enforcement-pendencias.md` | riscar os dois itens do `session-start` (§4) |

Testes que mudam porque hoje leem `<ADR_GUARDRAILS>` no campo principal:

- `tests/hooks/test-adr-guardrails-parity.sh`: a paridade passa a ser normas vs.
  `scripts/lib/adr-guardrails.mjs`.
- `tests/hooks/test-adr-context.sh`
- `tests/hooks/test-session-start-adr-dualread.sh`
- `tests/hooks/test-session-start-adr-v2.sh`
- `tests/hooks/test-session-start-adr-missing-fields.sh`

Ao retomar, rodar `grep -rn ADR_GUARDRAILS` de novo: a lista acima é de 2026-10-08.

## 5. Testes (TDD, escritos antes do código)

1. **RED: teto por campo.** Num fixture pesado (muitas ADRs aprovadas, napkin grande, muitos
   standards), roda cada hook do `SessionStart` e verifica que cada `additionalContext` tem no
   máximo 9.000 caracteres. Hoje falha (27 mil).
2. **RED: canal único de ADR.** O campo principal não contém `ADR_GUARDRAILS`, e toda guardrail
   de ADR aprovada aparece no campo de normas.
3. **Regressão.** Uma ADR aprovada sem `stack:` não derruba o hook; a sessão recebe os três
   campos.
4. **Orçamento.** Com o campo 1 forçado acima do teto, sai a linha do que ficou de fora; a
   retomada do PREVC e o modo nunca são cortados.
5. **Campo da skill.** Presente, com no máximo 9.000 caracteres, contendo os marcadores de
   roteamento essenciais.
6. **Paridade omp.** O `omp-launch` continua juntando os três campos no append.
7. **Fase V, manual.** Abrir uma sessão real do Claude Code neste repositório e confirmar que
   nenhum campo chega como `persisted-output`.

## 6. Decisões em aberto

**Decisão 1: o que fazer com a `using-devflow`.**
- (a) **Recomendada.** Enxugar para uns 5 mil caracteres e pôr num campo próprio. As regras
  centrais (prioridade de instruções, roteamento de skills, modos) ficam inline; as tabelas
  longas vão para `references/` da skill e são lidas sob demanda.
- (b) Resumo de 1 a 2 mil caracteres e um ponteiro para carregar a skill pela ferramenta Skill.
  É mais barato, mas enfraquece a disciplina de "invoque a skill" desde o primeiro turno.

**Decisão 2: política quando o campo 1 passa do orçamento.**
- (a) **Recomendada.** Cortar blocos inteiros por prioridade (§3), com a linha do que ficou de
  fora.
- (b) Truncar proporcionalmente o texto de cada bloco. Arrisca cortar uma instrução pela metade.

**Decisão 3: escala.**
- **Recomendada: MEDIUM.** A mudança mexe em hook, em skill, num desvio da ADR-015 e em vários
  testes, e a fase C fecha com PR. A escala SMALL pularia R e C.

## 7. Riscos

- **Clientes com projeto grande.** O índice de contexto e o napkin crescem sem limite próprio. O
  orçamento resolve o teto, mas o que fica de fora deixa de ser visto no início da sessão; a linha
  de omissão precisa apontar onde ler.
- **Mudança de comportamento do modelo.** Enxugar a `using-devflow` pode reduzir a adesão ao
  trilho do PREVC. A fase V deve observar uma sessão real seguindo o roteamento.
- **Limite do harness.** O valor de 10 mil vem da documentação de hooks do Claude Code citada na
  spec de standards-enforcement (E10). Se o Claude Code mudar o limite, o teto de 9.000 da
  ADR-015 continua valendo como margem.
