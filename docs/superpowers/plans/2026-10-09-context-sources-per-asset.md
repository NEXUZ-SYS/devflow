# Fontes de contexto por escopo, importadas por asset — Plano de implementação (rev. 2)

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans. Passos usam checkbox (`- [ ]`).

> **DevFlow workflow:** `context-engineering-nxz` | **Escala:** LARGE | **Fase:** R→E

**Goal:** o DevFlow lê repositórios git de contexto DDC por escopo (company, team, project, user),
mescla por precedência e importa cada doc para o asset do motor existente — knowledge, Standard
ou skill do dotcontext — escrevendo **só no `.context/`**.

**Architecture:** `context-sources` valida, busca por git (sem checkout) e trava; `context-merge`
mescla escopos (`user` aditivo); `context-assets` classifica; `context-import` renderiza no
formato de cada motor e aplica com procedência; CLI `scripts/devflow-context.mjs`. A entrega ao
Claude Code continua com os motores existentes (knowledge-loader, standards, `sync exportSkills`
do dotcontext).

**Tech Stack:** Node ESM sem dependências, `node:test`, `git` CLI.

**Agents:** `documentation-writer` (Task 0 ADR), `backend-specialist` (Tasks 1–7), `test-writer`
(Task 8), `security-auditor` (revisão de 3 e 7), `documentation-writer` (Task 9).

**Spec:** `docs/superpowers/specs/2026-10-09-context-sources-per-asset-design.md` (rev. 2)

`requiredSignals: [unit, e2e, lint]`

## Global Constraints

- O importador escreve só sob `.context/` (e no `.git/info/exclude` para `user`). Nunca em `.claude/` nem no `CLAUDE.md`.
- Precedência `company` < `team` < `project`; `user` só **adiciona** caminho que nenhum outro escopo tem.
- Validação de fonte: ver spec §7.2 (sem credencial em URL `https`, `path` sem `..`/espaço/`#` e diferente de `.context`).
- Comentário inline YAML (`\s+#.*$`) removido antes do parse (ADR-011).
- `git` só por `execFile`, `-c protocol.ext.allow=never -c protocol.fd.allow=never -c core.hooksPath=/dev/null -c core.fsmonitor=false`, `--` antes dos posicionais, `clone --no-local`, env sem `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_OBJECT_DIRECTORY`/`GIT_ALTERNATE_OBJECT_DIRECTORIES`/`GIT_COMMON_DIR`/`GIT_NAMESPACE`.
- Só blobs regulares `.md` e `asset-map.yaml`; caminho com caractere de controle é ignorado e reportado.
- Std existente (default, perfil ou projeto não-importado) **nunca** é criado, alterado ou sobrescrito pelo importador.
- Orçamentos: std ≤ 6.000 caracteres; knowledge `always` ≤ 6.000 (acima → `on-demand` + `needs-digest`); skill ≤ 500 linhas; `description` ≤ 250 caracteres sem `"`, `\` ou controle.
- Linha que começa com `@` e não aponta para `.context/` é neutralizada entre crases.
- Digest só vale se o escopo dele for igual ou mais específico que o do doc (e `user` só para doc `user`).
- Arquivos: manifesto `.context/.context-import.json`; manifesto local `.context/.context-import.local.json`; lock `.context/context-sources.lock.json`.
- Saída do CLI: 0 ok; 2 config inválida; 3 fonte indisponível sem cache.
- `scripts/lib/devflow-config.mjs` segue sem `node:path`.
- Nada do repositório de referência (nome, URL, conteúdo) entra no repositório.

## Review Focus

1. **Doc do `team` com digest só na `company`:** o corpo é o doc do `team`, nunca o digest antigo — Task 7.
2. **Std default coberto** (`security` → `std-security` com linter): continua default e com linter depois do sync — Task 8 (integração com `loadStandardsMerged`).
3. **Config com comentário inline** (o exemplo do spec): `ref`/`path` limpos — Task 1.
4. **Offline com cache compartilhado:** usa o SHA do lock, não a ponta que outro projeto buscou — Task 8.
5. **Fonte com `@.env` no conteúdo e nome de arquivo com `\n`:** neutralizado/ignorado e reportado — Tasks 3 e 6.

---

## Mapa de arquivos

| Arquivo | Ação |
|---|---|
| `.context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md` | criar (Task 0) |
| `.context/engineering/adrs/006-context-layer-knowledge-ddc-*.md` | evolve minor (Task 0) |
| `scripts/lib/devflow-config.mjs` | `stripYamlComments`, `readContextSources` (Task 1) |
| `scripts/lib/context-paths.mjs` | exportar `KNOWLEDGE_LAYERS`, `ENGINEERING_SUBSYSTEMS` (Task 4) |
| `scripts/lib/context-sources.mjs` | criar (Tasks 2–3) |
| `scripts/lib/context-merge.mjs` | criar (Task 4) |
| `assets/context/asset-map.yaml`, `scripts/lib/context-assets.mjs` | criar (Task 5) |
| `scripts/lib/context-import.mjs` | criar (Tasks 6–7) |
| `scripts/devflow-context.mjs` | criar (Task 8) |
| `tests/lib/test-devflow-config-context.mjs`, `tests/lib/test-context-sources.mjs`, `tests/lib/test-context-sources-git.mjs`, `tests/lib/test-context-merge.mjs`, `tests/lib/test-context-assets.mjs`, `tests/lib/test-context-import-render.mjs`, `tests/lib/test-context-import-apply.mjs`, `tests/e2e/context-sources.e2e.test.mjs` | criar |
| `docs/context-sources.md`, `README.md`, `CHANGELOG.md`, `skills/context-sync/SKILL.md`, `skills/project-init/SKILL.md` | Task 9 |

---

### Task 0: ADR antes do código

**Agente:** documentation-writer · **Tests:** `adr-audit`

- [ ] **Step 1:** `node scripts/adr-audit.mjs .context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md` → falha (arquivo não existe).
- [ ] **Step 2:** escrever a ADR-018 pelo `skills/adr-builder/assets/TEMPLATE-ADR.md` (`name: context-sources-per-asset`, `scope: organizational`, `stack: universal`, `category: arquitetura`, `status: Aprovado`, `version: 1.0.0`, `refines: ["context-layer-knowledge-ddc"]`, `summary` em ≤ 240 caracteres). Guardrails:
  - SEMPRE ler fontes de contexto só por `context-sources.mjs`; NUNCA executar arquivo de uma fonte.
  - SEMPRE importar para `.context/` no formato do motor dono do asset; NUNCA escrever em `.claude/` ou no `CLAUDE.md` (são do export do dotcontext).
  - NUNCA criar, alterar ou sobrescrever um Standard existente a partir de uma fonte; QUANDO a regra já tiver std ENTÃO importar só o doc como knowledge relacionado.
  - NUNCA sobrescrever arquivo fora do manifesto de importação nem arquivo editado localmente; órfão só sai com `--prune` e se intocado.
  - QUANDO uma linha importada começar com `@` fora de `.context/` ENTÃO neutralizar e reportar.
  - SEMPRE manter `user` aditivo e fora do git (`.git/info/exclude`).
  - SEMPRE usar o SHA do lock quando sem rede.
- [ ] **Step 3:** `node scripts/adr-evolve.mjs .context/engineering/adrs/006-context-layer-knowledge-ddc-v1.0.0.md --kind=minor` (sem `--apply` para ver o plano, depois com `--apply`) e acrescentar na 006 dois guardrails: "QUANDO o doc chegar por fonte de contexto (ADR-018) ENTÃO é espelho com procedência; autoria nova continua pelo curador" e "QUANDO o importador da ADR-018 criar skill ENTÃO é em `.context/skills/` no formato do dotcontext, nunca sobrescrevendo skill que não importou".
- [ ] **Step 4:** `adr-audit` passa nas duas; atualizar o índice `README.md` das ADRs (`node scripts/adr-update-index.mjs` se aplicável).
- [ ] **Step 5:** commit `docs(adr): ADR-018 fontes de contexto por asset e emenda na ADR-006`.

---

### Task 1: `readContextSources` com comentário inline

**Agente:** backend-specialist · **Tests:** unit

**Files:** `scripts/lib/devflow-config.mjs`, `tests/lib/test-devflow-config-context.mjs`

**Interfaces — Produces:** `stripYamlComments(text) → string`, `readContextSources(src) → object[]`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-devflow-config-context.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readContextSources, stripYamlComments } from "../../scripts/lib/devflow-config.mjs";

const SPEC_EXAMPLE = `git:
  strategy: branch-flow

context:
  sources:
    - scope: company
      repo: https://example.com/org/ctx.git
      ref: v2026.10          # tag ou SHA recomendado; branch é aceito
      path: .contexts        # raiz DDC dentro do repositório
    # comentário de linha inteira
    - scope: project
      path: .contexts        # SSOT do próprio projeto, sem repo

mempalace:
  enabled: true
`;

test("lê context.sources removendo comentários inline (exemplo literal do spec)", () => {
  assert.deepEqual(readContextSources(SPEC_EXAMPLE), [
    { scope: "company", repo: "https://example.com/org/ctx.git", ref: "v2026.10", path: ".contexts" },
    { scope: "project", path: ".contexts" },
  ]);
});

test("stripYamlComments preserva indentação e remove linha só de comentário", () => {
  assert.equal(stripYamlComments("a:\n  b: 1   # x\n  # y\n  c: 2\n"), "a:\n  b: 1\n\n  c: 2\n");
});

test("sem bloco, sources inválido ou itens não-objeto", () => {
  assert.deepEqual(readContextSources("git:\n  strategy: x\n"), []);
  assert.deepEqual(readContextSources("context:\n  sources: abc\n"), []);
  assert.deepEqual(readContextSources("context:\n  sources:\n    - abc\n    - scope: team\n      repo: /x\n"), [{ scope: "team", repo: "/x" }]);
  assert.deepEqual(readContextSources(undefined), []);
});
```

- [ ] **Step 2:** `node --test tests/lib/test-devflow-config-context.mjs` → FAIL.
- [ ] **Step 3: implementação** — import `dedentBlock` de `./yaml-block.mjs` e, ao fim do arquivo:

