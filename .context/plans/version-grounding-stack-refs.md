---
status: filled
generated: 2026-04-28
workflow: version-grounding-stack-refs
scale: MEDIUM
phase: "P→R"
spec: docs/superpowers/specs/2026-04-28-version-grounding-stack-refs-design.md
agents:
  - type: backend-specialist
    role: "Implementar libs Node (zero deps, stdlib only): source-map.mjs, stack-refs.mjs, adr-verify-version.mjs, stack-refs-update-index.mjs, stack-refs-import.mjs e Check 13 em adr-audit.mjs"
  - type: documentation-writer
    role: "Atualizar TEMPLATE-ADR.md, SKILL.md do adr-builder (Step 4.5/A1.5/Hard Rule 13), criar nova skill stack-refs-builder com 4 modos e referências"
  - type: test-writer
    role: "Cobertura via node:test: fixtures por componente, e2e do cenário 'ADR fictícia com claim confabulado', testes de heurística do importer"
  - type: code-reviewer
    role: "Review final cobrindo determinismo CI, ausência de deps externas, paths absolutos, exit codes, e simulações de modos Full/Lite/Minimal"
---

# Version Grounding e Stack-Refs — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar version grounding ao adr-builder — calibração de confiança, verificação de existência via registries, stack-refs versionadas como documentação de primeira classe, Check 13 opt-in no audit lib, e importer manual.

**Architecture:** Boundary lib/skill rígido — Node lib (stdlib, zero deps, CI-runnable) faz verificação determinística (registry fetch, parse, validação de presença); Skill (Claude em sessão) faz calibração de confiança, WebFetch de release notes oficiais, extração de claims, geração de stack-refs em `.context/docs/stack-refs/<stack>/<version>.md`.

**Tech Stack:** Node.js 20+ (stdlib only), Markdown + YAML frontmatter (skills/templates), `node:test` (validation), `fetch()` global (registries).

**Spec de referência:** `docs/superpowers/specs/2026-04-28-version-grounding-stack-refs-design.md`

---

## Estrutura de arquivos

### Novos

```
scripts/
├── adr-verify-version.mjs              CLI: verifica versão em registry público
├── stack-refs-update-index.mjs         Gera .context/docs/stack-refs/README.md
├── stack-refs-import.mjs               Importer manual (preparado, não executado)
└── lib/
    ├── stack-refs.mjs                  I/O, schema, freshness check
    ├── source-map.mjs                  Lookup: stack → registry + URL pattern
    └── calibration.mjs                 Schema da resposta de calibração + helpers

skills/
├── adr-builder/
│   └── references/
│       └── version-grounding.md        Procedimento de calibração + interview
└── stack-refs-builder/                 NEW SKILL
    ├── SKILL.md                        Modos NEW / IMPORT / REFRESH / AUDIT
    ├── assets/
    │   └── TEMPLATE-STACK-REF.md       Template canônico
    └── references/
        ├── source-resolution.md        Como resolver URL oficial por stack
        └── extraction-rules.md         Como extrair quotes verbatim

tests/validation/
├── test-source-map.mjs
├── test-stack-refs-lib.mjs
├── test-adr-verify-version.mjs
├── test-stack-refs-update-index.mjs
├── test-stack-refs-import.mjs
├── test-adr-audit-check13.mjs
├── test-version-grounding-e2e.mjs
└── fixtures/
    ├── stack-refs/
    │   ├── valid-typescript-5.9.md
    │   ├── invalid-missing-claims.md
    │   └── stale-typescript-5.7.md
    ├── adr-grounding/
    │   ├── valid-grounded-typescript-5.9.md
    │   ├── invalid-confabulated.md
    │   ├── valid-na-universal.md
    │   └── valid-na-no-version.md
    └── reference-collection/
        ├── nextjs.md                   (cópia mínima para teste de import)
        └── vercel-ai-sdk-v6.md         (idem)
```

### Modificados

```
scripts/adr-audit.mjs                       +Check 13 opt-in via --enforce-version-grounding
skills/adr-builder/SKILL.md                 +Step 4.5 (CREATE), +Step A1.5 (AUDIT), +Hard Rule 13
skills/adr-builder/assets/TEMPLATE-ADR.md   +stack_version, +version_verified, +version_grounding, +stack_ref
skills/adr-builder/references/auditoria.md  +descrição da Check 13
commands/devflow.md                         +rota /devflow stack-ref:{new,import,refresh,audit}
```

---

## Ordenação de tarefas e dependências

```
Task 1 (source-map)  ──┬─→ Task 3 (adr-verify-version)
                       └─→ Task 2 (stack-refs lib) ─┬─→ Task 4 (update-index)
                                                    ├─→ Task 6 (Check 13)
                                                    ├─→ Task 8 (stack-refs-builder skill)
                                                    └─→ Task 9 (importer)
Task 5 (TEMPLATE-ADR)  ─────────────────────────────┘
Task 6 ──→ Task 7 (adr-builder SKILL.md)
Task 8 + Task 9 ─→ Task 10 (commands routing)
All above ─→ Task 11 (E2E scenario)
Task 11 ─→ Task 12 (code review)
```

12 tarefas. Cada tarefa segue TDD estrito: teste → fail → impl → pass → commit.

---

## Task 1: source-map.mjs (lookup table)

**Files:**
- Create: `scripts/lib/source-map.mjs`
- Test: `tests/validation/test-source-map.mjs`

**Agent:** backend-specialist

- [ ] **Step 1.1: Escrever teste falho**

`tests/validation/test-source-map.mjs`:
```javascript
// source-map — registry + release-note URL lookup por stack
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRegistry,
  getReleaseNoteUrl,
  isStackMapped,
  listMappedStacks,
} from '../../scripts/lib/source-map.mjs';

test('getRegistry: typescript → npm', () => {
  const r = getRegistry('typescript');
  assert.equal(r.kind, 'npm');
  assert.equal(r.endpoint, 'https://registry.npmjs.org/typescript');
});

test('getRegistry: fastapi → pypi', () => {
  const r = getRegistry('fastapi');
  assert.equal(r.kind, 'pypi');
  assert.equal(r.endpoint, 'https://pypi.org/pypi/fastapi/json');
});

test('getRegistry: unmapped stack returns null', () => {
  const r = getRegistry('cloud-run');
  assert.equal(r, null);
});

test('getRegistry: universal returns null', () => {
  assert.equal(getRegistry('universal'), null);
});

test('getReleaseNoteUrl: typescript with version interpolates', () => {
  const url = getReleaseNoteUrl('typescript', '5.9');
  assert.equal(url, 'https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/');
});

test('getReleaseNoteUrl: nextjs major.minor', () => {
  assert.equal(
    getReleaseNoteUrl('nextjs', '16.2'),
    'https://nextjs.org/blog/next-16-2',
  );
});

test('getReleaseNoteUrl: python whatsnew', () => {
  assert.equal(
    getReleaseNoteUrl('python', '3.13'),
    'https://docs.python.org/3/whatsnew/3.13.html',
  );
});

test('getReleaseNoteUrl: unmapped stack returns null', () => {
  assert.equal(getReleaseNoteUrl('cloud-run', '2'), null);
});

test('isStackMapped: returns boolean', () => {
  assert.equal(isStackMapped('typescript'), true);
  assert.equal(isStackMapped('cloud-run'), false);
  assert.equal(isStackMapped('universal'), false);
});

test('listMappedStacks: returns sorted unique stacks', () => {
  const list = listMappedStacks();
  assert.ok(Array.isArray(list));
  assert.ok(list.length >= 5);
  assert.ok(list.includes('typescript'));
  assert.ok(list.includes('python'));
  // sorted
  const sorted = [...list].sort();
  assert.deepEqual(list, sorted);
});
```

- [ ] **Step 1.2: Rodar teste e ver falhar**

```bash
node --test tests/validation/test-source-map.mjs
```
Esperado: FAIL com "Cannot find module".

- [ ] **Step 1.3: Implementar source-map.mjs**

`scripts/lib/source-map.mjs`:
```javascript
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
```

- [ ] **Step 1.4: Rodar teste e ver passar**

```bash
node --test tests/validation/test-source-map.mjs
```
Esperado: 9/9 PASS.

- [ ] **Step 1.5: Commit**

```bash
git add scripts/lib/source-map.mjs tests/validation/test-source-map.mjs
git commit -m "feat(grounding): add source-map lib for stack→registry+release-note lookups"
```

---

## Task 2: stack-refs.mjs (I/O + schema + freshness)

**Files:**
- Create: `scripts/lib/stack-refs.mjs`
- Test: `tests/validation/test-stack-refs-lib.mjs`
- Fixtures: `tests/validation/fixtures/stack-refs/{valid-typescript-5.9,invalid-missing-claims,stale-typescript-5.7}.md`

**Agent:** backend-specialist

- [ ] **Step 2.1: Criar fixture válido**

`tests/validation/fixtures/stack-refs/valid-typescript-5.9.md`:
```markdown
---
type: stack-ref
name: typescript-5.9
description: Referência técnica TypeScript 5.9
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.9"
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28
sources:
  - url: https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/
    title: Announcing TypeScript 5.9
    fetched_status: 200
adr_refs:
  - 001-typescript-strict-v1.0.0.md
status: complete
---

# TypeScript 5.9 — Referência Técnica

## Versões exatas
- TypeScript: 5.9.x

## Features exclusivas v5.9
### `--erasableSyntaxOnly`
> "TypeScript 5.9 stabilizes the `--erasableSyntaxOnly` flag."

Fonte: https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/

## Claims auditáveis

| Claim | Fonte | Status |
|---|---|---|
| `--erasableSyntaxOnly estável em 5.9` | https://devblogs.microsoft.com/typescript/announcing-typescript-5-9/ | verified |
```

- [ ] **Step 2.2: Criar fixture inválido (sem seção de claims)**

`tests/validation/fixtures/stack-refs/invalid-missing-claims.md`:
```markdown
---
type: stack-ref
name: typescript-5.9
description: Referência sem claims
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.9"
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28
sources: []
adr_refs: []
status: complete
---

# TypeScript 5.9

Apenas texto, sem tabela de claims auditáveis.
```

- [ ] **Step 2.3: Criar fixture stale (TTL vencido)**

`tests/validation/fixtures/stack-refs/stale-typescript-5.7.md`:
```markdown
---
type: stack-ref
name: typescript-5.7
description: Stale fixture
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.7"
schema_version: "1.0"
fetched: 2024-01-01
ttl_until: 2024-04-01
sources: []
adr_refs: []
status: stale
---

# TypeScript 5.7

## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
```

- [ ] **Step 2.4: Escrever teste falho**

`tests/validation/test-stack-refs-lib.mjs`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseStackRef,
  validateSchema,
  isFresh,
  isStale,
  resolvePath,
  extractClaims,
  writeStackRef,
  validateStackName,
  validateVersion,
} from '../../scripts/lib/stack-refs.mjs';
import { readFileSync } from 'node:fs';

const FIX = './tests/validation/fixtures/stack-refs/';

test('parseStackRef: parses valid frontmatter and body', () => {
  const content = readFileSync(`${FIX}valid-typescript-5.9.md`, 'utf-8');
  const ref = parseStackRef(content);
  assert.equal(ref.frontmatter.stack, 'typescript');
  assert.equal(ref.frontmatter.version, '5.9');
  assert.equal(ref.frontmatter.status, 'complete');
  assert.ok(ref.body.includes('## Claims auditáveis'));
});

