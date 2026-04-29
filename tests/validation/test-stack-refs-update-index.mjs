// stack-refs-update-index — README index generator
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
    assert.ok(content.includes('stale'));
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
