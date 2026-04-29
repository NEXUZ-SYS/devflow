// adr-verify-version — registry verification + semver matching + timeout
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
  const fakeFetch = async () => ({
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

test('CLI: prints JSON when --format=json (universal=unknown, no network needed)', () => {
  const output = execFileSync(
    'node',
    ['scripts/adr-verify-version.mjs', '--stack=universal', '--version=any', '--format=json'],
    { encoding: 'utf-8' },
  );
  const parsed = JSON.parse(output);
  assert.equal(parsed.status, 'unknown');
});
