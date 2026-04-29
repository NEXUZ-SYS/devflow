// stack-refs — I/O, schema validation, freshness check, claims extraction
// Zero deps. Mirrors patterns from adr-frontmatter/adr-graph.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parse } from './adr-frontmatter.mjs';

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
    if (!/^\|.*\|/.test(line)) continue;
    // Header (Claim | Fonte | Status) ou separator (---|---|---)
    if (/Claim/i.test(line) || /^\s*\|[\s|:-]+\|\s*$/.test(line)) {
      inTable = true;
      continue;
    }
    if (inTable) {
      const cols = line.split('|').map((c) => c.trim()).filter((c) => c.length > 0);
      if (cols.length >= 3) {
        claims.push({ claim: cols[0], source: cols[1], status: cols[2] });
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
  // resolvePath já valida stack/version
  const path = resolvePath(stack, version, root);
  mkdirSync(dirname(path), { recursive: true });

  const fetched = formatDate(now);
  const ttlDate = new Date(now);
  ttlDate.setUTCDate(ttlDate.getUTCDate() + TTL_DAYS);
  const ttl_until = formatDate(ttlDate);

  // Geração inline do frontmatter — controle preciso sobre quoting de version-like fields.
  // adr-frontmatter parser aceita ambos formatos (quoted/unquoted); preferimos quoted
  // para clareza (5.9 sem quotes pode ser interpretado como number por outros parsers).
  const fmLines = [
    '---',
    'type: stack-ref',
    `name: ${stack}-${version}`,
    `description: Referência técnica ${stack} ${version}`,
    'scaffoldVersion: "2.0.0"',
    `stack: ${stack}`,
    `version: "${version}"`,
    'schema_version: "1.0"',
    `fetched: ${fetched}`,
    `ttl_until: ${ttl_until}`,
    `sources: [${sources.join(', ')}]`,
    `adr_refs: [${adrRefs.join(', ')}]`,
    `status: ${status}`,
    '---',
    '',
  ];
  const content = fmLines.join('\n') + bodyMarkdown;
  writeFileSync(path, content, 'utf-8');
  return path;
}

function formatDate(d) {
  // Use UTC para consistência: new Date('YYYY-MM-DD') parseia como UTC midnight,
  // mas getDate/getMonth retornam local time — em timezones != UTC produz off-by-one.
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