test('validateSchema: passes valid stack-ref', () => {
  const content = readFileSync(`${FIX}valid-typescript-5.9.md`, 'utf-8');
  const ref = parseStackRef(content);
  const result = validateSchema(ref);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test('validateSchema: rejects stack-ref without claims table', () => {
  const content = readFileSync(`${FIX}invalid-missing-claims.md`, 'utf-8');
  const ref = parseStackRef(content);
  const result = validateSchema(ref);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes('Claims auditáveis')));
});

test('isFresh: returns true for non-expired ttl_until', () => {
  // ttl_until: 2026-07-28, today: 2026-04-28 (mocked via second arg)
  assert.equal(isFresh({ ttl_until: '2026-07-28' }, new Date('2026-04-28')), true);
});

test('isFresh: returns false for expired ttl_until', () => {
  assert.equal(isFresh({ ttl_until: '2024-04-01' }, new Date('2026-04-28')), false);
});

test('isStale: inverse of isFresh', () => {
  assert.equal(isStale({ ttl_until: '2024-04-01' }, new Date('2026-04-28')), true);
  assert.equal(isStale({ ttl_until: '2026-07-28' }, new Date('2026-04-28')), false);
});

test('resolvePath: builds path from stack + version', () => {
  assert.equal(
    resolvePath('typescript', '5.9'),
    '.context/docs/stack-refs/typescript/5.9.md',
  );
});

test('resolvePath: with custom root', () => {
  assert.equal(
    resolvePath('python', '3.13', '/tmp/proj/.context'),
    '/tmp/proj/.context/docs/stack-refs/python/3.13.md',
  );
});

test('extractClaims: parses claims table from body', () => {
  const content = readFileSync(`${FIX}valid-typescript-5.9.md`, 'utf-8');
  const { body } = parseStackRef(content);
  const claims = extractClaims(body);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].claim, '`--erasableSyntaxOnly estável em 5.9`');
  assert.equal(claims[0].status, 'verified');
});

test('extractClaims: returns empty for body without table', () => {
  const claims = extractClaims('## Outras coisas\nTexto livre.');
  assert.deepEqual(claims, []);
});

test('validateStackName: aceita nomes válidos', () => {
  validateStackName('typescript');
  validateStackName('vercel-ai-sdk');
  validateStackName('next-js');
  validateStackName('python3');
});

test('validateStackName: rejeita path traversal e caracteres especiais', () => {
  assert.throws(() => validateStackName('../etc'), /invalid stack/);
  assert.throws(() => validateStackName('foo/bar'), /invalid stack/);
  assert.throws(() => validateStackName('Foo'), /invalid stack/); // uppercase rejeitado
  assert.throws(() => validateStackName(''), /invalid stack/);
  assert.throws(() => validateStackName('1foo'), /invalid stack/); // não pode começar com dígito
  assert.throws(() => validateStackName('foo bar'), /invalid stack/);
});

test('validateVersion: aceita formatos suportados', () => {
  validateVersion('5.9');
  validateVersion('5.9.x');
  validateVersion('5.9.2');
  validateVersion('19');
  validateVersion('3.13.0');
});

test('validateVersion: rejeita injection patterns', () => {
  assert.throws(() => validateVersion('5.9/../etc'), /invalid version/);
  assert.throws(() => validateVersion('5.9;rm -rf'), /invalid version/);
  assert.throws(() => validateVersion('../etc/passwd'), /invalid version/);
  assert.throws(() => validateVersion(''), /invalid version/);
  assert.throws(() => validateVersion('latest'), /invalid version/);
  assert.throws(() => validateVersion('v5.9'), /invalid version/);
});

test('resolvePath: rejeita stack inválido antes de construir path', () => {
  assert.throws(() => resolvePath('../etc', '5.9'), /invalid stack/);
});

test('resolvePath: rejeita version inválida antes de construir path', () => {
  assert.throws(() => resolvePath('typescript', '../etc'), /invalid version/);
});

test('writeStackRef: writes file with valid frontmatter', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'stack-refs-'));
  try {
    const path = writeStackRef({
      root: tmpDir,
      stack: 'typescript',
      version: '5.9',
      sources: [{ url: 'https://example.com', title: 'X', fetched_status: 200 }],
      adrRefs: ['001-foo.md'],
      bodyMarkdown: '## Claims auditáveis\n| Claim | Fonte | Status |\n|---|---|---|\n',
      now: new Date('2026-04-28'),
    });
    const written = readFileSync(path, 'utf-8');
    assert.ok(written.includes('stack: typescript'));
    assert.ok(written.includes('version: "5.9"'));
    assert.ok(written.includes('fetched: 2026-04-28'));
    assert.ok(written.includes('ttl_until: 2026-07-27')); // +90 dias
    assert.ok(written.includes('## Claims auditáveis'));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2.5: Rodar e ver falhar**

```bash
node --test tests/validation/test-stack-refs-lib.mjs
```
Esperado: FAIL com "Cannot find module".

- [ ] **Step 2.6: Implementar stack-refs.mjs**

`scripts/lib/stack-refs.mjs`:
```javascript
// stack-refs — I/O, schema validation, freshness check para stack-refs
// Zero deps. Mirrors padrões de adr-frontmatter/adr-graph.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parse, stringify } from './adr-frontmatter.mjs';

const TTL_DAYS = 90;
const REQUIRED_FIELDS = [
  'type', 'name', 'stack', 'version', 'schema_version',
  'fetched', 'ttl_until', 'sources', 'adr_refs', 'status',
];

// Input validation — defesa contra path traversal e injection via frontmatter
const STACK_RE = /^[a-z][a-z0-9-]+$/;
const VERSION_RE = /^\d+(\.\d+){0,2}(\.x)?$/;

export function validateStackName(stack) {
  if (typeof stack !== 'string' || !STACK_RE.test(stack)) {
    throw new Error(`invalid stack name: ${JSON.stringify(stack)} (must match ${STACK_RE})`);
  }
}

export function validateVersion(version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) {
    throw new Error(`invalid version: ${JSON.stringify(version)} (must match ${VERSION_RE})`);
  }
}

export function parseStackRef(content) {
  const { frontmatter, body } = parse(content);
  return { frontmatter, body };
}

export function validateSchema(ref) {
  const errors = [];
  for (const f of REQUIRED_FIELDS) {
    if (!Object.hasOwn(ref.frontmatter, f)) {
      errors.push(`missing required field: ${f}`);
    }
  }
  if (ref.frontmatter.type && ref.frontmatter.type !== 'stack-ref') {
    errors.push(`type must be 'stack-ref', got '${ref.frontmatter.type}'`);
  }
  if (ref.frontmatter.schema_version && ref.frontmatter.schema_version !== '1.0') {
    errors.push(`unsupported schema_version: ${ref.frontmatter.schema_version}`);
  }
  if (!ref.body.includes('## Claims auditáveis')) {
    errors.push('missing required section: ## Claims auditáveis');
  }
  return { valid: errors.length === 0, errors };
}

export function isFresh(frontmatter, now = new Date()) {
  const ttl = frontmatter.ttl_until;
  if (!ttl) return false;
  return new Date(ttl) >= now;
}

export function isStale(frontmatter, now = new Date()) {
  return !isFresh(frontmatter, now);
}

export function resolvePath(stack, version, root = '.context') {
  validateStackName(stack);
  validateVersion(version);
  return join(root, 'docs/stack-refs', stack, `${version}.md`);
}

export function extractClaims(body) {
  // Localiza tabela em "## Claims auditáveis"
  const sectionMatch = body.match(/## Claims auditáveis[\s\S]+?(?=\n## |\n# |$)/);
  if (!sectionMatch) return [];
  const lines = sectionMatch[0].split('\n');
  const claims = [];
  let inTable = false;
  for (const line of lines) {
    if (/^\|.*\|/.test(line)) {
      // skip header (Claim | Fonte | Status) and separator (---)
      if (/Claim/i.test(line) || /^[\s|:-]+$/.test(line)) {
        inTable = true;
        continue;
      }
      if (inTable) {
        const cols = line.split('|').map((c) => c.trim()).filter(Boolean);
        if (cols.length >= 3) {
          claims.push({ claim: cols[0], source: cols[1], status: cols[2] });
        }
      }
    }
  }
  return claims;
}

export function writeStackRef({
  root,
  stack,
  version,
  sources,
  adrRefs,
  bodyMarkdown,
  now = new Date(),
  status = 'complete',
}) {
  // resolvePath já valida stack/version internamente
  const path = resolvePath(stack, version, root);
  mkdirSync(dirname(path), { recursive: true });

  const fetched = formatDate(now);
  const ttlDate = new Date(now);
  ttlDate.setDate(ttlDate.getDate() + TTL_DAYS - 1);
  const ttl_until = formatDate(ttlDate);

  const frontmatter = {
    type: 'stack-ref',
    name: `${stack}-${version}`,
    description: `Referência técnica ${stack} ${version}`,
    scaffoldVersion: '2.0.0',
    stack,
    version: String(version),
    schema_version: '1.0',
    fetched,
    ttl_until,
    sources,
    adr_refs: adrRefs,
    status,
  };

  const content = stringify(frontmatter, bodyMarkdown);
  writeFileSync(path, content, 'utf-8');
  return path;
}

function formatDate(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
```

- [ ] **Step 2.7: Rodar e ver passar**

```bash
node --test tests/validation/test-stack-refs-lib.mjs
```
Esperado: 10/10 PASS.

- [ ] **Step 2.8: Commit**

```bash
git add scripts/lib/stack-refs.mjs tests/validation/test-stack-refs-lib.mjs tests/validation/fixtures/stack-refs/
git commit -m "feat(grounding): add stack-refs lib (I/O, schema validation, freshness)"
```

---

## Task 3: adr-verify-version.mjs (registry verifier)

**Files:**
- Create: `scripts/adr-verify-version.mjs`
- Test: `tests/validation/test-adr-verify-version.mjs`

**Agent:** backend-specialist

- [ ] **Step 3.1: Escrever teste falho**

`tests/validation/test-adr-verify-version.mjs`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { matchSemver, verifyVersion } from '../../scripts/adr-verify-version.mjs';

test('matchSemver: 5.9.x matches 5.9.0, 5.9.1, 5.9.2', () => {
  const versions = ['5.8.0', '5.9.0', '5.9.1', '5.9.2', '5.10.0'];
  const matches = matchSemver('5.9.x', versions);
  assert.deepEqual(matches.sort(), ['5.9.0', '5.9.1', '5.9.2']);
});

test('matchSemver: exact 5.9.2 matches only 5.9.2', () => {
  const versions = ['5.9.0', '5.9.1', '5.9.2'];
  assert.deepEqual(matchSemver('5.9.2', versions), ['5.9.2']);
});

test('matchSemver: ^5.9 matches all 5.9.* and 5.10.*', () => {
  const versions = ['5.8.0', '5.9.0', '5.9.1', '5.10.0', '6.0.0'];
  const matches = matchSemver('^5.9', versions);
  assert.deepEqual(matches.sort(), ['5.10.0', '5.9.0', '5.9.1']);
});

test('matchSemver: empty when no match', () => {
  assert.deepEqual(matchSemver('99.0.x', ['1.0.0']), []);
});

test('verifyVersion: with mock fetcher returns ok+resolved', async () => {
  const fakeFetch = async (url) => ({
    ok: true,
    json: async () => ({
      versions: { '5.9.0': {}, '5.9.1': {}, '5.9.2': {}, '5.8.0': {} },
    }),
  });
  const result = await verifyVersion({
    stack: 'typescript',
    version: '5.9.x',
    fetch: fakeFetch,
  });
  assert.equal(result.status, 'pass');
  assert.equal(result.resolved, '5.9.2');
});

test('verifyVersion: unmapped stack returns unknown', async () => {
  const result = await verifyVersion({ stack: 'cloud-run', version: '2', fetch: async () => ({}) });
  assert.equal(result.status, 'unknown');
  assert.match(result.reason, /no registry mapped/);
});

test('verifyVersion: nonexistent version returns fail', async () => {
  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({ versions: { '5.0.0': {} } }),
  });
  const result = await verifyVersion({
    stack: 'typescript',
    version: '99.0.x',
    fetch: fakeFetch,
  });
  assert.equal(result.status, 'fail');
});