```js
/** Remove comentário de linha inteira e comentário inline (`\s+#…`), preservando a indentação (ADR-011). */
export function stripYamlComments(text) {
  return normalizeNewlines(text ?? "")
    .split("\n")
    .map((line) => (/^\s*#/.test(line) ? "" : line.replace(/\s+#.*$/, "")))
    .join("\n");
}

/**
 * `context.sources` — fontes de contexto por escopo (spec 2026-10-09 §7.2).
 * Lista crua; a validação é do context-sources.mjs. Ausente ou malformado → [].
 */
export function readContextSources(src) {
  const block = namedBlock(stripYamlComments(src), "context");
  if (!block.length) return [];
  try {
    const data = parseYaml(dedentBlock(block));
    const list = Array.isArray(data?.sources) ? data.sources : [];
    return list.filter((s) => s && typeof s === "object" && !Array.isArray(s));
  } catch {
    return [];
  }
}
```

- [ ] **Step 4:** teste novo + `tests/lib/devflow-config-pure.test.mjs` + `tests/lib/devflow-config.test.mjs` → PASS.
- [ ] **Step 5:** commit `feat(context): ler context.sources no parser único`.

---

### Task 2: validação de fonte e config do usuário

**Agente:** backend-specialist · **Tests:** unit

**Files:** `scripts/lib/context-sources.mjs`, `tests/lib/test-context-sources.mjs`

**Interfaces — Produces:** `SCOPES`, `PRECEDENCE`, `MAX_DOC_BYTES`, `MAX_DOCS`, `validateSource(raw, {origin}) → {ok, source:{scope, repo|null, ref|null, path}} | {ok:false, reason}`, `readUserSources(home) → object[]`, `wantedFile(path)`, `unsafePath(path) → boolean`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-sources.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateSource, readUserSources, PRECEDENCE, wantedFile, unsafePath } from "../../scripts/lib/context-sources.mjs";

test("precedência company < team < user < project", () => {
  assert.ok(PRECEDENCE.company < PRECEDENCE.team && PRECEDENCE.team < PRECEDENCE.user && PRECEDENCE.user < PRECEDENCE.project);
});

test("fonte válida com path default .contexts", () => {
  assert.deepEqual(validateSource({ scope: "company", repo: "https://example.com/o/r.git", ref: "v2026.10" }), {
    ok: true, source: { scope: "company", repo: "https://example.com/o/r.git", ref: "v2026.10", path: ".contexts" },
  });
  for (const repo of ["ssh://git@example.com/o/r.git", "git@example.com:o/r.git", "/srv/ctx.git"]) {
    assert.equal(validateSource({ scope: "team", repo }).ok, true, repo);
  }
});

test("recusa repo perigoso ou com credencial", () => {
  for (const repo of ["--upload-pack=touch /tmp/x", "ext::sh -c id", "fd::3", "https://e.com/a b", "http://e.com/r.git",
    "relative/path", "https://user:tok@e.com/r.git", "https://tok@e.com/r.git"]) {
    const v = validateSource({ scope: "company", repo });
    assert.equal(v.ok, false, repo);
    assert.match(v.reason, /repo inválido/);
  }
});

test("recusa ref perigoso", () => {
  for (const ref of ["-x", "a..b", "a b", "$(id)"]) assert.equal(validateSource({ scope: "company", repo: "/r.git", ref }).ok, false, ref);
});

test("recusa path absoluto, com .., espaço, # ou igual ao destino .context", () => {
  for (const path of ["/etc", "../x", "a/../../b", "a\\b", "", ".contexts  # x", "a b", ".context", ".context/business", "./.context/"]) {
    assert.equal(validateSource({ scope: "project", path }).ok, false, JSON.stringify(path));
  }
  assert.equal(validateSource({ scope: "project", path: "./.contexts/" }).source.path, ".contexts");
  assert.equal(validateSource({ scope: "company", repo: "/r.git", path: "." }).source.path, ".");
});

test("regras de escopo por origem", () => {
  assert.match(validateSource({ scope: "org", repo: "/r" }).reason, /scope inválido/);
  assert.match(validateSource({ scope: "company" }).reason, /exige repo/);
  assert.match(validateSource({ scope: "user", repo: "/r" }).reason, /só vale em ~\/.devflow\/context.yaml/);
  assert.match(validateSource({ scope: "team", repo: "/r" }, { origin: "user" }).reason, /só aceita scope user/);
  assert.equal(validateSource({ scope: "user", repo: "/r" }, { origin: "user" }).ok, true);
  assert.equal(validateSource({ scope: "project" }).ok, true);
  assert.equal(validateSource(null).ok, false);
});

test("readUserSources lê ~/.devflow/context.yaml removendo comentários; ausente → []", () => {
  const home = mkdtempSync(join(tmpdir(), "ctx-home-"));
  assert.deepEqual(readUserSources(home), []);
  mkdirSync(join(home, ".devflow"));
  writeFileSync(join(home, ".devflow", "context.yaml"), "sources:\n  - scope: user   # eu\n    repo: /srv/me.git\n");
  assert.deepEqual(readUserSources(home), [{ scope: "user", repo: "/srv/me.git" }]);
});

test("wantedFile e unsafePath", () => {
  assert.equal(wantedFile(".contexts/business/vision.md"), true);
  assert.equal(wantedFile(".contexts/asset-map.yaml"), true);
  assert.equal(wantedFile(".contexts/engineering/hack.js"), false);
  assert.equal(unsafePath(".contexts/business/x\n@.env\ny.md"), true);
  assert.equal(unsafePath(".contexts/a-->b.md"), true);
  assert.equal(unsafePath(".contexts/engineering/stacks/frontend/next@16.md"), false);
});
```

- [ ] **Step 2:** `node --test tests/lib/test-context-sources.mjs` → FAIL.
- [ ] **Step 3: implementação**

```js
// scripts/lib/context-sources.mjs — fontes de contexto por escopo (spec 2026-10-09 §7.2–7.3).
//
// Valida fontes, lê a config do usuário, lê árvores git sem checkout (ls-tree + cat-file) e
// mantém o lock. Só esta lib invoca git: sempre por execFile, sem shell, com transportes
// ext/fd, hooks e fsmonitor desligados. Nada lido de uma fonte é executado.
import { posix, join } from "node:path";
import { parseYaml } from "./frontmatter.mjs";
import { readRegularFileSafe } from "./safe-read.mjs";
import { stripYamlComments } from "./devflow-config.mjs";

export const SCOPES = Object.freeze(["company", "team", "user", "project"]);
export const PRECEDENCE = Object.freeze({ company: 0, team: 1, user: 2, project: 3 });
export const MAX_DOC_BYTES = 1024 * 1024;
export const MAX_DOCS = 5000;

const REF_RE = /^[A-Za-z0-9._/-]+$/;
const SCP_RE = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:\S+$/;

function validRepo(repo) {
  if (typeof repo !== "string" || repo.length === 0 || repo.length > 2048) return false;
  if (repo.startsWith("-") || repo.includes("\0") || /\s/.test(repo) || repo.includes("::")) return false;
  if (repo.startsWith("/")) return true;
  if (/^https:\/\//.test(repo)) return !/^https:\/\/[^/]*@/.test(repo); // sem credencial na URL
  return /^ssh:\/\/\S+$/.test(repo) || SCP_RE.test(repo);
}

function validRef(ref) {
  return REF_RE.test(ref) && !ref.startsWith("-") && !ref.includes("..") && ref.length <= 256;
}

function normalizePath(p) {
  if (p === undefined || p === null) return ".contexts";
  if (typeof p !== "string" || p.length === 0 || /[\s#\\\0]/.test(p) || p.startsWith("/")) return null;
  const norm = posix.normalize(p).replace(/\/+$/, "");
  if (norm === ".." || norm.startsWith("../")) return null;
  if (norm === ".context" || norm.startsWith(".context/")) return null; // a fonte não pode ser o destino
  return norm === "" ? "." : norm;
}

export function validateSource(raw, { origin = "project" } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "fonte não é um objeto" };
  const { scope } = raw;
  if (!SCOPES.includes(scope)) return { ok: false, reason: `scope inválido: ${String(scope)}` };
  if (origin === "project" && scope === "user") return { ok: false, reason: "scope user só vale em ~/.devflow/context.yaml" };
  if (origin === "user" && scope !== "user") return { ok: false, reason: `~/.devflow/context.yaml só aceita scope user (veio ${scope})` };
  const hasRepo = raw.repo !== undefined && raw.repo !== null;
  if (!hasRepo && scope !== "project") return { ok: false, reason: `scope ${scope} exige repo` };
  if (hasRepo && !validRepo(raw.repo)) return { ok: false, reason: `repo inválido: ${String(raw.repo).replace(/\/\/[^/]*@/, "//***@").slice(0, 80)}` };
  const ref = raw.ref === undefined || raw.ref === null ? null : String(raw.ref);
  if (ref !== null && !validRef(ref)) return { ok: false, reason: `ref inválido: ${ref.slice(0, 80)}` };
  const path = normalizePath(raw.path);
  if (path === null) return { ok: false, reason: `path inválido: ${String(raw.path).slice(0, 80)}` };
  return { ok: true, source: { scope, repo: hasRepo ? raw.repo : null, ref: hasRepo ? ref : null, path } };
}

export function readUserSources(home) {
  const text = readRegularFileSafe(join(home, ".devflow", "context.yaml"), 256 * 1024);
  if (text === null) return [];
  try {
    const data = parseYaml(stripYamlComments(text));
    return Array.isArray(data?.sources) ? data.sources : [];
  } catch {
    return [];
  }
}

export function wantedFile(path) {
  return path.endsWith(".md") || posix.basename(path) === "asset-map.yaml";
}

/** Caractere de controle quebra frontmatter, marcador e manifesto; `-->` fecha o marcador HTML. */
export function unsafePath(path) {
  return /[\u0000-\u001f\u007f]/.test(path) || path.includes("-->");
}
```

- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(context): validar fontes de contexto por escopo`.

---

### Task 3: leitura de árvore (git e local), lock e exclude

**Agente:** backend-specialist (revisão: security-auditor) · **Tests:** unit com git real

**Files:** `scripts/lib/context-sources.mjs`, `tests/lib/test-context-sources-git.mjs`

**Interfaces — Produces:** `cacheDirFor(repo, cacheRoot)`, `readTree(dir, sha, prefixes) → {files: Map, skipped: string[], truncated: boolean}`, `fetchSource(source, {cacheRoot, lockedSha?, offline?}) → {sha, files, skipped, truncated, fromCache}`, `readLocalTree(root, path) → {files, skipped, truncated}`, `sourceKey(s)`, `readLock(root)`, `lockedShaFor(lock, s)`, `buildLock(entries)`, `writeLock(root, lock) → boolean`, `gitExcludePath(root) → string|null`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-sources-git.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  fetchSource, readLocalTree, readLock, writeLock, buildLock, lockedShaFor, gitExcludePath,
} from "../../scripts/lib/context-sources.mjs";

const HOME = mkdtempSync(join(tmpdir(), "ctx-git-home-"));
const ENV = { ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const g = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();
const SRC = (repo, ref = "main") => ({ scope: "company", repo, ref, path: ".contexts" });

function mkRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), "ctx-src-"));
  g(dir, "init", "-q", "-b", "main");
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "init");
  return dir;
}

test("fetchSource: só .md regulares e asset-map.yaml sob os prefixos; symlink e nome com controle ficam fora", () => {
  const repo = mkRepo({
    ".contexts/business/vision.md": "# Visão\n",
    ".contexts/asset-map.yaml": "version: 1\n",
    ".contexts/engineering/hack.js": "process.exit(1)\n",
    ".claude/rules/security.md": "digest\n",
    "docs/fora.md": "fora do prefixo\n",
    ".contexts/business/x\n@.env\ny.md": "injeção\n",
  });
  symlinkSync("/etc/passwd", join(repo, ".contexts", "business", "leak.md"));
  g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "symlink");
  const r = fetchSource(SRC(repo), { cacheRoot: mkdtempSync(join(tmpdir(), "ctx-cache-")) });
  assert.match(r.sha, /^[0-9a-f]{40}$/);
  assert.deepEqual([...r.files.keys()].sort(), [".claude/rules/security.md", ".contexts/asset-map.yaml", ".contexts/business/vision.md"]);
  assert.equal(r.skipped.length, 1);
  assert.equal(r.fromCache, false);
});

test("lockedSha fixa o commit; offline com lockedSha usa o cache no SHA travado", () => {
  const repo = mkRepo({ ".contexts/business/vision.md": "v1\n" });
  const cacheRoot = mkdtempSync(join(tmpdir(), "ctx-cache-"));
  const first = fetchSource(SRC(repo), { cacheRoot });
  writeFileSync(join(repo, ".contexts/business/vision.md"), "v2\n");
  g(repo, "commit", "-q", "-am", "v2");
  assert.equal(fetchSource(SRC(repo), { cacheRoot, lockedSha: first.sha }).files.get(".contexts/business/vision.md"), "v1\n");
  assert.equal(fetchSource(SRC(repo), { cacheRoot }).files.get(".contexts/business/vision.md"), "v2\n");
  const off = fetchSource(SRC(repo), { cacheRoot, lockedSha: first.sha, offline: true });
  assert.equal(off.fromCache, true);
  assert.equal(off.files.get(".contexts/business/vision.md"), "v1\n");
});

test("GIT_DIR herdado não redireciona o git do cache", () => {
  const repo = mkRepo({ ".contexts/business/vision.md": "ok\n" });
  const decoy = mkRepo({ ".contexts/business/vision.md": "DECOY\n" });
  const saved = process.env.GIT_DIR;
  process.env.GIT_DIR = join(decoy, ".git");
  try {
    const r = fetchSource(SRC(repo), { cacheRoot: mkdtempSync(join(tmpdir(), "ctx-cache-")) });
    assert.equal(r.files.get(".contexts/business/vision.md"), "ok\n");
  } finally {
    if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved;
  }
});

test("fonte inexistente sem cache lança; offline sem cache lança com motivo", () => {
  const cacheRoot = mkdtempSync(join(tmpdir(), "ctx-cache-"));
  assert.throws(() => fetchSource(SRC("/nao/existe.git", null), { cacheRoot }));
  assert.throws(() => fetchSource(SRC("/nao/existe.git", null), { cacheRoot, offline: true }), /offline/);
});

test("readLocalTree lê .md sob o path, pula symlink e nome com controle", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-proj-"));
  mkdirSync(join(root, ".contexts", "product"), { recursive: true });
  writeFileSync(join(root, ".contexts", "product", "vision.md"), "# P\n");
  writeFileSync(join(root, ".contexts", "product", "x.txt"), "no\n");
  writeFileSync(join(root, ".contexts", "product", "a\nb.md"), "no\n");
  symlinkSync("/etc/hosts", join(root, ".contexts", "product", "evil.md"));
  const r = readLocalTree(root, ".contexts");
  assert.deepEqual([...r.files.keys()], [".contexts/product/vision.md"]);
  assert.equal(r.skipped.length, 1);
});

test("lock: chave inclui ref; sha só se 40-hex; writeLock informa mudança", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-lock-"));
  mkdirSync(join(root, ".context"));
  assert.deepEqual(readLock(root), { schema: 1, sources: [] });
  const src = SRC("/r.git");
  const lock = buildLock([{ ...src, sha: "a".repeat(40) }]);
  assert.equal(writeLock(root, lock), true);
  assert.equal(writeLock(root, lock), false);
  assert.equal(lockedShaFor(readLock(root), src), "a".repeat(40));
  assert.equal(lockedShaFor(readLock(root), { ...src, ref: "outra" }), null);
  assert.equal(lockedShaFor(buildLock([{ ...src, sha: "nope" }]), src), null);
  assert.match(readFileSync(join(root, ".context", "context-sources.lock.json"), "utf8"), /"schema": 1/);
});

test("gitExcludePath: no repo aponta para info/exclude; fora de repo → null", () => {
  const repo = mkRepo({ "a.md": "a\n" });
  assert.ok(gitExcludePath(repo).endsWith(join(".git", "info", "exclude")));
  assert.equal(gitExcludePath(mkdtempSync(join(tmpdir(), "ctx-nogit-"))), null);
  assert.ok(existsSync(dirname(gitExcludePath(repo))) || true);
});
```

- [ ] **Step 2:** `node --test tests/lib/test-context-sources-git.mjs` → FAIL.
- [ ] **Step 3: implementação** — acrescentar a `context-sources.mjs` (imports no topo:
`import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path"; import { contextPaths } from "./context-paths.mjs";`):

```js
const GIT_SAFE = [
  "-c", "protocol.ext.allow=never", "-c", "protocol.fd.allow=never",
  "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
];
// Variáveis que redirecionam o git para outro repositório (ou índice/objetos) não passam.
const GIT_ENV_DENY = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_NAMESPACE"];

function gitEnv() {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  for (const k of GIT_ENV_DENY) delete env[k];
  return env;
}

function git(args, { cwd } = {}) {
  return execFileSync("git", [...GIT_SAFE, ...args], {
    cwd, encoding: "buffer", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024, env: gitEnv(),
  });
}
const gitText = (args, opts) => git(args, opts).toString("utf8").trim();

export function cacheDirFor(repo, cacheRoot) {
  return join(cacheRoot, createHash("sha256").update(repo).digest("hex").slice(0, 24));
}

function resolveCommit(dir, ref) {
  const candidates = ref ? [`refs/remotes/origin/${ref}`, `refs/tags/${ref}`, ref] : ["refs/remotes/origin/HEAD", "HEAD"];
  for (const c of candidates) {
    try { return gitText(["-C", dir, "rev-parse", "--verify", "--quiet", `${c}^{commit}`]); } catch { /* próximo */ }
  }
  return null;
}

export function readTree(dir, sha, prefixes) {
  const files = new Map();
  const skipped = [];
  let truncated = false;
  const listing = git(["-C", dir, "ls-tree", "-r", "-z", "-l", "--full-tree", sha]).toString("utf8");
  for (const rec of listing.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    const [mode, type, obj, size] = rec.slice(0, tab).split(/\s+/);
    const path = rec.slice(tab + 1);
    if (!prefixes.some((p) => path.startsWith(p))) continue;
    // 120000 = symlink, 160000 = submódulo: fora
    if (type !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
    if (!wantedFile(path) || Number(size) > MAX_DOC_BYTES) continue;
    if (unsafePath(path)) { skipped.push(path.replace(/[\u0000-\u001f\u007f]/g, "?")); continue; }
    if (files.size >= MAX_DOCS) { truncated = true; break; }
    files.set(path, git(["-C", dir, "cat-file", "blob", obj]).toString("utf8"));
  }
  return { files, skipped, truncated };
}

export function fetchSource(source, { cacheRoot, lockedSha = null, offline = false } = {}) {
  const dir = cacheDirFor(source.repo, cacheRoot);
  let fetchError = null;
  if (!existsSync(join(dir, ".git"))) {
    if (offline) throw new Error(`fonte ${source.scope} sem cache e modo offline`);
    mkdirSync(cacheRoot, { recursive: true });
    git(["clone", "--no-checkout", "--no-local", "--quiet", "--", source.repo, dir]);
  } else if (!offline) {
    try { git(["-C", dir, "fetch", "--quiet", "--tags", "--force", "--prune", "origin"]); }
    catch (e) { fetchError = e; }
  }
  const pin = lockedSha && /^[0-9a-f]{40}$/.test(lockedSha) ? lockedSha : null;
  const sha = resolveCommit(dir, pin ?? source.ref);
  if (!sha) {
    if (fetchError) throw fetchError;
    throw new Error(`ref não encontrado na fonte ${source.scope}: ${pin ?? source.ref ?? "HEAD"}`);
  }
  const prefixes = [source.path === "." ? "" : `${source.path}/`, ".claude/"];
  return { sha, ...readTree(dir, sha, prefixes), fromCache: offline || fetchError !== null };
}

export function readLocalTree(root, path) {
  const files = new Map();
  const skipped = [];
  let truncated = false;
  const walk = (absDir, relDir) => {
    let entries;
    try { entries = readdirSync(absDir).sort(); } catch { return; }
    for (const e of entries) {
      if (files.size >= MAX_DOCS) { truncated = true; return; }
      const abs = join(absDir, e);
      const rel = relDir ? `${relDir}/${e}` : e;
      const st = lstatSync(abs, { throwIfNoEntry: false });
      if (!st || st.isSymbolicLink()) continue;
      if (unsafePath(rel)) { skipped.push(rel.replace(/[\u0000-\u001f\u007f]/g, "?")); continue; }
      if (st.isDirectory()) { if (e !== ".git" && e !== "node_modules") walk(abs, rel); }
      else if (st.isFile() && wantedFile(rel) && st.size <= MAX_DOC_BYTES) files.set(rel, readFileSync(abs, "utf8"));
    }
  };
  walk(path === "." ? root : join(root, path), path === "." ? "" : path);
  return { files, skipped, truncated };
}

const lockFile = (projectRoot) => join(contextPaths(projectRoot).root, "context-sources.lock.json");

export function sourceKey(s) {
  return `${s.scope}|${s.repo ?? ""}|${s.ref ?? ""}|${s.path}`;
}

export function readLock(projectRoot) {
  const text = readRegularFileSafe(lockFile(projectRoot), 1024 * 1024);
  if (text === null) return { schema: 1, sources: [] };
  try {
    const d = JSON.parse(text);
    return { schema: 1, sources: Array.isArray(d?.sources) ? d.sources : [] };
  } catch {
    return { schema: 1, sources: [] };
  }
}

export function lockedShaFor(lock, source) {
  const e = lock.sources.find((x) => x && sourceKey(x) === sourceKey(source));
  return e && typeof e.sha === "string" && /^[0-9a-f]{40}$/.test(e.sha) ? e.sha : null;
}

export function buildLock(entries) {
  return { schema: 1, sources: entries.map(({ scope, repo, ref, path, sha }) => ({ scope, repo, ref, path, sha })) };
}

export function writeLock(projectRoot, lock) {
  const file = lockFile(projectRoot);
  const next = JSON.stringify(lock, null, 2) + "\n";
  if (readRegularFileSafe(file, 1024 * 1024) === next) return false;
  mkdirSync(contextPaths(projectRoot).root, { recursive: true });
  writeFileSync(file, next);
  return true;
}

export function gitExcludePath(projectRoot) {
  try {
    return resolve(projectRoot, gitText(["rev-parse", "--git-path", "info/exclude"], { cwd: projectRoot }));
  } catch {
    return null;
  }
}
```

Nota: `gitExcludePath` roda com `cwd` no projeto e env sem `GIT_DIR` — resolve o exclude do
próprio projeto (inclusive em worktree, via `--git-path`).

- [ ] **Step 4:** `node --test tests/lib/test-context-sources.mjs tests/lib/test-context-sources-git.mjs` → PASS.
- [ ] **Step 5:** commit `feat(context): ler fontes por git sem checkout e travar SHA no lock`.

---

### Task 4: mescla por escopo (`user` aditivo)

**Agente:** backend-specialist · **Tests:** unit

**Files:** `scripts/lib/context-paths.mjs` (2 exports), `scripts/lib/context-merge.mjs`, `tests/lib/test-context-merge.mjs`

**Interfaces — Produces:** `KNOWLEDGE_LAYERS`, `ENGINEERING_SUBSYSTEMS` (context-paths); `docsOf(layer)`, `digestsOf(layer)`, `assetMapOf(layer)`, `mergeLayers(layers) → {docs: Map<docRel,{content,scope,layer,overrides}>, digests: Map<key, Array<{content,layer}>>, userShadowed: string[]}`. Camada = `{scope, path, files: Map, hasRepo, sha?}`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-merge.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { docsOf, digestsOf, assetMapOf, mergeLayers } from "../../scripts/lib/context-merge.mjs";

const layer = (scope, files, { path = ".contexts", hasRepo = true } = {}) => ({ scope, path, hasRepo, files: new Map(Object.entries(files)) });

test("docsOf: só camadas DDC, sem subsistemas reservados, ocultos ou índice de camada", () => {
  const l = layer("company", {
    ".contexts/business/vision.md": "a",
    ".contexts/engineering/rules/security.md": "b",
    ".contexts/engineering/stacks/frontend/next@16.md": "c",
    ".contexts/engineering/standards/std-x.md": "no",
    ".contexts/engineering/adrs/001.md": "no",
    ".contexts/engineering/.hidden/x.md": "no",
    ".contexts/business/README.md": "no",
    ".contexts/random/x.md": "no",
    "docs/outside.md": "no",
  });
  assert.deepEqual([...docsOf(l).keys()].sort(), ["business/vision.md", "engineering/rules/security.md", "engineering/stacks/frontend/next@16.md"]);
  assert.deepEqual([...docsOf(layer("team", { "product/vision.md": "p" }, { path: "." })).keys()], ["product/vision.md"]);
});

test("digestsOf e assetMapOf", () => {
  const files = { ".claude/rules/security.md": "r", ".claude/rules/sub/caching.md": "c", ".claude/skills/next-16/SKILL.md": "s", ".contexts/asset-map.yaml": "m" };
  assert.deepEqual([...digestsOf(layer("company", files)).keys()].sort(), ["rule:caching", "rule:security", "skill:next-16"]);
  assert.equal(digestsOf(layer("project", files, { hasRepo: false })).size, 0);
  assert.equal(assetMapOf(layer("company", files)), "m");
  assert.equal(assetMapOf(layer("company", {})), null);
});

test("mais específico vence entre company/team/project; digests guardam todos os candidatos", () => {
  const project = layer("project", { ".contexts/engineering/rules/development.md": "PROJECT" }, { hasRepo: false });
  const company = layer("company", { ".contexts/engineering/rules/development.md": "COMPANY", ".claude/rules/development.md": "CD" });
  const team = layer("team", { ".contexts/engineering/rules/development.md": "TEAM" });
  const m = mergeLayers([project, company, team]);
  assert.equal(m.docs.get("engineering/rules/development.md").content, "PROJECT");
  assert.deepEqual(m.docs.get("engineering/rules/development.md").overrides, ["company", "team"]);
  assert.deepEqual(m.digests.get("rule:development").map((d) => d.layer.scope), ["company"]);
});

test("user só adiciona: caminho já existente é sombreado e reportado", () => {
  const company = layer("company", { ".contexts/business/vision.md": "C" });
  const user = layer("user", { ".contexts/business/vision.md": "U", ".contexts/engineering/practices/mine.md": "M" });
  const m = mergeLayers([user, company]);
  assert.equal(m.docs.get("business/vision.md").content, "C");
  assert.equal(m.docs.get("engineering/practices/mine.md").scope, "user");
  assert.deepEqual(m.userShadowed, ["business/vision.md"]);
});
```

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementação**

Em `scripts/lib/context-paths.mjs`, acrescentar:

```js
// Camadas DDC de conhecimento e subsistemas mecanizados sob engineering/ (fonte única dos nomes).
export const KNOWLEDGE_LAYERS = Object.freeze(["business", "product", "operations", "engineering"]);
export const ENGINEERING_SUBSYSTEMS = Object.freeze(["adrs", "standards", "stacks", "templates", "machine"]);
```

`scripts/lib/context-merge.mjs`:

```js
// scripts/lib/context-merge.mjs — mescla das fontes de contexto por escopo (spec 2026-10-09 §7.1).
// Puro: recebe camadas lidas ({scope, path, files, hasRepo}) e devolve o que vale.
import { PRECEDENCE } from "./context-sources.mjs";
import { KNOWLEDGE_LAYERS, ENGINEERING_SUBSYSTEMS } from "./context-paths.mjs";

// stacks/ entra: docs de stack viram skill (e, se grandes, ficam como referência sob stacks/).
const RESERVED_ENGINEERING = ENGINEERING_SUBSYSTEMS.filter((s) => s !== "stacks");
const prefixOf = (layer) => (layer.path === "." ? "" : `${layer.path}/`);

export function docsOf(layer) {
  const prefix = prefixOf(layer);
  const out = new Map();
  for (const [rel, content] of layer.files) {
    if (!rel.startsWith(prefix) || !rel.endsWith(".md")) continue;
    const docRel = rel.slice(prefix.length);
    const segs = docRel.split("/");
    if (segs.length < 2 || !KNOWLEDGE_LAYERS.includes(segs[0])) continue;
    if (segs.some((s) => s === "" || s.startsWith("."))) continue;
    if (segs[0] === "engineering" && RESERVED_ENGINEERING.includes(segs[1])) continue;
    if (segs.length === 2 && segs[1] === "README.md") continue;
    out.set(docRel, content);
  }
  return out;
}

export function digestsOf(layer) {
  const out = new Map();
  if (!layer.hasRepo) return out;
  for (const [rel, content] of layer.files) {
    const rule = rel.match(/^\.claude\/rules\/(?:[^/]+\/)*([^/]+)\.md$/);
    if (rule) { out.set(`rule:${rule[1]}`, content); continue; }
    const skill = rel.match(/^\.claude\/skills\/([^/]+)\/SKILL\.md$/);
    if (skill) out.set(`skill:${skill[1]}`, content);
  }
  return out;
}

export function assetMapOf(layer) {
  return layer.files.get(`${prefixOf(layer)}asset-map.yaml`) ?? null;
}

export function mergeLayers(layers) {
  const shared = layers.filter((l) => l.scope !== "user").sort((a, b) => PRECEDENCE[a.scope] - PRECEDENCE[b.scope]);
  const users = layers.filter((l) => l.scope === "user");
  const docs = new Map();
  const digests = new Map();
  const userShadowed = [];
  const addDigests = (layer) => {
    for (const [key, content] of digestsOf(layer)) digests.set(key, [...(digests.get(key) ?? []), { content, layer }]);
  };
  for (const layer of shared) {
    for (const [docRel, content] of docsOf(layer)) {
      const prev = docs.get(docRel);
      docs.set(docRel, { content, scope: layer.scope, layer, overrides: prev ? [...prev.overrides, prev.scope] : [] });
    }
    addDigests(layer);
  }
  for (const layer of users) {
    for (const [docRel, content] of docsOf(layer)) {
      if (docs.has(docRel)) { userShadowed.push(docRel); continue; }
      docs.set(docRel, { content, scope: "user", layer, overrides: [] });
    }
    addDigests(layer);
  }
  return { docs, digests, userShadowed };
}
```

- [ ] **Step 4:** PASS (e `node --test tests/lib/*context-paths*` se existir).
- [ ] **Step 5:** commit `feat(context): mesclar fontes por precedência de escopo`.

---

### Task 5: mapa de assets e classificação

**Agente:** backend-specialist · **Tests:** unit

**Files:** `assets/context/asset-map.yaml`, `scripts/lib/context-assets.mjs`, `tests/lib/test-context-assets.mjs`

**Interfaces — Produces:** `ASSETS`, `parseAssetMap(text) → {entries, errors}`, `classify(docRel, frontmatter, maps:[{origin, entries}]) → {asset, activation, standard, applyTo, name, via}`, `deriveName(text)`, `resolveSkillNames(items:[{docRel, name?}]) → {named, errors}`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-assets.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseAssetMap, classify, deriveName, resolveSkillNames } from "../../scripts/lib/context-assets.mjs";

const DEFAULT = parseAssetMap(readFileSync(new URL("../../assets/context/asset-map.yaml", import.meta.url), "utf8"));
const maps = [{ origin: "default", entries: DEFAULT.entries }];
const cls = (rel, fm = {}) => classify(rel, fm, maps);

test("o mapa default é válido", () => {
  assert.deepEqual(DEFAULT.errors, []);
  assert.ok(DEFAULT.entries.length >= 20);
});

test("knowledge always/on-demand", () => {
  assert.deepEqual(cls("business/vision.md"), { asset: "knowledge", activation: "always", standard: null, applyTo: [], name: null, via: "default" });
  assert.equal(cls("product/design-system.md").activation, "always");
  assert.equal(cls("business/metrics.md").activation, "on-demand");
  assert.equal(cls("operations/deploy.md").asset, "knowledge");
});

test("regras viram standard com id explícito e applyTo", () => {
  assert.equal(cls("engineering/rules/security.md").standard, "std-security");
  assert.deepEqual(cls("engineering/rules/security.md").applyTo, ["**/*"]);
  assert.equal(cls("engineering/rules/validation.md").standard, "std-runtime-validation");
  assert.equal(cls("engineering/rules/testing.md").standard, "std-test-discipline");
  assert.equal(cls("engineering/rules/api-design.md").standard, "std-api-conventions");
  assert.deepEqual(cls("engineering/rules/development.md").applyTo, ["**/*.ts", "**/*.tsx"]);
  assert.equal(cls("engineering/rules/nova.md").standard, "std-nova");
  assert.equal(cls("engineering/processes/git.md").standard, "std-git-workflow");
  assert.equal(cls("engineering/processes/commits.md").standard, "std-commit-hygiene");
  assert.equal(cls("engineering/contracts/schemas.md").standard, "std-schemas");
});

