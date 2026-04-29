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
