# Guia: Agendar agentes remotos via `/schedule`

Referência para criar **routines** — agentes Claude Code que rodam em ambiente remoto da Anthropic em horários agendados, independente da sua sessão local.

> Source: capturado da skill `/schedule help` em 2026-04-25. Pode evoluir — re-rodar `/schedule help` para verificar mudanças no contrato.

---

## 1. Conceito

Uma **routine** é um agente Claude Code que:

- **Roda em sandbox remoto** (Anthropic cloud, infra `Nexuz-developers`)
- **Sobrevive a fechar Claude Code local** (não depende da sua sessão)
- **Tem git checkout próprio** (clona o repo na hora da execução)
- **Pode commitar, push, abrir PR** (via `gh` CLI ou API direta)
- **Pode chamar MCP connectors** se anexados (ClickUp, Notion, Gmail, etc.)
- **Reporta resultado de volta** (visível em https://claude.ai/code/routines)

### Não confundir com:

| Mecanismo | Onde roda | Sobrevive sessão? | Quando usar |
|---|---|---|---|
| `Agent({run_in_background: true})` | Sua máquina | ❌ | Paralelizar trabalho na sessão atual |
| Hooks (PreToolUse/PostToolUse) | Sua máquina | ❌ (só durante sessão) | Reagir a eventos do Claude Code |
| Skill `/loop` | Sua máquina | ❌ | Polling repetido na sessão atual |
| **Skill `/schedule` (routine)** ⭐ | **Anthropic cloud** | ✅ | Executar no futuro, off-hours, sem você |
| GitHub Actions | GitHub | ✅ | Reagir a push/PR/cron com workflows YAML |

`/schedule` é a única opção que libera você da sessão local sem precisar configurar CI próprio.

---

## 2. API rápida

Skill expõe ferramenta `RemoteTrigger` (precisa carregar via `ToolSearch select:RemoteTrigger` antes de usar):

| Action | O que faz |
|---|---|
| `list` | Lista todas as routines |
| `get {trigger_id}` | Fetch detalhes de uma routine |
| `create {body}` | Cria uma nova routine |
| `update {trigger_id, body}` | Atualização parcial |
| `run {trigger_id}` | Executa imediatamente (ad-hoc) |

**Não há ação `delete`.** Apagar via UI: https://claude.ai/code/routines

---

## 3. Body shape para `create`

### Recurring (cron)

```json
{
  "name": "AGENT_NAME",
  "cron_expression": "0 9 * * 1-5",
  "enabled": true,
  "job_config": {
    "ccr": {
      "environment_id": "env_01UGFRGvyUFLXuhNzwaWxmZP",
      "session_context": {
        "model": "claude-sonnet-4-6",
        "sources": [
          {"git_repository": {"url": "https://github.com/NEXUZ-SYS/devflow"}}
        ],
        "allowed_tools": ["Bash", "Read", "Write", "Edit", "Glob", "Grep"]
      },
      "events": [{
        "data": {
          "uuid": "<gerar lowercase v4 UUID>",
          "session_id": "",
          "type": "user",
          "parent_tool_use_id": null,
          "message": {"content": "PROMPT_HERE", "role": "user"}
        }
      }]
    }
  }
}
```

### One-time

Substitui `cron_expression` por `run_once_at`:

```json
"run_once_at": "2026-04-28T12:00:00Z"
```

RFC3339 UTC, **deve estar no futuro**. Após disparar, routine auto-disable e fica com `ended_reason: "run_once_fired"` (re-armar via `update` com novo `run_once_at`).

---

## 4. Cron — quick reference

**Timezone:** `cron_expression` é sempre em UTC. Timezone local America/Sao_Paulo é UTC-3.

| Padrão UTC | Significado | Local (BRT, UTC-3) |
|---|---|---|
| `0 12 * * 1-5` | Toda segunda a sexta às 12:00 UTC | 09:00 BRT |
| `0 */2 * * *` | A cada 2 horas | — |
| `0 3 * * *` | Diário 03:00 UTC | 00:00 BRT |
| `30 17 * * 1` | Toda segunda 17:30 UTC | 14:30 BRT |
| `0 11 1 * *` | Dia 1 de cada mês 11:00 UTC | 08:00 BRT |

**Limite mínimo:** 1 hora entre execuções. `*/30 * * * *` é rejeitado.

**Ao agendar com data relativa** ("daqui 3 dias", "amanhã 9h"): SEMPRE re-checar tempo atual via `date -u +%Y-%m-%dT%H:%M:%SZ` antes de criar (a referência da skill pode estar stale em conversa longa).

---

## 5. Setup específico do projeto (capturado 2026-04-25)

| Configuração | Valor |
|---|---|
| Environment | `env_01UGFRGvyUFLXuhNzwaWxmZP` (Nexuz-developers, anthropic_cloud) |
| Repo default | `https://github.com/NEXUZ-SYS/devflow` |
| Modelo default | `claude-sonnet-4-6` |
| Timezone usuário | America/Sao_Paulo (UTC-3) |

### MCP connectors disponíveis (no momento)

Routines podem anexar via `mcp_connections`. Confira `/schedule help` para a lista atualizada — connectors podem ser conectados/desconectados em https://claude.ai/customize/connectors.

| Connector | Use case típico em routine |
|---|---|
| ClickUp | Criar/atualizar tickets baseado em estado do repo |
| Notion | Publicar relatório periódico em página |
| Gmail | Enviar resumo por email |
| Google Calendar | Criar evento de follow-up |
| Google Drive | Salvar artefatos gerados |
| Apify | Web scraping para enriquecer contexto |
| Netlify | Verificar status de deploy |
| Docs Asaas | Consulta API docs durante audit |

**Importante:** anexar só os connectors realmente necessários — cada um aumenta surface de tokens e latência.

---

## 6. Casos de uso para DevFlow

### One-time (run_once_at)

| Caso | Quando dispara | O que faz |
|---|---|---|
| **Cleanup pós-merge** | 2-3 dias após merge de feature flag/staged rollout | Verifica métricas/logs, abre PR de cleanup |
| **Soak window check** | 1 semana após deploy | Roda queries de monitoring, posta resultado no PR original |
| **Long-running job ETA** | Após ETA estimada | Verifica status do job, escala se travou |
| **TODO removal** | Data específica (`# remove once 2026-Q3`) | Procura TODO + abre PR de remoção |

### Recurring (cron)

| Caso | Cadência sugerida | O que faz |
|---|---|---|
| **Triagem de PRs abertos** | Toda segunda 09h BRT | Lista PRs >7 dias sem update, comenta "ping" |
| **Audit ADRs em massa** | 1º do trimestre | `adr-audit.mjs` em todas, posta drift em ClickUp |
| **Cleanup feature flags** | Mensal | Lista flags >90 dias, abre issue candidato |
| **Dependabot follow-up** | Diário 06h BRT | Mergeia PRs do bot que passaram CI há >24h |
| **Activity report** | Sextas 17h BRT | Sumariza commits + PRs da semana → email |
| **Stale issue triage** | Quinzenal | Issues sem atividade >30 dias → label `stale` |

---

## 7. Boas práticas para escrever prompts

A routine inicia com **zero contexto** — prompt deve ser **self-contained**:

### ✅ Bom

> "Verifique o status do PR #16 em github.com/NEXUZ-SYS/devflow via `gh pr view 16 --json state,mergedAt`. Se state=MERGED: criar branch `chore/adr-cleanup`, rodar `node scripts/adr-evolve.mjs .context/docs/adrs/001-tdd-python-v1.0.0.md --kind=patch --apply`, commit, push, abrir PR. Se state≠MERGED: exit 0 sem ação. Reportar ao final: estado encontrado + URL do PR criado (se houver)."

### ❌ Ruim

> "Limpa as ADRs depois que o PR fechar."

### Checklist do prompt

- [ ] Comando exato (`gh pr view`, não "verifique no GitHub")
- [ ] Critério de sucesso explícito (`state=MERGED` vs "se já foi merged")
- [ ] Branch fresca para edits (`chore/...` ou `fix/...`, nunca commitar em main direto)
- [ ] Caminhos relativos do repo (não absolutos da máquina local)
- [ ] Comportamento de no-op se preconditions não baterem
- [ ] Format do report final (resumo + URLs + status)

### Anti-patterns

- **Não confiar em estado de outras sessões** — routine não tem acesso à sua memória local, .context/.devflow.yaml carrega mas hooks não rodam
- **Não assumir que ferramentas extras estão disponíveis** — só `allowed_tools` listados; ex: se quer usar `gh`, precisa do `Bash` tool com `gh` instalado (Anthropic infra default tem `gh`)
- **Não fazer `git push --force`** — routine não deve ter autoridade pra reescrever main/develop
- **Não mergear sozinho** — abrir PR, deixar humano aprovar (a menos que critério estrito esteja documentado e seguro)

---

## 8. Limites + ressalvas operacionais

| Limite | Valor |
|---|---|
| Cron mínimo | 1 hora |
| `run_once_at` | Deve estar no futuro |
| Routines ativas | Depende do plano (geralmente 10–50) |
| Timeout por execução | 30min default (configurável) |
| Retry em falha | Manual (não auto) |
| Custo | ~$0.05–1.00 por run dependendo do trabalho |
| Apagar via API | ❌ — só pela UI |

### Falha silenciosa

Se a routine falhar (timeout, exception, exit code != 0), **não há retry automático**. Verificar em https://claude.ai/code/routines/{ROUTINE_ID} ou anexar Gmail connector para mandar email no failure.

### Idempotência

Routines recurrent **devem ser idempotentes**. Ex: "criar issue X" pode rodar 4x — primeiro check via `gh issue list --search="X"` e exit early se já existe.

---

## 9. Patterns úteis para o DevFlow especificamente

### Pattern 1: Cleanup pós-merge (o caso B3)

```
Trigger: run_once_at (3 dias após merge)
Allowed tools: Bash, Read, Edit, Write
Prompt:
  1. gh pr view <NUM> --json state
  2. Se MERGED: clone, branch chore/<task>, rodar scripts, commit, push, gh pr create
  3. Se not MERGED: exit 0, reportar status
```

### Pattern 2: ADR audit periódico

```
Trigger: cron "0 9 1 */3 *" (1º de cada trimestre, 09:00 UTC = 06:00 BRT)
Allowed tools: Bash, Read
MCP: ClickUp (para postar drift)
Prompt:
  1. Para cada *.md em .context/docs/adrs/:
     node scripts/adr-audit.mjs <file> --format=json
  2. Coletar ADRs com fix_interview > 0
  3. Postar resumo em ClickUp space "Tech Debt"
  4. Não modificar nada (audit only)
```

### Pattern 3: PR sweeper

```
Trigger: cron "0 12 * * 1" (toda segunda 12:00 UTC = 09:00 BRT)
Allowed tools: Bash
Prompt:
  1. gh pr list --state=open --json number,title,updatedAt,author
  2. Para cada PR sem update há >7 dias: gh pr comment com "ping @author"
  3. Para cada PR sem update há >30 dias: aplicar label "stale", comentar "considerar fechar"
```

---

## 10. Workflow para criar uma routine via skill

A skill `/schedule` orquestra:

1. **Captura goal** — o que rodar e onde
2. **Refina prompt** — itera com você até ficar self-contained
3. **Define schedule** — converte timezone local → UTC, valida limite mínimo
4. **Escolhe modelo** — default `claude-sonnet-4-6`
5. **Valida MCPs necessários** — avisa se algum está faltando
6. **Re-checa current time** via `date -u` antes de calcular `run_once_at`
7. **Confirma** — mostra body completo
8. **Cria** via `RemoteTrigger {action: "create", body: ...}`
9. **Retorna URL** — `https://claude.ai/code/routines/{ROUTINE_ID}`

Sempre rodar `/schedule help` para ver atualizações no contrato (environments, connectors, limites).

---

## 11. Referências

- UI de gestão: https://claude.ai/code/routines
- Connectors: https://claude.ai/customize/connectors
- Skill source: `~/.claude/plugins/cache/.../skills/schedule/SKILL.md`
- Para deletar routines: somente via UI (API não expõe `delete`)

---

## Plans futuros relacionados

Casos para investigar quando o DevFlow ganhar volume de uso:

- **B7 (do plan adr-system-v2)** — Suite D harness E2E para `devflow:adr-builder` poderia ser routine recorrente em vez de CI próprio
- **PRD phase auto-advance** — routine que roda 1x/semana, lê PRD, identifica fase com critério de done batido, posta resumo solicitando aprovação
- **MemPalace digest** — routine semanal que sumariza memórias salvas e posta em Notion
- **Plugin marketplace bump** — routine que detecta nova versão upstream do superpowers/dotcontext e abre PR de update