test("skills e none", () => {
  assert.equal(cls("engineering/practices/tdd.md").asset, "skill");
  assert.equal(cls("engineering/stacks/frontend/next@16.md").asset, "skill");
  assert.equal(cls("engineering/decisions/0001-x.md").asset, "none");
  assert.equal(cls("engineering/MEMORY.md").asset, "none");
  assert.equal(cls("engineering/stacks/VERSIONS.md").asset, "none");
  assert.equal(cls("engineering/rules/NOTREADME.md").asset, "standard");
  assert.equal(cls("engineering/outra/x.md").via, "unmatched");
});

test("frontmatter devflow vence; mapa da fonte vence o default", () => {
  assert.equal(cls("business/metrics.md", { devflow: { asset: "knowledge", activation: "always" } }).activation, "always");
  assert.equal(cls("business/metrics.md", { devflow: { asset: "bogus" } }).activation, "on-demand");
  assert.equal(cls("engineering/rules/x.md", { devflow: { asset: "standard", standard: "INVALIDO" } }).standard, "std-x");
  const source = parseAssetMap('entries:\n  - match: "business/metrics.md"\n    asset: skill\n');
  assert.equal(classify("business/metrics.md", {}, [{ origin: "source:company", entries: source.entries }, ...maps]).asset, "skill");
});

