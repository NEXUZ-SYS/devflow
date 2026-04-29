// E2E — version grounding integration scenarios
// Combina: lib/source-map + lib/stack-refs + adr-audit Check 13 + adr-verify-version
// Validates spec §13 success criteria 1-4
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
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
sources: [https://example.com]
adr_refs: [001-ts-strict-v1.0.0.md]
status: complete
---
# TypeScript 5.9
## Claims auditáveis
| Claim | Fonte | Status |
|---|---|---|
| \`--erasableSyntaxOnly estável em 5.9\` | https://example.com | verified |
`);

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
    assert.equal(c13.status, 'PASS', c13?.diagnosis);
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

test('E2E backward compat sem flag: ADRs 001/002 reais — Check 13 ausente', () => {
  // ADR 001 e 002 do projeto: sem stack_version declarado → Check 13 não roda sem flag
  const result1 = JSON.parse(
    execFileSync('node', [
      'scripts/adr-audit.mjs',
      '.context/docs/adrs/001-tdd-python-v1.0.0.md',
      '--format=json',
    ], { encoding: 'utf-8' }),
  );
  assert.equal(result1.checks.find((c) => c.id === 13), undefined, 'Check 13 ausente sem flag');
  assert.equal(result1.checks.length, 12, '12 checks legacy preservados');

  const result2 = JSON.parse(
    execFileSync('node', [
      'scripts/adr-audit.mjs',
      '.context/docs/adrs/002-code-review-v1.0.0.md',
      '--format=json',
    ], { encoding: 'utf-8' }),
  );
  assert.equal(result2.checks.find((c) => c.id === 13), undefined);
  assert.equal(result2.checks.length, 12);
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
    assert.match(c13.diagnosis, /n\/a/);
  }
});
