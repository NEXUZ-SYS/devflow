# Backlog — `escape_for_json` do `hooks/pre-tool-use` não escapa C0

**Origem:** achado lateral da Task 10 da feature `traceability-progress-integration` (revisão do gate D11), 2026-09-12.
**Decisão do operador (checkpoint 2, 2026-09-14):** item separado — não corrigir na branch da feature.
**Estado:** pré-existente na `main`; não corrigido.

## O defeito

`hooks/pre-tool-use:302-310` define `escape_for_json` escapando só `\`, `"`, `\n`, `\r` e `\t`.
O `file_path` vindo do `tool_input` é interpolado na razão de duas respostas:

- `emit_ask_nonproject` (memória/napkin), via `render_msg "$MSG_ASK_HEADER" "file_path=…"` — `:327-330`;
- o deny de branch protegida, via `render_msg "$MSG_BLOCKED_FILE" "file_path=…"` — `:457-468`.

Um `file_path` com outro caractere de controle C0 (`0x00`–`0x1F` fora de `\n\r\t`, ex. `\x01`, `\x1b`)
gera JSON inválido na saída do hook.

## Por que importa

É a mesma classe corrigida pela ADR-014 no `session-start` (1 byte de controle apagava todo o
`DEVFLOW_CONTEXT`), não portada para o `pre-tool-use`. Risco provável: a decisão `deny`/`ask` não é
aplicada quando o JSON não parseia — **não verificado** como o Claude Code trata essa saída.

## Correção esperada (TDD)

1. RED: teste que alimenta o hook com `file_path` contendo `\x01` numa branch protegida e faz `JSON.parse`
   da saída (hoje falha).
2. GREEN: portar o escape completo de C0 (`\u00XX`) usado no `session-start` (ADR-014) — idealmente um
   helper compartilhado — ou emitir a razão sem interpolar o `file_path` cru.
3. Cobrir também o caminho `ask` e o `MSG_NO_CONFIG`.