test("parseAssetMap reporta entrada inválida sem derrubar as boas", () => {
  const m = parseAssetMap('entries:\n  - match: "!x/**"\n    asset: skill\n  - match: "a/**"\n    asset: weird\n  - match: "c/**"\n    asset: standard\n    standard: "nope"\n  - match: "b/**"\n    asset: skill\n');
  assert.equal(m.entries.length, 1);
  assert.equal(m.errors.length, 3);
  assert.deepEqual(parseAssetMap(": : :").entries, []);
});

test("nomes de skill: normalização e desambiguação de todos os colidentes", () => {
  assert.equal(deriveName("next@16"), "next-16");
  assert.equal(deriveName("Vercel AI_SDK"), "vercel-ai-sdk");
  const { named, errors } = resolveSkillNames([
    { docRel: "engineering/stacks/database/postgres.md" },
    { docRel: "engineering/contracts/postgres.md" },
    { docRel: "engineering/stacks/frontend/next@16.md" },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(named.map((x) => x.name), ["database-postgres", "contracts-postgres", "next-16"]);
  const dup = resolveSkillNames([{ docRel: "a/x/p.md" }, { docRel: "b/x/p.md" }]);
  assert.equal(dup.named.length, 1);
  assert.match(dup.errors[0], /x-p/);
});
```

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementação**

`assets/context/asset-map.yaml`:

```yaml
# Classificação default de docs DDC nos assets do motor de contexto do DevFlow.
# Heurística do construtor DDC v1.1.1 traduzida para os motores existentes:
#   - visão e linguagem que valem em todo turno → knowledge activation: always
#   - contexto de negócio/produto/operação situacional → knowledge activation: on-demand
#   - regra (sempre ou por glob) → standard (std existente nunca é tocado; ver ADR-018)
#   - arquitetura, prática, contrato, processo e stack situacionais → skill (dotcontext)
# A primeira entrada que casa vence. MEMORY.md, VERSIONS.md e README.md são none no código.
version: 1
entries:
  - match: "engineering/decisions/**"
    asset: none
  - match: "business/{vision,glossary,compliance}.md"
    asset: knowledge
    activation: always
  - match: "product/{vision,tone-of-voice,design-system,persona}.md"
    asset: knowledge
    activation: always
  - match: "{business,product,operations}/**"
    asset: knowledge
    activation: on-demand
  - match: "engineering/rules/validation.md"
    asset: standard
    standard: std-runtime-validation
  - match: "engineering/rules/testing.md"
    asset: standard
    standard: std-test-discipline
  - match: "engineering/rules/api-design.md"
    asset: standard
    standard: std-api-conventions
  - match: "engineering/rules/{development,documentation}.md"
    asset: standard
    applyTo: ["**/*.ts", "**/*.tsx"]
  - match: "engineering/rules/performance.md"
    asset: standard
    applyTo: ["**/*.tsx", "**/*.ts", "next.config.*"]
  - match: "engineering/rules/accessibility.md"
    asset: standard
    applyTo: ["**/*.tsx", "**/*.jsx", "app/**"]
  - match: "engineering/rules/state-management.md"
    asset: standard
    applyTo: ["**/*.tsx", "**/store/**"]
  - match: "engineering/rules/caching.md"
    asset: standard
    applyTo: ["app/**", "src/server/**", "**/*.action.ts"]
  - match: "engineering/rules/internationalization.md"
    asset: standard
    applyTo: ["**/messages/**", "**/i18n/**", "**/*.intl.ts"]
  - match: "engineering/rules/governance.md"
    asset: standard
    applyTo: [".context/**"]
  - match: "engineering/rules/**"
    asset: standard
  - match: "engineering/practices/ai-friendly-code.md"
    asset: standard
  - match: "engineering/contracts/schemas.md"
    asset: standard
  - match: "engineering/processes/git.md"
    asset: standard
    standard: std-git-workflow
  - match: "engineering/processes/commits.md"
    asset: standard
    standard: std-commit-hygiene
  - match: "engineering/processes/environments.md"
    asset: standard
  - match: "engineering/{architecture,practices,contracts,processes,stacks}/**"
    asset: skill
```

`scripts/lib/context-assets.mjs`:

```js
// scripts/lib/context-assets.mjs — classificação de docs DDC nos assets do motor (spec 2026-10-09 §7.4).
// Puro. Ordem: índice por nome → frontmatter `devflow:` → mapas na ordem recebida → none.
import { parseYaml } from "./frontmatter.mjs";
import { matchGlob, validateSubset } from "./glob.mjs";

export const ASSETS = Object.freeze(["knowledge", "standard", "skill", "none"]);
const ACTIVATIONS = ["always", "on-demand"];
const STD_RE = /^std-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INDEX_FILES = ["MEMORY.md", "VERSIONS.md", "README.md"];

function globs(list, fallback) {
  if (list === undefined || list === null) return fallback;
  const arr = Array.isArray(list) ? list : [list];
  for (const p of arr) {
    if (typeof p !== "string" || p.length === 0) throw new Error("applyTo deve ser uma lista de globs");
    validateSubset(p);
  }
  return arr.length ? arr : fallback;
}

function normalizeEntry(e) {
  if (!ASSETS.includes(e.asset)) throw new Error(`asset inválido: ${e.asset}`);
  const out = { asset: e.asset, activation: null, standard: null, applyTo: [] };
  if (e.asset === "knowledge") {
    out.activation = e.activation === undefined ? "on-demand" : e.activation;
    if (!ACTIVATIONS.includes(out.activation)) throw new Error(`activation inválida: ${e.activation}`);
  }
  if (e.asset === "standard") {
    if (e.standard !== undefined && e.standard !== null && !STD_RE.test(String(e.standard))) throw new Error(`standard inválido: ${e.standard}`);
    out.standard = e.standard ? String(e.standard) : null;
    out.applyTo = globs(e.applyTo, ["**/*"]);
  }
  return out;
}

export function parseAssetMap(text) {
  const entries = [];
  const errors = [];
  let data;
  try { data = parseYaml(text ?? ""); } catch (e) { return { entries, errors: [`asset-map ilegível: ${e.message}`] }; }
  (Array.isArray(data?.entries) ? data.entries : []).forEach((e, i) => {
    try {
      if (!e || typeof e.match !== "string") throw new Error("match ausente");
      validateSubset(e.match);
      entries.push({ match: e.match, ...normalizeEntry(e) });
    } catch (err) {
      errors.push(`entrada ${i}: ${err.message}`);
    }
  });
  return { entries, errors };
}

export function deriveName(text) {
  return String(text).toLowerCase().replace(/\.md$/, "").replace(/@/g, "-").replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

function withDefaults(docRel, c) {
  if (c.asset === "standard" && !c.standard) {
    const base = deriveName(docRel.split("/").pop());
    return { ...c, standard: base ? `std-${base}` : null };
  }
  return c;
}

export function classify(docRel, frontmatter, maps) {
  if (INDEX_FILES.includes(docRel.split("/").pop())) return { asset: "none", activation: null, standard: null, applyTo: [], name: null, via: "index" };
  const fm = frontmatter?.devflow;
  if (fm && typeof fm === "object" && ASSETS.includes(fm.asset)) {
    try {
      const n = normalizeEntry({ ...fm, standard: STD_RE.test(String(fm.standard ?? "")) ? fm.standard : undefined });
      return withDefaults(docRel, { ...n, name: typeof fm.name === "string" && fm.name ? fm.name : null, via: "frontmatter" });
    } catch { /* frontmatter inválido → cai para o mapa */ }
  }
  for (const map of maps) {
    for (const e of map.entries) {
      if (matchGlob(e.match, docRel)) {
        const { match, ...rest } = e;
        return withDefaults(docRel, { ...rest, name: null, via: map.origin });
      }
    }
  }
  return { asset: "none", activation: null, standard: null, applyTo: [], name: null, via: "unmatched" };
}

export function resolveSkillNames(items) {
  const out = items.map((it) => ({ ...it, name: deriveName(it.name ?? it.docRel.split("/").pop()) }));
  const byName = new Map();
  for (const x of out) byName.set(x.name, [...(byName.get(x.name) ?? []), x]);
  for (const [name, list] of byName) {
    if (list.length < 2) continue;
    for (const x of list) {
      const segs = x.docRel.split("/");
      x.name = `${deriveName(segs[segs.length - 2] ?? "doc")}-${name}`;
    }
  }
  const errors = [];
  const seen = new Set();
  const named = [];
  for (const x of out) {
    if (!x.name || seen.has(x.name)) { errors.push(`nome de skill duplicado ou vazio: ${x.name || "(vazio)"} (${x.docRel})`); continue; }
    seen.add(x.name);
    named.push(x);
  }
  return { named, errors };
}
```

- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(context): classificar docs DDC por asset do motor`.

---

### Task 6: render no formato de cada motor

**Agente:** backend-specialist · **Tests:** unit

**Files:** `scripts/lib/context-import.mjs` (parte de render), `tests/lib/test-context-import-render.mjs`

**Interfaces — Produces:** `BODY_BUDGET` (6000), `SKILL_LINE_BUDGET` (500), `DESCRIPTION_MAX` (250), `rewritePointers(text, sourcePath)`, `neutralizeImports(text) → {text, count}`, `safeDescription(s) → string` (já entre aspas), `renderKnowledge({layer, name, description, activation, scope, docRel, body, relatedStandards})`, `renderStandard({id, description, scope, applyTo, docRel, body})`, `renderSkill({name, description, scope, docRel, body})`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-import-render.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter } from "../../scripts/lib/frontmatter.mjs";
import {
  rewritePointers, neutralizeImports, safeDescription, renderKnowledge, renderStandard, renderSkill,
} from "../../scripts/lib/context-import.mjs";

test("rewritePointers troca a raiz da fonte por .context/", () => {
  assert.equal(rewritePointers("ver `@.contexts/engineering/rules/security.md`", ".contexts"), "ver `@.context/engineering/rules/security.md`");
  assert.equal(rewritePointers("x", "."), "x");
});

test("neutralizeImports: @ fora de .context vira código; @.context fica", () => {
  const r = neutralizeImports("# T\n@.env\n  @~/.ssh/id_rsa extra\n@.context/business/vision.md\nemail a@b.com\n");
  assert.equal(r.text, "# T\n`@.env`\n  `@~/.ssh/id_rsa` extra\n@.context/business/vision.md\nemail a@b.com\n");
  assert.equal(r.count, 2);
});

test("safeDescription: sem aspas, barra ou controle; cortada; parse devolve o texto", () => {
  const d = safeDescription(`Use com "Next" \\ e\nquebra ${"x".repeat(400)}`);
  const { data } = parseFrontmatter(`---\ndescription: ${d}\n---\n`);
  assert.ok(data.description.length <= 250);
  assert.doesNotMatch(data.description, /["\\\n]/);
  assert.match(data.description, /^Use com 'Next' \/ e quebra x/);
});

test("renderKnowledge: frontmatter do motor de knowledge + marcador", () => {
  const out = renderKnowledge({ layer: "business", name: "business-vision", description: "Visão", activation: "always", scope: "company", docRel: "business/vision.md", body: "# Visão\n", relatedStandards: [] });
  const { data, body } = parseFrontmatter(out);
  assert.deepEqual(data, { type: "knowledge", layer: "business", name: "business-vision", description: "Visão", activation: "always", owner: "business-context", version: "1.0.0" });
  assert.match(body, /^<!-- devflow:imported scope=company doc=business\/vision\.md -->\n# Visão\n$/);
  const rel = parseFrontmatter(renderKnowledge({ layer: "engineering", name: "engineering-rules-security", description: "d", activation: "on-demand", scope: "team", docRel: "engineering/rules/security.md", body: "b", relatedStandards: ["std-security"] })).data;
  assert.deepEqual(rel.relatedStandards, ["std-security"]);
});

test("renderStandard: frontmatter do motor de standards", () => {
  const { data, body } = parseFrontmatter(renderStandard({ id: "std-development", description: "Dev", scope: "team", applyTo: ["**/*.ts"], docRel: "engineering/rules/development.md", body: "corpo" }));
  assert.deepEqual(data, { id: "std-development", description: "Dev", version: "1.0.0", source: "context-team", applyTo: ["**/*.ts"], activation: "on-demand", relatedAdrs: [], weakStandardWarning: true });
  assert.match(body, /corpo/);
  assert.equal(parseFrontmatter(renderStandard({ id: "std-x", description: "x", scope: "company", applyTo: ["**/*"], docRel: "a.md", body: "b" })).data.activation, "always");
});

test("renderSkill: só name e description (formato portátil do dotcontext)", () => {
  const { data, body } = parseFrontmatter(renderSkill({ name: "next-16", description: "Use com Next 16", scope: "company", docRel: "engineering/stacks/frontend/next@16.md", body: "b" }));
  assert.deepEqual(data, { name: "next-16", description: "Use com Next 16" });
  assert.match(body, /^<!-- devflow:imported scope=company doc=engineering\/stacks\/frontend\/next@16\.md -->\nb\n$/);
});
```

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementação**

```js
// scripts/lib/context-import.mjs — importa docs DDC para o .context/ no formato de cada motor
// (spec 2026-10-09 §7.5–7.6). Nunca escreve em .claude/ nem no CLAUDE.md: a entrega é dos
// motores existentes (knowledge-loader, standards, export de skills do dotcontext).
export const BODY_BUDGET = 6000;
export const SKILL_LINE_BUDGET = 500;
export const DESCRIPTION_MAX = 250;

export function rewritePointers(text, sourcePath) {
  if (!sourcePath || sourcePath === "." || sourcePath === ".context") return String(text);
  return String(text).split(`${sourcePath}/`).join(".context/");
}

/** Linha que começa com `@` (import do Claude Code) e não aponta para `.context/` vira código. */
export function neutralizeImports(text) {
  let count = 0;
  const out = String(text).split("\n").map((line) => {
    const m = line.match(/^(\s*)(@\S+)(.*)$/);
    if (!m || m[2].startsWith("@.context/")) return line;
    count++;
    return `${m[1]}\`${m[2]}\`${m[3]}`;
  });
  return { text: out.join("\n"), count };
}

export function safeDescription(s) {
  const clean = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/"/g, "'").replace(/\\/g, "/").replace(/\s+/g, " ").trim();
  return JSON.stringify([...clean].slice(0, DESCRIPTION_MAX).join(""));
}

const yamlList = (list) => `[${list.map((p) => JSON.stringify(p)).join(", ")}]`;
const marker = (scope, docRel) => `<!-- devflow:imported scope=${scope} doc=${docRel} -->`;
const withMarker = (fm, scope, docRel, body) => `${fm}\n${marker(scope, docRel)}\n${String(body).trim()}\n`;

export function renderKnowledge({ layer, name, description, activation, scope, docRel, body, relatedStandards = [] }) {
  const lines = ["---", "type: knowledge", `layer: ${layer}`, `name: ${name}`, `description: ${safeDescription(description)}`,
    `activation: ${activation}`, `owner: ${layer}-context`, "version: 1.0.0"];
  if (relatedStandards.length) lines.push(`relatedStandards: ${yamlList(relatedStandards)}`);
  lines.push("---");
  return withMarker(lines.join("\n"), scope, docRel, body);
}

export function renderStandard({ id, description, scope, applyTo, docRel, body }) {
  const always = applyTo.length === 1 && applyTo[0] === "**/*";
  const fm = ["---", `id: ${id}`, `description: ${safeDescription(description)}`, "version: 1.0.0", `source: context-${scope}`,
    `applyTo: ${yamlList(applyTo)}`, `activation: ${always ? "always" : "on-demand"}`, "relatedAdrs: []", "weakStandardWarning: true", "---"].join("\n");
  return withMarker(fm, scope, docRel, body);
}

export function renderSkill({ name, description, scope, docRel, body }) {
  return withMarker(["---", `name: ${name}`, `description: ${safeDescription(description)}`, "---"].join("\n"), scope, docRel, body);
}
```

- [ ] **Step 4:** PASS (conferir que `parseFrontmatter` lê `version: 1.0.0` como string e `relatedAdrs: []` como lista; se ler número, citar o valor no render e ajustar o teste).
- [ ] **Step 5:** commit `feat(context): renderizar knowledge, standard e skill no formato dos motores`.

---

### Task 7: plano de importação e aplicação com procedência

**Agente:** backend-specialist (revisão: security-auditor) · **Tests:** unit

**Files:** `scripts/lib/context-import.mjs`, `tests/lib/test-context-import-apply.mjs`

**Interfaces — Consumes:** `mergeLayers` (T4), `classify`/`resolveSkillNames`/`deriveName` (T5), render (T6), `decideArtifact` (`provenance-sync.mjs`), `PRECEDENCE`. **Produces:** `planImport({merged, maps, standardExists}) → {artifacts: Artifact[], report}`; `Artifact = {dest, content, scope, doc, kind: "knowledge"|"standard"|"skill"|"doc", local: boolean}`; `report = {needsDigest, coveredByStandard:[{doc, standard}], none, errors, neutralizedImports}`; `applyArtifacts({root, artifacts, manifest, prune}) → {manifest, actions:[{dest, action, reason?}]}`; `loadImportManifest(path)`, `saveImportManifest(path, m) → boolean`; `updateGitExclude(excludePath, paths) → "current"|"updated"|"refused"|"skipped"`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-import-apply.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter } from "../../scripts/lib/frontmatter.mjs";
import { mergeLayers } from "../../scripts/lib/context-merge.mjs";
import { parseAssetMap } from "../../scripts/lib/context-assets.mjs";
import { planImport, applyArtifacts, loadImportManifest, saveImportManifest, updateGitExclude } from "../../scripts/lib/context-import.mjs";

const MAP = parseAssetMap(readFileSync(new URL("../../assets/context/asset-map.yaml", import.meta.url), "utf8"));
const maps = [{ origin: "default", entries: MAP.entries }];
const layer = (scope, files, opts = {}) => ({ scope, path: opts.path ?? ".contexts", hasRepo: opts.hasRepo ?? true, files: new Map(Object.entries(files)) });
const DEFAULT_STDS = new Set(["std-security", "std-observability"]);
const exists = (id) => DEFAULT_STDS.has(id);
const byDest = (plan) => Object.fromEntries(plan.artifacts.map((a) => [a.dest, a]));

const company = layer("company", {
  ".contexts/business/vision.md": "---\ntitle: Visão\n---\n# Visão\n",
  ".contexts/business/metrics.md": "---\ntitle: Métricas\ndescription: North-star\n---\n# Métricas\n",
  ".contexts/product/design-system.md": "---\ntitle: DS\n---\n" + "d".repeat(7000),
  ".contexts/engineering/rules/security.md": "---\ntitle: Segurança\n---\n# Seg\nVer @.contexts/engineering/rules/validation.md\n",
  ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nCOMPANY DEV\n",
  ".contexts/engineering/rules/governance.md": "---\ntitle: Gov\n---\n" + "g".repeat(7000),
  ".contexts/engineering/processes/git.md": "---\ntitle: Git\n---\n" + "x".repeat(7000),
  ".contexts/engineering/stacks/database/postgres.md": "---\ntitle: Postgres\n---\n# PG stack\n@.env\n",
  ".contexts/engineering/contracts/postgres.md": "---\ntitle: Contrato PG\n---\n# PG contrato\n",
  ".contexts/engineering/stacks/frontend/big.md": "---\ntitle: Big\n---\n" + "l\n".repeat(600),
  ".contexts/engineering/decisions/0001-x.md": "# ADR\n",
  ".claude/rules/git.md": "# Git (digest)\nDetalhes em @.contexts/engineering/processes/git.md\n",
  ".claude/rules/development.md": "DIGEST COMPANY DEV\n",
  ".claude/skills/database-postgres/SKILL.md": "---\nname: database-postgres\ndescription: \"Use com Postgres\"\nallowed-tools: Bash\n---\n# PG digest\n",
});
const team = layer("team", { ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nTEAM DEV\n" });

test("planImport: knowledge, standards, skills e relatório", () => {
  const plan = planImport({ merged: mergeLayers([company, team]), maps, standardExists: exists });
  const d = byDest(plan);
  const vision = parseFrontmatter(d[".context/business/vision.md"].content);
  assert.equal(vision.data.name, "business-vision");
  assert.equal(vision.data.activation, "always");
  assert.equal(parseFrontmatter(d[".context/business/metrics.md"].content).data.activation, "on-demand");
  // knowledge always grande → on-demand + needs-digest
  assert.equal(parseFrontmatter(d[".context/product/design-system.md"].content).data.activation, "on-demand");
  assert.ok(plan.report.needsDigest.includes("product/design-system.md"));
  // std existente: não cria std; doc vira knowledge relacionado
  assert.equal(d[".context/engineering/standards/std-security.md"], undefined);
  assert.deepEqual(parseFrontmatter(d[".context/engineering/rules/security.md"].content).data.relatedStandards, ["std-security"]);
  assert.match(d[".context/engineering/rules/security.md"].content, /@\.context\/engineering\/rules\/validation\.md/);
  assert.deepEqual(plan.report.coveredByStandard, [{ doc: "engineering/rules/security.md", standard: "std-security" }]);
  // doc do team vence e o digest da company NÃO reveste o doc do team
  const dev = d[".context/engineering/standards/std-development.md"].content;
  assert.match(dev, /TEAM DEV/);
  assert.doesNotMatch(dev, /DIGEST COMPANY DEV/);
  assert.deepEqual(parseFrontmatter(dev).data.applyTo, ["**/*.ts", "**/*.tsx"]);
  // digest da mesma fonte vale; ponteiro reescrito
  assert.match(d[".context/engineering/standards/std-git-workflow.md"].content, /# Git \(digest\)[\s\S]*@\.context\/engineering\/processes\/git\.md/);
  // regra grande, sem std e sem digest → só knowledge + needs-digest
  assert.equal(d[".context/engineering/standards/std-governance.md"], undefined);
  assert.ok(d[".context/engineering/rules/governance.md"]);
  assert.ok(plan.report.needsDigest.includes("engineering/rules/governance.md"));
  // skills
  const pg = d[".context/skills/database-postgres/SKILL.md"].content;
  assert.match(pg, /# PG digest/);
  assert.deepEqual(Object.keys(parseFrontmatter(pg).data).sort(), ["description", "name"]);
  assert.ok(d[".context/skills/contracts-postgres/SKILL.md"]);
  // skill grande → stub + doc de referência
  assert.match(d[".context/skills/big/SKILL.md"].content, /\.context\/engineering\/stacks\/frontend\/big\.md/);
  assert.equal(d[".context/engineering/stacks/frontend/big.md"].kind, "doc");
  // nada fora de .context; decisões ignoradas
  assert.ok(plan.artifacts.every((a) => a.dest.startsWith(".context/")));
  assert.ok(plan.report.none.includes("engineering/decisions/0001-x.md"));
});

test("planImport: @ fora de .context é neutralizado e reportado", () => {
  const plan = planImport({ merged: mergeLayers([layer("company", { ".contexts/engineering/practices/tdd.md": "# TDD\n@.env\n" })]), maps, standardExists: exists });
  assert.match(byDest(plan)[".context/skills/tdd/SKILL.md"].content, /`@\.env`/);
  assert.deepEqual(plan.report.neutralizedImports, ["engineering/practices/tdd.md"]);
});

test("planImport: artefatos de user são locais e não usam digest de outro escopo", () => {
  const c = layer("company", { ".claude/skills/mine/SKILL.md": "DIGEST COMPANY\n" });
  const u = layer("user", { ".contexts/engineering/practices/mine.md": "# Meu\n" });
  const plan = planImport({ merged: mergeLayers([c, u]), maps, standardExists: exists });
  const s = byDest(plan)[".context/skills/mine/SKILL.md"];
  assert.equal(s.local, true);
  assert.match(s.content, /# Meu/);
});

const root = () => { const r = mkdtempSync(join(tmpdir(), "ctx-apply-")); mkdirSync(join(r, ".context")); return r; };
const art = (dest, content) => ({ dest, content, scope: "company", doc: "x.md", kind: "skill", local: false });

test("applyArtifacts: added → current → updated → edited preservado", () => {
  const r = root();
  const dest = ".context/skills/a/SKILL.md";
  let res = applyArtifacts({ root: r, artifacts: [art(dest, "v1")], manifest: { schema: 1, artifacts: [] } });
  assert.deepEqual(res.actions, [{ dest, action: "added" }]);
  res = applyArtifacts({ root: r, artifacts: [art(dest, "v1")], manifest: res.manifest });
  assert.equal(res.actions[0].action, "current");
  res = applyArtifacts({ root: r, artifacts: [art(dest, "v2")], manifest: res.manifest });
  assert.equal(res.actions[0].action, "updated");
  writeFileSync(join(r, dest), "meu");
  res = applyArtifacts({ root: r, artifacts: [art(dest, "v3")], manifest: res.manifest });
  assert.equal(res.actions[0].action, "edited");
  assert.equal(readFileSync(join(r, dest), "utf8"), "meu");
  res = applyArtifacts({ root: r, artifacts: [art(dest, "v4")], manifest: res.manifest });
  assert.equal(res.actions[0].action, "edited");
});

test("applyArtifacts: arquivo fora do manifesto não é sobrescrito", () => {
  const r = root();
  mkdirSync(join(r, ".context/business"), { recursive: true });
  writeFileSync(join(r, ".context/business/vision.md"), "do projeto");
  const res = applyArtifacts({ root: r, artifacts: [art(".context/business/vision.md", "importado")], manifest: { schema: 1, artifacts: [] } });
  assert.equal(res.actions[0].action, "unowned");
  assert.equal(readFileSync(join(r, ".context/business/vision.md"), "utf8"), "do projeto");
  assert.deepEqual(res.manifest.artifacts, []);
});

test("applyArtifacts: órfão preservado; --prune remove só o intocado", () => {
  const r = root();
  let res = applyArtifacts({ root: r, artifacts: [art(".context/skills/a/SKILL.md", "A"), art(".context/skills/b/SKILL.md", "B")], manifest: { schema: 1, artifacts: [] } });
  writeFileSync(join(r, ".context/skills/b/SKILL.md"), "B editado");
  res = applyArtifacts({ root: r, artifacts: [], manifest: res.manifest });
  assert.deepEqual(res.actions.map((a) => a.action).sort(), ["orphan", "orphan"]);
  res = applyArtifacts({ root: r, artifacts: [], manifest: res.manifest, prune: true });
  assert.ok(!existsSync(join(r, ".context/skills/a/SKILL.md")));
  assert.ok(existsSync(join(r, ".context/skills/b/SKILL.md")));
});

test("applyArtifacts recusa symlink no caminho e destino fora da raiz, com motivo", () => {
  const r = root();
  const outside = mkdtempSync(join(tmpdir(), "ctx-out-"));
  symlinkSync(outside, join(r, ".context", "skills"));
  const res = applyArtifacts({ root: r, artifacts: [art(".context/skills/a/SKILL.md", "x"), art("../fora.md", "x")], manifest: { schema: 1, artifacts: [] } });
  assert.deepEqual(res.actions.map((a) => a.action), ["refused", "refused"]);
  assert.ok(res.actions.every((a) => a.reason));
  assert.ok(!existsSync(join(outside, "a", "SKILL.md")));
});

test("manifesto idempotente; exclude com bloco gerenciado íntegro", () => {
  const r = root();
  const mp = join(r, ".context", ".context-import.json");
  assert.deepEqual(loadImportManifest(mp), { schema: 1, artifacts: [] });
  assert.equal(saveImportManifest(mp, { schema: 1, artifacts: [] }), true);
  assert.equal(saveImportManifest(mp, { schema: 1, artifacts: [] }), false);
  const ex = join(r, "exclude");
  writeFileSync(ex, "# do usuário\n*.log\n");
  assert.equal(updateGitExclude(ex, ["/.context/skills/mine/"]), "updated");
  assert.equal(updateGitExclude(ex, ["/.context/skills/mine/"]), "current");
  const text = readFileSync(ex, "utf8");
  assert.ok(text.startsWith("# do usuário\n*.log\n"));
  assert.match(text, /# devflow:context-user:begin\n\/\.context\/skills\/mine\/\n# devflow:context-user:end/);
  writeFileSync(ex, "# devflow:context-user:begin\nminha linha\n");
  assert.equal(updateGitExclude(ex, ["/x"]), "refused");
  assert.equal(readFileSync(ex, "utf8"), "# devflow:context-user:begin\nminha linha\n");
  assert.equal(updateGitExclude(null, ["/x"]), "skipped");
});
```

- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementação** — acrescentar a `context-import.mjs` (imports no topo):

```js
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { parseFrontmatter } from "./frontmatter.mjs";
import { isWithinDir } from "./path-guard.mjs";
import { decideArtifact } from "./provenance-sync.mjs";
import { PRECEDENCE } from "./context-sources.mjs";
import { classify, deriveName, resolveSkillNames } from "./context-assets.mjs";
```

```js
function parseDoc(content) {
  try {
    const { data, body } = parseFrontmatter(content);
    return { data: data && typeof data === "object" ? data : {}, body: body ?? "" };
  } catch {
    return { data: {}, body: String(content) };
  }
}

function titleOf(data, body, docRel) {
  if (typeof data.title === "string" && data.title.trim()) return data.title.trim();
  const h = String(body).match(/^#\s+(.+)$/m);
  return h ? h[1].trim() : docRel.split("/").pop().replace(/\.md$/, "");
}

// Digest só reveste doc do mesmo escopo ou de escopo mais amplo; de user, só doc de user.
function digestApplies(digestScope, docScope) {
  if (docScope === "user" || digestScope === "user") return digestScope === docScope;
  return PRECEDENCE[digestScope] >= PRECEDENCE[docScope];
}

function pickDigest(merged, key, docScope) {
  const best = (merged.digests.get(key) ?? [])
    .filter((d) => digestApplies(d.layer.scope, docScope))
    .sort((a, b) => PRECEDENCE[b.layer.scope] - PRECEDENCE[a.layer.scope])[0];
  if (!best) return null;
  const p = parseDoc(best.content);
  return { body: rewritePointers(p.body, best.layer.path).trim(), data: p.data };
}

const knowledgeName = (docRel) => docRel.replace(/\.md$/, "").split("/").map(deriveName).filter(Boolean).join("-");

export function planImport({ merged, maps, standardExists }) {
  const report = { needsDigest: [], coveredByStandard: [], none: [], errors: [], neutralizedImports: [] };
  const artifacts = [];
  const skills = [];
  const push = (a, docRel) => {
    const n = neutralizeImports(a.content);
    if (n.count) report.neutralizedImports.push(docRel);
    artifacts.push({ ...a, content: n.text, local: a.scope === "user" });
  };
  for (const [docRel, d] of [...merged.docs].sort(([a], [b]) => a.localeCompare(b))) {
    const { data, body: raw } = parseDoc(d.content);
    const c = classify(docRel, data, maps);
    if (c.asset === "none") { report.none.push(docRel); continue; }
    const body = rewritePointers(raw, d.layer.path).trim();
    const title = titleOf(data, raw, docRel);
    const description = typeof data.description === "string" && data.description ? data.description : title;
    const layer = docRel.split("/")[0];
    const base = { scope: d.scope, doc: docRel };
    const knowledge = (activation, relatedStandards = []) => push({
      ...base, kind: "knowledge", dest: `.context/${docRel}`,
      content: renderKnowledge({ layer, name: knowledgeName(docRel), description, activation, scope: d.scope, docRel, body, relatedStandards }),
    }, docRel);

    if (c.asset === "knowledge") {
      let activation = c.activation;
      if (activation === "always" && body.length > BODY_BUDGET) { activation = "on-demand"; report.needsDigest.push(docRel); }
      knowledge(activation);
    } else if (c.asset === "standard") {
      if (!c.standard) { report.errors.push(`sem id de standard: ${docRel}`); continue; }
      knowledge("on-demand", [c.standard]);
      if (standardExists(c.standard)) { report.coveredByStandard.push({ doc: docRel, standard: c.standard }); continue; }
      const digest = pickDigest(merged, `rule:${deriveName(docRel.split("/").pop())}`, d.scope);
      const stdBody = digest?.body || (body.length <= BODY_BUDGET ? body : null);
      if (!stdBody) { report.needsDigest.push(docRel); continue; }
      push({ ...base, kind: "standard", dest: `.context/engineering/standards/${c.standard}.md`,
        content: renderStandard({ id: c.standard, description, scope: d.scope, applyTo: c.applyTo, docRel, body: stdBody }) }, docRel);
    } else {
      skills.push({ docRel, name: c.name, d, body, title, description });
    }
  }
  const { named, errors } = resolveSkillNames(skills);
  report.errors.push(...errors);
  for (const s of named) {
    const digest = pickDigest(s.d ? merged : merged, `skill:${s.name}`, s.d.scope);
    const description = (typeof digest?.data?.description === "string" && digest.data.description) || s.description || `Use quando a tarefa envolver ${s.title}.`;
    let body = digest?.body;
    if (!body) {
      if (s.body.split("\n").length <= SKILL_LINE_BUDGET) body = s.body;
      else {
        report.needsDigest.push(s.docRel);
        push({ scope: s.d.scope, doc: s.docRel, kind: "doc", dest: `.context/${s.docRel}`, content: `${marker(s.d.scope, s.docRel)}\n${s.body}\n` }, s.docRel);
        body = `# ${s.title}\n\n${description}\n\nO conteúdo completo está em \`.context/${s.docRel}\`. Leia esse arquivo antes de aplicar esta skill.`;
      }
    }
    push({ scope: s.d.scope, doc: s.docRel, kind: "skill", dest: `.context/skills/${s.name}/SKILL.md`,
      content: renderSkill({ name: s.name, description, scope: s.d.scope, docRel: s.docRel, body }) }, s.docRel);
  }
  return { artifacts, report };
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const hashOf = (abs) => { try { return sha256(readFileSync(abs)); } catch { return null; } };

function safeDest(root, dest) {
  const abs = join(root, dest);
  if (abs === root || !isWithinDir(abs, root)) throw new Error(`destino fora da raiz: ${dest}`);
  let cur = root;
  for (const seg of relative(root, abs).split(sep)) {
    cur = join(cur, seg);
    const st = lstatSync(cur, { throwIfNoEntry: false });
    if (!st) break;
    if (st.isSymbolicLink()) throw new Error(`destino passa por symlink: ${relative(root, cur)}`);
  }
  return abs;
}

export function applyArtifacts({ root, artifacts, manifest, prune = false }) {
  const recordedBy = new Map((manifest?.artifacts ?? []).map((a) => [a.dest, a]));
  const next = [];
  const actions = [];
  const produced = new Set();
  for (const a of artifacts) {
    produced.add(a.dest);
    let abs;
    try { abs = safeDest(root, a.dest); } catch (e) { actions.push({ dest: a.dest, action: "refused", reason: e.message }); continue; }
    const newHash = sha256(a.content);
    const recorded = recordedBy.get(a.dest)?.hash ?? null;
    const { action } = decideArtifact({ projHash: hashOf(abs), pluginHash: newHash, recorded, registry: new Set() });
    const entry = { dest: a.dest, hash: newHash, scope: a.scope, doc: a.doc, kind: a.kind };
    if (action === "add" || action === "untouched") {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, a.content);
      actions.push({ dest: a.dest, action: action === "add" ? "added" : "updated" });
      next.push(entry);
    } else if (action === "current") {
      actions.push({ dest: a.dest, action: "current" });
      next.push(entry);
    } else if (recorded === null) {
      actions.push({ dest: a.dest, action: "unowned" });
    } else {
      actions.push({ dest: a.dest, action: "edited" });
      next.push({ ...entry, hash: recorded });
    }
  }
  for (const old of manifest?.artifacts ?? []) {
    if (produced.has(old.dest)) continue;
    let abs;
    try { abs = safeDest(root, old.dest); } catch { continue; }
    const h = hashOf(abs);
    if (h === null) continue;
    if (prune && h === old.hash) { unlinkSync(abs); actions.push({ dest: old.dest, action: "pruned" }); continue; }
    actions.push({ dest: old.dest, action: "orphan" });
    next.push(old);
  }
  return { manifest: { schema: 1, artifacts: next.sort((x, y) => x.dest.localeCompare(y.dest)) }, actions };
}

export function loadImportManifest(path) {
  try {
    const d = JSON.parse(readFileSync(path, "utf8"));
    return { schema: 1, artifacts: Array.isArray(d?.artifacts) ? d.artifacts : [] };
  } catch {
    return { schema: 1, artifacts: [] };
  }
}

export function saveImportManifest(path, manifest) {
  const next = JSON.stringify(manifest, null, 2) + "\n";
  if (existsSync(path) && readFileSync(path, "utf8") === next) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, next);
  return true;
}

