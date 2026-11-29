# Relatório Completo — Teste de Consumo do `manifest.yaml` + Implementação do Linter FSD

**Data:** 2026-05-11
**Branch:** `feat/std-fsd-linter`
**Diretório base:** `/home/walterfrey/Documentos/code/devflow`
**Objetivo:** testar uso do contexto `.context/stacks/manifest.yaml` com DevFlow → simular feature dev com stack `feature-sliced-design` → implementar o linter real cobrindo as 4 regras da ADR-021.

---

## FASE 0 — Investigação inicial

### 0.1 — Leitura do manifest aberto no IDE

**Comando:** `Read tests/2026-05-11/.context/stacks/manifest.yaml`

**Saída (relevante):**
```
1  spec: devflow-stack/v0
2  frameworks:
3    typescript:
4      version: "5.9.0"
5      mcpIndexed: true
6      discoveryHints: [...]
...
55   feature-sliced-design:
56     version: "2.0.0"
57     mcpIndexed: true
```
→ 21 stacks listados; FSD na linha 55-57.

### 0.2 — Listagem das dirs

**Comandos:**
```bash
ls tests/2026-05-11/.context/stacks/      # → manifest.yaml (2.8K)
ls tests/2026-05-11/                       # → .context/  _prompts_in/
ls tests/                                  # → 2026-05-08/ 2026-05-11/ fixtures/ hooks/ integration/ locales/ runner/ scripts/ validation/
```

### 0.3 — Prompts de teste e docs

**Comando:** `ls tests/2026-05-11/_prompts_in/`
**Saída:**
```
001-adr-typescript-frontend.prompt.md  ...  019-adr-feature-sliced-design-frontend.prompt.md  ...
📊 21 files
```

**Comando:** `ls docs/`
**Saída:**
```
devflow-context-layer-validation-v2-pt-br.md  111.5K
prevc-skill-handoff-bypass-problem.md  15.6K
roadmap-futuro-validacao-pipeline.md  9.9K
scheduling-guide.md  11.1K
tutorial-context-layer-v2.md  18.7K
tutorial-setup.md  63.4K
```

---

## FASE 1 — Dry-run de leitura de contexto FSD

*(opção escolhida: sandbox novo / login form / dry-run de leitura de contexto)*

### 1.1 — Inventário de artefatos FSD na rodada

**Comando:** `find tests/2026-05-11/.context -type d`
**Saída:** `adrs/ cache/ stacks/ standards/ standards/machine`

**Comando:** `ls tests/2026-05-11/.context/adrs/`
**Saída (relevante):**
```
001-adr-typescript-frontend-v1.0.0.md  ...
021-adr-feature-sliced-design-frontend-v1.0.0.md  5.7K
📊 21 files
```

**Comando:** `ls tests/2026-05-11/.context/standards/` e `.../machine/`
**Saída (relevante):**
```
std-feature-sliced-design.md  2.8K
... (20 standards .md)
machine/std-feature-sliced-design.js  681B
... (20 linters .js — todos stubs)
```

### 1.2 — Criação do sandbox

**Comando:**
```bash
mkdir -p tests/2026-05-11/sandbox-fsd/.context && \
cp -r tests/2026-05-11/.context/{adrs,standards,stacks} tests/2026-05-11/sandbox-fsd/.context/ && \
ls tests/2026-05-11/sandbox-fsd/.context/
```
**Saída:** `adrs/ stacks/ standards/`

### 1.3 — Leitura do standard FSD

**Comando:** `Read tests/2026-05-11/.context/standards/std-feature-sliced-design.md`
**Saída (relevante):**
```yaml
---
id: std-feature-sliced-design
relatedAdrs: ["adr-feature-sliced-design-frontend"]
enforcement:
  linter: standards/machine/std-feature-sliced-design.js
weakStandardWarning: true
---
```
Conteúdo: princípios FSD 2.x (layers `app→pages→widgets→features→entities→shared`), anti-patterns, e a seção `## Linter` declarando **4 regras** que o `.js` deveria verificar.

### 1.4 — Leitura da ADR-021

**Comando:** `Read tests/2026-05-11/.context/adrs/021-adr-feature-sliced-design-frontend-v1.0.0.md` (linhas 1-110)
**Saída (relevante):** §Decisão (layers top-down), §Guardrails (7 regras SEMPRE/NUNCA/QUANDO), §Enforcement (4 itens checkbox), e — crucial — §Evidências com o **exemplo canônico** `features/auth/index.ts` + `model/use-auth.ts` mostrando import unidirecional (linhas 94-109).

### 1.5 — Leitura do linter stub