test('verifyVersion: network error returns offline', async () => {
  const fakeFetch = async () => { throw new Error('ENOTFOUND'); };
  const result = await verifyVersion({
    stack: 'typescript',
    version: '5.9.x',
    fetch: fakeFetch,
  });
  assert.equal(result.status, 'offline');
});

test('verifyVersion: timeout aborta fetch e retorna offline', async () => {
  // fakeFetch que respeita AbortSignal e nunca resolve sem ele
  const fakeFetch = (url, opts) => new Promise((_, reject) => {
    if (opts?.signal) {
      opts.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }
  });
  const result = await verifyVersion({
    stack: 'typescript',
    version: '5.9.x',
    fetch: fakeFetch,
    timeoutMs: 50,
  });
  assert.equal(result.status, 'offline');
  assert.match(result.reason, /timeout/);
});

test('CLI: prints JSON when --format=json with mock via env', () => {
  // CLI dispatches ao stdout JSON estável
  const output = execFileSync(
    'node',
    ['scripts/adr-verify-version.mjs', '--stack=universal', '--version=any', '--format=json'],
    { encoding: 'utf-8' },
  );
  const parsed = JSON.parse(output);
  assert.equal(parsed.status, 'unknown');
});
```

- [ ] **Step 3.2: Rodar e ver falhar**

```bash
node --test tests/validation/test-adr-verify-version.mjs
```
Esperado: FAIL.

- [ ] **Step 3.3: Implementar adr-verify-version.mjs**

`scripts/adr-verify-version.mjs`:
```javascript
#!/usr/bin/env node
// adr-verify-version — verifica existência da versão no registry público
// Usage: node scripts/adr-verify-version.mjs --stack=<x> --version=<y> [--format=json|pretty]
// Saída JSON: { status: pass|fail|unknown|offline, resolved?: string, reason?: string }

import { getRegistry } from './lib/source-map.mjs';

const args = process.argv.slice(2);
const flags = parseFlags(args);

if (import.meta.url === `file://${process.argv[1]}`) {
  // CLI mode — only when invoked directly
  main();
}

function parseFlags(args) {
  const out = Object.create(null);
  for (const a of args) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq === -1) out[a.slice(2)] = true;
      else out[a.slice(2, eq)] = a.slice(eq + 1);
    }
  }
  return out;
}

async function main() {
  if (!flags.stack || !flags.version) {
    console.error('Usage: adr-verify-version.mjs --stack=<x> --version=<y> [--format=json|pretty]');
    process.exit(2);
  }
  const result = await verifyVersion({ stack: flags.stack, version: flags.version });
  if (flags.format === 'json') {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`${result.status}${result.resolved ? ` → ${result.resolved}` : ''}${result.reason ? ` (${result.reason})` : ''}`);
  }
  if (result.status === 'fail') process.exit(1);
  process.exit(0);
}

const FETCH_TIMEOUT_MS = 10_000;

export async function verifyVersion({ stack, version, fetch: fetchFn = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS }) {
  const registry = getRegistry(stack);
  if (!registry) {
    return { status: 'unknown', reason: 'no registry mapped' };
  }
  // AbortController previne hang em registries lentos / não-responsivos
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchFn(registry.endpoint, {
      headers: { 'user-agent': 'devflow-adr-verify-version/1.0', 'accept': 'application/json' },
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      return { status: 'offline', reason: `timeout after ${timeoutMs}ms` };
    }
    return { status: 'offline', reason: err.message };
  } finally {
    clearTimeout(timeoutId);
  }
  if (!response.ok) {
    return { status: 'offline', reason: `HTTP ${response.status}` };
  }
  let data;
  try {
    data = await response.json();
  } catch (err) {
    return { status: 'offline', reason: `invalid JSON: ${err.message}` };
  }
  const versions = extractVersions(data, registry.kind);
  const matches = matchSemver(version, versions);
  if (matches.length === 0) {
    return { status: 'fail', reason: `no published version matches ${version}` };
  }
  // resolved = max match (sorted descending)
  const resolved = matches.sort(compareSemverDesc)[0];
  return { status: 'pass', resolved };
}

function extractVersions(data, kind) {
  switch (kind) {
    case 'npm':
      return Object.keys(data.versions ?? {});
    case 'pypi':
      return Object.keys(data.releases ?? {});
    case 'crates':
      return (data.versions ?? []).map((v) => v.num);
    case 'github-tags':
      return (data ?? []).map((t) => t.name?.replace(/^v/, '')).filter(Boolean);
    case 'nodejs-dist':
      return (data ?? []).map((r) => r.version?.replace(/^v/, '')).filter(Boolean);
    case 'python-org':
      return (data ?? []).map((r) => r.name?.match(/Python (\d+\.\d+\.\d+)/)?.[1]).filter(Boolean);
    default:
      return [];
  }
}

export function matchSemver(spec, versions) {
  const parsed = parseSemverSpec(spec);
  if (!parsed) return [];
  return versions.filter((v) => satisfiesSpec(v, parsed));
}

function parseSemverSpec(spec) {
  // Suportado: 5.9.2 (exato), 5.9.x (minor wildcard), 5.x (major wildcard), ^5.9 (compat-major)
  if (/^\^(\d+)\.(\d+)$/.test(spec)) {
    const m = spec.match(/^\^(\d+)\.(\d+)$/);
    return { kind: 'caret', major: +m[1], minor: +m[2] };
  }
  if (/^(\d+)\.(\d+)\.x$/.test(spec)) {
    const m = spec.match(/^(\d+)\.(\d+)\.x$/);
    return { kind: 'minor-wildcard', major: +m[1], minor: +m[2] };
  }
  if (/^(\d+)\.x$/.test(spec)) {
    const m = spec.match(/^(\d+)\.x$/);
    return { kind: 'major-wildcard', major: +m[1] };
  }
  if (/^(\d+)\.(\d+)\.(\d+)$/.test(spec)) {
    return { kind: 'exact', value: spec };
  }
  if (/^(\d+)\.(\d+)$/.test(spec)) {
    // 5.9 → tratado como minor-wildcard
    const m = spec.match(/^(\d+)\.(\d+)$/);
    return { kind: 'minor-wildcard', major: +m[1], minor: +m[2] };
  }
  return null;
}

function satisfiesSpec(version, spec) {
  const parts = version.split('.').map((p) => parseInt(p, 10));
  if (parts.some(Number.isNaN)) return false;
  const [maj, min, pat] = parts;
  switch (spec.kind) {
    case 'exact':
      return version === spec.value;
    case 'minor-wildcard':
      return maj === spec.major && min === spec.minor;
    case 'major-wildcard':
      return maj === spec.major;
    case 'caret':
      return maj === spec.major && (min > spec.minor || (min === spec.minor));
    default:
      return false;
  }
}

function compareSemverDesc(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return db - da;
  }
  return 0;
}
```

- [ ] **Step 3.4: Rodar e ver passar**

```bash
node --test tests/validation/test-adr-verify-version.mjs
```
Esperado: 9/9 PASS.

- [ ] **Step 3.5: Commit**

```bash
git add scripts/adr-verify-version.mjs tests/validation/test-adr-verify-version.mjs
git commit -m "feat(grounding): add adr-verify-version CLI for registry-based existence checks"
```

---

## Task 4: stack-refs-update-index.mjs (README index gen)

**Files:**
- Create: `scripts/stack-refs-update-index.mjs`
- Test: `tests/validation/test-stack-refs-update-index.mjs`

**Agent:** backend-specialist

- [ ] **Step 4.1: Escrever teste falho**

`tests/validation/test-stack-refs-update-index.mjs`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateIndex } from '../../scripts/stack-refs-update-index.mjs';

function setupRoot() {
  const root = mkdtempSync(join(tmpdir(), 'sr-idx-'));
  mkdirSync(join(root, 'docs/stack-refs/typescript'), { recursive: true });
  mkdirSync(join(root, 'docs/stack-refs/python'), { recursive: true });

  writeFileSync(join(root, 'docs/stack-refs/typescript/5.9.md'), `---
type: stack-ref
name: typescript-5.9
description: TS 5.9 ref
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.9"
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28
sources: []
adr_refs: [001-ts-strict-v1.0.0.md]
status: complete
---
# TypeScript 5.9
## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
`);
  writeFileSync(join(root, 'docs/stack-refs/python/3.13.md'), `---
type: stack-ref
name: python-3.13
description: Python 3.13 ref
scaffoldVersion: "2.0.0"
stack: python
version: "3.13"
schema_version: "1.0"
fetched: 2024-01-01
ttl_until: 2024-04-01
sources: []
adr_refs: []
status: stale
---
# Python 3.13
## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
`);
  return root;
}

test('generateIndex: produces README with sorted rows and status flags', () => {
  const root = setupRoot();
  try {
    const indexPath = generateIndex(root, new Date('2026-04-28'));
    const content = readFileSync(indexPath, 'utf-8');
    assert.ok(content.includes('# Stack-refs do projeto'));
    assert.ok(content.includes('| python | 3.13 |'));
    assert.ok(content.includes('| typescript | 5.9 |'));
    assert.ok(content.includes('stale')); // Python deve aparecer como stale
    assert.ok(content.includes('001-ts-strict-v1.0.0.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('generateIndex: empty directory produces minimal index', () => {
  const root = mkdtempSync(join(tmpdir(), 'sr-idx-empty-'));
  try {
    mkdirSync(join(root, 'docs/stack-refs'), { recursive: true });
    const indexPath = generateIndex(root, new Date('2026-04-28'));
    const content = readFileSync(indexPath, 'utf-8');
    assert.ok(content.includes('Nenhum stack-ref registrado'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 4.2: Rodar e ver falhar**

```bash
node --test tests/validation/test-stack-refs-update-index.mjs
```
Esperado: FAIL.

- [ ] **Step 4.3: Implementar stack-refs-update-index.mjs**

`scripts/stack-refs-update-index.mjs`:
```javascript
#!/usr/bin/env node
// stack-refs-update-index — gera .context/docs/stack-refs/README.md
// Usage: node scripts/stack-refs-update-index.mjs [--project=<path>]

import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseStackRef, isFresh } from './lib/stack-refs.mjs';

