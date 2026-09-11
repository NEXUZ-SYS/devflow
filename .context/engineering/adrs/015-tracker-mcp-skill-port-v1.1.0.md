---
type: adr
name: tracker-mcp-skill-port
description: Rastreabilidade de execução passa por uma porta de tracker MCP + Skill — núcleo vendor-neutral, ledger local-first contido e ancorado no commit, e escrita no tracker só sob aprovação humana com gate na chamada.
scope: organizational
source: local
stack: universal
category: arquitetura
status: Proposto
version: 1.1.0
created: 2026-09-10
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
summary: "Tracker externo entra como porta MCP + Skill de 4 operações; núcleo sem nome de fornecedor; ledger append-only contido na árvore principal, ancorado em commit/branch; aprovação amarrada a servidor e banco, de uso único, com gate PreToolUse na chamada ao ERP."
---

# ADR — Porta de tracker MCP + Skill (ledger ancorado no commit, escrita só sob aprovação)

- **Data:** 2026-09-10 · **Revisão:** 2026-09-11 (v1.1.0, depois da fase R)
- **Status:** Proposto
- **Escopo:** Organizacional
- **Stack:** universal (git hook sh + lib Node `node:test` + hooks do Claude Code + skills)
- **Categoria:** Arquitetura

---

## Contexto

O DevFlow não liga commit a tarefa: não há artefato de progresso nem integração com tracker
externo. O plugin roda em projetos-cliente com trackers diferentes (Odoo 17, Notion, outros), e o
tracker-alvo pode ser um **ERP de produção**. `prevc.json` é singular, `stories.yaml` não existe em
`supervised` e QUICK não tem plano, então o PREVC não serve de âncora. O git reescreve hashes em
`--amend` e rebase. A revisão da v1.0.0 provou em PoC que symlinks versionados em
`.context/runtime/progress` faziam o ledger escrever fora do repositório, e que uma aprovação só
registrada no ledger não impede o agente de chamar a ferramenta de escrita do ERP direto.

## Drivers

- plugin genérico, trackers heterogêneos; escrita em ERP de produção
- commit nunca pode ser bloqueado; histórico reescrito não pode duplicar
- dado do tracker escrito por terceiros; clone não confiável; worktrees; husky e lefthook

## Decisão

Todo tracker entra como **servidor MCP + skill adaptadora** que cumpre 4 operações (`describe`,
`resolve`, `create_anchor`, `push`). O núcleo é vendor-neutral e valida o retorno do adaptador
contra schema. A âncora é **commit + branch**; a hierarquia mora no tracker. O registro local é um
ledger **append-only** em `.context/runtime/progress/` da **árvore principal** (fora do git),
alimentado por shim `post-commit`/`post-rewrite` instalado só em `.git/hooks`. Esse diretório é
dado não-confiável: todo acesso é contido (sem symlink, sob a raiz, evento revalidado na leitura) e
a CLI recusa operar se ele estiver versionado. A escrita no tracker exige `described` e `approved`
amarrados a `{mcpServer, database}`, frescos e de uso único; o `approve` emite uma permissão curta,
e um hook `PreToolUse` (matcher `mcp__.*`) nega as escritas do servidor do tracker sem ela.

## Alternativas Consideradas

- **Cliente HTTP em JS por fornecedor** — vendoriza o tracker no plugin (contra ADR-010).
- **Hierarquia local espelhando o tracker** — duas fontes da mesma verdade divergindo.
- **Ancorar nos nouns do PREVC** — sem cobertura em supervised, QUICK e frentes paralelas.
- **Escrita automática no tracker** — erro de âncora vira sujeira em produção.
- **Aprovação só no ledger (prosa na skill)** — o agente ainda chama o MCP direto (v1.0.0).
- **Porta MCP + Skill, ledger contido, aprovação com gate na chamada** ✓ — cobre todo commit sem acoplar fornecedor.

## Consequências

**Positivas**
- tracker novo → skill nova, núcleo intocado; tracker fora do ar → ledger acumula, commit segue
- `--amend`/rebase/squash → `post-rewrite` mantém a chave, sem duplicata remota
- escrita fora do protocolo é barrada pelo Claude Code, não só desencorajada pela skill

**Negativas**
- adaptador executado por LLM → não determinístico; schema e gate são as barreiras
- com `core.hooksPath` (husky, lefthook, global) o operador cola um trecho uma vez
- cronômetro limitado ao matcher do `post-tool-use` (não vê `Read` nem MCP)

**Riscos aceitos**
- `git-filter-repo` não dispara `post-rewrite` → `orphaned`; cherry-pick só é agrupado por `patch-id`
- o gate confia na config versionada e o `approve` é executado pelo agente: protege de erro e de instrução injetada no dado, não de quem controla o repo
- escrita local em `.context/runtime/progress` forja ledger e permissão → é acesso à máquina, fora do escopo
- o gate só existe no Claude Code; config ilegível ou layout sem `*/.git` o tornam inerte (o sync recusa nos dois casos)

