---
name: tracker-fake
description: "Adaptador falso de tracker (ADR-015) para testes e demonstrações sem sistema externo: cumpre as 4 operações do contrato sobre um JSON local. Usado por devflow:tracker-sync quando tracker.adapter é fake."
user-invocable: false
---

# Tracker Fake

Adaptador de teste. O "tracker" é o arquivo `.context/runtime/progress/fake-remote.json`, criado na primeira chamada. Não há sistema externo: nada sai da máquina.

**Announce at start:** "I'm using the devflow:tracker-fake skill as the tracker adapter."

`F="$CLAUDE_PLUGIN_ROOT/scripts/tracker-fake.mjs"` · `R=".context/runtime/progress/fake-remote.json"`

| Operação | Comando |
|---|---|
| `describe` | `node "$F" describe --remote="$R"` |
| `resolve` | `node "$F" resolve --remote="$R" --branch=<branch>` |
| `create_anchor` | `node "$F" create_anchor --remote="$R" --branch=<branch> --title="<título>" [--type=<tipo>]` |
| `push` | `node "$F" push --remote="$R" --items=<arquivo com a saída do push-request>` |

Devolva a saída sem editar: ela já está no formato do contrato.

Configuração: `tracker.adapter: fake`, `tracker.mcpServer: fake-mcp` e `tracker.expect.database: fake-db`. Este adaptador não usa MCP, então o aviso do doctor de que `fake-mcp` não está no `.mcp.json` é esperado, e o gate `PreToolUse` nunca é acionado por ele.

## Regra de contenção

A checagem de ancestrais (`.context`, `.context/runtime` e `.context/runtime/progress` como symlink) vive na CLI (`progress-cli.mjs`), não aqui: este adaptador só confere o último componente e o diretório-pai imediato do caminho passado em `--remote`/`--items`. Por isso só rode o `$F` depois de o `sync-plan` do `devflow:tracker-sync` (Passo 1 do protocolo) ter saído com exit 0. Se a CLI recusar — estado de runtime versionado, symlink ou qualquer exit ≠ 0 — **PARE** e não chame o `$F`.