**Comando:** `Read tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js`
**Saída:**
```js
#!/usr/bin/env node
import { readFileSync } from "node:fs";
const filePath = process.argv[2];
if (!filePath) process.exit(0);
const content = readFileSync(filePath, "utf-8");
// TODO: implement rule check.
process.exit(0);
```
→ **Stub vazio** (assim como os outros 19).

### 1.6 — Relatório do dry-run (entregue ao usuário)

Veredito: o manifest **é consumível**. ADR-021 fornece desenho macro + exemplo idêntico ao caso de teste (`features/auth`). Standard documenta as regras. **MAS** linter é stub → gate de Validation passaria falsamente. 3 gaps detectados: linter stub, `applyTo: []` vazio no standard, naming convention de slice não cravada.

---

## FASE 2 — Decisão de implementar o linter

Usuário pediu: *"implementa o linter real cobrindo as 4 regras"*.

### 2.1 — Orientação sobre convenções de teste

**Comandos:**
```bash
find tests -name "*.test.*"                       # → 0 resultados
ls tests/runner/                                   # → test-devflow-runner-e2e.mjs  test-runner-lib.mjs
head -20 tests/runner/test-runner-lib.mjs
```
**Saída (relevante):**
```js
/** Run: node --test tests/runner/test-runner-lib.mjs */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
```
→ Convenção: `node --test` (built-in), `describe/it`, prefixo `test-*.mjs`.

**Comando:** `cat tests/2026-05-11/.context/standards/machine/std-zod.js`
**Saída:** stub idêntico ao FSD → confirmado que **todos os 20 linters são stubs**.

### 2.2 — Setup do branch

**Comando:** `git checkout -b feat/std-fsd-linter`
**Saída:** `Switched to a new branch 'feat/std-fsd-linter'`

*(usuário invocou `/advisor` → "Advisor disabled" → "retome")*

---

## FASE 3 — BLOQUEIO: bug na `permissions.yaml`

### 3.1 — Primeira tentativa de Write (bloqueada)

**Ação:** `Write tests/2026-05-11/sandbox-fsd/TASK.md`
**Saída:**
```
[devflow permissions.yaml] mode: deny
```

### 3.2 — Investigação do bloqueio

**Comandos:**
```bash
cat .context/.devflow.yaml          # → git.strategy: branch-flow, protectedBranches: [main, develop], branchProtection: true
git branch --show-current           # → main  (na 1ª tentativa)
cat hooks/hooks.json                # → PreToolUse matcher "Edit|Write" → run-hook.cmd pre-tool-use
head -80 hooks/pre-tool-use         # → carrega .context/permissions.yaml via permissions-cli.mjs
cat .context/permissions.yaml       # → spec devflow-permissions/v0; deny rules; allow.fs.write inclui tests/** e .context/**; mode: prompt
```

### 3.3 — Reprodução do bug com a CLI

**Comando:**
```bash
echo '{"tool":"Write","path":"tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs","command":null}' | node scripts/lib/permissions-cli.mjs 2>&1
```
**Saída:**
```
[permissions-evaluator] schema errors — falling back to mode:deny (fail-closed):
  - mode must be 'prompt' | 'accept' | 'deny', got 'prompt    # prompt | accept | deny'
  - callback URL must use https:// scheme: 'null     # https:// only (SI-3 enforced); null disables callback layer'
{"decision":"allow","reason":"allow.fs.write matches 'tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs'"}
```

**Comando (path absoluto — o que o hook realmente passa):**
```bash
echo '{"tool":"Write","path":"/home/walterfrey/Documentos/code/devflow/tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs","command":null}' | node scripts/lib/permissions-cli.mjs 2>/dev/null
```
**Saída:**
```
{"decision":"deny","reason":"mode: deny"}
```

**Diagnóstico:** o parser YAML do `permissions-evaluator.mjs` **não strippa comentários inline**. Linhas `mode: prompt    # prompt | accept | deny` e `url: null     # https:// only (SI-3 enforced)...` são lidas como strings literais incluindo o comentário → schema validation falha → fail-closed para `mode:deny`. Com path absoluto (que não casa com globs relativos) → cai no mode → **deny**. Bug afeta **todas** as escritas com path absoluto.

---

## FASE 4 — Fix do bug (autorizado pelo usuário)

### 4.1 — Tentativa 1 (sed com separador `|` — falhou)

**Comando:**
```bash
sed -i 's|^mode: prompt    # prompt | accept | deny|...|' .context/permissions.yaml
```
**Saída:** `sed: -e expressão #1, caractere 40: opção desconhecida para o comando 's'` (o `|` no padrão quebrou o separador). O segundo sed (callback url) funcionou.

