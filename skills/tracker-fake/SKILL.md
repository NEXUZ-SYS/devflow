---
name: tracker-fake
description: "Adaptador falso de tracker (ADR-015) para testes e demonstrações sem sistema externo: cumpre as 4 operações do contrato sobre um JSON local. Usado por devflow:tracker-sync quando tracker.adapter é fake."
user-invocable: false
---

# Tracker Fake

Adaptador de teste. O "tracker" é um arquivo JSON, criado na primeira chamada. Não há sistema externo: nada sai da máquina.

**Announce at start:** "I'm using the devflow:tracker-fake skill as the tracker adapter."

```bash
F="$CLAUDE_PLUGIN_ROOT/scripts/tracker-fake.mjs"
P="$CLAUDE_PLUGIN_ROOT/scripts/progress-cli.mjs"
MAIN="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
R="$MAIN/.context/runtime/progress/fake-remote.json"
```

O JSON de cada operação nunca vai a arquivo intermediário no runtime: vai direto ao `record` por stdin (`--result=-`), por pipe.

| Operação | Comando |
|---|---|
| `describe` | `node "$F" describe --remote="$R" \| node "$P" record --plan=<planId> --op=describe --result=- --project=<raiz>` |
| `resolve` | `node "$F" resolve --remote="$R" --branch=<branch> \| node "$P" record --plan=<planId> --op=resolve --result=- --project=<raiz>` |

Exceção: na impressão digital da `/devflow config` §4.8 (fora do protocolo de sync, sem `planId` e com o tracker ainda desligado), roda só `node "$F" describe --remote="$R"`, com o `R` absoluto já definido acima — sem o `| record`, que exigiria `tracker.enabled: true` e um plano que ainda não existe.

`create_anchor` — o título (`humanTitle` do subject do primeiro commit) pode ser de terceiros: monte-o SEMPRE por heredoc com delimitador entre aspas simples, nunca colado direto entre aspas duplas (aspas duplas deixam bash expandir `$(…)` e crases dentro do valor):

```bash
node "$F" create_anchor --remote="$R" --branch=<branch> --type=<tipo> --title="$(cat <<'DEVFLOW_EOF'
<título>
DEVFLOW_EOF
)" | node "$P" record --plan=<planId> --op=create_anchor --result=- --project=<raiz>
```

`push` — o JSON do `push-request` também vai por stdin, nunca a arquivo:

```bash
node "$P" push-request --plan=<planId> --project=<raiz> | node "$F" push --remote="$R" --items=- | node "$P" record --plan=<planId> --op=push --result=- --project=<raiz>
```

Devolva a saída sem editar: ela já está no formato do contrato.

Configuração: `tracker.adapter: fake`, `tracker.mcpServer: fake-mcp` e `tracker.expect.database: fake-db`. Este adaptador não usa MCP, então o aviso do doctor de que `fake-mcp` não está no `.mcp.json` é esperado, e o gate `PreToolUse` nunca é acionado por ele.

## Regra de contenção

A CLI (`progress-cli.mjs`) confere os ancestrais (`.context`, `.context/runtime` e `.context/runtime/progress` como symlink) do diretório do Progresso **da árvore principal** — é essa cadeia que o `sync-plan` valida antes de qualquer coisa. Este adaptador confere só o arquivo de `--remote`/`--items` e o diretório-pai imediato (lstat), nada acima disso. Por isso `R` é sempre o caminho ABSOLUTO da árvore principal (`$MAIN`, calculado acima) — nunca relativo ao cwd do agente: numa worktree, um `R` relativo cai fora da contenção que a CLI confere — e só se roda o `$F` depois de o `sync-plan` do `devflow:tracker-sync` (Passo 1 do protocolo) ter saído com exit 0. Se a CLI recusar — estado de runtime versionado, symlink ou qualquer exit ≠ 0 — **PARE** e não chame o `$F`.
