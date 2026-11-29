# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation (Highest Priority)
1. **[2026-09-11] Sensor só conta no ledger do dotcontext**
   Do instead: rodar `workflow-manage runSensors` (unit/lint/…) depois de cada task; rodar `bash tests/run-*.sh` no shell não registra o sinal.
2. **[2026-09-11] `tests/run-*.sh` enumeram por `git ls-files`**
   Do instead: rodar a suíte completa depois do `git add` do teste novo; conferir que o total subiu exatamente pelo número de testes novos.
3. **[2026-09-11] Plano/brief pode ter prosa velha, código validado**
   Do instead: quando prosa e código do brief divergem, seguir o código e os testes (validados em sandbox) e registrar a divergência.
4. **[2026-09-11] Revisor forte acha defeitos que vieram do plano (plan-mandated)**
   Do instead: julgar contra a spec (autoridade), registrar o ruling no ledger SDD e corrigir na task, não adiar para a fase V.
5. **[2026-09-11] Antes de apertar um contrato, varrer os consumidores futuros**
   Do instead: grep nos briefs das tasks seguintes (fixtures, campos lidos/escritos) antes de decidir a forma da correção; carregar os ajustes nos dispatches.
6. **[2026-09-12] Teste cujo nome promete uma propriedade pode passar com a propriedade quebrada**
   Do instead: para cada teste de segurança/idempotência ("sem duplicata", "nada é escrito", "casa X"), nomear a mutação que quebra a propriedade e exigir VERMELHO sob ela numa cópia isolada (git archive → mkdtemp). Incidente: e2e da Task 11 passava com idempotencyKey aleatória, progressHome fixo e write-permit emitido antes da recusa.

## Shell & Command Reliability
1. **[2026-09-11] dotcontext `plan updateStep(completed)` FAZ COMMIT AUTOMÁTICO SEM PATHSPEC — leva o índice inteiro**
   Do instead: antes de qualquer `plan updateStep/updatePhase`, garantir que o índice só tenha o que é seu (`git status --short`); conferir `git log -1 --stat` logo depois. Incidente: c088dfc levou 22 renames em stage do operador; corrigido com backup + `reset --soft` + recommit por pathspec.
2. **[2026-09-11] Índice tem mudanças do operador (renames em stage, .gitignore, .mcp.json)**
   Do instead: `git add -- <arquivos>` + `git commit -F msg -- <mesmos arquivos>`; nunca `git add -A`/commit sem pathspec; conferir `git status --short` antes.
3. **[2026-09-11] Reescrever histórico local é seguro quando nada foi pushado, com rede**
   Do instead: `git branch backup/<motivo> <head>` antes; `reset --soft <base>`; recommitar por pathspec com as mensagens originais (`git log -1 --format=%B <hash>` > arquivo); validar com `git diff --stat backup HEAD`.
4. **[2026-09-11] `git add $VAR` com vários paths falha por word-splitting no zsh**
   Do instead: passar os paths literais ou usar array bash explícito. Vale também para sondas: `for c in "op --a=1"; do node x $c; done` no zsh passa UM argumento — usar função `probe "$@"` com argumentos explícitos (2026-09-12: sonda do tracker-fake deu falso "--remote obrigatório" nos 3 casos).
5. **[2026-09-11] dotcontext grava rastreio em `.context/plans/<slug>.md` (versionado)**
   Do instead: commitar esse arquivo por pathspec num commit próprio (chore(plan)) em checkpoint, nunca junto de uma task.

## Domain Behavior Guardrails
1. **[2026-09-12] Hook PreToolUse: abster-se é stdout VAZIO; `permissionDecision: allow` CONCEDE permissão e pula o prompt**
   Do instead: hook de guarda só emite deny (ou nada); nunca imprimir allow; testes afirmam `stdout === ""` nos caminhos liberados. Incidente: gate da Task 10 passou a emitir allow para todo `mcp__.*` e quase concedeu escrita a Gmail/Asaas/Drive.
2. **[2026-09-12] Parser shell↔node de hook de guarda: suíte com o node real nunca exercita saída adversária**
   Do instead: teste de propriedade com `node` falso em mkdtemp na frente do PATH (≈40 saídas × status 0/1/137); invariante "stdout vazio ou 1 linha de deny em UTF-8 estrito"; na ambiguidade (2 tokens, NUL, quase-token) escolher SEMPRE o lado seguro (qualquer deny vence); validar com mutação (`tail`→`head`, âncora frouxa) que o teste pega; fixar no ambiente do hook um locale de colação NÃO-C (C.UTF-8 do CI não manifesta o mutante "sem LC_ALL=C"). Incidente: rodada 3 usava `tail -n 1` e a substituição de comando descartava NUL — deny→allow e `al\0low` davam abstenção.
3. **[2026-09-11] Subagent de implementação pode fazer PR/merge por conta**
   Do instead: todo dispatch aponta para as regras de git (proibido gh/PR/push/merge/rebase/amend) e diz isso explicitamente no prompt.
4. **[2026-09-11] Ledger/runtime do Progresso é dado não-confiável (clone)**
   Do instead: validar tipo antes de regex (`typeof v === "string" && RE.test(v)`), allowlist de campos, nunca `String(x)` antes de testar.
5. **[2026-09-11] Validador paralelo a um parser abre furo por diferença de tokenização**
   Do instead: reusar a MESMA regex/tokenização do parser (ex.: `frontmatter.mjs`, `indentOf = /^( *)/`) na conferência cruzada; `\s` do JS ≠ indentação do parser — exigir prefixo só de espaço ASCII e testar tab, NBSP, VT, FF, U+3000, chave sem espaço após `:`, BOM e CRLF.
6. **[2026-09-12] Redação por regex que casa todo par `chave=valor` esconde o par sensível seguinte**
   Do instead: quando a chave não é sensível, reposicionar `lastIndex` para o início do valor (laço `exec`), nunca consumir o valor; testar `fix: senha=x` (prefixo de conventional commit), dois pares no mesmo texto e medir o pior caso adversarial (ReDoS).
7. **[2026-09-11] Ambiente git herdado muda o resultado (hooks exportam GIT_DIR/GIT_INDEX_FILE)**
   Do instead: em lib que decide contenção, chamar git com env limpo (sem GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, GIT_*_PATHSPECS, GIT_CONFIG_PARAMETERS/COUNT) e formato explícito (`%H`, `--no-textconv`) para não depender de config do usuário; separar registros só por NUL.
8. **[2026-09-11] Identidade persistida não pode depender da config do usuário**
   Do instead: valor que vai ao ledger e agrupa (ex.: patch-id) precisa de todas as flags fixadas na chamada (`-c diff.noprefix=false -c diff.context=3 -c log.abbrevCommit=false --no-textconv`) e teste que compara com/sem config.
9. **[2026-09-11] Parar subagent no meio de uma rodada**
   Do instead: conferir `git status`/HEAD e o report antes de registrar a pausa; re-despachar implementer novo com os achados na retomada.

## User Directives
1. **[2026-09-11] Tudo em pt-BR; PREVC completo; TDD real; sem push sem pedido**
   Do instead: seguir o trilho P→R→E→V→C do DevFlow, testes reais em tmpdir, commits por pathspec, nada de push/merge sem pedido explícito.
2. **[2026-09-11] Checkpoints com o operador na fase E (LARGE, supervised)**
   Do instead: pausar e resumir depois das Tasks 6, 11, 16 e 18; Task 19 só com cópia de teste do Odoo fornecida pelo operador.
