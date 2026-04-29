// Check 13 — version grounding (opt-in via --enforce-version-grounding)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FIX = './tests/validation/fixtures/adr-grounding/';

function setupProject(adrFix, opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check13-'));
  mkdirSync(join(root, '.context/docs/adrs'), { recursive: true });
  mkdirSync(join(root, '.context/docs/stack-refs/typescript'), { recursive: true });

  copyFileSync(`${FIX}${adrFix}`, join(root, '.context/docs/adrs', adrFix));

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
    assert.equal(c13.status, 'PASS', c13?.diagnosis);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: FIX-INTERVIEW para confabulado (grounding=unverified, sem stack_ref)', () => {
  const { root, adrPath } = setupProject('invalid-confabulated.md');
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'FIX-INTERVIEW', c13?.diagnosis);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Check 13: PASS (n/a) para stack=universal', () => {
  const { root, adrPath } = setupProject('valid-na-universal.md');
  try {
    const result = runAudit(adrPath, '--enforce-version-grounding');
    const c13 = result.checks.find((c) => c.id === 13);
    assert.equal(c13.status, 'PASS', c13?.diagnosis);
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
    assert.equal(c13.status, 'PASS', c13?.diagnosis);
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
