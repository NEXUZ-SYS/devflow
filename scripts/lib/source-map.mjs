// source-map — registry + release-note URL lookup por stack
// Tabela de dados, sem lógica de fetch. Lib stdlib only.

const REGISTRY_MAP = Object.freeze({
  // npm — JS/TS ecosystem
  typescript: { kind: 'npm', endpoint: 'https://registry.npmjs.org/typescript' },
  react: { kind: 'npm', endpoint: 'https://registry.npmjs.org/react' },
  nextjs: { kind: 'npm', endpoint: 'https://registry.npmjs.org/next' },
  'vercel-ai-sdk': { kind: 'npm', endpoint: 'https://registry.npmjs.org/ai' },
  zod: { kind: 'npm', endpoint: 'https://registry.npmjs.org/zod' },
  vitest: { kind: 'npm', endpoint: 'https://registry.npmjs.org/vitest' },
  storybook: { kind: 'npm', endpoint: 'https://registry.npmjs.org/storybook' },
  msw: { kind: 'npm', endpoint: 'https://registry.npmjs.org/msw' },
  tailwindcss: { kind: 'npm', endpoint: 'https://registry.npmjs.org/tailwindcss' },
  biome: { kind: 'npm', endpoint: 'https://registry.npmjs.org/@biomejs/biome' },
  pnpm: { kind: 'npm', endpoint: 'https://registry.npmjs.org/pnpm' },
  changesets: { kind: 'npm', endpoint: 'https://registry.npmjs.org/@changesets/cli' },

  // pypi — Python ecosystem
  fastapi: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/fastapi/json' },
  pydantic: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/pydantic/json' },
  'dbt-core': { kind: 'pypi', endpoint: 'https://pypi.org/pypi/dbt-core/json' },
  ruff: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/ruff/json' },
  pytest: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/pytest/json' },
  'factory-boy': { kind: 'pypi', endpoint: 'https://pypi.org/pypi/factory-boy/json' },
  testcontainers: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/testcontainers/json' },
  uv: { kind: 'pypi', endpoint: 'https://pypi.org/pypi/uv/json' },

  // Outros
  python: { kind: 'python-org', endpoint: 'https://www.python.org/api/v2/downloads/release/?is_published=true' },
  rust: { kind: 'github-tags', endpoint: 'https://api.github.com/repos/rust-lang/rust/tags' },
  tauri: { kind: 'crates', endpoint: 'https://crates.io/api/v1/crates/tauri' },
  node: { kind: 'nodejs-dist', endpoint: 'https://nodejs.org/dist/index.json' },
});

const RELEASE_NOTE_PATTERNS = Object.freeze({
  typescript: (v) => `https://devblogs.microsoft.com/typescript/announcing-typescript-${v.replace(/\./g, '-')}/`,
  react: (v) => `https://github.com/facebook/react/releases/tag/v${v}`,
  nextjs: (v) => `https://nextjs.org/blog/next-${v.replace(/\./g, '-')}`,
  python: (v) => `https://docs.python.org/3/whatsnew/${v}.html`,
  fastapi: (v) => `https://github.com/tiangolo/fastapi/releases/tag/${v}`,
  tauri: (v) => `https://github.com/tauri-apps/tauri/releases/tag/v${v}`,
  rust: (v) => `https://blog.rust-lang.org/releases.html#${v}`,
  node: (v) => `https://nodejs.org/en/blog/release/v${v}`,
  pydantic: (v) => `https://github.com/pydantic/pydantic/releases/tag/v${v}`,
  vitest: (v) => `https://github.com/vitest-dev/vitest/releases/tag/v${v}`,
  zod: (v) => `https://github.com/colinhacks/zod/releases/tag/v${v}`,
});

export function getRegistry(stack) {
  return REGISTRY_MAP[stack] ?? null;
}

export function getReleaseNoteUrl(stack, version) {
  const builder = RELEASE_NOTE_PATTERNS[stack];
  if (!builder) return null;
  return builder(version);
}

export function isStackMapped(stack) {
  return Object.hasOwn(REGISTRY_MAP, stack);
}

export function listMappedStacks() {
  return Object.keys(REGISTRY_MAP).sort();
}
