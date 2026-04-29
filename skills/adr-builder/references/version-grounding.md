# Version Grounding — Procedimento

Procedimento de calibração + grounding usado nos Steps 4.5 (CREATE) e A1.5 (AUDIT) da skill `devflow:adr-builder`. Substancia ADRs que fixam versão específica de stack (`stack_version` no frontmatter) com evidência de release notes oficiais, prevenindo confabulação de features.

## Step 1 — Calibração (anti-confabulação)

Auto-prompta com framing rígido. **Não buscar externamente. Não inventar.**

> Stack: `<X>`, Version: `<Y>`
>
> Para cada item abaixo, declare confiança em escala de 7 níveis:
> `alta | média-alta | média | média-baixa | baixa | muito baixa | nenhuma`
>
> 1. A versão `<Y>` da stack `<X>` existe? (alta = sei a data de release; baixa = nunca ouvi falar)
> 2. Quais features novas dessa versão você lembra concretamente?
> 3. Para cada feature mencionada no rascunho/ADR (`<lista>`), declare confiança individual.
>
> **NUNCA inventar nome de feature.** Se não souber, declare `nenhuma`. Se inventar, viola Hard Rule 13.
>
> Formato de resposta: JSON estrito.

```json
{
  "version_confidence": "muito baixa",
  "claims": {
    "feature_x": "muito baixa",
    "feature_y": "nenhuma"
  }
}
```

**Decisão de cache:**

- `min(confidence) == "alta"` → grounding=verified, sem cache
- `min(confidence) <= "média-alta"` → seguir para Step 2 (gerar/reusar stack-ref)

## Step 2 — Verificação de existência da versão

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-verify-version.mjs --stack=<X> --version=<Y> --format=json
```

Outputs:
- `pass` → versão existe; segue
- `fail` → versão não existe → confabulação provável; alerta usuário e aborta
- `unknown` → stack sem registry mapeado → grounding=unverified, INFO
- `offline` → sem rede; oferece accept-as-unverified ou abort

## Step 3 — Cache hit / miss

Verificar `.context/docs/stack-refs/<stack>/<major.minor>.md`:

- Existe + fresh (TTL 90d) → usar como contexto, pular para Step 6
- Existe + stale → re-fetchar URLs vencidas (refresh manual via `/devflow stack-ref:refresh`)
- Não existe → seguir para Step 4

## Step 4 — Resolver source URLs e fetchar

Lookup em `${CLAUDE_PLUGIN_ROOT}/scripts/lib/source-map.mjs`. Para cada URL retornada:

```
WebFetch(url, prompt="Extract structured content in pt-BR: versão exata,
  lista de features novas com quote literal e link âncora (markdown anchor),
  notas de implementação acionáveis (SEMPRE/NUNCA/QUANDO), breaking changes
  vs versão anterior. Manter quotes verbatim — não editorialize.")
```

## Step 5 — Extrair claims do ADR e matchar

1. Parse do corpo do ADR → lista de claims feature-versão
2. Para cada claim: busca match literal/semântico no conteúdo fetched
3. Marca cada claim como `verified` (com quote+URL âncora) ou `unverified`

## Step 6 — Gravar stack-ref

Escrever em `.context/docs/stack-refs/<stack>/<major.minor>.md` no formato definido por `skills/stack-refs-builder/assets/TEMPLATE-STACK-REF.md`. Atualizar `adr_refs` e regenerar o índice:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack-refs-update-index.mjs --project=.
```

## Step 7 — Atualizar frontmatter do ADR

```yaml
stack_version: "5.9.x"
version_verified: <today YYYY-MM-DD>
version_grounding: cached
stack_ref: docs/stack-refs/typescript/5.9.md
```

## Step 8 — Interview se algum claim unverified

Apresentar ao usuário em prosa:

> Encontrei N claim(s) que a release note oficial não substancia:
> - `<claim>` — fonte: <URL>
>
> Como seguir?
> 1. Remover o(s) claim(s) do corpo do ADR
> 2. Reformular para fato verificável (ex: "flag existe desde X")
> 3. Citar fonte direta substancialmente diferente (URL)
> 4. Aceitar como `<a definir>` e flagar no fim do documento

Aplicar escolha → regrava draft + atualiza claim no stack-ref.