### 4.2 — Tentativa 2 (separador `@` — funcionou)

**Comando:**
```bash
sed -i 's@^mode: prompt    # prompt | accept | deny$@mode: prompt@' .context/permissions.yaml
sed -n '115,123p' .context/permissions.yaml
```
**Saída:**
```yaml
# ─── MODE (default for unmatched) ─────────────────────────────────────────

mode: prompt

# ─── CALLBACK (optional HTTP endpoint for complex decisions) ──────────────

callback:
  # https:// only (SI-3 enforced); null disables callback layer
  url: null
```

### 4.3 — Verificação do fix

**Comando:**
```bash
echo '{"tool":"Write","path":"/home/walterfrey/.../std-feature-sliced-design.test.mjs","command":null}' | node scripts/lib/permissions-cli.mjs 2>&1
```
**Saída:**
```
{"decision":"prompt","reason":"mode: prompt (no rule matched)"}
```
→ schema válido; não mais `deny`.

---

## FASE 5 — TDD RED

### 5.1 — Escrita dos testes

**Ação:** `Write tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs` (195 linhas, 16 casos)
**Saída:** `File created successfully`

Estrutura dos 16 casos:
- **R1 (8):** import downward→entities ✓ · downward→shared ✓ · upward features→widgets ✗ · upward shared→entities ✗ · cross-slice ✗ · externos (react/zod) ✓ · relativos ✓ · fora do FSD ✓
- **R3 (4):** model/ com sibling test ✓ · model/ sem test ✗ · `__tests__/` ✗ · ui/ sem test ✓
- **R2 (2):** config com 3 regras ✓ · config sem `fsd/no-cross-imports` ✗
- **R4 (2):** package.json com `steiger ./src` ✓ · sem ✗

### 5.2 — Run RED

**Comando:**
```bash
cd tests/2026-05-11/.context/standards/machine && node --test std-feature-sliced-design.test.mjs 2>&1
```
**Saída (resumo):**
```
ℹ tests 16
ℹ pass 9
ℹ fail 7
ℹ skipped 0
```
→ **RED confirmado** — 7 falhas (casos esperando `VIOLATION`+exit 1; stub dá exit 0). 9 passes são casos `exit 0` que o stub já satisfaz por acidente.

---

## FASE 6 — TDD GREEN

### 6.1 — Bloqueio secundário (CWD)

**Ação:** `Write tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js`
**Saída:**
```
DevFlow não está configurado para este projeto. Execute /devflow config...
```
→ O `cd .../machine` da fase 5.2 mudou o CWD; o hook git-strategy procurou `.context/.devflow.yaml` relativo ao CWD errado.

**Fix:**
```bash
cd /home/walterfrey/Documentos/code/devflow && pwd && ls .context/.devflow.yaml
# → /home/walterfrey/Documentos/code/devflow
# → .context/.devflow.yaml  294B
```

### 6.2 — Escrita do linter

**Ação:** `Write tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js` (130 linhas)
**Saída:** `The file ... has been updated successfully`

Implementação:
- `LAYER_IDX = { shared:0, entities:1, features:2, widgets:3, pages:4, app:5 }`
- `getLayerSlice()` — extrai layer/slice do path
- `parseImports()` — regex `/^\s*(?:import|export)\s+(?:[^"';]+\s+from\s+)?["']([^"']+)["']/gm` + nº de linha
- `ruleImports()` — R1 (upward + cross-slice)
- `ruleColocation()` — R3 (`__tests__/`+`tests/` rejeitados; `model/*.ts` exige sibling `.test`)
- `ruleSteigerConfig()` — R2 (3 regras canônicas presentes)
- `ruleValidationScript()` — R4 (`\bsteiger\b` em algum script do package.json)
- Output SI-4: `VIOLATION: <rule> (<file>:<line>) — <fix>` + `exit 1`

### 6.3 — Run GREEN

**Comando:**
```bash
node --test tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs 2>&1
```
**Saída (resumo):**
```
ℹ tests 16
ℹ pass 16
ℹ fail 0
ℹ skipped 0
```
→ **GREEN — 16/16.**

---

## FASE 7 — Smoke test (exemplo canônico ADR-021)

**Comando:**
```bash
TMP=$(mktemp -d)
mkdir -p "$TMP/apps/web/src/features/auth/model" "$TMP/apps/web/src/features/search" "$TMP/apps/web/src/widgets/header"
cat > "$TMP/apps/web/src/features/auth/model/use-auth.ts" <<'EOF'
import { userApi } from "entities/user";
import { http } from "shared/api";
export function useAuth() { return { login: (u,p) => userApi.login(u,p) }; }
EOF
touch "$TMP/apps/web/src/features/auth/model/use-auth.test.ts"
node tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js "$TMP/apps/web/src/features/auth/model/use-auth.ts"; echo "exit=$?"
```
**Saída:**
```
exit=0
```

