// stack-refs-import — manual importer (heurísticas + path traversal protection)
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
    const result = importFile({
      sourcePath: `${FIX}nextjs.md`,
      contextRoot: join(root, '.context'),
      stack: 'nextjs',
      version: '16',
      now: new Date('2026-04-28'),
    });
    assert.ok(existsSync(result.path));
    const content = readFileSync(result.path, 'utf-8');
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
