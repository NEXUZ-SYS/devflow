# Source Resolution — Como resolver URL oficial por stack

Lookup primário em `${CLAUDE_PLUGIN_ROOT}/scripts/lib/source-map.mjs` via `getReleaseNoteUrl(stack, version)`.

## Stacks com URL pattern conhecido

| Stack | Padrão de URL | Exemplo |
|---|---|---|
| typescript | `devblogs.microsoft.com/typescript/announcing-typescript-{maj-min-dash}/` | `announcing-typescript-5-9` |
| react | GitHub release tag (mais estável que blog) | `github.com/facebook/react/releases/tag/v19.2.0` |
| nextjs | `nextjs.org/blog/next-{maj-min}` | `next-16-2` |
| python | `docs.python.org/3/whatsnew/{maj.min}.html` | `whatsnew/3.13.html` |
| fastapi | GitHub release | `github.com/tiangolo/fastapi/releases/tag/0.135.0` |
| tauri | GitHub release | `github.com/tauri-apps/tauri/releases/tag/v2.10.0` |
| rust | Blog releases | `blog.rust-lang.org/releases.html#1.83.0` |
| node | nodejs.org blog | `nodejs.org/en/blog/release/v22.0.0` |
| pydantic | GitHub release | `github.com/pydantic/pydantic/releases/tag/v2.10.0` |
| vitest | GitHub release | `github.com/vitest-dev/vitest/releases/tag/v3.0.0` |
| zod | GitHub release | `github.com/colinhacks/zod/releases/tag/v3.24.0` |

## Stacks sem padrão estável

Cloud Run, Firebase, BigQuery, Pub/Sub, Secret Manager, Firestore — sem URL canônica de release notes versionada. Nestes casos:

- Frontmatter `version_grounding: unverified` (Check 13 emite INFO, não bloqueia)
- Stack-ref pode ser criado manualmente via `/devflow stack-ref:new` + edição
- Importer (`/devflow stack-ref:import`) é preferível para produtos GCP/Firebase — popula a partir de coleção curada do usuário

## Fallback — múltiplas tentativas

Sempre que possível, fetcha 2 fontes:

1. Blog/announcement oficial (rico em narrativa)
2. GitHub release (estável, tem changelog formal)

Se a primeira falha (404 por mudança de URL), tenta a segunda. Se ambas falham, marca `status: partial` no frontmatter do stack-ref e flag claims como `unverified`.

## Adicionando novos patterns

`source-map.mjs` é dado puro, sem lógica complexa. Para adicionar uma stack:

1. Adicionar entrada em `REGISTRY_MAP` (com `kind` e `endpoint`)
2. Adicionar função em `RELEASE_NOTE_PATTERNS` (com interpolação de versão)
3. Atualizar `extractVersions` se `kind` é novo (ex: novo formato de registry)
4. Adicionar teste em `tests/validation/test-source-map.mjs`
