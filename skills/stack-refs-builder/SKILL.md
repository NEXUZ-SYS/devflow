---
name: stack-refs-builder
description: "Use when the user asks to create, import, refresh, or audit stack-refs (per-version technical references for stacks). Trigger words: 'crie/criar stack-ref', 'gerar referência da versão', 'importar minha pasta de refs', 'atualiza stack-ref', 'audita stack-refs'. Four modes: NEW (gerar do zero via fetch), IMPORT (importar coleção externa, preparado mas execução manual), REFRESH (re-fetchar URLs com TTL vencido), AUDIT (validar TTL, schema, claim coverage de todos os stack-refs). Skill grava em .context/docs/stack-refs/<stack>/<version>.md."
---

# Stack-Refs Builder — DevFlow Edition

Cria, importa, atualiza e audita stack-refs (referências técnicas versionadas por stack). Stack-refs são primers opinativos com features-chave, notas de implementação, alternativas e tabela de claims auditáveis. Usados por `devflow:adr-builder` na Step 4.5/A1.5 (version grounding).

**Announce at start:** "I'm using the devflow:stack-refs-builder skill in <mode> mode."

## Step 0 — Detect mode (new | import | refresh | audit)

**Auto-detect:**
- `/devflow stack-ref:new <stack> <version>` → `new`
- `/devflow stack-ref:import <path>` → `import`
- `/devflow stack-ref:refresh [stack] [version]` → `refresh`
- `/devflow stack-ref:audit [stack]` → `audit`

**Routing:**
- `new` → Step N1
- `import` → Step I1
- `refresh` → Step R1
- `audit` → Step A1

## Common preflight

<HARD-GATE>
1. Stack-refs **MUST** ser salvos em `.context/docs/stack-refs/<stack>/<major.minor>.md` (relativo à raiz do projeto). NUNCA em `cache/`, `docs/refs/`, etc.
2. Scripts (`stack-refs-update-index.mjs`, `stack-refs-import.mjs`) ficam no install do plugin DevFlow. SEMPRE invocar via `node ${CLAUDE_PLUGIN_ROOT}/scripts/<script>.mjs`. NUNCA `node scripts/<script>.mjs` (falha em projetos do usuário).
3. Após qualquer mudança em `.context/docs/stack-refs/`, regenerar o índice: `node ${CLAUDE_PLUGIN_ROOT}/scripts/stack-refs-update-index.mjs --project=.`
4. `stack` e `version` SEMPRE validados via `validateStackName`/`validateVersion` da `lib/stack-refs.mjs` antes de qualquer I/O — defesa contra path traversal.
</HARD-GATE>

## NEW mode (Steps N1-N5)

### Step N1 — Validar inputs

`stack` deve estar mapeado em `${CLAUDE_PLUGIN_ROOT}/scripts/lib/source-map.mjs`. Caso contrário, oferecer:

1. Criar stack-ref vazio (template) para edição manual
2. Abortar e adicionar a stack ao source-map primeiro

### Step N2 — Verificar versão existe

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-verify-version.mjs --stack=<stack> --version=<version> --format=json
```

- `pass` → segue para Step N3
- `fail` → provável confabulação; alertar usuário e abortar
- `unknown` → stack sem registry (oferecer template manual)
- `offline` → sem rede; oferecer accept-as-unverified ou abort

### Step N3 — Fetchar fontes oficiais

Resolver URLs via `${CLAUDE_PLUGIN_ROOT}/scripts/lib/source-map.mjs` (`getReleaseNoteUrl(stack, version)`). WebFetch em cada uma com prompt definido em `references/extraction-rules.md`. Se múltiplas fontes, fetchar todas e mesclar.

### Step N4 — Gerar conteúdo do stack-ref

Usar `assets/TEMPLATE-STACK-REF.md` como esqueleto. Preencher:

- Frontmatter com sources, fetched, ttl_until (+90d), schema_version `"1.0"`
- Versões exatas
- Features exclusivas (com quote verbatim e URL âncora)
- Notas de implementação (extraídas do release note, formato SEMPRE/NUNCA/QUANDO)
- Mudanças vs versão anterior
- Alternativas consideradas (deixar `<a definir>` se nenhuma — não inventar)
- Tabela de claims auditáveis (vazia se não houver ADR linkado)

### Step N5 — Gravar e regenerar índice

Path: `.context/docs/stack-refs/<stack>/<major.minor>.md`. Após gravar:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack-refs-update-index.mjs --project=.
```