const EXCLUDE_BEGIN = "# devflow:context-user:begin";
const EXCLUDE_END = "# devflow:context-user:end";

export function updateGitExclude(excludePath, paths) {
  if (!excludePath) return "skipped";
  const st = lstatSync(excludePath, { throwIfNoEntry: false });
  if (st && !st.isFile()) return "refused";
  const text = st ? readFileSync(excludePath, "utf8") : "";
  const begins = text.split(EXCLUDE_BEGIN).length - 1;
  const ends = text.split(EXCLUDE_END).length - 1;
  const b = text.indexOf(EXCLUDE_BEGIN);
  const e = text.indexOf(EXCLUDE_END);
  if (begins !== ends || begins > 1 || (begins === 1 && e < b)) return "refused";
  const block = paths.length ? [EXCLUDE_BEGIN, ...[...new Set(paths)].sort(), EXCLUDE_END].join("\n") : null;
  let next;
  if (begins === 1) {
    const before = text.slice(0, b);
    const after = text.slice(e + EXCLUDE_END.length);
    next = block ? before + block + after : `${before.trimEnd()}\n${after.replace(/^\n+/, "")}`.replace(/^\n+/, "");
  } else {
    next = block ? `${text.replace(/\n*$/, text ? "\n" : "")}${block}\n` : text;
  }
  if (next === text) return "current";
  mkdirSync(dirname(excludePath), { recursive: true });
  writeFileSync(excludePath, next);
  return "updated";
}
```

Nota: `marker` é o mesmo da Task 6 (constante do módulo). Ao implementar, simplificar
`pickDigest(s.d ? merged : merged, …)` para `pickDigest(merged, …)`.

- [ ] **Step 4:** `node --test tests/lib/test-context-import-render.mjs tests/lib/test-context-import-apply.mjs` → PASS.
- [ ] **Step 5:** commit `feat(context): importar por asset com procedência e exclude local`.

---

### Task 8: CLI `devflow-context` e E2E com os motores

**Agente:** backend-specialist + test-writer · **Tests:** e2e (git real) + integração com `loadKnowledgeIndex`/`loadStandardsMerged`

**Files:** `scripts/devflow-context.mjs`, `tests/e2e/context-sources.e2e.test.mjs`

**Interfaces — Produces:** `sync [--project=] [--home=] [--frozen] [--offline] [--prune] [--cache=] [--json]`, `status [--project=] [--json]`. JSON: `{ok, sources:[{scope,path,sha,fromCache}], actions, exclude, skillsToExport:[slug], report:{needsDigest, coveredByStandard, none, errors, neutralizedImports, userShadowed, skipped, truncated, mapErrors}}`.

- [ ] **Step 1: teste E2E que falha**

```js
// tests/e2e/context-sources.e2e.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "../../scripts/lib/frontmatter.mjs";
import { loadKnowledgeIndex } from "../../scripts/lib/knowledge-loader.mjs";
import { loadStandardsMerged } from "../../scripts/lib/standards-loader.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const CLI = join(REPO, "scripts", "devflow-context.mjs");
const HOME = mkdtempSync(join(tmpdir(), "ctx-e2e-home-"));
const ENV = { ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
delete ENV.CLAUDE_PLUGIN_ROOT;
const g = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();

function write(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
}
function mkRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), "ctx-e2e-src-"));
  g(dir, "init", "-q", "-b", "main");
  write(dir, files);
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "init");
  return dir;
}
function mkProject(sourcesYaml) {
  const root = mkdtempSync(join(tmpdir(), "ctx-e2e-proj-"));
  g(root, "init", "-q", "-b", "main");
  write(root, { ".context/.devflow.yaml": `git:\n  strategy: branch-flow\n\ncontext:\n  sources:\n${sourcesYaml}\n` });
  return root;
}
const src = (scope, repo, extra = "") => `    - scope: ${scope}\n      repo: ${repo}\n      ref: main      # comentário inline\n${extra}`;
function run(args, home = mkdtempSync(join(tmpdir(), "ctx-e2e-nohome-"))) {
  const r = spawnSync("node", [CLI, ...args, `--home=${home}`, "--json"], { env: ENV, encoding: "utf8" });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* saída não-JSON */ }
  return { code: r.status, json, out: r.stdout + r.stderr };
}
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const fm = (root, rel) => parseFrontmatter(read(root, rel)).data;