**Comando (com imports proibidos ativados):**
```bash
cat > "$TMP/apps/web/src/features/auth/model/use-auth.ts" <<'EOF'
import { userApi } from "entities/user";
import { Header } from "widgets/header";
import { Search } from "features/search";
EOF
node tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js "$TMP/apps/web/src/features/auth/model/use-auth.ts"; echo "exit=$?"
```
**Saída:**
```
VIOLATION: fsd/no-upward-import (/tmp/tmp.ElpJZlAHx0/apps/web/src/features/auth/model/use-auth.ts:2) — upward import 'widgets/header' from features/ to widgets/ forbidden; compose via parent layer
VIOLATION: fsd/no-cross-imports (/tmp/tmp.ElpJZlAHx0/apps/web/src/features/auth/model/use-auth.ts:3) — cross-slice import 'features/search' forbidden; compose via upper layer or extract to entities/shared
exit=1
```
→ Comportamento correto: arquivo válido (= exemplo da ADR linhas 100-108) passa; ativando os imports comentados como `PROIBIDO` na ADR, detecta ambos com **linha correta**.

**Nota:** aparece warning `MODULE_TYPELESS_PACKAGE_JSON` (cosmético — sem `package.json` com `"type":"module"` adjacente). Não afeta exit codes nem output.

---

## RESUMO DE ARTEFATOS

| Arquivo | Estado | Detalhe |
|---|---|---|
| `.context/permissions.yaml` | **modificado** | 2 linhas — comentários inline movidos pra cima (`mode:`, `callback.url:`). Corrige fail-closed `deny` |
| `tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.js` | **modificado** | stub (10 linhas) → impl real (130 linhas), 4 regras |
| `tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs` | **novo** | 195 linhas, 16 testes `node --test` |
| `tests/2026-05-11/sandbox-fsd/.context/` | **novo** | cópia de `adrs/ standards/ stacks/` (sandbox do dry-run, não usado depois) |

---

## BUGS ENCONTRADOS NO DEVFLOW

1. **`permissions.yaml` quebra com comentários inline** *(consertado nesta sessão)*
   `permissions-evaluator.mjs` lê `mode: prompt    # ...` como string literal com o comentário → schema validation falha → fail-closed `mode:deny` → bloqueia toda escrita com path absoluto. **Severidade: alta** (qualquer Edit/Write quebrava). Fix aplicado: comentários movidos pra linha acima.

2. **`permissions.yaml` allow-globs não casam com paths absolutos** *(não consertado)*
   `allow.fs.write: ["tests/**", ".context/**"]` são relativos; o hook passa path absoluto (`/home/...`). Resultado: `decision: prompt` (no rule matched) em vez de `allow`. Funciona porque `mode: prompt` ≠ `deny`, mas gera prompt a cada escrita. **Severidade: média** (UX, não bloqueante). Sugestão: o evaluator deveria normalizar paths relativo ao project root antes de aplicar globs.

3. **Linter stub no `.context/standards/machine/`** *(parcialmente endereçado — 1 de 20)*
   Todos os 20 `std-*.js` são `// TODO: implement rule check`. O `standards-builder` (modo FROM-ADR) promete "audit-PASSED standard in seconds" mas o linter machine fica vazio. Gate de Validation (`pnpm steiger ./src` / equivalente) passa falsamente. **Severidade: alta** (enforcement é teatro). Esta sessão implementou o de FSD como prova de conceito.

4. **`applyTo: []` vazio no `std-feature-sliced-design.md`** *(não consertado)*
   DevFlow não sabe a quais paths aplicar o standard. Deveria ser algo como `["apps/web/src/**/*.{ts,tsx}"]`.

---

## ESTADO FINAL DE GIT

- Branch: `feat/std-fsd-linter` (criada nesta sessão a partir de `main`)
- 3 arquivos modificados/criados rastreáveis + 1 dir sandbox
- **Nenhum commit feito** (escolha do usuário: "só implementação + testes verdes; você decide o commit")
- Stage vazio

---

## COMO RE-RODAR

```bash
cd /home/walterfrey/Documentos/code/devflow
node --test tests/2026-05-11/.context/standards/machine/std-feature-sliced-design.test.mjs
# esperado: ℹ pass 16 / ℹ fail 0
```
