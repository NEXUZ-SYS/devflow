#!/usr/bin/env node
// stack-refs-update-index — gera .context/docs/stack-refs/README.md
// Usage: node scripts/stack-refs-update-index.mjs [--project=<path>]

import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseStackRef, isFresh } from './lib/stack-refs.mjs';

const args = process.argv.slice(2);
const projectArg = args.find((a) => a.startsWith('--project='));
const project = projectArg ? projectArg.slice('--project='.length) : '.';

if (import.meta.url === `file://${process.argv[1]}`) {
  const indexPath = generateIndex(join(project, '.context'));
  console.log(`stack-refs index regenerated: ${indexPath}`);
}

export function generateIndex(contextRoot, now = new Date()) {
  const refsDir = join(contextRoot, 'docs/stack-refs');
  const entries = collectStackRefs(refsDir);

  let body = '# Stack-refs do projeto\n\n';
  body += '> Índice gerado por `scripts/stack-refs-update-index.mjs` — não editar à mão.\n\n';

  if (entries.length === 0) {
    body += 'Nenhum stack-ref registrado.\n';
  } else {
    body += '## Stack-refs ativos\n\n';
    body += '| Stack | Versão | Status | Fetched | TTL | ADRs referentes | Arquivo |\n';
    body += '|---|---|---|---|---|---|---|\n';
    entries.sort((a, b) => {
      if (a.stack !== b.stack) return a.stack.localeCompare(b.stack);
      return b.version.localeCompare(a.version);
    });
    for (const e of entries) {
      const fresh = isFresh(e.fm, now) ? 'fresh' : 'stale';
      const adrList = (e.fm.adr_refs ?? []).join(', ') || '—';
      body += `| ${e.stack} | ${e.version} | ${fresh} | ${e.fm.fetched} | ${e.fm.ttl_until} | ${adrList} | [${e.relPath}](${e.relPath}) |\n`;
    }
  }

  const indexPath = join(refsDir, 'README.md');
  writeFileSync(indexPath, body, 'utf-8');
  return indexPath;
}

function collectStackRefs(dir) {
  const entries = [];
  let stackDirs;
  try {
    stackDirs = readdirSync(dir);
  } catch {
    return [];
  }
  for (const stack of stackDirs) {
    const sub = join(dir, stack);
    let stat;
    try { stat = statSync(sub); } catch { continue; }
    if (!stat.isDirectory()) continue;
    let versionFiles;
    try {
      versionFiles = readdirSync(sub).filter((f) => f.endsWith('.md') && f !== 'README.md');
    } catch { continue; }
    for (const vf of versionFiles) {
      const full = join(sub, vf);
      const content = readFileSync(full, 'utf-8');
      try {
        const { frontmatter } = parseStackRef(content);
        entries.push({
          stack: frontmatter.stack ?? stack,
          version: frontmatter.version ?? vf.replace(/\.md$/, ''),
          fm: frontmatter,
          relPath: `${stack}/${vf}`,
        });
      } catch { continue; }
    }
  }
  return entries;
}