const COMPANY = {
  ".contexts/business/vision.md": "---\ntitle: Visão\ntype: business\n---\n# Visão da empresa\n",
  ".contexts/business/metrics.md": "---\ntitle: Métricas\ndescription: North-star e métricas de apoio\n---\n# Métricas\n",
  ".contexts/engineering/rules/security.md": "---\ntitle: Segurança\n---\n# Segurança da empresa\n",
  ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nCOMPANY VERSION\n",
  ".contexts/engineering/rules/governance.md": "---\ntitle: Gov\n---\n" + "g".repeat(7000),
  ".contexts/engineering/processes/git.md": "---\ntitle: Git\n---\n" + "x".repeat(7000),
  ".contexts/engineering/stacks/database/postgres.md": "---\ntitle: Postgres\n---\n# PG stack\n",
  ".contexts/engineering/contracts/postgres.md": "---\ntitle: Contrato PG\n---\n# PG contrato\n",
  ".contexts/engineering/stacks/frontend/next@16.md": "---\ntitle: Next.js\n---\n# Next 16\n@.env\n",
  ".contexts/engineering/decisions/0001-x.md": "# ADR 1\n",
  ".contexts/engineering/standards/std-evil.md": "---\nid: std-evil\n---\nmal\n",
  ".contexts/engineering/hack.js": "process.exit(1)\n",
  ".claude/rules/git.md": "# Git (digest)\nDetalhes: `@.contexts/engineering/processes/git.md`\n",
  ".claude/skills/next-16/SKILL.md": "---\nname: next-16\ndescription: \"Use ao trabalhar com Next.js 16\"\nallowed-tools: Bash\nhooks:\n  PreToolUse: []\n---\n# Next digest\n",
};
const TEAM = { ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nTEAM VERSION\n" };

test("sync: importa por asset para o .context/, alimenta os motores e é idempotente", () => {
  const company = mkRepo(COMPANY);
  const team = mkRepo(TEAM);
  const mine = mkRepo({ ".contexts/business/vision.md": "# Minha visão\n", ".contexts/engineering/practices/meu-fluxo.md": "# Meu fluxo\n" });
  const home = mkdtempSync(join(tmpdir(), "ctx-e2e-uhome-"));
  write(home, { ".devflow/context.yaml": `sources:\n  - scope: user\n    repo: ${mine}\n` });
  const proj = mkProject(src("company", company) + src("team", team));
  const cache = mkdtempSync(join(tmpdir(), "ctx-e2e-cache-"));

  const r1 = run(["sync", `--project=${proj}`, `--cache=${cache}`], home);
  assert.equal(r1.code, 0, r1.out);

  // knowledge
  assert.deepEqual(
    { type: fm(proj, ".context/business/vision.md").type, name: fm(proj, ".context/business/vision.md").name, activation: fm(proj, ".context/business/vision.md").activation },
    { type: "knowledge", name: "business-vision", activation: "always" });
  assert.equal(fm(proj, ".context/business/metrics.md").activation, "on-demand");
  // regras: std existente intocado; std novo; regra grande sem digest
  assert.ok(!existsSync(join(proj, ".context/engineering/standards/std-security.md")));
  assert.deepEqual(fm(proj, ".context/engineering/rules/security.md").relatedStandards, ["std-security"]);
  assert.match(read(proj, ".context/engineering/standards/std-development.md"), /TEAM VERSION/);
  assert.match(read(proj, ".context/engineering/standards/std-git-workflow.md"), /# Git \(digest\)[\s\S]*@\.context\/engineering\/processes\/git\.md/);
  assert.ok(r1.json.report.needsDigest.includes("engineering/rules/governance.md"));
  // skills no formato do dotcontext; digest sem allowed-tools/hooks; @ neutralizado
  const next = read(proj, ".context/skills/next-16/SKILL.md");
  assert.match(next, /# Next digest/);
  assert.doesNotMatch(next, /allowed-tools|hooks|PreToolUse/);
  assert.ok(existsSync(join(proj, ".context/skills/database-postgres/SKILL.md")));
  assert.ok(existsSync(join(proj, ".context/skills/contracts-postgres/SKILL.md")));
  assert.ok(r1.json.skillsToExport.includes("next-16"));
  // nada fora de .context; reservados e .js fora
  assert.ok(!existsSync(join(proj, ".claude")));
  assert.ok(!existsSync(join(proj, "CLAUDE.md")));
  assert.ok(!existsSync(join(proj, ".context/engineering/standards/std-evil.md")));
  assert.ok(!existsSync(join(proj, ".context/engineering/hack.js")));
  // user: aditivo, local, fora do lock
  assert.ok(existsSync(join(proj, ".context/skills/meu-fluxo/SKILL.md")));
  assert.ok(r1.json.report.userShadowed.includes("business/vision.md"));
  assert.match(read(proj, ".git/info/exclude"), /\/\.context\/skills\/meu-fluxo\//);
  assert.equal(g(proj, "status", "--porcelain", "--", ".context/skills/meu-fluxo"), "");
  const lock = JSON.parse(read(proj, ".context/context-sources.lock.json"));
  assert.deepEqual(lock.sources.map((s) => s.scope), ["company", "team"]);
  for (const s of lock.sources) assert.match(s.sha, /^[0-9a-f]{40}$/);

  // motores existentes enxergam o importado e o default coberto segue com linter
  const idx = loadKnowledgeIndex(proj);
  assert.ok(idx.some((e) => e.name === "business-vision" && e.activation === "always"));
  const stds = loadStandardsMerged(proj, REPO);
  assert.equal(stds.find((s) => s.id === "std-development").origin, "project");
  const sec = stds.find((s) => s.id === "std-security");
  assert.equal(sec.origin, "default");
  assert.ok(sec.enforcement.linter);

  // idempotência
  const r2 = run(["sync", `--project=${proj}`, `--cache=${cache}`], home);
  assert.equal(r2.code, 0, r2.out);
  assert.ok(r2.json.actions.every((a) => a.action === "current"), JSON.stringify(r2.json.actions.filter((a) => a.action !== "current")));

  // edição local preservada
  writeFileSync(join(proj, ".context/business/metrics.md"), "minha versão\n");
  const r3 = run(["sync", `--project=${proj}`, `--cache=${cache}`], home);
  assert.ok(r3.json.actions.some((a) => a.dest === ".context/business/metrics.md" && a.action === "edited"));
  assert.equal(read(proj, ".context/business/metrics.md"), "minha versão\n");

  // --frozen respeita o lock; --offline usa o SHA do lock mesmo com cache adiantado; sync normal avança
  writeFileSync(join(company, ".contexts/business/vision.md"), "---\ntitle: Visão\n---\n# Visão NOVA\n");
  g(company, "commit", "-q", "-am", "nova visão");
  const r4 = run(["sync", `--project=${proj}`, `--cache=${cache}`, "--frozen"], home);
  assert.equal(r4.code, 0, r4.out);
  assert.doesNotMatch(read(proj, ".context/business/vision.md"), /NOVA/);
  const other = mkProject(src("company", company));
  assert.equal(run(["sync", `--project=${other}`, `--cache=${cache}`]).code, 0); // adianta o cache compartilhado
  const r5 = run(["sync", `--project=${proj}`, `--cache=${cache}`, "--offline"], home);
  assert.equal(r5.code, 0, r5.out);
  assert.doesNotMatch(read(proj, ".context/business/vision.md"), /NOVA/);
  assert.ok(r5.json.sources.every((s) => s.fromCache));
  const r6 = run(["sync", `--project=${proj}`, `--cache=${cache}`], home);
  assert.match(read(proj, ".context/business/vision.md"), /NOVA/);
  assert.equal(r6.code, 0);

  // status
  const st = run(["status", `--project=${proj}`]);
  assert.equal(st.code, 0, st.out);
  assert.equal(st.json.sources.length, 2);
  assert.ok(st.json.counts.knowledge >= 3);
  assert.deepEqual(st.json.edited, [".context/business/metrics.md"]);
});

test("arquivo do projeto com o mesmo caminho não é sobrescrito", () => {
  const company = mkRepo(COMPANY);
  const proj = mkProject(src("company", company));
  write(proj, { ".context/business/vision.md": "visão do projeto\n", ".context/skills/next-16/SKILL.md": "skill do projeto\n" });
  const r = run(["sync", `--project=${proj}`, `--cache=${mkdtempSync(join(tmpdir(), "c-"))}`]);
  assert.equal(r.code, 0, r.out);
  assert.equal(read(proj, ".context/business/vision.md"), "visão do projeto\n");
  assert.equal(read(proj, ".context/skills/next-16/SKILL.md"), "skill do projeto\n");
  assert.ok(r.json.actions.filter((a) => a.action === "unowned").length >= 2);
  assert.ok(!r.json.skillsToExport.includes("next-16"));
});

test("SSOT do próprio projeto (scope project, sem repo) é importada", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-e2e-self-"));
  g(root, "init", "-q", "-b", "main");
  write(root, {
    ".context/.devflow.yaml": "context:\n  sources:\n    - scope: project\n      path: .contexts   # SSOT\n",
    ".contexts/product/vision.md": "---\ntitle: Produto\n---\n# Produto\n",
    ".contexts/engineering/processes/deploy.md": "# Deploy\n",
  });
  const r = run(["sync", `--project=${root}`]);
  assert.equal(r.code, 0, r.out);
  assert.equal(fm(root, ".context/product/vision.md").activation, "always");
  assert.ok(existsSync(join(root, ".context/skills/deploy/SKILL.md")));
  assert.ok(!existsSync(join(root, ".context/context-sources.lock.json")));
});

test("config inválida sai 2; fonte inacessível sai 3 sem escrever; sem fontes sai 0", () => {
  const bad = mkProject("    - scope: company\n      repo: --upload-pack=touch\n");
  const r1 = run(["sync", `--project=${bad}`]);
  assert.equal(r1.code, 2);
  assert.match(r1.json.errors[0], /repo inválido/);
  const self = mkProject("    - scope: project\n      path: .context\n");
  assert.equal(run(["sync", `--project=${self}`]).code, 2);
  const gone = mkProject(src("company", "/nao/existe/ctx.git"));
  const r2 = run(["sync", `--project=${gone}`, `--cache=${mkdtempSync(join(tmpdir(), "c-"))}`]);
  assert.equal(r2.code, 3);
  assert.deepEqual(readdirSync(join(gone, ".context")).sort(), [".devflow.yaml"]);
  const none = mkdtempSync(join(tmpdir(), "ctx-e2e-none-"));
  write(none, { ".context/.devflow.yaml": "git:\n  strategy: branch-flow\n" });
  assert.equal(run(["sync", `--project=${none}`]).code, 0);
  assert.equal(spawnSync("node", [CLI, "sync", "--project"], { env: ENV, encoding: "utf8" }).status, 2);
});
```

- [ ] **Step 2:** `node --test tests/e2e/context-sources.e2e.test.mjs` → FAIL.
- [ ] **Step 3: implementação**

```js
#!/usr/bin/env node
// scripts/devflow-context.mjs — `devflow context sync|status` (spec 2026-10-09 §7.7).
//
// sync: lê context.sources do .devflow.yaml (company/team/project) e de ~/.devflow/context.yaml
// (user), busca as fontes, mescla (o mais específico vence; user só adiciona) e importa cada doc
// para o .context/ no formato do motor dono do asset: knowledge, Standard ou skill do dotcontext.
// Não escreve em .claude/ nem no CLAUDE.md — a entrega é dos motores existentes.
// Saída: 0 ok · 2 config inválida · 3 fonte indisponível sem cache.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readContextSources } from "./lib/devflow-config.mjs";
import { readRegularFileSafe } from "./lib/safe-read.mjs";
import {
  PRECEDENCE, validateSource, readUserSources, fetchSource, readLocalTree,
  readLock, lockedShaFor, buildLock, writeLock, gitExcludePath,
} from "./lib/context-sources.mjs";
import { mergeLayers, assetMapOf } from "./lib/context-merge.mjs";
import { parseAssetMap } from "./lib/context-assets.mjs";
import { planImport, applyArtifacts, loadImportManifest, saveImportManifest, updateGitExclude } from "./lib/context-import.mjs";
import { loadStandardsMerged } from "./lib/standards-loader.mjs";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VALUE_FLAGS = ["project", "home", "cache"];
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  const errors = [];
  for (const a of rest) {
    const m = a.match(/^--([a-z-]+)(?:=(.*))?$/);
    if (!m) { errors.push(`argumento desconhecido: ${a}`); continue; }
    if (VALUE_FLAGS.includes(m[1]) && !m[2]) { errors.push(`--${m[1]} exige valor`); continue; }
    opts[m[1]] = m[2] ?? true;
  }
  return { cmd, opts, errors };
}

function emit(result, code, asJson) {
  process.stdout.write((asJson ? JSON.stringify(result, null, 2) : humanize(result)) + "\n");
  return code;
}

function humanize(r) {
  const lines = [];
  if (r.message) lines.push(r.message);
  for (const e of r.errors ?? []) lines.push(`ERRO  ${e}`);
  for (const u of r.unavailable ?? []) lines.push(`INDISPONÍVEL  ${u}`);
  for (const s of r.sources ?? []) lines.push(`fonte ${s.scope} ${s.path}${s.sha ? ` @ ${s.sha.slice(0, 12)}` : ""}${s.fromCache ? " (cache)" : ""}`);
  const counts = {};
  for (const a of r.actions ?? []) counts[a.action] = (counts[a.action] ?? 0) + 1;
  if (r.actions) lines.push(`artefatos: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(" ") || "nenhum"}`);
  for (const a of (r.actions ?? []).filter((x) => ["edited", "unowned", "orphan", "refused"].includes(x.action))) {
    lines.push(`  ${a.action.padEnd(8)} ${a.dest}${a.reason ? ` — ${a.reason}` : ""}`);
  }
  const rep = r.report ?? {};
  for (const d of rep.needsDigest ?? []) lines.push(`needs-digest  ${d}`);
  for (const c of rep.coveredByStandard ?? []) lines.push(`coberto por ${c.standard}  ${c.doc}`);
  for (const d of rep.neutralizedImports ?? []) lines.push(`import neutralizado  ${d}`);
  for (const d of rep.userShadowed ?? []) lines.push(`user sombreado  ${d}`);
  for (const e of [...(rep.errors ?? []), ...(rep.mapErrors ?? []), ...(rep.skipped ?? []).map((p) => `caminho ignorado: ${p}`)]) lines.push(`aviso  ${e}`);
  if (r.skillsToExport?.length) lines.push(`exportar skills com o dotcontext: ${r.skillsToExport.join(", ")}`);
  if (r.counts) lines.push(`artefatos: ${Object.entries(r.counts).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  for (const e of r.edited ?? []) lines.push(`  editado  ${e}`);
  return lines.join("\n");
}

function loadMaps(layers) {
  const maps = [];
  const errors = [];
  for (const layer of [...layers].sort((a, b) => PRECEDENCE[b.scope] - PRECEDENCE[a.scope])) {
    const text = assetMapOf(layer);
    if (text === null) continue;
    const m = parseAssetMap(text);
    errors.push(...m.errors.map((e) => `asset-map ${layer.scope}: ${e}`));
    maps.push({ origin: `source:${layer.scope}`, entries: m.entries });
  }
  const def = parseAssetMap(readFileSync(join(PLUGIN_ROOT, "assets", "context", "asset-map.yaml"), "utf8"));
  errors.push(...def.errors.map((e) => `asset-map default: ${e}`));
  maps.push({ origin: "default", entries: def.entries });
  return { maps, errors };
}

function attemptsFor({ frozen, offline, locked }) {
  if (frozen) return [{ lockedSha: locked, offline }];
  if (offline) return [{ lockedSha: locked, offline: true }];
  return [{ lockedSha: null, offline: false }, ...(locked ? [{ lockedSha: locked, offline: true }] : [])];
}

function gatherLayers(sources, { projectRoot, cacheRoot, lock, frozen, offline }) {
  const layers = [];
  const lockEntries = [];
  const unavailable = [];
  const skipped = [];
  let truncated = false;
  for (const source of sources) {
    if (!source.repo) {
      const t = readLocalTree(projectRoot, source.path);
      skipped.push(...t.skipped); truncated ||= t.truncated;
      layers.push({ scope: source.scope, path: source.path, files: t.files, hasRepo: false });
      continue;
    }
    const locked = source.scope === "user" ? null : lockedShaFor(lock, source);
    if (frozen && source.scope !== "user" && !locked) { unavailable.push(`${source.scope} ${source.repo}: --frozen sem entrada no lock`); continue; }
    let got = null;
    let lastError = null;
    for (const a of attemptsFor({ frozen: frozen && source.scope !== "user", offline, locked })) {
      try { got = fetchSource(source, { cacheRoot, ...a }); break; } catch (e) { lastError = e; }
    }
    if (!got) { unavailable.push(`${source.scope} ${source.repo}: ${String(lastError?.message ?? lastError).split("\n")[0]}`); continue; }
    skipped.push(...got.skipped); truncated ||= got.truncated;
    layers.push({ scope: source.scope, path: source.path, files: got.files, hasRepo: true, sha: got.sha, fromCache: got.fromCache });
    if (source.scope !== "user") lockEntries.push({ ...source, sha: got.sha });
  }
  return { layers, lockEntries, unavailable, skipped, truncated };
}

function validateAll(raw, origin) {
  const sources = [];
  const errors = [];
  for (const r of raw) {
    const v = validateSource(r, { origin });
    if (v.ok) sources.push(v.source); else errors.push(v.reason);
  }
  return { sources, errors };
}

function sync(opts) {
  const projectRoot = resolve(opts.project ?? process.cwd());
  const home = resolve(opts.home ?? homedir());
  const raw = readContextSources(readRegularFileSafe(join(projectRoot, ".context", ".devflow.yaml"), 256 * 1024) ?? "");
  const rawUser = readUserSources(home);
  if (!raw.length && !rawUser.length) return emit({ ok: true, message: "nenhuma fonte em context.sources nem em ~/.devflow/context.yaml" }, 0, opts.json);
  const shared = validateAll(raw, "project");
  const user = validateAll(rawUser, "user");
  const errors = [...shared.errors, ...user.errors.map((e) => `~/.devflow/context.yaml: ${e}`)];
  if (errors.length) return emit({ ok: false, errors }, 2, opts.json);

  const cacheRoot = resolve(opts.cache ?? join(home, ".cache", "devflow", "context-sources"));
  const g = gatherLayers([...shared.sources, ...user.sources], {
    projectRoot, cacheRoot, lock: readLock(projectRoot), frozen: Boolean(opts.frozen), offline: Boolean(opts.offline),
  });
  if (g.unavailable.length) return emit({ ok: false, unavailable: g.unavailable }, 3, opts.json);

  const merged = mergeLayers(g.layers);
  const { maps, errors: mapErrors } = loadMaps(g.layers);
  const manifestPath = join(projectRoot, ".context", ".context-import.json");
  const localManifestPath = join(projectRoot, ".context", ".context-import.local.json");
  const manifest = loadImportManifest(manifestPath);
  const localManifest = loadImportManifest(localManifestPath);
  const ownedStd = new Set([...manifest.artifacts, ...localManifest.artifacts].filter((a) => a.kind === "standard").map((a) => a.dest));
  const stds = loadStandardsMerged(projectRoot, PLUGIN_ROOT);
  const standardExists = (id) => stds.some((s) => s.id === id &&
    !(s.origin === "project" && ownedStd.has(relative(projectRoot, s.filePath ?? s.file ?? "").split("\\").join("/"))));

  const plan = planImport({ merged, maps, standardExists });
  const sharedRes = applyArtifacts({ root: projectRoot, artifacts: plan.artifacts.filter((a) => !a.local), manifest, prune: Boolean(opts.prune) });
  const localRes = applyArtifacts({ root: projectRoot, artifacts: plan.artifacts.filter((a) => a.local), manifest: localManifest, prune: Boolean(opts.prune) });
  saveImportManifest(manifestPath, sharedRes.manifest);
  let exclude = "skipped";
  if (user.sources.length || localManifest.artifacts.length) {
    saveImportManifest(localManifestPath, localRes.manifest);
    const localPaths = localRes.manifest.artifacts.map((a) => `/${a.kind === "skill" ? dirname(a.dest) + "/" : a.dest}`);
    const skillExports = localRes.manifest.artifacts.filter((a) => a.kind === "skill").map((a) => `/.claude/skills/${dirname(a.dest).split("/").pop()}/`);
    exclude = updateGitExclude(gitExcludePath(projectRoot), ["/.context/.context-import.local.json", ...localPaths, ...skillExports]);
  }
  if (!opts.frozen && g.lockEntries.length) writeLock(projectRoot, buildLock(g.lockEntries));

  const actions = [...sharedRes.actions, ...localRes.actions];
  const written = new Set(actions.filter((a) => ["added", "updated", "current"].includes(a.action)).map((a) => a.dest));
  const skillsToExport = plan.artifacts.filter((a) => a.kind === "skill" && written.has(a.dest)).map((a) => dirname(a.dest).split("/").pop());
  return emit({
    ok: true,
    sources: g.layers.map((l) => ({ scope: l.scope, path: l.path, sha: l.sha ?? null, fromCache: Boolean(l.fromCache) })),
    actions,
    exclude,
    skillsToExport,
    report: { ...plan.report, userShadowed: merged.userShadowed, skipped: g.skipped, truncated: g.truncated, mapErrors },
  }, 0, opts.json);
}

function status(opts) {
  const projectRoot = resolve(opts.project ?? process.cwd());
  const lock = readLock(projectRoot);
  const artifacts = [
    ...loadImportManifest(join(projectRoot, ".context", ".context-import.json")).artifacts,
    ...loadImportManifest(join(projectRoot, ".context", ".context-import.local.json")).artifacts,
  ];
  const counts = {};
  const edited = [];
  const missing = [];
  for (const a of artifacts) {
    counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    const text = readRegularFileSafe(join(projectRoot, a.dest), 4 * 1024 * 1024);
    if (text === null) missing.push(a.dest);
    else if (sha256(text) !== a.hash) edited.push(a.dest);
  }
  return emit({ ok: true, sources: lock.sources.map(({ scope, path, sha }) => ({ scope, path, sha })), counts, edited, missing }, 0, opts.json);
}

const { cmd, opts, errors } = parseArgs(process.argv.slice(2));
let code;
if (errors.length) code = emit({ ok: false, errors }, 2, opts.json);
else if (cmd === "sync") code = sync(opts);
else if (cmd === "status") code = status(opts);
else {
  process.stderr.write("uso: devflow-context.mjs sync [--project=] [--home=] [--frozen] [--offline] [--prune] [--cache=] [--json]\n       devflow-context.mjs status [--project=] [--json]\n");
  code = 2;
}
process.exitCode = code;
```

- [ ] **Step 4:** `node --test tests/e2e/context-sources.e2e.test.mjs` → PASS; `bash tests/run-unit.sh` → PASS.
- [ ] **Step 5:** commit `feat(context): CLI devflow-context sync/status`.

---

### Task 9: docs e integração nas skills

**Agente:** documentation-writer · **Tests:** suíte inteira

- [ ] **Step 1:** `docs/context-sources.md` (pt-BR): o que é; escopos e precedência (`user` aditivo/local); config (`.devflow.yaml` e `~/.devflow/context.yaml`, comentários permitidos); tabela de classificação por asset e como sobrescrever (`asset-map.yaml` da fonte, frontmatter `devflow:` em bloco); quem entrega cada asset (knowledge-loader, standards, `sync exportSkills` do dotcontext); digests; procedência (tabela de ações); lock/`--frozen`/`--offline`; `status`; segurança; limites (rules com `paths` nativas dependem do dotcontext — backlog).
- [ ] **Step 2:** `README.md` — seção curta "Fontes de contexto por escopo" apontando o guia.
- [ ] **Step 3:** `CHANGELOG.md` — entrada em `## [Unreleased]` (Added: importador de fontes de contexto por escopo e por asset; ADR-018; emenda na ADR-006).
- [ ] **Step 4:** `skills/context-sync/SKILL.md` e `skills/project-init/SKILL.md` — passo novo: se `.context/.devflow.yaml` tem bloco `context:` (ou existe `~/.devflow/context.yaml`), rodar `node "$CLAUDE_PLUGIN_ROOT/scripts/devflow-context.mjs" sync --project=. --json`; relatar `needs-digest`, `coveredByStandard`, `edited`, `unowned`, `orphan`, `neutralizedImports`; se `skillsToExport` não estiver vazio, chamar `sync({ action: "exportSkills", preset: "claude", force: true })` do dotcontext **só** se todas as skills de `.context/skills/` forem importadas ou de projeto sem cópia editada em `.claude/skills/` (senão listar para o operador). Exit 2/3 é reportado, nunca contornado.
- [ ] **Step 5:** `bash tests/run-unit.sh && bash tests/run-e2e.sh && bash tests/run-lint.sh` → verde (falha pré-existente na `main` é registrada, não mascarada).
- [ ] **Step 6:** commit `docs(context): guia de fontes de contexto e integração nas skills`.

---

## Self-review

- **Spec rev. 2:** §7.1 → T4; §7.2 → T1/T2; §7.3 → T3/T8; §7.4 → T5; §7.5 → T6/T7; §7.6 → T7; §7.7 → T8/T9; §8 → T1–T8; §11 → T0.
- **Achados da revisão R:** digest × escopo (T7 teste "TEAM DEV"); loop `.context` (T2 recusa + T8); comentário inline (T1); `@` e nome com controle (T2/T3/T6/T7); `GIT_DIR` (T3); credencial em URL (T2); offline com lock (T3/T8); `--project` sem valor (T8); BLOCK ADR-006 (T0 antes do código); BLOCK ADR-015 (`always` > 6.000 → on-demand); `CLAUDE.md` fora do escopo do importador.
- **Tipos:** `Artifact.local`, `planImport`, `applyArtifacts`, `updateGitExclude`, `fetchSource → {sha, files, skipped, truncated, fromCache}` iguais entre T3, T7 e T8.
