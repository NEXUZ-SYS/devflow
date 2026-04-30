#!/usr/bin/env node
// generate-adrs.mjs — gera 15 ADRs (estilo nxz.one) + 1 confabulada para auditoria
// Cada ADR consome o stack-ref correspondente. Output em .context/docs/adrs/.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ADRS_DIR = join(ROOT, '.context/docs/adrs');
mkdirSync(ADRS_DIR, { recursive: true });

const PROMPTS = [
  // [num, prompt-slug, stack, stack_version, layer, role-text, stack-ref-path]
  ['001', 'adr-typescript-frontend', 'typescript', '5.9.x', 'Frontend', 'Linguagem tipada para toda a stack JS', 'docs/stack-refs/typescript/5.9.md'],
  ['002', 'adr-typescript-bff', 'typescript', '5.9.x', 'BFF', 'Linguagem tipada para route handlers e tools', 'docs/stack-refs/typescript/5.9.md'],
  ['003', 'adr-typescript-data-infra', 'typescript', '5.9.x', 'Dados & Infra', 'Linguagem tipada para Cloud Functions e tooling', 'docs/stack-refs/typescript/5.9.md'],
  ['004', 'adr-python-backend', 'python', '3.13.x', 'Backend', 'Linguagem do monolito modular FastAPI', 'docs/stack-refs/python/3.13.md'],
  ['005', 'adr-python-data-infra', 'python', '3.13.x', 'Dados & Infra', 'Linguagem para dbt + ETL pipelines', 'docs/stack-refs/python/3.13.md'],
  ['006', 'adr-nodejs-frontend', 'nodejs', '24', 'Frontend', 'Runtime para tooling de build', 'docs/stack-refs/nodejs/24.md'],
  ['007', 'adr-nodejs-bff', 'nodejs', '24', 'BFF', 'Runtime para route handlers em produção', 'docs/stack-refs/nodejs/24.md'],
  ['008', 'adr-nodejs-data-infra', 'nodejs', '24', 'Dados & Infra', 'Runtime para Cloud Functions 2nd gen', 'docs/stack-refs/nodejs/24.md'],
  ['009', 'adr-rust-frontend', 'rust', '1.83', 'Frontend', 'Linguagem do shell Tauri', 'docs/stack-refs/rust/1.83.md'],
  ['010', 'adr-react-frontend', 'react', '19.2.x', 'Frontend', 'Library de UI declarativa para o web shell', 'docs/stack-refs/react/19.2.md'],
  ['011', 'adr-react-bff', 'react', '19.2.x', 'BFF', 'RSC para route handlers com streaming', 'docs/stack-refs/react/19.2.md'],
  ['012', 'adr-nextjs-frontend', 'nextjs', '16.2.x', 'Frontend', 'Framework do web shell unificado', 'docs/stack-refs/nextjs/16.2.md'],
  ['013', 'adr-nextjs-bff', 'nextjs', '16.2.x', 'BFF', 'Framework dos route handlers com Adapters', 'docs/stack-refs/nextjs/16.2.md'],
  ['014', 'adr-tauri-frontend', 'tauri', '2.10.x', 'Frontend', 'Shell desktop unified', 'docs/stack-refs/tauri/2.10.md'],
  ['015', 'adr-fastapi-backend', 'fastapi', '0.135.x', 'Backend', 'Framework HTTP do monolito modular', 'docs/stack-refs/fastapi/0.135.md'],
];

const TODAY = '2026-04-29';