const args = process.argv.slice(2);
const projectArg = args.find((a) => a.startsWith('--project='));
const project = projectArg ? projectArg.slice('--project='.length) : '.';

if (import.meta.url === `file://${process.argv[1]}`) {
  const indexPath = generateIndex(join(project, '.context'));
  console.log(`stack-refs index regenerated: ${indexPath}`);
}

export function generateIndex(contextRoot, now = new Date()) {
  const refsDir = join(contextRoot, 'docs/stack-refs');
  const entries = collectStackRefs(refsDir);

  let body = '# Stack-refs do projeto\n\n';
  body += '> Índice gerado por `scripts/stack-refs-update-index.mjs` — não editar à mão.\n\n';

  if (entries.length === 0) {
    body += 'Nenhum stack-ref registrado.\n';
  } else {
    body += '## Stack-refs ativos\n\n';
    body += '| Stack | Versão | Status | Fetched | TTL | ADRs referentes | Arquivo |\n';
    body += '|---|---|---|---|---|---|---|\n';
    entries.sort((a, b) => {
      if (a.stack !== b.stack) return a.stack.localeCompare(b.stack);
      return b.version.localeCompare(a.version);
    });
    for (const e of entries) {
      const fresh = isFresh(e.fm, now) ? 'fresh' : 'stale';
      const adrList = (e.fm.adr_refs ?? []).join(', ') || '—';
      body += `| ${e.stack} | ${e.version} | ${fresh} | ${e.fm.fetched} | ${e.fm.ttl_until} | ${adrList} | [${e.relPath}](${e.relPath}) |\n`;
    }
  }

  const indexPath = join(refsDir, 'README.md');
  writeFileSync(indexPath, body, 'utf-8');
  return indexPath;
}

function collectStackRefs(dir) {
  const entries = [];
  let stackDirs;
  try {
    stackDirs = readdirSync(dir);
  } catch {
    return [];
  }
  for (const stack of stackDirs) {
    const sub = join(dir, stack);
    let stat;
    try { stat = statSync(sub); } catch { continue; }
    if (!stat.isDirectory()) continue;
    let versionFiles;
    try {
      versionFiles = readdirSync(sub).filter((f) => f.endsWith('.md') && f !== 'README.md');
    } catch { continue; }
    for (const vf of versionFiles) {
      const full = join(sub, vf);
      const content = readFileSync(full, 'utf-8');
      try {
        const { frontmatter } = parseStackRef(content);
        entries.push({
          stack: frontmatter.stack ?? stack,
          version: frontmatter.version ?? vf.replace(/\.md$/, ''),
          fm: frontmatter,
          relPath: `${stack}/${vf}`,
        });
      } catch { continue; }
    }
  }
  return entries;
}
```

- [ ] **Step 4.4: Rodar e ver passar**

```bash
node --test tests/validation/test-stack-refs-update-index.mjs
```
Esperado: 2/2 PASS.

- [ ] **Step 4.5: Commit**

```bash
git add scripts/stack-refs-update-index.mjs tests/validation/test-stack-refs-update-index.mjs
git commit -m "feat(grounding): add stack-refs index generator"
```

---

## Task 5: TEMPLATE-ADR.md (4 frontmatter fields)

**Files:**
- Modify: `skills/adr-builder/assets/TEMPLATE-ADR.md`
- Test: existing ADRs (001, 002) precisam continuar válidos

**Agent:** documentation-writer

- [ ] **Step 5.1: Adicionar 4 campos ao frontmatter do template**

Editar `skills/adr-builder/assets/TEMPLATE-ADR.md` no bloco frontmatter, adicionar **logo após `decision_kind: firm`**:

```yaml
stack_version: null     # opcional. Versão específica da stack (ex: "5.9.x"). Trigger para Check 13.
version_verified: null  # YYYY-MM-DD da última calibração. null = nunca rodada.
version_grounding: n/a  # verified | cached | unverified | n/a. n/a se stack=universal ou stack_version=null
stack_ref: null         # path relativo a .context/ apontando para stack-ref. Obrigatório se grounding=cached
```

- [ ] **Step 5.2: Verificar ADRs existentes continuam válidos**

```bash
node scripts/adr-audit.mjs .context/docs/adrs/001-tdd-python-v1.0.0.md
node scripts/adr-audit.mjs .context/docs/adrs/002-code-review-v1.0.0.md
```
Esperado: ambas continuam passando 12/12 (Check 13 ainda não foi adicionado).

- [ ] **Step 5.3: Commit**

```bash
git add skills/adr-builder/assets/TEMPLATE-ADR.md
git commit -m "feat(grounding): add 4 frontmatter fields to TEMPLATE-ADR (stack_version, version_verified, version_grounding, stack_ref)"
```

---

## Task 6: Check 13 em adr-audit.mjs

**Files:**
- Modify: `scripts/adr-audit.mjs`
- Modify: `skills/adr-builder/references/auditoria.md`
- Create: `tests/validation/test-adr-audit-check13.mjs`
- Create: fixtures `tests/validation/fixtures/adr-grounding/{valid-grounded,invalid-confabulated,valid-na-universal,valid-na-no-version}.md`

**Agent:** backend-specialist + documentation-writer (auditoria.md)

- [ ] **Step 6.1: Criar fixture grounded válido**

`tests/validation/fixtures/adr-grounding/valid-grounded-typescript-5.9.md`:
```markdown
<!-- EXPECTED:
1: PASS
2: PASS
3: PASS
4: PASS
5: PASS
6: PASS
7: PASS
8: PASS
9: PASS
10: PASS
11: PASS
12: PASS
13: PASS
-->
---
type: adr
name: ts-strict-grounded
description: TS strict com grounding válido
scope: project
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: 2026-04-28
version_grounding: cached
stack_ref: docs/stack-refs/typescript/5.9.md
---

# ADR — TypeScript strict mode

## Contexto
Stack TypeScript. Strict mode reduz bugs.

## Decisão
Usar TypeScript 5.9.x com strict habilitado.

## Alternativas Consideradas
- **TS sem strict** — bugs em runtime
- **Flow** — fragmentação
- **TypeScript strict** ✓ — escolhida

## Consequências
**Positivas**
- Bugs detectados em compile-time

**Negativas**
- Curva de aprendizado

**Riscos aceitos**
- Refatoração inicial maior

## Guardrails
- SEMPRE habilitar strict no tsconfig.json
- NUNCA usar `any` sem comentário justificando
- QUANDO migrar arquivo legado, ENTÃO manter strict desabilitado em arquivo isolado

## Enforcement
- [ ] Lint: tsc --strict
- [ ] CI: build falha em erros TS
- [ ] Code review: sem any sem justificativa

## Evidências / Anexos
**Fontes oficiais:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)

```typescript
const x: number = 1;
```
```

- [ ] **Step 6.2: Criar fixture confabulado**

`tests/validation/fixtures/adr-grounding/invalid-confabulated.md`:
```markdown
<!-- EXPECTED:
13: FIX-INTERVIEW
-->
---
type: adr
name: ts-confabulated
description: TS com claim confabulado
scope: project
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: unverified
stack_ref: null
---

# ADR — TypeScript com claim sem grounding

## Contexto
TS 5.9 traz feature X.

## Decisão
Usar.

## Alternativas Consideradas
- **A** — ruim
- **B** ✓ — boa
- **C** — pior

## Consequências
**Positivas**
- positivo

**Negativas**
- negativo

**Riscos aceitos**
- aceito

## Guardrails
- SEMPRE usar feature X
- NUNCA desabilitar
- QUANDO Y, ENTÃO Z

## Enforcement
- [ ] Lint
- [ ] CI

