# Extraction Rules — Como extrair conteúdo do release note oficial

Regras para o WebFetch da Step 4 do version-grounding e para o IMPORT/REFRESH da skill `devflow:stack-refs-builder`.

## Princípio fundamental: verbatim, não paráfrase

NUNCA reescrever uma feature da release note. SEMPRE quote verbatim, com URL âncora apontando exatamente para o trecho. Razão: stack-ref vira fonte de verdade auditável; paráfrase introduz risco de drift entre o documento e a fonte oficial.

## O que extrair

Por release note oficial:

1. **Versão exata** (ex: "5.9.2") — útil para distinguir entre `5.9.0` (lançada) e `5.9.x` (range pedido pelo ADR).
2. **Features novas** — cada uma com:
   - Nome (verbatim do release note)
   - Status: `new`, `stable`, `experimental`, `deprecated`, `removed`
   - Quote verbatim (1-3 frases) descrevendo a feature
   - URL âncora (`#section-id`)
   - Exemplo de código (se a release note tem)
3. **Breaking changes** — todas, sem omissão. Mesmo quando são mudanças "menores" (ex: warnings novos).
4. **Notas de implementação** — toda guidance "do/don't" da release note (ex: "you should now use X instead of Y", "deprecated since"). Reformatar para `SEMPRE` / `NUNCA` / `QUANDO X, ENTÃO Y`.

## O que NÃO extrair

- **Métricas de performance** sem fonte (`p99 reduz 30%`) — só se a release note traz com link a benchmark verificável.
- **Editorialização** (`essa é a melhor versão até agora`, `revolucionou nossa stack`) — descartar.
- **Roadmap futuro** (`planejamos X em 6.0`) — fora do escopo deste documento.
- **Migrações detalhadas** — se ocupar > 50 linhas, linkar em vez de copiar. Stack-ref não substitui o guia de migração oficial.

## Formato pt-BR

WebFetch retorna em pt-BR (prompt fixo da skill). **Quotes verbatim em inglês são mantidos como tal — não traduzir o quote oficial.** Apenas o contexto narrativo é em português.

Exemplo correto:
```markdown
### `--erasableSyntaxOnly` (estabilizada)
> "TypeScript 5.9 stabilizes the `--erasableSyntaxOnly` flag, which restricts code to syntax that can be erased without runtime emit changes."

Fonte: https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/#erasable-syntax-only
```

Exemplo incorreto (traduziu o quote):
```markdown
### `--erasableSyntaxOnly` (estabilizada)
> "TypeScript 5.9 estabiliza a flag --erasableSyntaxOnly, que restringe o código a sintaxe..."
```

## Verificação cruzada com claims do ADR

Após extrair, comparar lista de claims do ADR contra features extraídas:

| ADR menciona | Stack-ref tem feature similar? | Status |
|---|---|---|
| `--erasableSyntaxOnly estável em 5.9` | ✓ presente, quote substancia | `verified` |
| `verbatimModuleSyntax estável em 5.9` | ✗ não consta | `unverified` |
| `flag existe desde 5.0` | n/a — não é claim feature-versão | descartar |

A coluna Status alimenta a tabela "## Claims auditáveis" do stack-ref. Check 13 do `adr-audit.mjs` lê essa tabela para decidir PASS/FIX-INTERVIEW.

## Checagem de sanidade pós-extração

Antes de gravar:

- [ ] Cada feature listada tem URL âncora válida (não só URL raiz)
- [ ] Quotes estão entre `> "..."` (markdown blockquote + aspas)
- [ ] Tabela de claims auditáveis tem ≥1 linha (mesmo que `n/a` para ADRs sem claims)
- [ ] Notas de implementação seguem formato `SEMPRE`/`NUNCA`/`QUANDO`
- [ ] Status do frontmatter é `complete` (não `partial`) se todas as URLs retornaram 200