## Alcance em projetos-cliente

Esta ADR governa a evolução **do plugin** e não é distribuída; no projeto-cliente as invariantes
valem porque estão no código e nos testes. A escolha de tracker de um cliente vai numa ADR do repositório dele.

## Guardrails

- NUNCA escrever no tracker sem a tela de aprovação humana; em `autonomy: autonomous` (a mais autônoma entre `prevc.json`, `stories.yaml` e `status.yaml`; o argumento só restringe) o sync só reporta e o `approve` recusa.
- NUNCA nomear fornecedor, modelo ou ferramenta MCP literal no núcleo (`progress-*.mjs`, `tracker-map`, `tracker-gate`, CLI, `tracker-sync`) — isso vive só na skill adaptadora e no mapa.
- SEMPRE validar o JSON do adaptador contra schema antes de gravar; fora do schema nada é gravado, e mensagem de erro NUNCA interpola valor vindo do adaptador.
- SEMPRE amarrar `described` e `approved` a `{mcpServer, database}` e ao destino de cada branch, reconferindo a config em toda escrita; a aprovação caduca quando o lote fecha.
- SEMPRE usar chave de idempotência estável (hash original, seguido pelos eventos `rewritten`) e procurar a chave no tracker antes de criar.
- NUNCA ler ou escrever `.context/runtime/progress` seguindo symlink ou fora da raiz; QUANDO algo sob ele estiver versionado ENTÃO a CLI recusa operar.
- QUANDO o tracker estiver ligado ENTÃO toda ferramenta do servidor do tracker fora de `gate.allowTools` que escreva num modelo do mapa passa pelo hook `PreToolUse`, que nega sem permissão válida do `approve`.
- NUNCA deixar o shim afetar o commit: sai sempre 0, não lê config, não chama node, não grava texto livre nem arquivo versionado.
- NUNCA instalar hook fora de `.git/hooks` da árvore principal nem sobrescrever hook alheio; QUANDO houver `core.hooksPath` ou lefthook ENTÃO imprimir o trecho e não escrever.
- NUNCA guardar credencial do tracker no DevFlow; a autenticação é do servidor MCP.
- SEMPRE emoldurar dado vindo do tracker em `<UNTRUSTED_TRACKER_DATA>` e aplicar charset estrito a nomes que entram em mensagem.
- QUANDO um tracker novo for suportado, ENTÃO ele entra como skill + mapa que cumprem as 4 operações, sem mudar o núcleo.

## Enforcement

- [ ] Teste (unit): guard de fonte — o núcleo não contém `odoo`, `notion`, `project.`, `account.analytic` nem `mcp__<nome>`.
- [ ] Teste (unit): contenção — symlink no diretório ou no arquivo do ledger → recusa, alvo intacto; evento forjado é descartado na leitura.
- [ ] Teste (integration): impressão digital divergente ou config trocada → fail-closed; o segundo `record push` do mesmo lote falha.
- [ ] Teste (integration): shim sai 0 com erro forçado e sob `sh -e`; `--amend`, rebase e squash não geram Progresso novo; merge é ignorado.
- [ ] Teste (integration): instalador sob `core.hooksPath` sai 3 sem escrever no diretório de hooks.
- [ ] Teste (e2e): clone hostil com symlinks versionados → nenhuma escrita fora do repositório.
- [ ] Teste (e2e): o hook `PreToolUse` nega sem aprovação, com permissão forjada por clone e com modelo fora da forma canônica; libera depois do `approve`.
- [ ] Teste (integration): `autonomy: autonomous` (arquivo ou argumento) → `approve` recusa.
- [ ] Gate PREVC: a fase V observa `unit`, `integration`, `e2e` e `lint` no ledger do `verify:` (ADR-013).

## Evidências / Anexos

**Fonte oficial:** githooks(5), documentação do git 2.43.0 (`man 5 githooks`) — `post-commit` "cannot affect the outcome of git commit"; `post-rewrite` é invocado por `commit --amend` e `rebase` com a lista de commits reescritos no stdin.

Sondas empíricas: git 2.43.0 — `--amend` e rebase disparam `post-commit` e `post-rewrite`; cherry-pick só `post-commit`; `merge --no-ff` só `post-merge`; um `fixup` dispara `post-rewrite` duas vezes (`amend` e `rebase`). Claude Code 2.1.268 — `PreToolUse` com matcher `mcp__<servidor>__.*` recebe `tool_name`, `tool_input` e `cwd`, e `permissionDecision: deny` impede a chamada. Design: `docs/superpowers/specs/2026-09-10-traceability-progress-integration-design.md`.