## Evidências / Anexos
**Fontes oficiais:** [TS](https://www.typescriptlang.org/)

```ts
1
```
```

- [ ] **Step 6.3: Criar fixtures n/a**

`tests/validation/fixtures/adr-grounding/valid-na-universal.md` (stack: universal):
```markdown
<!-- EXPECTED:
13: PASS
-->
---
type: adr
name: review-universal
description: Code review checklist universal
scope: project
stack: universal
stack_version: null
category: qualidade-testes
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: n/a
stack_ref: null
---

# ADR — Code Review

## Contexto
Reviews precisam de checklist.

## Decisão
Usar checklist universal.

## Alternativas Consideradas
- **Sem checklist** — inconsistente
- **Por linguagem** — granular demais
- **Universal** ✓ — escolhida

## Consequências
**Positivas**
- consistência

**Negativas**
- baixa granularidade

**Riscos aceitos**
- ok

## Guardrails
- SEMPRE rodar checklist
- NUNCA aprovar sem rodar
- QUANDO PR aberto, ENTÃO checklist

## Enforcement
- [ ] PR template

## Evidências / Anexos
**Fontes oficiais:** [Conventional Comments](https://conventionalcomments.org/)

```text
exemplo
```
```

`tests/validation/fixtures/adr-grounding/valid-na-no-version.md` (stack: python sem stack_version):
```markdown
<!-- EXPECTED:
13: PASS
-->
---
type: adr
name: tdd-python-no-version
description: TDD em Python (sem versão fixa)
scope: project
stack: python
stack_version: null
category: qualidade-testes
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: n/a
stack_ref: null
---

# ADR — TDD Python

## Contexto
TDD garante qualidade.

## Decisão
Usar pytest com TDD.

## Alternativas Consideradas
- **Sem TDD** — bugs
- **BDD** — overhead
- **TDD pytest** ✓ — escolhida

## Consequências
**Positivas**
- testabilidade

**Negativas**
- ciclo mais lento

**Riscos aceitos**
- aceito

## Guardrails
- SEMPRE escrever teste antes
- NUNCA mockar banco
- QUANDO bug, ENTÃO teste primeiro

## Enforcement
- [ ] Coverage 80%
- [ ] CI

## Evidências / Anexos
**Fontes oficiais:** [pytest](https://docs.pytest.org/)

```python
def test_x(): pass
```
```

- [ ] **Step 6.4: Escrever teste falho**

`tests/validation/test-adr-audit-check13.mjs`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FIX = './tests/validation/fixtures/adr-grounding/';

function setupProject(adrFix, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check13-'));
  mkdirSync(join(root, '.context/docs/adrs'), { recursive: true });
  mkdirSync(join(root, '.context/docs/stack-refs/typescript'), { recursive: true });

  // Copy ADR fixture
  copyFileSync(`${FIX}${adrFix}`, join(root, '.context/docs/adrs', adrFix));

  // Optionally seed stack-ref
  if (opts.withStackRef) {
    writeFileSync(join(root, '.context/docs/stack-refs/typescript/5.9.md'), `---
type: stack-ref
name: typescript-5.9
description: TS 5.9 ref
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.9"
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28
sources: []
adr_refs: [${adrFix}]
status: complete
---
# TypeScript 5.9
## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
| feature X | https://example.com | verified |
`);
  }

  return { root, adrPath: join(root, '.context/docs/adrs', adrFix) };
}

function runAudit(adrPath, ...flags) {
  return JSON.parse(
    execFileSync('node', ['scripts/adr-audit.mjs', adrPath, '--format=json', ...flags], { encoding: 'utf-8' }),
  );
}

test('Check 13: PASS para grounded válido com stack-ref', () => {
  const { root, adrPath } = setupProject('valid-grounded-typescript-5.9.md', { withStackRef: true });
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS', c13.diagnosis);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: FIX-INTERVIEW para confabulado (grounding=unverified, sem stack_ref)', () => {
  const { root, adrPath } = setupProject('invalid-confabulated.md');
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'FIX-INTERVIEW', c13.diagnosis);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: PASS (n/a) para stack=universal', () => {
  const { root, adrPath } = setupProject('valid-na-universal.md');
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS', c13.diagnosis);
    assert.match(c13.diagnosis, /n\/a/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: PASS (n/a) para stack_version=null', () => {
  const { root, adrPath } = setupProject('valid-na-no-version.md');
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS', c13.diagnosis);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: ausente nos checks quando flag desativada (default)', () => {
  const { root, adrPath } = setupProject('valid-na-universal.md');
  try {
    const result = runAudit(adrPath); // sem --enforce-version-grounding
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: --enforce-gate falha exit code 1 quando Check 13 retorna FIX-INTERVIEW', () => {
  const { root, adrPath } = setupProject('invalid-confabulated.md');
  try {
    let exitCode = 0;
    try {
      execFileSync('node', ['scripts/adr-audit.mjs', adrPath, '--enforce-gate', '--enforce-version-grounding'], { encoding: 'utf-8' });
    } catch (e) {
      exitCode = e.status;
    }
    assert.equal(exitCode, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 6.5: Rodar e ver falhar**

```bash
node --test tests/validation/test-adr-audit-check13.mjs
```
Esperado: FAIL (Check 13 ainda não existe).

- [ ] **Step 6.6: Implementar Check 13 em adr-audit.mjs**

Editar `scripts/adr-audit.mjs`:

**6.6.a — Adicionar imports no topo:**

Logo após o import de `validateGraph`, adicionar:
```javascript
import { parseStackRef, validateSchema, isFresh, extractClaims } from './lib/stack-refs.mjs';
```

**6.6.b — Adicionar flag no parser de args:**

Localizar o objeto `flags = { ... }` e adicionar:
```javascript
  enforceVersionGrounding: args.includes('--enforce-version-grounding'),
```

**6.6.c — Adicionar Check 13 no orquestrador `runAudit`:**

Após `await check12_grafo(file),` (linha ~57 do arquivo), adicionar:
```javascript
  ];

  if (flags.enforceVersionGrounding) {
    checks.push(check13_versionGrounding(frontmatter, dir));
  } else {
    // mantemos o array como está
  }
```

(Precisa ajustar o `let checks = [...]` para terminar antes do push condicional, ou aceitar que o check 13 só existe com a flag.)

Implementação preferida: extrair o array, depois `if` para push. Substituir o bloco `let checks = [ ...12 checks... ];` (linhas 45-58) por:
```javascript
  let checks = [
    check1_frontmatter(frontmatter),
    check2_titleVoice(body),
    check3_focusStack(frontmatter, body, dir),
    check4_alternatives(body),
    check5_guardrails(body),
    check6_enforcement(body),
    check7_noRelacionamentos(body),
    check8_evidenciasOficiais(body),
    check9_densidade(body),
    check10_codigoMinimal(body),
    check11_padroesNomeados(body, dir),
    await check12_grafo(file),
  ];

  if (flags.enforceVersionGrounding) {
    checks.push(check13_versionGrounding(frontmatter, dir));
  }
```

**6.6.d — Implementar `check13_versionGrounding` no fim do arquivo:**

Antes do bloco final (printPretty), adicionar:
```javascript
function check13_versionGrounding(frontmatter, adrDir) {
  const id = 13;
  const name = 'Version grounding';
  const stack = frontmatter.stack;
  const stackVersion = frontmatter.stack_version;
  const grounding = frontmatter.version_grounding;
  const stackRef = frontmatter.stack_ref;
  const verifiedDate = frontmatter.version_verified;

  // 1. n/a quando aplicável
  if (stack === 'universal' || !stackVersion || stackVersion === null) {
    return { id, name, status: 'PASS', diagnosis: 'n/a — stack=universal ou stack_version=null' };
  }

  // 2. grounding inválido
  const validGroundings = ['verified', 'cached', 'unverified', 'n/a'];
  if (!validGroundings.includes(grounding)) {
    return { id, name, status: 'FIX-INTERVIEW', diagnosis: `version_grounding inválido: ${grounding}` };
  }

  // 3. unverified sempre exige interview
  if (grounding === 'unverified') {
    return { id, name, status: 'FIX-INTERVIEW', diagnosis: 'version_grounding=unverified — calibração nunca rodou ou falhou' };
  }

  // 4. version_verified obrigatório se != n/a
  if (grounding !== 'n/a' && !verifiedDate) {
    return { id, name, status: 'FIX-INTERVIEW', diagnosis: 'version_verified ausente para grounding != n/a' };
  }

  // 5. cached exige stack_ref existente
  if (grounding === 'cached') {
    if (!stackRef) {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: 'version_grounding=cached mas stack_ref ausente' };
    }
    // Resolver path: assume stack_ref relativo a .context/
    // adrDir é tipicamente .../.context/docs/adrs/
    const contextRoot = adrDir.replace(/\/docs\/adrs\/?$/, '');
    const refPath = `${contextRoot}/${stackRef}`;
    let content;
    try {
      content = readFileSync(refPath, 'utf-8');
    } catch {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: `stack_ref aponta para arquivo inexistente: ${refPath}` };
    }
    const ref = parseStackRef(content);
    const schemaCheck = validateSchema(ref);
    if (!schemaCheck.valid) {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: `stack_ref inválido: ${schemaCheck.errors.join('; ')}` };
    }
    if (!isFresh(ref.frontmatter)) {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: `stack_ref stale (TTL vencido em ${ref.frontmatter.ttl_until})` };
    }
    const claims = extractClaims(ref.body);
    if (claims.length === 0) {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: 'stack_ref sem claims auditáveis registrados' };
    }
    const unverifiedClaims = claims.filter((c) => c.status !== 'verified');
    if (unverifiedClaims.length > 0) {
      return { id, name, status: 'FIX-INTERVIEW', diagnosis: `stack_ref tem ${unverifiedClaims.length} claim(s) não-verified: ${unverifiedClaims.map((c) => c.claim).join('; ')}` };
    }
  }

  return { id, name, status: 'PASS', diagnosis: `grounding=${grounding}, verified=${verifiedDate ?? 'n/a'}` };
}
```

**Importante:** o `readFileSync` precisa estar importado no topo do arquivo (já está — linha 9: `import { existsSync, readFileSync } from 'node:fs';`).

- [ ] **Step 6.7: Rodar test-adr-audit-check13 e ver passar**

```bash
node --test tests/validation/test-adr-audit-check13.mjs
```
Esperado: 6/6 PASS.

- [ ] **Step 6.8: Rodar testes existentes para garantir backward-compat**

```bash
node --test tests/validation/test-adr-audit.mjs
```
Esperado: todos os fixtures existentes ainda passam (Check 13 só roda com flag).

- [ ] **Step 6.9: Atualizar references/auditoria.md**

Editar `skills/adr-builder/references/auditoria.md` adicionando, ao final da lista de checks:

```markdown
## Check 13 — Version grounding (opt-in via `--enforce-version-grounding`)

**O que valida:**
- `stack: universal` ou `stack_version: null` → PASS (n/a)
- `version_grounding == cached` → exige `stack_ref` apontando para arquivo válido, fresh (TTL ok), com claims todos `verified`
- `version_grounding == unverified` → FIX-INTERVIEW
- `version_grounding == verified` → exige `version_verified` presente
- `version_verified` deve ser uma data ISO

**Quando bloqueia:** apenas com flag `--enforce-version-grounding` + `--enforce-gate`. Default: check ausente, comportamento legado.

**Como corrigir:** rodar `/devflow stack-ref:new <stack> <version>` para gerar stack-ref ou `/devflow stack-ref:refresh` se já existe mas está stale.
```

- [ ] **Step 6.10: Commit**

```bash
git add scripts/adr-audit.mjs skills/adr-builder/references/auditoria.md tests/validation/test-adr-audit-check13.mjs tests/validation/fixtures/adr-grounding/
git commit -m "feat(grounding): add Check 13 (version grounding) opt-in to adr-audit lib"
```

---

## Task 7: adr-builder SKILL.md (Step 4.5, A1.5, Hard Rule 13)

**Files:**
- Modify: `skills/adr-builder/SKILL.md`
- Create: `skills/adr-builder/references/version-grounding.md`

**Agent:** documentation-writer

- [ ] **Step 7.1: Criar references/version-grounding.md**

`skills/adr-builder/references/version-grounding.md`:
```markdown
# Version Grounding — Procedimento

Procedimento de calibração + grounding usado nos Steps 4.5 (CREATE) e A1.5 (AUDIT) da skill `devflow:adr-builder`.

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
```

- [ ] **Step 7.2: Editar SKILL.md — adicionar Step 4.5 no fluxo CREATE**

Em `skills/adr-builder/SKILL.md`, **localizar a linha que começa Step 5 (`### Step 5 — Self-review against checklist`)** e inserir IMEDIATAMENTE ANTES:

```markdown
### Step 4.5 — Version grounding (apenas se `stack_version` foi declarado)

Se o frontmatter coletado tem `stack_version` não-nulo (ex: "5.9.x") e `stack` mapeado em `source-map.mjs`, rodar o procedimento completo de version grounding.

**Referência:** `references/version-grounding.md` — 8 passos cobrindo calibração, verificação, fetch, extração, escrita de stack-ref, e interview.

Após este step, frontmatter do ADR deve ter:
- `version_verified: <YYYY-MM-DD>`
- `version_grounding: <verified|cached|unverified|n/a>`
- `stack_ref: <path|null>`

Se `stack_version` não foi declarado ou stack é `universal`, marcar `version_grounding: n/a` e seguir.
```

- [ ] **Step 7.3: Editar SKILL.md — adicionar Step 5c (audit) com flag**

Localizar `### Step 5c — Run audit gate` e substituir o bloco bash por:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-audit.mjs .context/docs/adrs/${num}-${slug}-v1.0.0.md --enforce-gate --enforce-version-grounding
```

- [ ] **Step 7.4: Editar SKILL.md — adicionar Step A1.5 no fluxo AUDIT**

Localizar `### Step A2 — Run audit lib` e inserir IMEDIATAMENTE ANTES:

```markdown
### Step A1.5 — Version grounding refresh (se aplicável)

Se o ADR resolvido tem `stack_version != null` e `stack` mapeado:

1. Verificar se `version_verified` é fresh (≤ 90 dias atrás)
2. Se stale ou ausente: rodar procedimento de `references/version-grounding.md`
3. Se rede indisponível: marcar grounding como `unverified` e prosseguir (Check 13 emitirá FIX-INTERVIEW se a flag estiver ligada — usuário decide)

Se `stack_version: null` ou `stack: universal`: pular este step.
```

- [ ] **Step 7.5: Editar SKILL.md — atualizar invocação do audit em A2**

Localizar Step A2 e atualizar bash para:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-audit.mjs <resolved-file> --format=json --enforce-version-grounding
```

- [ ] **Step 7.6: Editar SKILL.md — adicionar Hard Rule 13**

Localizar a seção `## Hard rules (12 — ...)` e:

1. Trocar título para `## Hard rules (13 — ...)`.
2. No final da lista numerada (após item 12), adicionar:

