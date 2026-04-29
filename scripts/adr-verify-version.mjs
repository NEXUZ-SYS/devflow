#!/usr/bin/env node
// adr-verify-version — verifica existência da versão no registry público
// Usage: node scripts/adr-verify-version.mjs --stack=<x> --version=<y> [--format=json|pretty]
// Saída JSON: { status: pass|fail|unknown|offline, resolved?: string, reason?: string }

import { getRegistry } from './lib/source-map.mjs';

const FETCH_TIMEOUT_MS = 10_000;

const args = process.argv.slice(2);
const flags = parseFlags(args);

if (import.meta.url === `file://${process.argv[1]}`) {
  // CLI mode — apenas quando invocado diretamente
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
    const parts = [result.status];
    if (result.resolved) parts.push(`→ ${result.resolved}`);
    if (result.reason) parts.push(`(${result.reason})`);
    console.log(parts.join(' '));
  }
  if (result.status === 'fail') process.exit(1);
  process.exit(0);
}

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
  let m;
  if ((m = spec.match(/^\^(\d+)\.(\d+)$/))) {
    return { kind: 'caret', major: +m[1], minor: +m[2] };
  }
  if ((m = spec.match(/^(\d+)\.(\d+)\.x$/))) {
    return { kind: 'minor-wildcard', major: +m[1], minor: +m[2] };
  }
  if ((m = spec.match(/^(\d+)\.x$/))) {
    return { kind: 'major-wildcard', major: +m[1] };
  }
  if ((m = spec.match(/^(\d+)\.(\d+)\.(\d+)$/))) {
    return { kind: 'exact', value: spec };
  }
  if ((m = spec.match(/^(\d+)\.(\d+)$/))) {
    // 5.9 → tratado como minor-wildcard
    return { kind: 'minor-wildcard', major: +m[1], minor: +m[2] };
  }
  return null;
}

function satisfiesSpec(version, spec) {
  const parts = version.split('.').map((p) => parseInt(p, 10));
  if (parts.some(Number.isNaN)) return false;
  const [maj, min] = parts;
  switch (spec.kind) {
    case 'exact':
      return version === spec.value;
    case 'minor-wildcard':
      return maj === spec.major && min === spec.minor;
    case 'major-wildcard':
      return maj === spec.major;
    case 'caret':
      // ^5.9 = 5.9.0 a 5.x.x (mesma major, min >= spec.minor)
      return maj === spec.major && min >= spec.minor;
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