Reportar o path absoluto do arquivo gravado.

## IMPORT mode (Steps I1-I5)

### Trust boundary

> **Importante:** o importer assume que `<path-to-collection>` é uma coleção curada pelo próprio usuário. NUNCA execute em paths não-confiáveis (downloads, paths de terceiros, repositórios não revisados). A skill apresenta plano de migration por arquivo (Step I3) e pede confirmação antes de gravar — mas o conteúdo importado entra no `.context/` do projeto e é referenciado por ADRs. Trate como você trataria um PR aberto contra `main`: revise antes de aprovar.
>
> Skills downstream (audit, generation) **confiam** nos stack-refs como fonte oficial. Lixo importado vira lixo grounded.

### Step I1 — Listar candidatos

Recebe `<path-to-collection>`. Lista todos os `*.md` no diretório (recursivo).

**Validação automática:**
- Resolver `<path>` para path absoluto e verificar que NÃO contém `..` após resolução
- Reusar `validateStackName` e `validateVersion` da `lib/stack-refs.mjs` em todo nome inferido — qualquer arquivo cujo (stack, version) inferido falhar a validação é marcado para revisão manual no Step I3, nunca importado silenciosamente

### Step I2 — Inferir stack + version por arquivo

Heurísticas (ordem):

1. Nome do arquivo: `vercel-ai-sdk-v6.md` → stack=`vercel-ai-sdk`, version=`6`
2. Primeira linha do corpo (h1): `# Next.js 16 — Referência Técnica` → stack=`nextjs`, version=`16`
3. Frontmatter: se já tem `stack:` ou `version:`
4. Regex no corpo: `Next\.js: (\d+\.\d+)`, `TypeScript: (\d+\.\d+)`, etc.

Se nenhuma heurística confidente: marcar como `inferência incerta`, pedir confirmação no Step I3.

### Step I3 — Apresentar plano de migration

Mostrar tabela ao usuário:

| Arquivo origem | Stack inferido | Version inferida | Path destino | Confiança |
|---|---|---|---|---|
| `nextjs.md` | nextjs | 16 | `.context/docs/stack-refs/nextjs/16.md` | alta |
| `vercel-ai-sdk-v6.md` | vercel-ai-sdk | 6 | `.../vercel-ai-sdk/6.md` | alta |
| `cloud-run.md` | cloud-run | (sem versão) | (skip — versão não detectada) | baixa |

Pedir confirmação por arquivo (sim / não / editar inferência).

### Step I4 — Executar import

Para cada arquivo confirmado:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack-refs-import.mjs --source=<file> --stack=<x> --version=<y> --project=.
```

O importer reescreve frontmatter no schema stack-ref v1.0, mantém o corpo como está, adiciona seção `## Claims auditáveis` (vazia) se não existir.

### Step I5 — Regenerar índice e reportar

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/stack-refs-update-index.mjs --project=.
```

Sumário: importados / pulados / com avisos.

## REFRESH mode (Steps R1-R3)

### Step R1 — Identificar alvos

- Sem args: lista todos com `ttl_until < hoje`
- Com `<stack>` apenas: todos os stack-refs daquela stack
- Com `<stack> <version>`: específico

### Step R2 — Re-fetchar e atualizar

Para cada alvo: rodar Step N3-N5 mantendo `adr_refs` original.

### Step R3 — Reportar

Quais stack-refs foram atualizados, quais URLs falharam, novo `ttl_until`.

## AUDIT mode (Steps A1-A2)

### Step A1 — Validar todos os stack-refs

Para cada `.context/docs/stack-refs/*/*.md`:

- Schema válido? (via `validateSchema` da `lib/stack-refs.mjs`)
- Frontmatter completo?
- TTL não vencido?
- `## Claims auditáveis` presente?
- URLs em `sources` retornam 200? (HEAD opcional via flag `--check-urls`)

### Step A2 — Reportar

Tabela com status por stack-ref. Sugerir `/devflow stack-ref:refresh <stack> <version>` para stale.

## Reference files (loaded on demand)

- `references/source-resolution.md` — URL patterns por stack + fallback rules
- `references/extraction-rules.md` — como extrair sem editorializar (verbatim quotes)

## Asset files

- `assets/TEMPLATE-STACK-REF.md` — template canônico (regenerável)