```markdown
13. **Version grounding obrigatório quando `stack_version` está presente.** NUNCA atribuir feature específica à versão sem evidência citada na seção Evidências OU presença correspondente no stack-ref linkado por `stack_ref`. NUNCA comparar com versões hiper-específicas de alternativas (ex: "Litestar 2.13"); use range ("Litestar 2.x"). SEMPRE justificar a escolha da versão por **propriedades arquiteturais estáveis** (não features de release recente). QUANDO citar feature específica da versão, ENTÃO `stack_ref` deve apontar para stack-ref que contenha quote-âncora dessa feature.
```

- [ ] **Step 7.7: Editar SKILL.md — adicionar referência ao novo doc**

Localizar `## Reference files (loaded on demand)` e adicionar:

```markdown
- `references/version-grounding.md` — procedimento de calibração + interview de grounding (Step 4.5/A1.5)
```

- [ ] **Step 7.8: Validar SKILL.md (lint + sanity check)**

```bash
# Verificar que ainda existe Step 4.5
grep -n "Step 4.5 — Version grounding" skills/adr-builder/SKILL.md
# Verificar Hard Rule 13
grep -n "13. \*\*Version grounding" skills/adr-builder/SKILL.md
# Verificar invocação do audit com flag nova
grep -n "enforce-version-grounding" skills/adr-builder/SKILL.md
```
Esperado: cada `grep` retorna 1+ linhas.

- [ ] **Step 7.9: Commit**

```bash
git add skills/adr-builder/SKILL.md skills/adr-builder/references/version-grounding.md
git commit -m "feat(grounding): wire Step 4.5/A1.5 + Hard Rule 13 into adr-builder skill"
```

---

## Task 8: stack-refs-builder skill (NEW)

**Files:**
- Create: `skills/stack-refs-builder/SKILL.md`
- Create: `skills/stack-refs-builder/assets/TEMPLATE-STACK-REF.md`
- Create: `skills/stack-refs-builder/references/source-resolution.md`
- Create: `skills/stack-refs-builder/references/extraction-rules.md`

**Agent:** documentation-writer

- [ ] **Step 8.1: Criar TEMPLATE-STACK-REF.md**

`skills/stack-refs-builder/assets/TEMPLATE-STACK-REF.md`:
```markdown
---
type: stack-ref
name: <stack>-<version>
description: Referência técnica <stack> <version> — features, notas, claims auditáveis
scaffoldVersion: "2.0.0"
stack: <stack>
version: "<major.minor>"
schema_version: "1.0"
fetched: <YYYY-MM-DD>
ttl_until: <fetched + 90 dias>
sources:
  - url: <url-oficial>
    title: <título humano>
    fetched_status: 200
adr_refs: []
status: complete
---

# <Stack> <Version> — Referência Técnica

## Versões exatas
- <Stack>: <version>.x (última patch: <patch>, lançada <YYYY-MM>)
- <Outras versões pinadas, ex: Node mínimo, lib mínima>

## Features exclusivas v<version>

### `<feature-name>` (<status: estabilizada|nova|depreciada>)
> "<quote verbatim do release note oficial>"

Fonte: <URL com âncora exata>

```<linguagem>
// exemplo concreto da feature (15-30 linhas)
```

## Notas de implementação
- SEMPRE <regra acionável>
- NUNCA <padrão proibido>
- QUANDO <gatilho>, ENTÃO <ação>

## Mudanças vs versão anterior (<v-1> → <v>)
- <breaking change ou deprecation>
- <feature removida>

## Alternativas consideradas (no momento da geração)
- **<alt>** — <tradeoff curto>
- **<alt>** — <tradeoff curto>
- **<escolhida>** ✓ — <razão curta>

## Claims auditáveis
> Tabela gerada/atualizada pela skill. Cada linha é match entre uma claim feature-versão citada em algum ADR e a presença/ausência dela na release note oficial.

| Claim citado em ADR | Fonte | Status |
|---|---|---|
| `<claim>` | <link com âncora> | verified \| unverified |
```

- [ ] **Step 8.2: Criar references/source-resolution.md**

`skills/stack-refs-builder/references/source-resolution.md`:
```markdown
# Source Resolution — Como resolver URL oficial por stack

Lookup primário em `scripts/lib/source-map.mjs` via `getReleaseNoteUrl(stack, version)`.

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

## Stacks sem padrão estável

Cloud Run, Firebase, BigQuery, Pub/Sub, Secret Manager, Firestore — sem URL canônica de release notes versionada. Nestes casos:
- Frontmatter `version_grounding: unverified`
- Stack-ref pode ser criado manualmente via `/devflow stack-ref:new` + edição
- Importer popula a partir de coleção externa (preferível para produtos GCP)

## Fallback — múltiplas tentativas

Sempre que possível, fetcha 2 fontes:
1. Blog/announcement oficial (rico em narrativa)
2. GitHub release (estável, tem changelog formal)

Se a primeira falha (404 por mudança de URL), tenta a segunda. Se ambas falham, marca `status: partial` no frontmatter do stack-ref.
```

- [ ] **Step 8.3: Criar references/extraction-rules.md**

`skills/stack-refs-builder/references/extraction-rules.md`:
```markdown
# Extraction Rules — Como extrair conteúdo do release note oficial

Regras para o WebFetch da Step 4 do version-grounding e para o IMPORT/REFRESH da skill.

## Princípio fundamental: verbatim, não paráfrase

NUNCA reescrever uma feature da release note. SEMPRE quote verbatim, com URL âncora apontando exatamente para o trecho. Razão: stack-ref vira fonte de verdade auditável; paráfrase introduz risco de drift.

## O que extrair

Por release note oficial:

1. **Versão exata** (ex: "5.9.2") — útil para distinguir entre `5.9.0` (lançada) e `5.9.x` (range pedido pelo ADR).
2. **Features novas** — cada uma com:
   - Nome (verbatim do release note)
   - Status (`new`, `stable`, `experimental`, `deprecated`, `removed`)
   - Quote verbatim (1-3 frases) descrevendo a feature
   - URL âncora (`#section-id`)
   - Exemplo de código (se a release note tem)
3. **Breaking changes** — todas, sem omissão.
4. **Notas de implementação** — toda guidance "do/don't" da release note (ex: "you should now use X instead of Y").

## O que NÃO extrair

- **Métricas de performance** sem fonte ("p99 reduz 30%") — só se a release note traz com link a benchmark.
- **Editorialização** ("essa é a melhor versão até agora") — descartar.
- **Roadmap futuro** ("planejamos X em 6.0") — fora do escopo deste documento.
- **Migrações detalhadas** — se ocupar > 50 linhas, linkar em vez de copiar.

## Formato pt-BR

WebFetch retorna em pt-BR (prompt fixo da skill). Quotes verbatim em inglês são mantidos como tal — não traduzir o quote oficial. Apenas o contexto narrativo é em português.

## Verificação cruzada com claims do ADR

Após extrair, comparar lista de claims do ADR contra features extraídas:

| ADR menciona | Stack-ref tem feature similar? | Status |
|---|---|---|
| `--erasableSyntaxOnly estável em 5.9` | ✓ presente, quote substancia | `verified` |
| `verbatimModuleSyntax estável em 5.9` | ✗ não consta | `unverified` |
| `flag existe desde 5.0` | n/a — não é claim feature-versão | descartar |

A coluna Status alimenta a tabela "Claims auditáveis" do stack-ref.
```

- [ ] **Step 8.4: Criar SKILL.md**

`skills/stack-refs-builder/SKILL.md`:
```markdown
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
</HARD-GATE>

## NEW mode (Steps N1-N5)

### Step N1 — Validar inputs

`stack` deve estar mapeado em `source-map.mjs`. Caso contrário, oferecer:
1. Criar stack-ref vazio (template) para edição manual
2. Abortar e adicionar a stack ao source-map primeiro

### Step N2 — Verificar versão existe

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/adr-verify-version.mjs --stack=<stack> --version=<version> --format=json
```

Se `fail`: provável confabulação; alertar e abortar. Se `unknown`: avisar (sem registry, sem como verificar).

### Step N3 — Fetchar fontes oficiais

Resolver URLs via source-map. WebFetch em cada uma com prompt definido em `references/extraction-rules.md`. Se múltiplas fontes, fetchar todas e mesclar.

### Step N4 — Gerar conteúdo do stack-ref

Usar `assets/TEMPLATE-STACK-REF.md` como esqueleto. Preencher:
- Frontmatter com sources, fetched, ttl_until (+90d), schema_version 1.0
- Versões exatas
- Features exclusivas (com quote verbatim e URL âncora)
- Notas de implementação (extraídas do release note)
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

**Validação automática antes de Step I2:**
- Resolver `<path>` para path absoluto e verificar que NÃO contém `..` após resolução
- Reusar `validateStackName` e `validateVersion` da `lib/stack-refs.mjs` em todo nome inferido — qualquer arquivo cujo (stack, version) inferido falhar a validação é marcado para revisão manual no Step I3, nunca importado silenciosamente

### Step I2 — Inferir stack + version por arquivo

Heurísticas (ordem):
1. Nome do arquivo: `vercel-ai-sdk-v6.md` → stack=vercel-ai-sdk, version=6
2. Primeira linha do corpo (h1): "# Next.js 16 — Referência Técnica" → stack=nextjs, version=16
3. Frontmatter: se já tem `stack:` ou `version:`
4. Regex no corpo: `Next\.js: (\d+\.\d+)`, `TypeScript: (\d+\.\d+)`, etc.

Se nenhuma heurística confidente: marcar como `inferência incerta`, pedir confirmação.

### Step I3 — Apresentar plano de migration

Mostrar tabela ao usuário:

| Arquivo origem | Stack inferido | Version inferida | Path destino | Confiança |
|---|---|---|---|---|
| `nextjs.md` | nextjs | 16 | `.context/docs/stack-refs/nextjs/16.md` | alta |
| `vercel-ai-sdk-v6.md` | vercel-ai-sdk | 6 | `.../vercel-ai-sdk/6.md` | alta |
| `cloud-run.md` | cloud-run | (sem versão) | (skip — versão não detectada) | baixa |

Pedir confirmação por arquivo.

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
- Schema válido?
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
```

- [ ] **Step 8.5: Validar nova skill é descobrível**

```bash
grep -l "stack-refs-builder" skills/stack-refs-builder/SKILL.md
ls skills/stack-refs-builder/assets/ skills/stack-refs-builder/references/
```
Esperado: SKILL.md existe e os arquivos esperados estão presentes.

- [ ] **Step 8.6: Commit**

```bash
git add skills/stack-refs-builder/
git commit -m "feat(grounding): add stack-refs-builder skill (NEW/IMPORT/REFRESH/AUDIT modes)"
```

---

## Task 9: stack-refs-import.mjs (importer manual)

**Files:**
- Create: `scripts/stack-refs-import.mjs`
- Test: `tests/validation/test-stack-refs-import.mjs`
- Fixtures: `tests/validation/fixtures/reference-collection/`

**Agent:** backend-specialist

- [ ] **Step 9.1: Criar fixtures de coleção**

`tests/validation/fixtures/reference-collection/nextjs.md`:
```markdown
# Next.js 16 -- Referencia Tecnica

## Versoes exatas
- Next.js: **16.x** (LTS)
- React: **19.x**

## Features
- Cache Components (`use cache`)
- proxy.ts substitui middleware.ts
```