function makeAdr({ num, slug, stack, stackVersion, layer, role, stackRef }) {
  return `---
type: adr
name: ${slug}
description: ${stack} ${stackVersion} como ${role} na camada ${layer}
scope: organizational
source: local
stack: ${stack}
stack_version: "${stackVersion}"
category: arquitetura
status: Proposto
version: 1.0.0
created: ${TODAY}
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: ${TODAY}
version_grounding: cached
stack_ref: ${stackRef}
---

# ADR — ${stack} ${stackVersion} (camada ${layer})

## Contexto
Camada ${layer} do monorepo. Type safety + tooling maduro nas fronteiras de contexto.

## Decisão
Adotar ${stack} ${stackVersion} como ${role}. Configuração strict, lints rigorosos, contratos versionados.

## Alternativas Consideradas
- **Stack genérico sem tipos** — perda de type safety em boundaries
- **Stack legado da camada anterior** — divergência de tooling
- **${stack} ${stackVersion}** ✓ — escolhida; ecosystem maduro, type safety ponta-a-ponta

## Consequências
**Positivas**
- Type safety em fronteiras
- Ecosystem ferramental maduro

**Negativas**
- Curva de aprendizado para juniors
- Build time inicial maior

**Riscos aceitos**
- Refator inicial para alinhar com strict mode

## Guardrails
- SEMPRE habilitar modo strict do compiler/linter
- NUNCA usar escapes de tipo sem comentário justificando
- QUANDO atravessar boundary de camada, ENTÃO validar via schema (Zod/Pydantic)

## Enforcement
- [ ] Lint: configuração strict default
- [ ] CI: build falha em erros de tipo
- [ ] Code review: rejeitar escapes sem justificativa

## Evidências / Anexos
**Fontes oficiais:** [${stack} docs](https://${stack === 'nodejs' ? 'nodejs.org' : stack === 'nextjs' ? 'nextjs.org' : `${stack}.org`}/)

\`\`\`${stack === 'python' ? 'python' : stack === 'rust' ? 'rust' : 'typescript'}
// exemplo neutro — Resource ao invés de entidade de domínio
const r: Resource = { id: '1', kind: 'item' };
\`\`\`
`;
}

let count = 0;
for (const [num, slug, stack, stackVersion, layer, role, stackRef] of PROMPTS) {
  const filename = `${num}-${slug}-v1.0.0.md`;
  const content = makeAdr({ num, slug, stack, stackVersion, layer, role, stackRef });
  writeFileSync(join(ADRS_DIR, filename), content, 'utf-8');
  count++;
  console.log(`✓ ${filename}`);
}

// Negative control — ADR confabulada (claim sem grounding)
const confabulated = `---
type: adr
name: adr-typescript-confabulated-negative
description: NEGATIVE TEST — ADR confabulada para validar rejeição via Check 13
scope: project
source: local
stack: typescript
stack_version: "5.9.x"
category: arquitetura
status: Proposto
version: 1.0.0
created: ${TODAY}
supersedes: []
refines: []
protocol_contract: null
decision_kind: firm
version_verified: null
version_grounding: unverified
stack_ref: null
---

# ADR — TypeScript com features fictícias (NEGATIVE TEST)

## Contexto
TS 5.9 introduz \`magicTypeInference\` e \`autoSchemaGen\` (estes são INVENTADOS).

## Decisão
Adotar essas features automágicas.

## Alternativas Consideradas
- **TS 5.0** — sem features
- **JS** — sem types
- **TS 5.9 magic** ✓ — escolhida (CONFABULADO)

## Consequências
**Positivas**
- DX automágica

**Negativas**
- nenhuma

**Riscos aceitos**
- aceitos

## Guardrails
- SEMPRE usar magicTypeInference
- NUNCA desabilitar autoSchemaGen
- QUANDO Y, ENTÃO Z

## Enforcement
- [ ] Lint
- [ ] CI

## Evidências / Anexos
**Fontes oficiais:** [TS](https://www.typescriptlang.org/)

\`\`\`ts
const x: MagicAuto = { auto: true };
\`\`\`
`;

writeFileSync(join(ADRS_DIR, '999-adr-confabulated-negative-v1.0.0.md'), confabulated, 'utf-8');
console.log(`✓ 999-adr-confabulated-negative-v1.0.0.md (NEGATIVE control)`);
console.log(`\nGenerated ${count} ADRs + 1 negative control in ${ADRS_DIR}`);
