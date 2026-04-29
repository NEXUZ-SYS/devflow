#!/usr/bin/env node
// stack-refs-import — importer manual de coleção externa de docs para stack-refs
// Usage: node scripts/stack-refs-import.mjs --source=<file> --stack=<x> --version=<y> [--project=.] [--strategy=skip|replace]

import { readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { writeStackRef, validateStackName, validateVersion } from './lib/stack-refs.mjs';

const args = process.argv.slice(2);
const flags = parseFlags(args);

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!flags.source || !flags.stack || !flags.version) {
    console.error('Usage: stack-refs-import.mjs --source=<file> --stack=<x> --version=<y> [--project=.] [--strategy=skip|replace]');
    process.exit(2);
  }
  const project = flags.project || '.';
  try {
    const result = importFile({
      sourcePath: flags.source,
      contextRoot: join(project, '.context'),
      stack: flags.stack,
      version: flags.version,
      strategy: flags.strategy || 'skip',
    });
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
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

export function inferStackAndVersion(filename, content) {
  // Tentativa 1: filename com -v<N> ou -<N> no final (ex: vercel-ai-sdk-v6.md)
  let m = filename.match(/^(.+?)-v?(\d+(?:\.\d+)?)\.md$/i);
  if (m) {
    return { stack: m[1].toLowerCase(), version: m[2], confidence: 0.85 };
  }
  // Tentativa 2: h1 do corpo "# Next.js 16 — ..."
  const h1 = content.match(/^#\s+(.+?)\s+(\d+(?:\.\d+)?)\b/m);
  if (h1) {
    return { stack: normalizeStack(h1[1]), version: h1[2], confidence: 0.8 };
  }
  // Tentativa 3: regex no corpo
  const baseFromName = filename.replace(/\.md$/, '').toLowerCase();
  const bodyVer = content.match(/\b(\d+(?:\.\d+)?)\.x\b/);
  if (bodyVer) {
    return { stack: baseFromName, version: bodyVer[1], confidence: 0.6 };
  }
  return { stack: baseFromName, version: 'unknown', confidence: 0.3 };
}

function normalizeStack(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/^next-?js$/, 'nextjs')
    .replace(/^vercel-ai-sdk.*$/, 'vercel-ai-sdk');
}

export function importFile({
  sourcePath,
  contextRoot,
  stack,
  version,
  strategy = 'skip',
  now = new Date(),
}) {
  // Validar stack/version ANTES de qualquer I/O — defesa contra path traversal
  validateStackName(stack);
  validateVersion(version);

  const sourceContent = readFileSync(sourcePath, 'utf-8');

  // Strip existing frontmatter from source if present
  const body = stripFrontmatter(sourceContent);

  // Augment with required "## Claims auditáveis" section if missing
  const finalBody = body.includes('## Claims auditáveis')
    ? body
    : body.trimEnd() + '\n\n## Claims auditáveis\n\n| Claim | Fonte | Status |\n|---|---|---|\n';

  const targetPath = join(contextRoot, 'docs/stack-refs', stack, `${version}.md`);
  const targetExists = existsSync(targetPath);
  if (targetExists && strategy === 'skip') {
    return { action: 'skipped', path: targetPath, reason: 'target exists, strategy=skip' };
  }

  const written = writeStackRef({
    root: contextRoot,
    stack,
    version,
    sources: [`imported://${basename(sourcePath)}`],
    adrRefs: [],
    bodyMarkdown: finalBody,
    now,
    status: 'imported',
  });

  return { action: targetExists ? 'replaced' : 'created', path: written };
}

function stripFrontmatter(content) {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return content;
  return content.slice(end + 4).replace(/^\n+/, '');
}