`tests/validation/fixtures/reference-collection/vercel-ai-sdk-v6.md`:
```markdown
# Adoção do Vercel AI SDK v6

## Versão SDK: 6.x (6.0.68+)

## Features
- AI SDK Core
- AI SDK UI
```

- [ ] **Step 9.2: Escrever teste falho**

`tests/validation/test-stack-refs-import.mjs`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inferStackAndVersion, importFile } from '../../scripts/stack-refs-import.mjs';

const FIX = './tests/validation/fixtures/reference-collection/';

test('inferStackAndVersion: nextjs.md infers stack=nextjs from h1', () => {
  const content = readFileSync(`${FIX}nextjs.md`, 'utf-8');
  const result = inferStackAndVersion('nextjs.md', content);
  assert.equal(result.stack, 'nextjs');
  assert.equal(result.version, '16');
  assert.ok(result.confidence >= 0.7);
});

test('inferStackAndVersion: vercel-ai-sdk-v6.md infers from filename', () => {
  const content = readFileSync(`${FIX}vercel-ai-sdk-v6.md`, 'utf-8');
  const result = inferStackAndVersion('vercel-ai-sdk-v6.md', content);
  assert.equal(result.stack, 'vercel-ai-sdk');
  assert.equal(result.version, '6');
  assert.ok(result.confidence >= 0.7);
});

test('inferStackAndVersion: ambiguous file returns low confidence', () => {
  const result = inferStackAndVersion('random-thing.md', '# Random doc\nNo version mentioned.');
  assert.ok(result.confidence < 0.5);
});

test('importFile: writes stack-ref with proper frontmatter', () => {
  const root = mkdtempSync(join(tmpdir(), 'sr-import-'));
  try {
    mkdirSync(join(root, '.context/docs/stack-refs'), { recursive: true });
    const path = importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: join(root, '.context'),
      stack: 'nextjs',
      version: '16',
      now: new Date('2026-04-28'),
    });
    assert.ok(existsSync(path));
    const content = readFileSync(path, 'utf-8');
    assert.ok(content.includes('type: stack-ref'));
    assert.ok(content.includes('stack: nextjs'));
    assert.ok(content.includes('version: "16"'));
    assert.ok(content.includes('schema_version: "1.0"'));
    assert.ok(content.includes('## Claims auditáveis'));
    // Body original preservado
    assert.ok(content.includes('Cache Components'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('importFile: rejeita stack inválido (path traversal)', () => {
  assert.throws(
    () => importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: '/tmp/test',
      stack: '../etc',
      version: '1.0',
      now: new Date('2026-04-28'),
    }),
    /invalid stack/,
  );
});

test('importFile: rejeita version maliciosa', () => {
  assert.throws(
    () => importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: '/tmp/test',
      stack: 'nextjs',
      version: '../../etc/passwd',
      now: new Date('2026-04-28'),
    }),
    /invalid version/,
  );
});

test('importFile: idempotent — re-import skips by default', () => {
  const root = mkdtempSync(join(tmpdir(), 'sr-import-idem-'));
  try {
    mkdirSync(join(root, '.context/docs/stack-refs'), { recursive: true });
    importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: join(root, '.context'),
      stack: 'nextjs',
      version: '16',
      now: new Date('2026-04-28'),
    });
    const result = importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: join(root, '.context'),
      stack: 'nextjs',
      version: '16',
      now: new Date('2026-04-28'),
      strategy: 'skip',
    });
    assert.equal(result.action, 'skipped');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 9.3: Rodar e ver falhar**

```bash
node --test tests/validation/test-stack-refs-import.mjs
```
Esperado: FAIL.

- [ ] **Step 9.4: Implementar stack-refs-import.mjs**

`scripts/stack-refs-import.mjs`:
```javascript
#!/usr/bin/env node
// stack-refs-import — importer manual de coleção externa de docs para stack-refs
// Usage: node scripts/stack-refs-import.mjs --source=<file> --stack=<x> --version=<y> [--project=.] [--strategy=skip|replace]

import { readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { writeStackRef, parseStackRef, validateStackName, validateVersion } from './lib/stack-refs.mjs';

const args = process.argv.slice(2);
const flags = parseFlags(args);

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!flags.source || !flags.stack || !flags.version) {
    console.error('Usage: stack-refs-import.mjs --source=<file> --stack=<x> --version=<y> [--project=.]');
    process.exit(2);
  }
  const project = flags.project || '.';
  const result = importFile({
    sourcePath: flags.source,
    contextRoot: join(project, '.context'),
    stack: flags.stack,
    version: flags.version,
    strategy: flags.strategy || 'skip',
  });
  console.log(JSON.stringify(result, null, 2));
}

function parseFlags(args) {
  const out = Object.create(null);
  for (const a of args) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq === -1) out[a.slice(2)] = true;
      else out[a.slice(2, eq)] = a.slice(eq + 1);
    }
  }
  return out;
}

export function inferStackAndVersion(filename, content) {
  // Tentativa 1: filename com -v<N> ou -<N> no final
  let m;
  m = filename.match(/^(.+?)-v?(\d+(?:\.\d+)?)\.md$/i);
  if (m) {
    return { stack: m[1].toLowerCase(), version: m[2], confidence: 0.85 };
  }
  // Tentativa 2: h1 do corpo "# Next.js 16 -- ..."
  const h1 = content.match(/^#\s+(.+?)\s+(\d+(?:\.\d+)?)\b/m);
  if (h1) {
    const stack = normalizeStack(h1[1]);
    return { stack, version: h1[2], confidence: 0.8 };
  }
  // Tentativa 3: filename sem versão — usa só o nome
  const baseFromName = filename.replace(/\.md$/, '').toLowerCase();
  // Se o conteúdo menciona uma versão "X: 16.x" ou similar
  const bodyVer = content.match(/\b(\d+(?:\.\d+)?)\.x\b/);
  if (bodyVer) {
    return { stack: baseFromName, version: bodyVer[1], confidence: 0.6 };
  }
  return { stack: baseFromName, version: 'unknown', confidence: 0.3 };
}

function normalizeStack(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/^next-?js$/, 'nextjs')
    .replace(/^vercel-ai-sdk.*$/, 'vercel-ai-sdk');
}

export function importFile({
  sourcePath,
  contextRoot,
  stack,
  version,
  strategy = 'skip',
  now = new Date(),
}) {
  // Validar stack/version ANTES de qualquer I/O — evita escrita fora do dir intencional
  validateStackName(stack);
  validateVersion(version);
  const sourceContent = readFileSync(sourcePath, 'utf-8');

  // Strip existing frontmatter from source if present
  const body = stripFrontmatter(sourceContent);

  // Augment with required "## Claims auditáveis" if missing
  const finalBody = body.includes('## Claims auditáveis')
    ? body
    : body.trimEnd() + '\n\n## Claims auditáveis\n\n| Claim | Fonte | Status |\n|---|---|---|\n';

  const targetPath = join(contextRoot, 'docs/stack-refs', stack, `${version}.md`);
  if (existsSync(targetPath) && strategy === 'skip') {
    return { action: 'skipped', path: targetPath, reason: 'target exists, strategy=skip' };
  }

  const written = writeStackRef({
    root: contextRoot,
    stack,
    version,
    sources: [{ url: `imported://${basename(sourcePath)}`, title: 'Imported reference', fetched_status: 0 }],
    adrRefs: [],
    bodyMarkdown: finalBody,
    now,
    status: 'imported',
  });

  return { action: existsSync(targetPath) ? 'replaced' : 'created', path: written };
}

function stripFrontmatter(content) {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return content;
  return content.slice(end + 4).replace(/^\n+/, '');
}
```

- [ ] **Step 9.5: Rodar e ver passar**

```bash
node --test tests/validation/test-stack-refs-import.mjs
```
Esperado: 5/5 PASS.

- [ ] **Step 9.6: Commit**

```bash
git add scripts/stack-refs-import.mjs tests/validation/test-stack-refs-import.mjs tests/validation/fixtures/reference-collection/
git commit -m "feat(grounding): add stack-refs-import tool (manual run, prepared)"
```

---

## Task 10: Comandos /devflow stack-ref:*

**Files:**
- Modify: `commands/devflow.md`

**Agent:** documentation-writer

- [ ] **Step 10.1: Adicionar tabela de roteamento**

Em `commands/devflow.md`, localizar a tabela "Argument Routing" (seção `### Argument Routing`) e adicionar linhas **antes** de `anything else`:

```markdown
| `stack-ref:new` | `/devflow stack-ref:new` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:import` | `/devflow stack-ref:import` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:refresh` | `/devflow stack-ref:refresh` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:audit` | `/devflow stack-ref:audit` section | Yes → `devflow:stack-refs-builder` |
```

- [ ] **Step 10.2: Adicionar seções de descrição**

Antes da seção `### \`/devflow [description]\``, adicionar:

```markdown
### `/devflow stack-ref:new <stack> <version>`
1. Invoke `devflow:stack-refs-builder` skill em modo `new`
2. Verifica versão via `adr-verify-version.mjs`, fetcha fontes oficiais via WebFetch
3. Grava `.context/docs/stack-refs/<stack>/<version>.md` e regenera índice

### `/devflow stack-ref:import <path>`
1. Invoke `devflow:stack-refs-builder` skill em modo `import`
2. Lista candidatos do `<path>` (recursivo), infere stack/versão por arquivo
3. Apresenta plano de migration; usuário confirma por arquivo
4. Executa via `stack-refs-import.mjs`; regenera índice

### `/devflow stack-ref:refresh [stack] [version]`
1. Invoke `devflow:stack-refs-builder` skill em modo `refresh`
2. Sem args: re-fetcha todos com TTL vencido. Com args: alvo específico.

### `/devflow stack-ref:audit [stack]`
1. Invoke `devflow:stack-refs-builder` skill em modo `audit`
2. Valida schema, TTL, claims-coverage de todos os stack-refs
```

- [ ] **Step 10.3: Atualizar texto de help**

Localizar o bloco `### \`/devflow help\`` e adicionar à seção `COMMANDS`:

```
  /devflow stack-ref:new <s> <v>   Create a new stack-ref via fetch
  /devflow stack-ref:import <p>    Import from external collection (manual)
  /devflow stack-ref:refresh       Refresh stale stack-refs
  /devflow stack-ref:audit         Audit stack-refs schema/TTL/claims
```

- [ ] **Step 10.4: Commit**

```bash
git add commands/devflow.md
git commit -m "feat(grounding): wire /devflow stack-ref:* commands to stack-refs-builder"
```

---

## Task 11: E2E scenario — confabulated ADR

**Files:**
- Create: `tests/validation/test-version-grounding-e2e.mjs`

**Agent:** test-writer

- [ ] **Step 11.1: Escrever teste e2e falho**

`tests/validation/test-version-grounding-e2e.mjs`:
```javascript
// E2E — full happy path + confabulation rejection scenario
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupProject() {
  const root = mkdtempSync(join(tmpdir(), 'grounding-e2e-'));
  mkdirSync(join(root, '.context/docs/adrs'), { recursive: true });
  mkdirSync(join(root, '.context/docs/stack-refs/typescript'), { recursive: true });
  return root;
}

test('E2E happy path: ADR com stack-ref válido passa Check 13', () => {
  const root = setupProject();
  try {
    // Stack-ref com claim verified
    writeFileSync(join(root, '.context/docs/stack-refs/typescript/5.9.md'), `---
