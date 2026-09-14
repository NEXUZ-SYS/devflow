---
name: progress-ops
description: "Use para registrar e consultar o Progresso local do DevFlow (ledger de execução, ADR-015): nota, marco ou resumo diário, enriquecimento manual de um commit com a fase PREVC e o status da fila. Não escreve em tracker externo — isso é devflow:tracker-sync."
user-invocable: false
---

# Progress Ops

Registra e consulta o **Progresso** local: o ledger append-only em `.context/runtime/progress/` da árvore principal, fora do git (numa worktree, os registros caem no mesmo ledger). Commits entram sozinhos (git hooks `post-commit` e `post-rewrite`), e o enriquecimento pelo PREVC é automático (`post-tool-use` → `enrich-auto`). Esta skill cobre o resto.

**Announce at start:** "I'm using the devflow:progress-ops skill to <registrar|consultar> o Progresso."

## Pré-requisito

`tracker.enabled: true` no `.context/.devflow.yaml`. Com o tracker desligado, os comandos de escrita saem com `tracker desligado`: informe o usuário e aponte `/devflow config` §4.8. `status` funciona sempre.

## Operações

CLI: `node "$CLAUDE_PLUGIN_ROOT/scripts/progress-cli.mjs" <comando> --project=<raiz>`. A saída é JSON.

| Pedido | Comando |
|---|---|
| nota ("registre que investiguei X") | `note --title="<título>" [--body="<texto>"]` |
| marco ("módulo de autenticação concluído") | `milestone --title="<título>" [--body="<texto>"]` |
| resumo do dia | `daily --title="Resumo de <AAAA-MM-DD>" --body="<destaques, desafios, próximos passos>"` |
| enriquecer um commit à mão | `enrich --hash=<hash> --workflow=<nome> --phase=<P\|R\|E\|V\|C> [--contract=<id>] [--scale=<QUICK\|SMALL\|MEDIUM\|LARGE>]` |
| fila local | `status` |

## Regras

- NUNCA edite `ledger.jsonl`, `anchors.json`, `timing.jsonl` ou `write-permit.json` à mão. Só pela CLI.
- Recusa por "estado de runtime versionado" ou "symlink" é proteção contra clone hostil: informe o usuário e pare; não contorne.
- Validação que falha (fase, escala, título) é fail-closed: corrija o argumento, não contorne.
- Horas não são perguntadas aqui. Quem pede a confirmação é o sync (`devflow:tracker-sync`).
- Título e corpo vão ao tracker no sync, já redigidos. Mesmo assim, não cole segredo, token ou dado pessoal neles.
