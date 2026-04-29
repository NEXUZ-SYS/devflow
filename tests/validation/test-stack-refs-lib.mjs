// stack-refs lib — I/O, schema validation, freshness, claims extraction, input validation
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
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
  assert.equal(result.valid, true, `errors: ${result.errors.join('; ')}`);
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
  assert.throws(() => validateStackName('Foo'), /invalid stack/);
  assert.throws(() => validateStackName(''), /invalid stack/);
  assert.throws(() => validateStackName('1foo'), /invalid stack/);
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
      sources: ['https://example.com'],
      adrRefs: ['001-foo.md'],
      bodyMarkdown: '## Claims auditáveis\n| Claim | Fonte | Status |\n|---|---|---|\n',
      now: new Date('2026-04-28'),
    });
    const written = readFileSync(path, 'utf-8');
    assert.ok(written.includes('stack: typescript'));
    assert.ok(written.includes('version: "5.9"'));
    assert.ok(written.includes('fetched: 2026-04-28'));
    assert.ok(written.includes('ttl_until: 2026-07-27'), `expected ttl_until: 2026-07-27 in:\n${written}`);
    assert.ok(written.includes('## Claims auditáveis'));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
