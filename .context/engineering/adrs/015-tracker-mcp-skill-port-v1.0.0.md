---
type: adr
name: tracker-mcp-skill-port
description: Rastreabilidade de execução passa por uma porta de tracker MCP + Skill — núcleo vendor-neutral, ledger local-first ancorado no commit e escrita no tracker só sob aprovação humana.
scope: organizational
source: local
stack: universal
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-09-10
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
summary: "Tracker externo entra como porta MCP + Skill de 4 operações; núcleo sem nome de fornecedor; ledger append-only fora do git ancorado em commit/branch; escrita só sob aprovação; servidor MCP explícito com impressão digital fail-closed."
---

# ADR — Porta de tracker MCP + Skill (ledger ancorado no commit, escrita só sob aprovação)

- **Data:** 2026-09-10
- **Status:** Proposto
- **Escopo:** Organizacional
- **Stack:** universal (git hook sh + lib Node `node:test` + skills)
- **Categoria:** Arquitetura

---

## Contexto

O DevFlow não liga commit a tarefa: não há artefato de progresso nem integração com tracker
externo. O plugin roda em projetos-cliente com trackers diferentes (Odoo 17, Notion, outros), e
o tracker-alvo pode ser um **ERP de produção**. A estrutura do PREVC não serve de âncora:
`prevc.json` é singular, `stories.yaml` não existe em `supervised` e QUICK não tem plano. O git
reescreve hashes em `--amend` e rebase, o que duplicaria registro remoto se a chave fosse o hash cru.

## Drivers

- plugin genérico, trackers heterogêneos
- escrita em ERP de produção
- commit nunca pode ser bloqueado
- histórico reescrito não pode duplicar
- dado do tracker escrito por terceiros

## Decisão

Todo tracker entra como **servidor MCP + skill adaptadora** que cumpre 4 operações (`describe`,
`resolve`, `create_anchor`, `push`). O núcleo (`tracker-sync`, `progress-ledger.mjs`) é
vendor-neutral e valida o retorno do adaptador contra schema. A âncora é **commit + branch**; a
hierarquia mora no tracker. O registro local é um ledger **append-only** em `.context/runtime/progress/`
(fora do git), alimentado por shim `post-commit`/`post-rewrite`. A escrita no tracker só acontece
depois da **tela de aprovação**, contra o servidor de `tracker.mcpServer` conferido por `tracker.expect.database`.

## Alternativas Consideradas

- **Cliente HTTP em JS por fornecedor** — vendoriza o tracker no plugin (contra ADR-010).
- **Hierarquia local espelhando o tracker** — duas fontes da mesma verdade divergindo.
- **Ancorar nos nouns do PREVC** — sem cobertura em supervised, QUICK e frentes paralelas.
- **Escrita automática no tracker** — erro de âncora vira sujeira em produção.
- **Auto-detectar o servidor MCP** — ambíguo com dois servidores do mesmo tipo.
- **Porta MCP + Skill, ledger ancorado no commit, escrita sob aprovação** ✓ — cobre todo commit sem acoplar fornecedor.

## Consequências

**Positivas**
- tracker novo → skill nova, núcleo intocado
- tracker fora do ar → ledger acumula, commit segue
- `--amend`/rebase → `post-rewrite` mantém a chave, sem duplicata remota

**Negativas**
- adaptador executado por LLM → não determinístico; o schema é a única barreira
- git hook não é versionado → instalação por clone, conferida pelo `doctor`
- cronômetro limitado ao matcher do `post-tool-use` (não vê `Read` nem MCP)

**Riscos aceitos**
- `git-filter-repo`/`fast-import` não disparam `post-rewrite` → hash some sem mapa → `orphaned`, não sobe
- cherry-pick é commit novo → só detectado por `patch-id` na tela de aprovação, não bloqueado
- identidade da escrita = usuário da sessão MCP → exibida no gate, corrigida fora do DevFlow

## Alcance em projetos-cliente

Esta ADR governa a evolução **do plugin** e não é distribuída; no projeto-cliente as invariantes
valem porque estão no código e nos testes. A escolha de tracker de um cliente vai numa ADR do repositório dele.

## Guardrails

- NUNCA escrever no tracker sem a tela de aprovação humana; em `autonomy: autonomous` o sync só reporta a fila.
- NUNCA nomear fornecedor, modelo ou ferramenta MCP em `tracker-sync` ou `progress-ledger.mjs` — isso vive só na skill adaptadora.
- SEMPRE validar o JSON devolvido pelo adaptador contra schema antes de gravar; fora do schema, nada é escrito no tracker nem no ledger.
- SEMPRE conferir `tracker.expect.database` contra a sessão do MCP antes de todo sync; divergência é fail-closed.
- SEMPRE usar chave de idempotência estável (hash original, seguido pelos eventos `rewritten`) e procurar a chave no tracker antes de criar.
- NUNCA deixar o shim de git afetar o commit: sai sempre 0, não lê config, não depende do caminho do plugin, não grava texto livre nem arquivo versionado.
- NUNCA guardar credencial do tracker no DevFlow; a autenticação é do servidor MCP.
- SEMPRE emoldurar dado vindo do tracker em `<UNTRUSTED_TRACKER_DATA>` e aplicar allowlist em campos de vocabulário fechado.
- QUANDO um tracker novo for suportado, ENTÃO ele entra como skill que cumpre as 4 operações, sem mudar o núcleo.

## Enforcement

- [ ] Teste (unit): guard de fonte — `tracker-sync` e `progress-ledger.mjs` não contêm `odoo`, `notion`, `project.` nem `mcp__` (molde de `tests/lib/devflow-config-pure.test.mjs`).
- [ ] Teste (unit): retorno do adaptador fora do schema → lote falha e zero eventos são gravados.
- [ ] Teste (integration): impressão digital divergente → fail-closed; o `tracker-fake` não recebe escrita.
- [ ] Teste (integration): shim sai 0 com erro forçado, grava só `observed`/`rewritten` e não abre o `.devflow.yaml`.
- [ ] Teste (integration): `--amend` e rebase não geram Progresso novo.
- [ ] Teste (integration): `autonomy: autonomous` + `on-finish` → nenhuma escrita no tracker.
- [ ] Gate PREVC: a fase V observa `unit`, `integration`, `e2e` e `lint` no ledger do `verify:` (ADR-013).

## Evidências / Anexos

**Fonte oficial:** githooks(5), documentação do git instalada com o git 2.43.0 (`man 5 githooks`) — `post-commit` "cannot affect the outcome of git commit"; `post-rewrite` é invocado por `commit --amend` e `rebase` com a lista de commits reescritos no stdin, e ferramentas de reescrita total como `git-filter-repo` tipicamente não o invocam.

Sonda empírica (git 2.43.0, repositório descartável): `--amend` e rebase disparam `post-commit` para cada commit novo **e** `post-rewrite`; cherry-pick só `post-commit`; `merge --no-ff` só `post-merge`. Design: `docs/superpowers/specs/2026-09-10-traceability-progress-integration-design.md`.

```jsonl
{"ev":"observed","hash":"d6c705d","branch":"fix/desconto","ts":"2026-09-10T14:02:11Z"}
{"ev":"synced","key":"commit:d6c705d","remote_ref":"odoo:account.analytic.line:5521"}
{"ev":"observed","hash":"6a8dd22","branch":"fix/desconto","ts":"2026-09-10T14:05:40Z"}
{"ev":"rewritten","cmd":"amend","from":"d6c705d","to":"6a8dd22"}
```

O fold une `6a8dd22` à chave `commit:d6c705d`, que já está `synced` — nenhum registro novo sobe.