type: stack-ref
name: typescript-5.9
description: TS 5.9 ref
scaffoldVersion: "2.0.0"
stack: typescript
version: "5.9"
schema_version: "1.0"
fetched: 2026-04-28
ttl_until: 2026-07-28
sources: [{ url: https://example.com, title: src, fetched_status: 200 }]
adr_refs: [001-ts-strict-v1.0.0.md]
status: complete
---
# TypeScript 5.9
## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
| \`--erasableSyntaxOnly estável em 5.9\` | https://example.com | verified |
`);

    // ADR válido
    writeFileSync(join(root, '.context/docs/adrs/001-ts-strict-v1.0.0.md'), `---
type: adr
name: ts-strict
description: TS strict
scope: project
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: 2026-04-28
version_grounding: cached
stack_ref: docs/stack-refs/typescript/5.9.md
---

# ADR — TS strict
## Contexto
A.

## Decisão
B.

## Alternativas Consideradas
- **A1** — ruim
- **A2** — pior
- **A3** ✓ — escolhida

## Consequências
**Positivas**
- p

**Negativas**
- n

**Riscos aceitos**
- r

## Guardrails
- SEMPRE x
- NUNCA y
- QUANDO a, ENTÃO b

## Enforcement
- [ ] check

## Evidências / Anexos
**Fontes oficiais:** [TS](https://www.typescriptlang.org/)

\`\`\`ts
1
\`\`\`
`);

    const result = JSON.parse(
      execFileSync('node', [
        'scripts/adr-audit.mjs',
        join(root, '.context/docs/adrs/001-ts-strict-v1.0.0.md'),
        '--format=json',
        '--enforce-version-grounding',
      ], { encoding: 'utf-8' }),
    );

    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS');
    assert.equal(result.summary.fix_interview, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('E2E rejection: ADR com claim sem stack-ref falha Check 13 e bloqueia gate', () => {
  const root = setupProject();
  try {
    // ADR confabulado: stack_version declarado, mas grounding=unverified
    writeFileSync(join(root, '.context/docs/adrs/002-ts-confab-v1.0.0.md'), `---
type: adr
name: ts-confab
description: TS com claim confabulado
scope: project
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: 2026-04-28
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: unverified
stack_ref: null
---

# ADR — TS feature inventada
## Contexto
TS 5.9 tem feature X.

## Decisão
Usar X.

## Alternativas Consideradas
- **A** — ruim
- **B** ✓ — escolhida
- **C** — pior

## Consequências
**Positivas**
- ok

**Negativas**
- ok

**Riscos aceitos**
- ok

## Guardrails
- SEMPRE u
- NUNCA v
- QUANDO a, ENTÃO b

## Enforcement
- [ ] check

## Evidências / Anexos
**Fontes oficiais:** [TS](https://www.typescriptlang.org/)

\`\`\`ts
1
\`\`\`
`);

    let exitCode = 0;
    try {
      execFileSync('node', [
        'scripts/adr-audit.mjs',
        join(root, '.context/docs/adrs/002-ts-confab-v1.0.0.md'),
        '--enforce-gate',
        '--enforce-version-grounding',
      ], { encoding: 'utf-8' });
    } catch (e) {
      exitCode = e.status;
    }
    assert.equal(exitCode, 1, 'gate deve bloquear (exit 1) com Check 13 FIX-INTERVIEW');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('E2E backward compat: ADRs 001/002 reais continuam passando sem flag', () => {
  // ADR 001 e 002 do projeto não têm stack_version → Check 13 não roda sem flag
  const result1 = JSON.parse(
    execFileSync('node', [
      'scripts/adr-audit.mjs',
      '.context/docs/adrs/001-tdd-python-v1.0.0.md',
      '--format=json',
    ], { encoding: 'utf-8' }),
  );
  assert.equal(result1.summary.fix_interview, 0, 'ADR 001 deve passar todos os 12 checks');
  assert.equal(result1.checks.find((c) => c.id === 13), undefined, 'Check 13 ausente sem flag');

  const result2 = JSON.parse(
    execFileSync('node', [
      'scripts/adr-audit.mjs',
      '.context/docs/adrs/002-code-review-v1.0.0.md',
      '--format=json',
    ], { encoding: 'utf-8' }),
  );
  assert.equal(result2.summary.fix_interview, 0);
});

test('E2E backward compat com flag: ADRs reais passam Check 13 como n/a', () => {
  // 001 = python sem stack_version, 002 = universal — ambos n/a → PASS
  for (const adr of ['001-tdd-python-v1.0.0.md', '002-code-review-v1.0.0.md']) {
    const result = JSON.parse(
      execFileSync('node', [
        'scripts/adr-audit.mjs',
        `.context/docs/adrs/${adr}`,
        '--format=json',
        '--enforce-version-grounding',
      ], { encoding: 'utf-8' }),
    );
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS', `${adr} Check 13 com flag: ${c13?.diagnosis}`);
  }
});
```

- [ ] **Step 11.2: Rodar e ver passar (impl já existe das tasks anteriores)**

```bash
node --test tests/validation/test-version-grounding-e2e.mjs
```
Esperado: 4/4 PASS.

- [ ] **Step 11.3: Rodar suite completa de validação**

```bash
node --test tests/validation/test-source-map.mjs tests/validation/test-stack-refs-lib.mjs tests/validation/test-adr-verify-version.mjs tests/validation/test-stack-refs-update-index.mjs tests/validation/test-stack-refs-import.mjs tests/validation/test-adr-audit-check13.mjs tests/validation/test-version-grounding-e2e.mjs tests/validation/test-adr-audit.mjs
```
Esperado: TODOS os tests passam (incluindo legacy do adr-audit).

- [ ] **Step 11.4: Commit**

```bash
git add tests/validation/test-version-grounding-e2e.mjs
git commit -m "test(grounding): add e2e scenarios (happy + confabulation + backward compat)"
```

---

## Task 12: Code review pass

**Agent:** code-reviewer

- [ ] **Step 12.1: Dispatch code-reviewer agent via subagent**

Subagente carrega `.context/agents/code-reviewer.md` e revisa contra:

1. **Determinismo CI** — `adr-audit.mjs --enforce-gate --enforce-version-grounding` produz exit code estável em CI sem rede (stack-refs já commitados)
2. **Zero deps** — nenhum `import` externo a `node:*` em `scripts/lib/` e `scripts/*.mjs`
3. **CLAUDE_PLUGIN_ROOT** — todas as invocações de scripts no SKILL.md usam `${CLAUDE_PLUGIN_ROOT}` (Hard Rule preflight do adr-builder)
4. **Backward compat** — ADRs existentes (001, 002) continuam passando, com e sem flag
5. **Mode compatibility** — feature funciona em Full/Lite/Minimal (sem dependência do MCP dotcontext)
6. **Spec coverage** — cada item da seção 13 (Critérios de Sucesso) tem teste correspondente
7. **Path safety** — nenhum `..` nem absolute path inseguro em writes
8. **Anti-confabulação** — prompt de calibração na `references/version-grounding.md` é explícito

- [ ] **Step 12.2: Verificar versão bumpada**

Editar `.claude-plugin/plugin.json` bump de versão (semver minor pois é feature):

Antes (de exemplo): `"version": "0.13.3"`
Depois: `"version": "0.14.0"`

```bash
node scripts/bump-version.sh minor
```

(Se a util `bump-version.sh` não suporta `minor`, edição manual é OK desde que consistente com README.md.)

- [ ] **Step 12.3: Commit final + tag de feature**

```bash
git add -p  # revisar staging
git commit -m "feat(grounding): version grounding + stack-refs system v0.14.0

- Add Check 13 (opt-in) to adr-audit with version_verified/grounding/stack_ref validation
- Add scripts/lib/source-map.mjs (registry + release-note URL lookups)
- Add scripts/lib/stack-refs.mjs (I/O, schema, freshness, claims extraction)
- Add scripts/adr-verify-version.mjs (registry-based existence check)
- Add scripts/stack-refs-update-index.mjs (README index generator)
- Add scripts/stack-refs-import.mjs (manual importer, run separately)
- Add skills/stack-refs-builder/ (NEW/IMPORT/REFRESH/AUDIT modes)
- Add skills/adr-builder/references/version-grounding.md (8-step procedure)
- Modify skills/adr-builder/SKILL.md (Step 4.5/A1.5 + Hard Rule 13)
- Modify skills/adr-builder/assets/TEMPLATE-ADR.md (4 new frontmatter fields)
- Modify commands/devflow.md (route /devflow stack-ref:*)

Backward compat: existing ADRs (001 python, 002 universal) pass without changes.
CI determinism: stack-refs are committed; --enforce-gate works without network.
"
```

---

## Self-review

### Cobertura da spec

| Seção da spec | Tarefa(s) | OK? |
|---|---|---|
| §3.3 Novos artefatos | Tasks 1-4, 8, 9 | ✓ |
| §3.4 Mudanças em existentes | Tasks 5, 6, 7, 10 | ✓ |
| §4.1 Frontmatter ADR (4 campos) | Task 5 | ✓ |
| §4.2 Frontmatter stack-ref | Task 2, 8 | ✓ |
| §5.1 CREATE Step 4.5 (9 sub-passos) | Task 7 + references/version-grounding.md | ✓ |
| §5.2 AUDIT Step A1.5 | Task 7 | ✓ |
| §5.3 Importer (preparado, manual) | Task 9 | ✓ |
| §6.1-6.2 Source mapping | Task 1 | ✓ |
| §7 Falhas e degradação | Tasks 3, 6 (testes cobrem offline, fail, n/a) | ✓ |
| §8 Hard Rule 13 | Task 7 | ✓ |
| §9 Migração ADRs existentes | Task 11 (E2E backward compat) | ✓ |
| §10 Comandos /devflow stack-ref:* | Task 10 | ✓ |
| §13 Critérios de sucesso (7) | Task 11 (E2E + backward compat) | ✓ |

Sem gaps.

### Placeholder scan

- Nenhum "TBD" / "TODO" / "implement later" / "fill in details" no plano
- Cada step de código tem o código completo (não "ver Task X")
- Comandos bash têm o comando completo, não pseudo-bash
- Cada teste tem o nome do método + assertions concretas

### Type/signature consistency

- `verifyVersion({ stack, version, fetch })` — assinatura idêntica em CLI e teste mock
- `parseStackRef`, `validateSchema`, `isFresh`, `extractClaims`, `writeStackRef`, `resolvePath` — exportados consistentemente em Task 2 e usados em Tasks 4, 6, 9
- `inferStackAndVersion`, `importFile` — exportados em Task 9, usados pelo SKILL Step I4
- `getRegistry`, `getReleaseNoteUrl`, `isStackMapped`, `listMappedStacks` — exportados em Task 1, usados em Tasks 3 e 8

Sem inconsistências.

---

## Execução

Plan completo. Duas opções de execução:

**1. Subagent-Driven (recomendado)** — dispatch um subagent fresh por Task, review entre tasks via two-stage review.

**2. Inline Execution** — executa tasks nesta sessão usando `superpowers:executing-plans`, com checkpoints para review.

Qual abordagem? Após sua resposta, sigo para a fase R (Review) do PREVC para validar este plano antes da execução.
