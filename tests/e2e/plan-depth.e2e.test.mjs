// tests/e2e/plan-depth.e2e.test.mjs — CLI plan-depth-decision.mjs via subprocess real.
// describe('plan-depth-decision CLI') é criado aqui; as Tasks 4 e 5 acrescentam blocos
// describe próprios neste mesmo arquivo — helpers ficam locais e simples de propósito.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';

const CLI = resolve(import.meta.dirname, '../../scripts/plan-depth-decision.mjs');
const CHECK_CLI = resolve(import.meta.dirname, '../../scripts/plan-depth-check.mjs');
const CONFIG_CLI = resolve(import.meta.dirname, '../../scripts/lib/devflow-config.mjs');

function run(args, input = '') {
  return spawnSync('node', [CLI, ...args], { input, encoding: 'utf8' });
}

describe('plan-depth-decision CLI', () => {
  test('decide imprime JSON', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.level, 'completo');
  });

  test('flag ausente sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
    ]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /blocked-by-gate/);
  });

  test('flag digitada errado sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical=true',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 2);
  });

  test('flag repetida sai com 2', () => {
    const r = run([
      'decide',
      '--touches-critical-guardrail=true',
      '--touches-critical-guardrail=false',
      '--subtle-runtime-semantics=false',
      '--defines-shared-contract=false',
      '--blocked-by-gate=false',
    ]);
    assert.equal(r.status, 2);
  });

  test('batch', () => {
    const items = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, subtleRuntimeSemantics: false, definesSharedContract: false, blockedByGate: false } },
      { task: 'Task 2', signals: { touchesCriticalGuardrail: false, subtleRuntimeSemantics: false, definesSharedContract: true, blockedByGate: false } },
    ];
    const r = run(['batch'], JSON.stringify(items));
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.length, 2);
    assert.deepEqual(out.map((o) => o.task), ['Task 1', 'Task 2']);
  });

  test('batch com chave ausente ou desconhecida sai com 2', () => {
    const missingKey = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, definesSharedContract: false, blockedByGate: false } },
    ];
    const r1 = run(['batch'], JSON.stringify(missingKey));
    assert.equal(r1.status, 2);

    const unknownKey = [
      { task: 'Task 1', signals: { touchesCriticalGuardrail: true, subtleRuntimeSemantics: false, definesSharedContract: false, blockedByGate: false, declaredCritcality: 'alta' } },
    ];
    const r2 = run(['batch'], JSON.stringify(unknownKey));
    assert.equal(r2.status, 2);
  });

  test('batch acima de 256 KiB sai com 2', () => {
    const big = 'x'.repeat(300 * 1024);
    const r = run(['batch'], big);
    assert.equal(r.status, 2);
  });

  test('subcomando ausente ou desconhecido sai com 2', () => {
    const r1 = run([]);
    assert.equal(r1.status, 2);
    const r2 = run(['foo']);
    assert.equal(r2.status, 2);
  });
});

describe('plan-depth-check CLI', () => {
  const REPO_ROOT = resolve(import.meta.dirname, '../..');
  const FIXTURES_DIR = resolve(import.meta.dirname, '../fixtures/plan-depth');
  const mkfifoAvailable = spawnSync('sh', ['-c', 'command -v mkfifo']).status === 0;

  function runCheck(args, opts = {}) {
    return spawnSync('node', [CHECK_CLI, ...args], { encoding: 'utf8', ...opts });
  }

  test('check válido sai com 0', () => {
    const r = runCheck(
      ['check', 'tests/fixtures/plan-depth/valid-adaptive.md', '--require-map', '--autonomy=supervised'],
      { cwd: REPO_ROOT },
    );
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.findings, []);
  });

  test('check com achado sai com 1', () => {
    const r = runCheck(['check', 'level-mismatch.md'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.equal(out.findings[0].code, 'LEVEL_MISMATCH');
  });

  test('require-map em legado', () => {
    const r = runCheck(['check', 'legacy.md', '--require-map'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.ok(out.findings.some((f) => f.code === 'MAP_REQUIRED'));
  });

  test('depth full', () => {
    const r = runCheck(['check', 'valid-adaptive.md', '--depth=full'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.ok(out.findings.some((f) => f.code === 'DEPTH_FULL_VIOLATION'));
  });

  test('fim da execução', () => {
    const r = runCheck(['check', 'valid-adaptive.md', '--end-of-execution'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.ok(out.findings.some((f) => f.code === 'SKETCH_AT_END_OF_EXECUTION'));
  });

  test('extract', () => {
    const r = runCheck(['extract', 'valid-adaptive.md', 'Task 3'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.startsWith('### Task 3:'));
  });

  test('extract inexistente', () => {
    const r = runCheck(['extract', 'valid-adaptive.md', 'Task 9'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /tarefa não encontrada: Task 9/);
  });

  test('blocks', () => {
    const r = runCheck(['blocks', 'valid-adaptive.md'], { cwd: FIXTURES_DIR });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.length, 2);
  });

  test('caminho fora do diretório', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-outside-'));
    const target = join(FIXTURES_DIR, 'valid-adaptive.md');
    const r = runCheck(['check', target], { cwd: dir });
    assert.equal(r.status, 2);
  });

  test('diretório irmão', () => {
    const base = mkdtempSync(join(tmpdir(), 'plan-depth-sibling-'));
    const repoDir = join(base, 'repo');
    const repoXDir = join(base, 'repo-x');
    mkdirSync(repoDir);
    mkdirSync(repoXDir);
    writeFileSync(join(repoXDir, 'plano.md'), '# Plano\n');
    const r = runCheck(['check', '../repo-x/plano.md'], { cwd: repoDir });
    assert.equal(r.status, 2);
  });

  test('symlink para fora', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-symlink-'));
    symlinkSync('/etc/hostname', join(dir, 'plano.md'));
    const r = runCheck(['check', 'plano.md'], { cwd: dir });
    assert.equal(r.status, 2);
  });

  test('FIFO não trava', { skip: mkfifoAvailable ? false : 'mkfifo indisponível' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-fifo-'));
    const fifoPath = join(dir, 'plano.md');
    const mk = spawnSync('mkfifo', [fifoPath]);
    assert.equal(mk.status, 0, mk.stderr && mk.stderr.toString());
    const r = runCheck(['check', 'plano.md'], { cwd: dir, timeout: 5000 });
    assert.equal(r.status, 2);
  });

  test('arquivo acima de 1 MiB', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-big-'));
    writeFileSync(join(dir, 'plano.md'), 'x'.repeat(1024 * 1024 + 10));
    const r = runCheck(['check', 'plano.md'], { cwd: dir });
    assert.equal(r.status, 2);
  });

  test('uso errado sai com 2', () => {
    assert.equal(runCheck([], { cwd: REPO_ROOT }).status, 2);
    assert.equal(runCheck(['check'], { cwd: FIXTURES_DIR }).status, 2);
    assert.equal(runCheck(['check', 'valid-adaptive.md', '--autonomy=robo'], { cwd: FIXTURES_DIR }).status, 2);
    assert.equal(runCheck(['check', 'valid-adaptive.md', '--foo'], { cwd: FIXTURES_DIR }).status, 2);
    assert.equal(
      runCheck(['check', 'valid-adaptive.md', '--require-map', '--require-map'], { cwd: FIXTURES_DIR }).status,
      2,
    );
    assert.equal(runCheck(['extract', 'valid-adaptive.md'], { cwd: FIXTURES_DIR }).status, 2);
    assert.equal(runCheck(['extract', 'valid-adaptive.md', 'Tarefa 1'], { cwd: FIXTURES_DIR }).status, 2);
  });
});

describe('devflow-config read-planning-depth', () => {
  function runConfig(args) {
    return spawnSync('node', [CONFIG_CLI, ...args], { encoding: 'utf8' });
  }

  function writeConfig(content) {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-config-'));
    const path = join(dir, '.devflow.yaml');
    writeFileSync(path, content);
    return path;
  }

  test('full', () => {
    const path = writeConfig('planning:\n  depth: full\n');
    const r = runConfig(['read-planning-depth', path]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'full\n');
    assert.equal(r.stderr, '');
  });

  test('desconhecido', () => {
    const path = writeConfig('planning:\n  depth: raso\n');
    const r = runConfig(['read-planning-depth', path]);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'full\n');
    assert.match(r.stderr, /aviso/);
  });

  test('arquivo ausente', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-depth-config-missing-'));
    const path = join(dir, '.devflow.yaml');
    const r = runConfig(['read-planning-depth', path]);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'adaptive\n');
  });
});
