# Fontes de contexto por escopo e compilação por asset — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar este plano tarefa a tarefa. Passos usam checkbox (`- [ ]`).

> **DevFlow workflow:** `context-engineering-nxz` | **Escala:** LARGE | **Fase:** P→R

**Goal:** o DevFlow lê repositórios git de contexto no formato DDC por escopo (company, team,
project, user), mescla por precedência, materializa a SSOT em `.context/` e compila cada doc no
asset nativo do Claude Code (`CLAUDE.md`, `.claude/rules/`, `.claude/skills/`).

**Architecture:** quatro libs puras-onde-dá (`context-sources` valida/busca/trava,
`context-merge` mescla escopos, `context-assets` classifica e nomeia, `context-compile` renderiza
e aplica com procedência) e um CLI `scripts/devflow-context.mjs`. Só `context-sources` invoca
`git`, por `execFile`, lendo blobs com `ls-tree`/`cat-file` (sem checkout). A procedência reusa
`decideArtifact` do `provenance-sync`.

**Tech Stack:** Node ESM sem dependências, `node:test`, `git` CLI.

**Agents:** `backend-specialist` (libs e CLI), `test-writer` (E2E), `security-auditor`
(revisão de `context-sources` e `applyArtifacts`), `documentation-writer` (ADR, guia, skills).

**Spec:** `docs/superpowers/specs/2026-10-09-context-sources-per-asset-design.md`

`requiredSignals: [unit, e2e, lint]`

## Global Constraints

- Escopos e precedência: `company` < `team` < `user` < `project`; o mais específico vence por caminho relativo.
- `scope: user` só em `~/.devflow/context.yaml`; `.devflow.yaml` recusa `user`.
- `repo`: `https://…`, `ssh://…`, `user@host:path` ou caminho absoluto; nunca começa com `-`, nunca contém `::` nem espaço.
- `ref`: `^[A-Za-z0-9._/-]+$`, sem `..`, não começa com `-`. `path`: relativo, sem `..`, default `.contexts`.
- `git` só por `execFile`, com `-c protocol.ext.allow=never -c protocol.fd.allow=never -c core.hooksPath=/dev/null` e `--` antes dos posicionais.
- Só arquivos `.md` regulares (e `asset-map.yaml`) são lidos de uma fonte; symlink e submódulo são ignorados; nada é executado.
- Subsistemas reservados nunca materializados: `engineering/{adrs,standards,templates,machine}`.
- Orçamentos: corpo de rule ≤ 6.000 caracteres; skill ≤ 500 linhas; `description` ≤ 250 caracteres.
- Frontmatter gerado por allowlist: rule só `paths`; skill só `name`, `description`, `paths`.
- Destinos: `.claude/rules/devflow-context/<nome>.md`, `.claude/skills/<nome>/SKILL.md`, bloco `<!-- devflow:context:begin -->`…`<!-- devflow:context:end -->` no `CLAUDE.md` da raiz.
- Lock: `.context/context-sources.lock.json`. Manifesto: `.context/.context-compile.json` (projeto) e `~/.devflow/context-compile.json` (user).
- Códigos de saída do CLI: 0 ok; 2 config inválida; 3 fonte indisponível sem cache.
- `scripts/lib/devflow-config.mjs` continua sem importar `node:path` (teste de pureza).
- Nenhum nome, URL ou conteúdo do repositório de referência entra no repositório (fixtures sintéticas).

## Review Focus

1. **Arquivo do usuário com o mesmo nome de um asset gerado** (`.claude/skills/metrics/SKILL.md` pré-existente): o sync não pode sobrescrever — Task 7 (unit) e Task 8 (E2E).
2. **`CLAUDE.md` com conteúdo do usuário**: só o bloco muda; texto antes e depois fica byte a byte — Task 6.
3. **Fonte que traz `allowed-tools`/`hooks` num SKILL.md digest, `.js` e symlink**: nada disso chega ao projeto — Task 3 (symlink) e Task 8 (E2E).
4. **Sem rede depois de um sync**: com cache e lock, o sync continua funcionando; sem cache, sai 3 sem escrever nada — Task 8.
5. **Destino que passa por symlink dentro do projeto** (`.claude/rules` apontando para fora): escrita recusada — Task 7.

---

## Mapa de arquivos

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `scripts/lib/devflow-config.mjs` | modificar | `readContextSources(src)` |
| `scripts/lib/context-sources.mjs` | criar | validação, config do usuário, git, árvore local, lock |
| `scripts/lib/context-merge.mjs` | criar | docs/digests/mapa por camada, mescla por precedência |
| `scripts/lib/context-assets.mjs` | criar | parse do asset-map, classificação, nomes |
| `scripts/lib/context-compile.mjs` | criar | render, plano de compilação, aplicação com procedência, bloco do CLAUDE.md |
| `scripts/devflow-context.mjs` | criar | CLI `sync`/`status` |
| `assets/context/asset-map.yaml` | criar | classificação default |
| `tests/lib/test-devflow-config-context.mjs` | criar | unit |
| `tests/lib/test-context-sources.mjs` | criar | unit (+ git local) |
| `tests/lib/test-context-merge.mjs` | criar | unit |
| `tests/lib/test-context-assets.mjs` | criar | unit |
| `tests/lib/test-context-compile.mjs` | criar | unit |
| `tests/e2e/context-sources.e2e.test.mjs` | criar | E2E com git real |
| `.context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md` | criar | ADR |
| `docs/context-sources.md`, `README.md`, `CHANGELOG.md` | criar/modificar | docs |
| `skills/context-sync/SKILL.md`, `skills/project-init/SKILL.md` | modificar | chamar o sync |

---

### Task 1: `readContextSources` no parser único

**Agente:** backend-specialist · **Tests:** unit

**Files:**
- Modify: `scripts/lib/devflow-config.mjs` (import de `dedentBlock`; função nova ao fim)
- Test: `tests/lib/test-devflow-config-context.mjs`

**Interfaces:**
- Produces: `readContextSources(src: string) → object[]` (lista crua, sem validação; ausente/malformado → `[]`).

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-devflow-config-context.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readContextSources } from "../../scripts/lib/devflow-config.mjs";

const YAML = `git:
  strategy: branch-flow

context:
  sources:
    - scope: company
      repo: https://example.com/org/ctx.git
      ref: v1
    - scope: project
      path: .contexts

mempalace:
  enabled: true
`;

test("lê a lista context.sources", () => {
  assert.deepEqual(readContextSources(YAML), [
    { scope: "company", repo: "https://example.com/org/ctx.git", ref: "v1" },
    { scope: "project", path: ".contexts" },
  ]);
});

test("sem bloco context → []", () => {
  assert.deepEqual(readContextSources("git:\n  strategy: x\n"), []);
});

test("sources que não é lista, ou itens não-objeto, são descartados", () => {
  assert.deepEqual(readContextSources("context:\n  sources: abc\n"), []);
  assert.deepEqual(readContextSources("context:\n  sources:\n    - abc\n    - scope: team\n      repo: /x\n"), [{ scope: "team", repo: "/x" }]);
});

test("entrada nula ou vazia → []", () => {
  assert.deepEqual(readContextSources(undefined), []);
  assert.deepEqual(readContextSources(""), []);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-devflow-config-context.mjs` → FAIL (`readContextSources` não exportado).

- [ ] **Step 3: implementação mínima**

Em `scripts/lib/devflow-config.mjs`, trocar o import de `yaml-block.mjs` para
`import { namedBlock, normalizeNewlines, dedentBlock } from "./yaml-block.mjs";` e acrescentar ao fim:

```js
/**
 * `context.sources` — fontes de contexto por escopo (spec 2026-10-09 §7.2).
 * Devolve a lista crua; a validação é do context-sources.mjs. Ausente ou malformado → [].
 */
export function readContextSources(src) {
  const block = namedBlock(src ?? "", "context");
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

- [ ] **Step 4: rodar e ver passar** — o teste novo e `node --test tests/lib/devflow-config-pure.test.mjs tests/lib/devflow-config.test.mjs` → PASS.

- [ ] **Step 5: commit** — `git add scripts/lib/devflow-config.mjs tests/lib/test-devflow-config-context.mjs && git commit -m "feat(context): ler context.sources no parser único"`

---

### Task 2: validação de fonte e config do usuário

**Agente:** backend-specialist · **Tests:** unit

**Files:**
- Create: `scripts/lib/context-sources.mjs`
- Test: `tests/lib/test-context-sources.mjs`

**Interfaces:**
- Produces: `SCOPES`, `PRECEDENCE`, `validateSource(raw, {origin: "project"|"user"}) → {ok:true, source:{scope, repo|null, ref|null, path}} | {ok:false, reason}`, `readUserSources(home) → object[]`, `wantedFile(path) → boolean`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-sources.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateSource, readUserSources, PRECEDENCE, wantedFile } from "../../scripts/lib/context-sources.mjs";

test("precedência company < team < user < project", () => {
  assert.ok(PRECEDENCE.company < PRECEDENCE.team && PRECEDENCE.team < PRECEDENCE.user && PRECEDENCE.user < PRECEDENCE.project);
});

test("fonte company válida recebe path default .contexts", () => {
  assert.deepEqual(validateSource({ scope: "company", repo: "https://example.com/o/r.git", ref: "v2026.10" }), {
    ok: true, source: { scope: "company", repo: "https://example.com/o/r.git", ref: "v2026.10", path: ".contexts" },
  });
});

test("aceita ssh, scp-like e caminho absoluto", () => {
  for (const repo of ["ssh://git@example.com/o/r.git", "git@example.com:o/r.git", "/srv/ctx.git"]) {
    assert.equal(validateSource({ scope: "team", repo }).ok, true, repo);
  }
});

test("recusa repo com injeção de opção, transporte ext/fd, espaço ou http simples", () => {
  for (const repo of ["--upload-pack=touch /tmp/x", "ext::sh -c id", "fd::3", "https://e.com/a b", "http://e.com/r.git", "relative/path"]) {
    const v = validateSource({ scope: "company", repo });
    assert.equal(v.ok, false, repo);
    assert.match(v.reason, /repo inválido/);
  }
});

test("recusa ref perigoso", () => {
  for (const ref of ["-x", "a..b", "a b", "$(id)"]) {
    assert.equal(validateSource({ scope: "company", repo: "/r.git", ref }).ok, false, ref);
  }
});

test("recusa path absoluto, com .. ou com barra invertida", () => {
  for (const path of ["/etc", "../x", "a/../../b", "a\\b", ""]) {
    assert.equal(validateSource({ scope: "project", path }).ok, false, path);
  }
  assert.equal(validateSource({ scope: "project", path: "./.contexts/" }).source.path, ".contexts");
  assert.equal(validateSource({ scope: "company", repo: "/r.git", path: "." }).source.path, ".");
});

test("scope inválido, company sem repo, user no projeto e não-user no arquivo do usuário", () => {
  assert.match(validateSource({ scope: "org", repo: "/r" }).reason, /scope inválido/);
  assert.match(validateSource({ scope: "company" }).reason, /exige repo/);
  assert.match(validateSource({ scope: "user", repo: "/r" }).reason, /só vale em ~\/.devflow\/context.yaml/);
  assert.match(validateSource({ scope: "team", repo: "/r" }, { origin: "user" }).reason, /só aceita scope user/);
  assert.equal(validateSource({ scope: "user", repo: "/r" }, { origin: "user" }).ok, true);
  assert.equal(validateSource({ scope: "project" }).ok, true);
  assert.equal(validateSource(null).ok, false);
});

test("readUserSources lê ~/.devflow/context.yaml; ausente → []", () => {
  const home = mkdtempSync(join(tmpdir(), "ctx-home-"));
  assert.deepEqual(readUserSources(home), []);
  mkdirSync(join(home, ".devflow"));
  writeFileSync(join(home, ".devflow", "context.yaml"), "sources:\n  - scope: user\n    repo: /srv/me.git\n");
  assert.deepEqual(readUserSources(home), [{ scope: "user", repo: "/srv/me.git" }]);
});

test("wantedFile: só .md e asset-map.yaml", () => {
  assert.equal(wantedFile(".contexts/business/vision.md"), true);
  assert.equal(wantedFile(".contexts/asset-map.yaml"), true);
  assert.equal(wantedFile(".contexts/engineering/hack.js"), false);
  assert.equal(wantedFile("x/other.yaml"), false);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-sources.mjs` → FAIL (módulo não existe).

- [ ] **Step 3: implementação**

```js
// scripts/lib/context-sources.mjs — fontes de contexto por escopo (spec 2026-10-09 §7.2–7.3).
//
// Valida fontes, lê a config do usuário, lê árvores git sem checkout (ls-tree + cat-file) e
// mantém o lock. Só esta lib invoca git: sempre por execFile, sem shell, com os transportes
// ext/fd e os hooks desligados. Nada lido de uma fonte é executado.
import { posix, join } from "node:path";
import { parseYaml } from "./frontmatter.mjs";
import { readRegularFileSafe } from "./safe-read.mjs";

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
  return /^https:\/\/\S+$/.test(repo) || /^ssh:\/\/\S+$/.test(repo) || SCP_RE.test(repo);
}

function validRef(ref) {
  return REF_RE.test(ref) && !ref.startsWith("-") && !ref.includes("..") && ref.length <= 256;
}

function normalizePath(p) {
  if (p === undefined || p === null) return ".contexts";
  if (typeof p !== "string" || p.length === 0 || p.includes("\0") || p.startsWith("/") || p.includes("\\")) return null;
  const norm = posix.normalize(p).replace(/\/+$/, "");
  if (norm === ".." || norm.startsWith("../")) return null;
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
  if (hasRepo && !validRepo(raw.repo)) return { ok: false, reason: `repo inválido: ${String(raw.repo).slice(0, 80)}` };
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
    const data = parseYaml(text);
    return Array.isArray(data?.sources) ? data.sources : [];
  } catch {
    return [];
  }
}

export function wantedFile(path) {
  return path.endsWith(".md") || posix.basename(path) === "asset-map.yaml";
}
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-sources.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): validar fontes de contexto por escopo"`

---

### Task 3: leitura de árvore (git e local) e lock

**Agente:** backend-specialist · **Tests:** unit (git real em tmpdir)

**Files:**
- Modify: `scripts/lib/context-sources.mjs`
- Test: `tests/lib/test-context-sources-git.mjs`

**Interfaces:**
- Consumes: `validateSource`, `wantedFile` (Task 2).
- Produces: `fetchSource(source, {cacheRoot, lockedSha?, offline?}) → {sha, files: Map<repoRel,string>, fromCache}`, `readTree(dir, sha) → Map`, `readLocalTree(root, path) → Map<rootRel,string>`, `readLock(projectRoot) → {schema, sources[]}`, `lockedShaFor(lock, source) → string|null`, `buildLock(entries) → lock`, `writeLock(projectRoot, lock) → boolean (mudou?)`, `sourceKey(source)`.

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
  fetchSource, readLocalTree, readLock, writeLock, buildLock, lockedShaFor,
} from "../../scripts/lib/context-sources.mjs";

const HOME = mkdtempSync(join(tmpdir(), "ctx-git-home-"));
const ENV = { ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const g = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();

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

test("fetchSource lê só .md regulares e asset-map.yaml do commit, sem checkout", () => {
  const repo = mkRepo({
    ".contexts/business/vision.md": "# Visão\n",
    ".contexts/asset-map.yaml": "version: 1\n",
    ".contexts/engineering/hack.js": "process.exit(1)\n",
    ".claude/rules/security.md": "digest\n",
  });
  symlinkSync("/etc/passwd", join(repo, ".contexts", "business", "leak.md"));
  g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "symlink");
  const cacheRoot = mkdtempSync(join(tmpdir(), "ctx-cache-"));
  const r = fetchSource({ scope: "company", repo, ref: "main", path: ".contexts" }, { cacheRoot });
  assert.match(r.sha, /^[0-9a-f]{40}$/);
  assert.deepEqual([...r.files.keys()].sort(), [".claude/rules/security.md", ".contexts/asset-map.yaml", ".contexts/business/vision.md"]);
  assert.equal(r.files.get(".contexts/business/vision.md"), "# Visão\n");
});

test("lockedSha fixa o commit mesmo depois de mudança na fonte; offline usa o cache", () => {
  const repo = mkRepo({ ".contexts/business/vision.md": "v1\n" });
  const cacheRoot = mkdtempSync(join(tmpdir(), "ctx-cache-"));
  const first = fetchSource({ scope: "company", repo, ref: "main", path: ".contexts" }, { cacheRoot });
  writeFileSync(join(repo, ".contexts/business/vision.md"), "v2\n");
  g(repo, "commit", "-q", "-am", "v2");
  const pinned = fetchSource({ scope: "company", repo, ref: "main", path: ".contexts" }, { cacheRoot, lockedSha: first.sha });
  assert.equal(pinned.files.get(".contexts/business/vision.md"), "v1\n");
  const latest = fetchSource({ scope: "company", repo, ref: "main", path: ".contexts" }, { cacheRoot });
  assert.equal(latest.files.get(".contexts/business/vision.md"), "v2\n");
  const off = fetchSource({ scope: "company", repo, ref: "main", path: ".contexts" }, { cacheRoot, offline: true });
  assert.equal(off.fromCache, true);
});

test("fonte inexistente sem cache lança erro", () => {
  const cacheRoot = mkdtempSync(join(tmpdir(), "ctx-cache-"));
  assert.throws(() => fetchSource({ scope: "company", repo: "/nao/existe.git", ref: null, path: ".contexts" }, { cacheRoot }));
  assert.throws(() => fetchSource({ scope: "company", repo: "/nao/existe.git", ref: null, path: ".contexts" }, { cacheRoot, offline: true }), /offline/);
});

test("readLocalTree lê .md sob o path, pula symlink e .git", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-proj-"));
  mkdirSync(join(root, ".contexts", "product"), { recursive: true });
  writeFileSync(join(root, ".contexts", "product", "vision.md"), "# P\n");
  writeFileSync(join(root, ".contexts", "product", "x.txt"), "no\n");
  symlinkSync("/etc/hosts", join(root, ".contexts", "product", "evil.md"));
  assert.deepEqual([...readLocalTree(root, ".contexts").keys()], [".contexts/product/vision.md"]);
});

test("lock: ida e volta, sha só se 40-hex, writeLock informa mudança", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-lock-"));
  mkdirSync(join(root, ".context"));
  assert.deepEqual(readLock(root), { schema: 1, sources: [] });
  const src = { scope: "company", repo: "/r.git", ref: "main", path: ".contexts" };
  const lock = buildLock([{ ...src, sha: "a".repeat(40) }]);
  assert.equal(writeLock(root, lock), true);
  assert.equal(writeLock(root, lock), false);
  assert.equal(lockedShaFor(readLock(root), src), "a".repeat(40));
  assert.equal(lockedShaFor(buildLock([{ ...src, sha: "nope" }]), src), null);
  assert.ok(existsSync(join(root, ".context", "context-sources.lock.json")));
  assert.match(readFileSync(join(root, ".context", "context-sources.lock.json"), "utf8"), /"schema": 1/);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-sources-git.mjs` → FAIL (`fetchSource` não exportado).

- [ ] **Step 3: implementação** — acrescentar a `scripts/lib/context-sources.mjs` (imports no topo:
`import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";`
e `import { contextPaths } from "./context-paths.mjs";`):

```js
const GIT_SAFE = [
  "-c", "protocol.ext.allow=never", "-c", "protocol.fd.allow=never",
  "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
];

function git(args) {
  return execFileSync("git", [...GIT_SAFE, ...args], {
    encoding: "buffer", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}
const gitText = (args) => git(args).toString("utf8").trim();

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

export function readTree(dir, sha) {
  const out = new Map();
  const listing = git(["-C", dir, "ls-tree", "-r", "-z", "-l", "--full-tree", sha]).toString("utf8");
  for (const rec of listing.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    const [mode, type, obj, size] = rec.slice(0, tab).split(/\s+/);
    const path = rec.slice(tab + 1);
    // 120000 = symlink, 160000 = submódulo: fora
    if (type !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
    if (!wantedFile(path) || Number(size) > MAX_DOC_BYTES) continue;
    if (out.size >= MAX_DOCS) break;
    out.set(path, git(["-C", dir, "cat-file", "blob", obj]).toString("utf8"));
  }
  return out;
}

export function fetchSource(source, { cacheRoot, lockedSha = null, offline = false } = {}) {
  const dir = cacheDirFor(source.repo, cacheRoot);
  let fetchError = null;
  if (!existsSync(join(dir, ".git"))) {
    if (offline) throw new Error(`fonte ${source.scope} sem cache e modo offline`);
    mkdirSync(cacheRoot, { recursive: true });
    git(["clone", "--no-checkout", "--quiet", "--", source.repo, dir]);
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
  return { sha, files: readTree(dir, sha), fromCache: offline || fetchError !== null };
}

export function readLocalTree(root, path) {
  const out = new Map();
  const walk = (absDir, relDir) => {
    let entries;
    try { entries = readdirSync(absDir).sort(); } catch { return; }
    for (const e of entries) {
      if (out.size >= MAX_DOCS) return;
      const abs = join(absDir, e);
      const rel = relDir ? `${relDir}/${e}` : e;
      const st = lstatSync(abs, { throwIfNoEntry: false });
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (e !== ".git" && e !== "node_modules") walk(abs, rel); }
      else if (st.isFile() && wantedFile(rel) && st.size <= MAX_DOC_BYTES) out.set(rel, readFileSync(abs, "utf8"));
    }
  };
  walk(path === "." ? root : join(root, path), path === "." ? "" : path);
  return out;
}

const lockFile = (projectRoot) => join(contextPaths(projectRoot).root, "context-sources.lock.json");

export function sourceKey(s) {
  return `${s.scope}|${s.repo ?? ""}|${s.path}`;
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
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-sources.mjs tests/lib/test-context-sources-git.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): ler fontes por git sem checkout e travar SHA no lock"`

---

### Task 4: mescla por escopo

**Agente:** backend-specialist · **Tests:** unit

**Files:**
- Create: `scripts/lib/context-merge.mjs`
- Test: `tests/lib/test-context-merge.mjs`

**Interfaces:**
- Consumes: `PRECEDENCE` (Task 2). Camada = `{scope, path, files: Map<rootRel,string>, hasRepo, sha?}`.
- Produces: `docsOf(layer) → Map<docRel,string>`, `digestsOf(layer) → Map<"rule:<n>"|"skill:<n>",string>`, `assetMapOf(layer) → string|null`, `mergeLayers(layers) → {docs: Map<docRel,{content,scope,layer,overrides}>, digests: Map<key,{content,layer}>}`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-merge.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { docsOf, digestsOf, assetMapOf, mergeLayers } from "../../scripts/lib/context-merge.mjs";

const layer = (scope, files, { path = ".contexts", hasRepo = true } = {}) => ({ scope, path, hasRepo, files: new Map(Object.entries(files)) });

test("docsOf: só camadas DDC, sem subsistemas reservados nem pastas ocultas", () => {
  const l = layer("company", {
    ".contexts/business/vision.md": "a",
    ".contexts/engineering/rules/security.md": "b",
    ".contexts/engineering/standards/std-x.md": "no",
    ".contexts/engineering/adrs/001.md": "no",
    ".contexts/engineering/.hidden/x.md": "no",
    ".contexts/README.md": "no",
    ".contexts/random/x.md": "no",
    "docs/outside.md": "no",
  });
  assert.deepEqual([...docsOf(l).keys()].sort(), ["business/vision.md", "engineering/rules/security.md"]);
});

test("docsOf com path '.' usa a raiz", () => {
  assert.deepEqual([...docsOf(layer("team", { "product/vision.md": "p" }, { path: "." })).keys()], ["product/vision.md"]);
});

test("digestsOf lê .claude/rules e .claude/skills só de fonte com repo", () => {
  const files = { ".claude/rules/security.md": "r", ".claude/rules/sub/caching.md": "c", ".claude/skills/next-16/SKILL.md": "s", ".claude/skills/x/other.md": "no" };
  assert.deepEqual([...digestsOf(layer("company", files)).keys()].sort(), ["rule:caching", "rule:security", "skill:next-16"]);
  assert.equal(digestsOf(layer("project", files, { hasRepo: false })).size, 0);
});

test("assetMapOf acha o mapa na raiz DDC", () => {
  assert.equal(assetMapOf(layer("company", { ".contexts/asset-map.yaml": "m" })), "m");
  assert.equal(assetMapOf(layer("company", {})), null);
});

test("mergeLayers: o escopo mais específico vence, independente da ordem de entrada", () => {
  const project = layer("project", { ".contexts/engineering/rules/development.md": "PROJECT" }, { hasRepo: false });
  const company = layer("company", { ".contexts/engineering/rules/development.md": "COMPANY", ".contexts/business/vision.md": "V" });
  const team = layer("team", { ".contexts/engineering/rules/development.md": "TEAM", ".claude/rules/development.md": "TD" });
  const m = mergeLayers([project, company, team]);
  assert.equal(m.docs.get("engineering/rules/development.md").content, "PROJECT");
  assert.deepEqual(m.docs.get("engineering/rules/development.md").overrides, ["company", "team"]);
  assert.equal(m.docs.get("business/vision.md").scope, "company");
  assert.equal(m.digests.get("rule:development").content, "TD");
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-merge.mjs` → FAIL.

- [ ] **Step 3: implementação**

```js
// scripts/lib/context-merge.mjs — mescla das fontes de contexto por escopo (spec 2026-10-09 §7.1, §7.4).
// Puro: recebe camadas já lidas ({scope, path, files, hasRepo}) e devolve o que vale.
import { PRECEDENCE } from "./context-sources.mjs";

const LAYERS = ["business", "product", "operations", "engineering"];
const RESERVED_ENGINEERING = ["adrs", "standards", "templates", "machine"];
const INDEX_FILES = ["README.md"];

const prefixOf = (layer) => (layer.path === "." ? "" : `${layer.path}/`);

export function docsOf(layer) {
  const prefix = prefixOf(layer);
  const out = new Map();
  for (const [rel, content] of layer.files) {
    if (!rel.startsWith(prefix) || !rel.endsWith(".md")) continue;
    const docRel = rel.slice(prefix.length);
    const segs = docRel.split("/");
    if (segs.length < 2 || !LAYERS.includes(segs[0])) continue;
    if (segs.some((s) => s === "" || s.startsWith("."))) continue;
    if (segs[0] === "engineering" && RESERVED_ENGINEERING.includes(segs[1])) continue;
    if (segs.length === 2 && INDEX_FILES.includes(segs[1])) continue;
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
  const ordered = [...layers].sort((a, b) => PRECEDENCE[a.scope] - PRECEDENCE[b.scope]);
  const docs = new Map();
  const digests = new Map();
  for (const layer of ordered) {
    for (const [docRel, content] of docsOf(layer)) {
      const prev = docs.get(docRel);
      docs.set(docRel, { content, scope: layer.scope, layer, overrides: prev ? [...prev.overrides, prev.scope] : [] });
    }
    for (const [key, content] of digestsOf(layer)) digests.set(key, { content, layer });
  }
  return { docs, digests };
}
```

Nota: `README.md` só é ignorado no nível 2 (`business/README.md`); índices mais fundos são
classificados pelo mapa (`none`).

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-merge.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): mesclar fontes por precedência de escopo"`

---

### Task 5: mapa de assets, classificação e nomes

**Agente:** backend-specialist · **Tests:** unit

**Files:**
- Create: `assets/context/asset-map.yaml`, `scripts/lib/context-assets.mjs`
- Test: `tests/lib/test-context-assets.mjs`

**Interfaces:**
- Produces: `ASSETS`, `parseAssetMap(text) → {entries:[{match,asset,paths}], errors:string[]}`, `classify(docRel, frontmatter, maps:[{origin, entries}]) → {asset, paths, name|null, via}`, `deriveName(docRel) → string`, `resolveNames(items:[{docRel, asset, name?}]) → {named, errors}`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-assets.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAssetMap, classify, deriveName, resolveNames } from "../../scripts/lib/context-assets.mjs";

const DEFAULT = parseAssetMap(readFileSync(fileURLToPath(new URL("../../assets/context/asset-map.yaml", import.meta.url)), "utf8"));
const maps = [{ origin: "default", entries: DEFAULT.entries }];
const cls = (rel, fm = {}) => classify(rel, fm, maps);

test("o mapa default é válido", () => {
  assert.deepEqual(DEFAULT.errors, []);
  assert.ok(DEFAULT.entries.length >= 15);
});

test("classificação default segue o construtor DDC", () => {
  assert.equal(cls("business/vision.md").asset, "claude-md");
  assert.equal(cls("product/design-system.md").asset, "claude-md");
  assert.equal(cls("business/metrics.md").asset, "skill");
  assert.equal(cls("operations/deploy.md").asset, "skill");
  assert.deepEqual(cls("engineering/rules/security.md"), { asset: "rule", paths: [], name: null, via: "default" });
  assert.deepEqual(cls("engineering/rules/development.md").paths, ["**/*.ts", "**/*.tsx"]);
  assert.deepEqual(cls("engineering/rules/accessibility.md").paths, ["**/*.tsx", "**/*.jsx", "app/**"]);
  assert.equal(cls("engineering/rules/code-review.md").asset, "none");
  assert.equal(cls("engineering/rules/nova-regra.md").asset, "rule");
  assert.equal(cls("engineering/practices/ai-friendly-code.md").asset, "rule");
  assert.equal(cls("engineering/practices/tdd.md").asset, "skill");
  assert.equal(cls("engineering/contracts/schemas.md").asset, "rule");
  assert.equal(cls("engineering/processes/commits.md").asset, "rule");
  assert.equal(cls("engineering/processes/deploy.md").asset, "skill");
  assert.equal(cls("engineering/stacks/frontend/next@16.md").asset, "skill");
  assert.equal(cls("engineering/decisions/0001-x.md").asset, "none");
  assert.equal(cls("engineering/MEMORY.md").asset, "none");
  assert.equal(cls("engineering/stacks/VERSIONS.md").asset, "none");
  assert.equal(cls("engineering/outra-coisa/x.md").via, "unmatched");
});

test("frontmatter devflow vence o mapa; mapa da fonte vence o default", () => {
  assert.deepEqual(cls("business/metrics.md", { devflow: { asset: "rule", paths: ["src/**"] } }).paths, ["src/**"]);
  assert.equal(cls("business/metrics.md", { devflow: { asset: "bogus" } }).asset, "skill");
  const source = parseAssetMap('entries:\n  - match: "business/metrics.md"\n    asset: claude-md\n');
  assert.equal(classify("business/metrics.md", {}, [{ origin: "source:company", entries: source.entries }, ...maps]).asset, "claude-md");
});

test("parseAssetMap reporta entrada inválida e glob proibido sem derrubar as boas", () => {
  const m = parseAssetMap('entries:\n  - match: "!x/**"\n    asset: rule\n  - match: "a/**"\n    asset: weird\n  - match: "b/**"\n    asset: skill\n');
  assert.equal(m.entries.length, 1);
  assert.equal(m.errors.length, 2);
  assert.deepEqual(parseAssetMap(": : :").entries, []);
});

test("deriveName normaliza basename", () => {
  assert.equal(deriveName("engineering/stacks/frontend/next@16.md"), "next-16");
  assert.equal(deriveName("engineering/stacks/ai/Vercel AI_SDK.md"), "vercel-ai-sdk");
});

test("resolveNames desambigua todos os colidentes pela categoria-folha", () => {
  const { named, errors } = resolveNames([
    { docRel: "engineering/stacks/database/postgres.md", asset: "skill" },
    { docRel: "engineering/contracts/postgres.md", asset: "skill" },
    { docRel: "engineering/rules/postgres.md", asset: "rule" },
    { docRel: "engineering/stacks/frontend/next@16.md", asset: "skill" },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(named.map((x) => x.name), ["database-postgres", "contracts-postgres", "postgres", "next-16"]);
});

test("colisão que persiste após desambiguar é reportada e o segundo cai", () => {
  const { named, errors } = resolveNames([
    { docRel: "a/x/postgres.md", asset: "skill" },
    { docRel: "b/x/postgres.md", asset: "skill" },
  ]);
  assert.equal(named.length, 1);
  assert.match(errors[0], /x-postgres/);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-assets.mjs` → FAIL.

- [ ] **Step 3: implementação**

`assets/context/asset-map.yaml`:

```yaml
# Classificação default de docs DDC em assets nativos do Claude Code.
# Heurística do construtor DDC v1.1.1: a LLM sempre erra sem o contexto → rule sempre-ativa;
# erra só quando o arquivo bate um glob → rule com paths; precisa só quando o tema aparece →
# skill; visão e linguagem que valem em todo turno → claude-md; o resto → none.
# A primeira entrada que casa vence. Uma fonte pode trazer o próprio asset-map.yaml na raiz
# DDC; ele é consultado antes deste. Um doc pode fixar o asset no frontmatter (devflow.asset).
version: 1
entries:
  - match: "**/{MEMORY,VERSIONS,README}.md"
    asset: none
  - match: "engineering/decisions/**"
    asset: none
  - match: "business/{vision,glossary,compliance}.md"
    asset: claude-md
  - match: "product/{vision,tone-of-voice,design-system,persona}.md"
    asset: claude-md
  - match: "{business,product,operations}/**"
    asset: skill
  - match: "engineering/rules/{security,validation,error-handling,observability,migration,data-modeling,testing,api-design,grounding}.md"
    asset: rule
  - match: "engineering/rules/{development,documentation}.md"
    asset: rule
    paths: ["**/*.ts", "**/*.tsx"]
  - match: "engineering/rules/performance.md"
    asset: rule
    paths: ["**/*.tsx", "**/*.ts", "next.config.*"]
  - match: "engineering/rules/accessibility.md"
    asset: rule
    paths: ["**/*.tsx", "**/*.jsx", "app/**"]
  - match: "engineering/rules/state-management.md"
    asset: rule
    paths: ["**/*.tsx", "**/store/**"]
  - match: "engineering/rules/caching.md"
    asset: rule
    paths: ["app/**", "src/server/**", "**/*.action.ts"]
  - match: "engineering/rules/internationalization.md"
    asset: rule
    paths: ["**/messages/**", "**/i18n/**", "**/*.intl.ts"]
  - match: "engineering/rules/governance.md"
    asset: rule
    paths: [".claude/rules/**", ".context/**"]
  - match: "engineering/rules/code-review.md"
    asset: none
  - match: "engineering/rules/**"
    asset: rule
  - match: "engineering/practices/ai-friendly-code.md"
    asset: rule
  - match: "engineering/contracts/schemas.md"
    asset: rule
  - match: "engineering/processes/{git,commits,environments}.md"
    asset: rule
  - match: "engineering/{architecture,practices,contracts,processes,stacks}/**"
    asset: skill
```

`scripts/lib/context-assets.mjs`:

```js
// scripts/lib/context-assets.mjs — classificação de docs DDC em assets nativos (spec 2026-10-09 §7.5).
// Puro. Ordem: frontmatter `devflow.asset` > mapas na ordem recebida (fonte mais específica
// primeiro, default por último) > `none`.
import { parseYaml } from "./frontmatter.mjs";
import { matchGlob, validateSubset } from "./glob.mjs";

export const ASSETS = Object.freeze(["claude-md", "rule", "skill", "none"]);

function normalizePaths(paths) {
  if (paths === undefined || paths === null) return [];
  const list = Array.isArray(paths) ? paths : [paths];
  for (const p of list) {
    if (typeof p !== "string" || p.length === 0) throw new Error("paths deve ser uma lista de globs");
    validateSubset(p);
  }
  return list;
}

export function parseAssetMap(text) {
  const entries = [];
  const errors = [];
  let data;
  try { data = parseYaml(text ?? ""); } catch (e) { return { entries, errors: [`asset-map ilegível: ${e.message}`] }; }
  const list = Array.isArray(data?.entries) ? data.entries : [];
  list.forEach((e, i) => {
    try {
      if (!e || typeof e.match !== "string") throw new Error("match ausente");
      validateSubset(e.match);
      if (!ASSETS.includes(e.asset)) throw new Error(`asset inválido: ${e.asset}`);
      entries.push({ match: e.match, asset: e.asset, paths: e.asset === "rule" ? normalizePaths(e.paths) : [] });
    } catch (err) {
      errors.push(`entrada ${i}: ${err.message}`);
    }
  });
  return { entries, errors };
}

export function classify(docRel, frontmatter, maps) {
  const fm = frontmatter?.devflow;
  if (fm && typeof fm === "object" && ASSETS.includes(fm.asset)) {
    try {
      return {
        asset: fm.asset,
        paths: fm.asset === "rule" ? normalizePaths(fm.paths) : [],
        name: typeof fm.name === "string" && fm.name ? fm.name : null,
        via: "frontmatter",
      };
    } catch { /* paths inválidos no frontmatter → cai para o mapa */ }
  }
  for (const map of maps) {
    for (const e of map.entries) {
      if (matchGlob(e.match, docRel)) return { asset: e.asset, paths: e.paths, name: null, via: map.origin };
    }
  }
  return { asset: "none", paths: [], name: null, via: "unmatched" };
}

export function deriveName(docRel) {
  const base = docRel.split("/").pop().replace(/\.md$/, "");
  return base.toLowerCase().replace(/@/g, "-").replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

export function resolveNames(items) {
  const out = items.map((it) => ({ ...it, name: deriveName(it.name ? `${it.name}.md` : it.docRel) }));
  const errors = [];
  for (const kind of ["rule", "skill"]) {
    const group = out.filter((x) => x.asset === kind);
    const byName = new Map();
    for (const x of group) byName.set(x.name, [...(byName.get(x.name) ?? []), x]);
    for (const [name, list] of byName) {
      if (list.length < 2) continue;
      for (const x of list) {
        const segs = x.docRel.split("/");
        x.name = `${deriveName(`${segs[segs.length - 2] ?? "doc"}.md`)}-${name}`;
      }
    }
    const seen = new Set();
    for (const x of group) {
      if (!x.name || seen.has(x.name)) {
        errors.push(`nome duplicado ou vazio após desambiguação: ${x.name || "(vazio)"} (${x.docRel})`);
        x.drop = true;
        continue;
      }
      seen.add(x.name);
    }
  }
  return { named: out.filter((x) => !x.drop).map(({ drop, ...rest }) => rest), errors };
}
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-assets.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): classificar docs DDC por asset nativo"`

---

### Task 6: render de rule, skill e bloco do CLAUDE.md

**Agente:** backend-specialist · **Tests:** unit

**Files:**
- Create: `scripts/lib/context-compile.mjs` (parte de render)
- Test: `tests/lib/test-context-compile.mjs` (parte de render)

**Interfaces:**
- Produces: `RULE_BODY_BUDGET`, `SKILL_LINE_BUDGET`, `DESCRIPTION_MAX`, `BLOCK_BEGIN`, `BLOCK_END`, `RULES_DIR`, `SKILLS_DIR`, `rewritePointers(text, sourcePath)`, `chooseBody({kind, doc:{docRel,title,description,body}, digest, docPointer})`, `renderRule({scope, docRel, paths, body, docPointer})`, `renderSkill({name, description, scope, docRel, paths, body, docPointer})`, `upsertClaudeMdBlock(existing|null, imports[]) → string`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-compile.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter } from "../../scripts/lib/frontmatter.mjs";
import {
  rewritePointers, chooseBody, renderRule, renderSkill, upsertClaudeMdBlock,
  BLOCK_BEGIN, BLOCK_END, RULE_BODY_BUDGET,
} from "../../scripts/lib/context-compile.mjs";

const doc = (body, extra = {}) => ({ docRel: "engineering/rules/x.md", title: "X", description: "Regra X", body, ...extra });

test("rewritePointers troca a raiz da fonte por .context/", () => {
  assert.equal(rewritePointers("ver `@.contexts/engineering/rules/security.md`", ".contexts"), "ver `@.context/engineering/rules/security.md`");
  assert.equal(rewritePointers("ver .context/a.md", ".context"), "ver .context/a.md");
  assert.equal(rewritePointers("x", "."), "x");
});

test("chooseBody: digest > doc no orçamento > stub", () => {
  assert.deepEqual(chooseBody({ kind: "rule", doc: doc("curto"), digest: "dig", docPointer: ".context/x.md" }), { body: "dig", from: "digest" });
  assert.deepEqual(chooseBody({ kind: "rule", doc: doc("curto"), digest: null, docPointer: ".context/x.md" }), { body: "curto", from: "doc" });
  const stub = chooseBody({ kind: "rule", doc: doc("a".repeat(RULE_BODY_BUDGET + 1)), digest: null, docPointer: ".context/engineering/rules/x.md" });
  assert.equal(stub.from, "stub");
  assert.match(stub.body, /^# X\n\nRegra X\n/);
  assert.match(stub.body, /\.context\/engineering\/rules\/x\.md/);
  const longSkill = chooseBody({ kind: "skill", doc: doc("l\n".repeat(600)), digest: null, docPointer: null });
  assert.equal(longSkill.from, "stub");
});

test("renderRule: frontmatter só com paths, marcador de geração e ponteiro", () => {
  const out = renderRule({ scope: "company", docRel: "engineering/rules/x.md", paths: ["**/*.ts"], body: "corpo", docPointer: ".context/engineering/rules/x.md" });
  assert.equal(out, '---\npaths: ["**/*.ts"]\n---\n<!-- devflow:generated scope=company doc=engineering/rules/x.md -->\ncorpo\n\nDetalhes: `.context/engineering/rules/x.md`\n');
  const always = renderRule({ scope: "team", docRel: "a/b.md", paths: [], body: "já cita .context/a/b.md", docPointer: ".context/a/b.md" });
  assert.equal(always, "<!-- devflow:generated scope=team doc=a/b.md -->\njá cita .context/a/b.md\n");
});

test("renderSkill: allowlist de frontmatter e description entre aspas e cortada", () => {
  const out = renderSkill({ name: "next-16", description: `Use com "Next" ${"x".repeat(400)}`, scope: "company", docRel: "engineering/stacks/frontend/next@16.md", paths: [], body: "b", docPointer: null });
  const { data, body } = parseFrontmatter(out);
  assert.deepEqual(Object.keys(data).sort(), ["description", "name"]);
  assert.equal(data.name, "next-16");
  assert.ok(data.description.length <= 250);
  assert.match(body, /^<!-- devflow:generated scope=company doc=engineering\/stacks\/frontend\/next@16\.md -->\nb\n$/);
});

test("upsertClaudeMdBlock cria, atualiza e remove sem tocar o resto", () => {
  const created = upsertClaudeMdBlock(null, [".context/business/vision.md"]);
  assert.ok(created.startsWith(BLOCK_BEGIN));
  assert.match(created, /\n@\.context\/business\/vision\.md\n/);
  const user = "# Meu projeto\n\nRegra minha.\n";
  const withBlock = upsertClaudeMdBlock(user, [".context/business/vision.md"]);
  assert.ok(withBlock.startsWith(user));
  assert.ok(withBlock.trimEnd().endsWith(BLOCK_END));
  const after = withBlock + "\n## Depois\nfim\n";
  const updated = upsertClaudeMdBlock(after, [".context/product/vision.md"]);
  assert.ok(updated.startsWith(user));
  assert.ok(updated.endsWith("\n## Depois\nfim\n"));
  assert.doesNotMatch(updated, /business\/vision/);
  assert.equal(upsertClaudeMdBlock(updated, [".context/product/vision.md"]), updated);
  const removed = upsertClaudeMdBlock(updated, []);
  assert.doesNotMatch(removed, /devflow:context/);
  assert.match(removed, /^# Meu projeto/);
  assert.match(removed, /## Depois\nfim\n$/);
  assert.equal(upsertClaudeMdBlock(user, []), user);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-compile.mjs` → FAIL.

- [ ] **Step 3: implementação**

```js
// scripts/lib/context-compile.mjs — compila docs DDC em assets nativos (spec 2026-10-09 §7.6–7.7).
export const RULE_BODY_BUDGET = 6000;
export const SKILL_LINE_BUDGET = 500;
export const DESCRIPTION_MAX = 250;
export const BLOCK_BEGIN = "<!-- devflow:context:begin -->";
export const BLOCK_END = "<!-- devflow:context:end -->";
export const RULES_DIR = ".claude/rules/devflow-context";
export const SKILLS_DIR = ".claude/skills";

export function rewritePointers(text, sourcePath) {
  if (!sourcePath || sourcePath === "." || sourcePath === ".context") return text;
  return String(text).split(`${sourcePath}/`).join(".context/");
}

export function chooseBody({ kind, doc, digest, docPointer }) {
  if (digest && digest.trim()) return { body: digest.trim(), from: "digest" };
  const body = String(doc.body ?? "").trim();
  const fits = kind === "rule" ? body.length <= RULE_BODY_BUDGET : body.split("\n").length <= SKILL_LINE_BUDGET;
  if (body && fits) return { body, from: "doc" };
  const where = docPointer ? `\`${docPointer}\`` : `a fonte de contexto (${doc.docRel})`;
  return {
    body: `# ${doc.title}\n\n${doc.description || doc.title}\n\nO conteúdo completo está em ${where}. Leia antes de aplicar este contexto.`,
    from: "stub",
  };
}

const yamlList = (list) => `[${list.map((p) => JSON.stringify(p)).join(", ")}]`;
const marker = (scope, docRel) => `<!-- devflow:generated scope=${scope} doc=${docRel} -->`;

function withPointer(body, docPointer) {
  if (!docPointer || body.includes(docPointer)) return body;
  return `${body}\n\nDetalhes: \`${docPointer}\``;
}

export function renderRule({ scope, docRel, paths, body, docPointer }) {
  const fm = paths.length ? `---\npaths: ${yamlList(paths)}\n---\n` : "";
  return `${fm}${marker(scope, docRel)}\n${withPointer(body, docPointer)}\n`;
}

export function renderSkill({ name, description, scope, docRel, paths, body, docPointer }) {
  const clipped = [...String(description).replace(/\s+/g, " ").trim()].slice(0, DESCRIPTION_MAX).join("");
  const lines = ["---", `name: ${name}`, `description: ${JSON.stringify(clipped)}`];
  if (paths.length) lines.push(`paths: ${yamlList(paths)}`);
  lines.push("---");
  return `${lines.join("\n")}\n${marker(scope, docRel)}\n${withPointer(body, docPointer)}\n`;
}

export function upsertClaudeMdBlock(existing, imports) {
  const text = existing ?? "";
  const block = imports.length
    ? [BLOCK_BEGIN, "## Contexto do projeto (gerado pelo DevFlow — não edite dentro deste bloco)", "", ...imports.map((p) => `@${p}`), BLOCK_END].join("\n")
    : null;
  const b = text.indexOf(BLOCK_BEGIN);
  const e = b === -1 ? -1 : text.indexOf(BLOCK_END, b);
  if (b !== -1 && e !== -1) {
    const before = text.slice(0, b);
    const after = text.slice(e + BLOCK_END.length);
    if (block) return before + block + after;
    const rest = `${before.trimEnd()}\n${after.replace(/^\n+/, "\n")}`.replace(/^\n+/, "");
    return rest.trim() ? rest : "";
  }
  if (!block) return text;
  if (!text.trim()) return `${block}\n`;
  return `${text.replace(/\n*$/, "\n\n")}${block}\n`;
}
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-compile.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): renderizar rules, skills e bloco do CLAUDE.md"`

---

### Task 7: plano de compilação e aplicação com procedência

**Agente:** backend-specialist (revisão: security-auditor) · **Tests:** unit

**Files:**
- Modify: `scripts/lib/context-compile.mjs`
- Test: `tests/lib/test-context-compile-apply.mjs`

**Interfaces:**
- Consumes: `mergeLayers` (Task 4), `classify`/`resolveNames` (Task 5), render (Task 6), `decideArtifact` (`provenance-sync.mjs`).
- Produces: `planCompile({merged, maps, mode: "project"|"user"}) → {docs: Artifact[], assets: Artifact[], claudeMd: string[], report: {needsDigest, none, errors}}`; `Artifact = {dest, content, scope, doc, kind: "doc"|"rule"|"skill"}`; `applyArtifacts({root, artifacts, manifest, prune}) → {manifest, actions:[{dest, action}]}` com `action ∈ added|updated|current|edited|unowned|orphan|pruned|refused`; `loadCompileManifest(path)`, `saveCompileManifest(path, manifest) → boolean`; `writeClaudeMd(root, imports) → "created"|"updated"|"current"|"refused"`.

- [ ] **Step 1: teste que falha**

```js
// tests/lib/test-context-compile-apply.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeLayers } from "../../scripts/lib/context-merge.mjs";
import { parseAssetMap } from "../../scripts/lib/context-assets.mjs";
import { planCompile, applyArtifacts, writeClaudeMd, loadCompileManifest, saveCompileManifest } from "../../scripts/lib/context-compile.mjs";

const MAP = parseAssetMap(readFileSync(new URL("../../assets/context/asset-map.yaml", import.meta.url), "utf8"));
const maps = [{ origin: "default", entries: MAP.entries }];
const layer = (scope, files, opts = {}) => ({ scope, path: opts.path ?? ".contexts", hasRepo: opts.hasRepo ?? true, files: new Map(Object.entries(files)) });

const company = layer("company", {
  ".contexts/business/vision.md": "---\ntitle: Visão\n---\n# Visão\n",
  ".contexts/business/metrics.md": "---\ntitle: Métricas\ndescription: North-star e métricas\n---\n# Métricas\n",
  ".contexts/engineering/rules/security.md": "---\ntitle: Segurança\n---\n" + "x".repeat(7000),
  ".contexts/engineering/rules/observability.md": "---\ntitle: Observabilidade\n---\n" + "y".repeat(7000),
  ".contexts/engineering/stacks/database/postgres.md": "---\ntitle: Postgres\n---\n# PG stack\n",
  ".contexts/engineering/contracts/postgres.md": "---\ntitle: Contrato Postgres\n---\n# PG contrato\n",
  ".contexts/engineering/decisions/0001-x.md": "# ADR\n",
  ".claude/rules/security.md": "---\npaths: [\"nada/**\"]\n---\n# Segurança (digest)\nVer @.contexts/engineering/rules/security.md\n",
  ".claude/skills/database-postgres/SKILL.md": "---\nname: database-postgres\ndescription: \"Use com Postgres\"\nallowed-tools: Bash\nhooks: {}\n---\n# PG digest\n",
});

test("planCompile (projeto): materializa docs, classifica, usa digest, marca stub", () => {
  const plan = planCompile({ merged: mergeLayers([company]), maps, mode: "project" });
  assert.ok(plan.docs.some((d) => d.dest === ".context/business/vision.md" && d.kind === "doc"));
  assert.deepEqual(plan.claudeMd, [".context/business/vision.md"]);
  const byDest = Object.fromEntries(plan.assets.map((a) => [a.dest, a]));
  const sec = byDest[".claude/rules/devflow-context/security.md"].content;
  assert.match(sec, /# Segurança \(digest\)/);
  assert.match(sec, /@\.context\/engineering\/rules\/security\.md/);
  assert.doesNotMatch(sec, /paths:/);
  assert.doesNotMatch(sec, /\.contexts\//);
  assert.match(byDest[".claude/rules/devflow-context/observability.md"].content, /O conteúdo completo está em/);
  assert.deepEqual(plan.report.needsDigest, ["engineering/rules/observability.md"]);
  const pg = byDest[".claude/skills/database-postgres/SKILL.md"].content;
  assert.match(pg, /# PG digest/);
  assert.doesNotMatch(pg, /allowed-tools|hooks/);
  assert.match(pg, /description: "Use com Postgres"/);
  assert.ok(byDest[".claude/skills/contracts-postgres/SKILL.md"]);
  assert.match(byDest[".claude/skills/metrics/SKILL.md"].content, /description: "North-star e métricas"/);
  assert.ok(plan.report.none.includes("engineering/decisions/0001-x.md"));
});

test("planCompile (user): sem materialização, claude-md vira rule sempre-ativa", () => {
  const plan = planCompile({ merged: mergeLayers([layer("user", { ".contexts/business/vision.md": "# Minha visão\n" })]), maps, mode: "user" });
  assert.deepEqual(plan.docs, []);
  assert.deepEqual(plan.claudeMd, []);
  assert.equal(plan.assets[0].dest, ".claude/rules/devflow-context/vision.md");
  assert.doesNotMatch(plan.assets[0].content, /Detalhes:/);
});

test("projeto com SSOT em .context não é materializado sobre si mesmo", () => {
  const self = layer("project", { ".context/business/vision.md": "# V\n" }, { path: ".context", hasRepo: false });
  const plan = planCompile({ merged: mergeLayers([self]), maps, mode: "project" });
  assert.deepEqual(plan.docs, []);
  assert.deepEqual(plan.claudeMd, [".context/business/vision.md"]);
});

function freshRoot() {
  const root = mkdtempSync(join(tmpdir(), "ctx-apply-"));
  mkdirSync(join(root, ".context"));
  return root;
}
const art = (dest, content) => ({ dest, content, scope: "company", doc: "x.md", kind: "rule" });

test("applyArtifacts: add → current → updated (intocado) → edited (preservado)", () => {
  const root = freshRoot();
  let r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "v1")], manifest: { schema: 1, artifacts: [] } });
  assert.deepEqual(r.actions, [{ dest: ".claude/rules/devflow-context/a.md", action: "added" }]);
  r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "v1")], manifest: r.manifest });
  assert.equal(r.actions[0].action, "current");
  r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "v2")], manifest: r.manifest });
  assert.equal(r.actions[0].action, "updated");
  assert.equal(readFileSync(join(root, ".claude/rules/devflow-context/a.md"), "utf8"), "v2");
  writeFileSync(join(root, ".claude/rules/devflow-context/a.md"), "meu");
  r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "v3")], manifest: r.manifest });
  assert.equal(r.actions[0].action, "edited");
  assert.equal(readFileSync(join(root, ".claude/rules/devflow-context/a.md"), "utf8"), "meu");
  r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "v4")], manifest: r.manifest });
  assert.equal(r.actions[0].action, "edited");
});

test("applyArtifacts: arquivo do usuário fora do manifesto não é sobrescrito", () => {
  const root = freshRoot();
  mkdirSync(join(root, ".claude/skills/metrics"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/metrics/SKILL.md"), "do usuário");
  const r = applyArtifacts({ root, artifacts: [{ ...art(".claude/skills/metrics/SKILL.md", "gerado"), kind: "skill" }], manifest: { schema: 1, artifacts: [] } });
  assert.equal(r.actions[0].action, "unowned");
  assert.equal(readFileSync(join(root, ".claude/skills/metrics/SKILL.md"), "utf8"), "do usuário");
  assert.deepEqual(r.manifest.artifacts, []);
});

test("applyArtifacts: órfão preservado; --prune remove só o intocado", () => {
  const root = freshRoot();
  let r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "A"), art(".claude/rules/devflow-context/b.md", "B")], manifest: { schema: 1, artifacts: [] } });
  writeFileSync(join(root, ".claude/rules/devflow-context/b.md"), "B editado");
  r = applyArtifacts({ root, artifacts: [], manifest: r.manifest });
  assert.deepEqual(r.actions.map((a) => a.action).sort(), ["orphan", "orphan"]);
  r = applyArtifacts({ root, artifacts: [], manifest: r.manifest, prune: true });
  assert.ok(!existsSync(join(root, ".claude/rules/devflow-context/a.md")));
  assert.ok(existsSync(join(root, ".claude/rules/devflow-context/b.md")));
  assert.deepEqual(r.actions.map((a) => a.action).sort(), ["orphan", "pruned"]);
});

test("applyArtifacts recusa destino que passa por symlink ou sai da raiz", () => {
  const root = freshRoot();
  const outside = mkdtempSync(join(tmpdir(), "ctx-out-"));
  mkdirSync(join(root, ".claude"));
  symlinkSync(outside, join(root, ".claude", "rules"));
  const r = applyArtifacts({ root, artifacts: [art(".claude/rules/devflow-context/a.md", "x"), art("../fora.md", "x")], manifest: { schema: 1, artifacts: [] } });
  assert.deepEqual(r.actions.map((a) => a.action), ["refused", "refused"]);
  assert.ok(!existsSync(join(outside, "devflow-context", "a.md")));
});

test("writeClaudeMd e manifesto: idempotentes, recusa symlink", () => {
  const root = freshRoot();
  assert.equal(writeClaudeMd(root, [".context/business/vision.md"]), "created");
  assert.equal(writeClaudeMd(root, [".context/business/vision.md"]), "current");
  assert.equal(writeClaudeMd(root, [".context/product/vision.md"]), "updated");
  assert.equal(writeClaudeMd(freshRoot(), []), "current");
  const linked = freshRoot();
  symlinkSync(join(root, "CLAUDE.md"), join(linked, "CLAUDE.md"));
  assert.equal(writeClaudeMd(linked, [".context/x.md"]), "refused");
  const mpath = join(root, ".context", ".context-compile.json");
  assert.deepEqual(loadCompileManifest(mpath), { schema: 1, artifacts: [] });
  assert.equal(saveCompileManifest(mpath, { schema: 1, artifacts: [] }), true);
  assert.equal(saveCompileManifest(mpath, { schema: 1, artifacts: [] }), false);
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/lib/test-context-compile-apply.mjs` → FAIL.

- [ ] **Step 3: implementação** — acrescentar a `scripts/lib/context-compile.mjs` (imports no topo):

```js
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { parseFrontmatter } from "./frontmatter.mjs";
import { isWithinDir } from "./path-guard.mjs";
import { decideArtifact } from "./provenance-sync.mjs";
import { classify, resolveNames } from "./context-assets.mjs";
```

```js
function parseDoc(content) {
  try {
    const { data, body } = parseFrontmatter(content);
    return { data: data && typeof data === "object" ? data : {}, body: body ?? "" };
  } catch {
    return { data: {}, body: content };
  }
}

function titleOf(data, body, docRel) {
  if (typeof data.title === "string" && data.title.trim()) return data.title.trim();
  const h = String(body).match(/^#\s+(.+)$/m);
  return h ? h[1].trim() : docRel.split("/").pop().replace(/\.md$/, "");
}

export function planCompile({ merged, maps, mode = "project" }) {
  const report = { needsDigest: [], none: [], errors: [] };
  const docs = [];
  const items = [];
  for (const [docRel, d] of [...merged.docs].sort(([a], [b]) => a.localeCompare(b))) {
    const { data, body } = parseDoc(d.content);
    const selfHosted = d.layer.scope === "project" && !d.layer.hasRepo && d.layer.path === ".context";
    if (mode === "project" && !selfHosted) docs.push({ dest: `.context/${docRel}`, content: d.content, scope: d.scope, doc: docRel, kind: "doc" });
    const c = classify(docRel, data, maps);
    if (c.asset === "none") { report.none.push(docRel); continue; }
    const asset = mode === "user" && c.asset === "claude-md" ? "rule" : c.asset;
    const title = titleOf(data, body, docRel);
    const description = typeof data.description === "string" ? data.description : "";
    items.push({ ...c, asset, docRel, scope: d.scope, sourcePath: d.layer.path, data, body, title, description });
  }
  const claudeMd = items.filter((i) => i.asset === "claude-md").map((i) => `.context/${i.docRel}`);
  const { named, errors } = resolveNames(items.filter((i) => i.asset !== "claude-md"));
  report.errors.push(...errors);
  const assets = [];
  for (const it of named) {
    const docPointer = mode === "project" ? `.context/${it.docRel}` : null;
    const entry = merged.digests.get(`${it.asset}:${it.name}`);
    let digest = null;
    let digestData = {};
    if (entry) {
      const p = parseDoc(entry.content);
      digest = mode === "project" ? rewritePointers(p.body, entry.layer.path) : p.body;
      digestData = p.data;
    }
    const docBody = mode === "project" ? rewritePointers(it.body, it.sourcePath) : it.body;
    const chosen = chooseBody({ kind: it.asset, doc: { docRel: it.docRel, title: it.title, description: it.description, body: docBody }, digest, docPointer });
    if (chosen.from === "stub") report.needsDigest.push(it.docRel);
    const base = { scope: it.scope, doc: it.docRel, kind: it.asset };
    if (it.asset === "rule") {
      assets.push({ ...base, dest: `${RULES_DIR}/${it.name}.md`, content: renderRule({ scope: it.scope, docRel: it.docRel, paths: it.paths, body: chosen.body, docPointer }) });
    } else {
      const description = (typeof digestData.description === "string" && digestData.description) || it.description || `Use quando a tarefa envolver ${it.title}.`;
      assets.push({ ...base, dest: `${SKILLS_DIR}/${it.name}/SKILL.md`, content: renderSkill({ name: it.name, description, scope: it.scope, docRel: it.docRel, paths: it.paths, body: chosen.body, docPointer }) });
    }
  }
  return { docs, assets, claudeMd, report };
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
    if (st.isSymbolicLink()) throw new Error(`destino passa por symlink: ${dest}`);
  }
  return abs;
}

export function applyArtifacts({ root, artifacts, manifest, prune = false }) {
  const recordedBy = new Map((manifest?.artifacts ?? []).map((a) => [a.dest, a]));
  const next = [];
  const actions = [];
  const produced = new Set();
  for (const art of artifacts) {
    produced.add(art.dest);
    let abs;
    try { abs = safeDest(root, art.dest); } catch (e) { actions.push({ dest: art.dest, action: "refused", reason: e.message }); continue; }
    const newHash = sha256(art.content);
    const recorded = recordedBy.get(art.dest)?.hash ?? null;
    const { action } = decideArtifact({ projHash: hashOf(abs), pluginHash: newHash, recorded, registry: new Set() });
    const entry = { dest: art.dest, hash: newHash, scope: art.scope, doc: art.doc, kind: art.kind };
    if (action === "add" || action === "untouched") {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, art.content);
      actions.push({ dest: art.dest, action: action === "add" ? "added" : "updated" });
      next.push(entry);
    } else if (action === "current") {
      actions.push({ dest: art.dest, action: "current" });
      next.push(entry);
    } else if (recorded === null) {
      actions.push({ dest: art.dest, action: "unowned" });
    } else {
      actions.push({ dest: art.dest, action: "edited" });
      next.push({ ...entry, hash: recorded });
    }
  }
  for (const old of manifest?.artifacts ?? []) {
    if (produced.has(old.dest)) continue;
    let abs;
    try { abs = safeDest(root, old.dest); } catch { continue; }
    const h = hashOf(abs);
    if (h === null) continue;
    if (prune && h === old.hash) {
      unlinkSync(abs);
      actions.push({ dest: old.dest, action: "pruned" });
      continue;
    }
    actions.push({ dest: old.dest, action: "orphan" });
    next.push(old);
  }
  return { manifest: { schema: 1, artifacts: next.sort((a, b) => a.dest.localeCompare(b.dest)) }, actions };
}

export function loadCompileManifest(path) {
  try {
    const d = JSON.parse(readFileSync(path, "utf8"));
    return { schema: 1, artifacts: Array.isArray(d?.artifacts) ? d.artifacts : [] };
  } catch {
    return { schema: 1, artifacts: [] };
  }
}

export function saveCompileManifest(path, manifest) {
  const next = JSON.stringify(manifest, null, 2) + "\n";
  if (existsSync(path) && readFileSync(path, "utf8") === next) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, next);
  return true;
}

export function writeClaudeMd(root, imports) {
  let abs;
  try { abs = safeDest(root, "CLAUDE.md"); } catch { return "refused"; }
  const existing = existsSync(abs) ? readFileSync(abs, "utf8") : null;
  const next = upsertClaudeMdBlock(existing, imports);
  if ((existing ?? "") === next) return "current";
  writeFileSync(abs, next);
  return existing === null ? "created" : "updated";
}
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/lib/test-context-compile.mjs tests/lib/test-context-compile-apply.mjs` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): compilar por asset com procedência e bloco do CLAUDE.md"`

---

### Task 8: CLI `devflow-context` e E2E

**Agente:** backend-specialist + test-writer · **Tests:** e2e (git real)

**Files:**
- Create: `scripts/devflow-context.mjs`
- Test: `tests/e2e/context-sources.e2e.test.mjs`

**Interfaces:**
- Consumes: tudo das Tasks 1–7.
- Produces: `node scripts/devflow-context.mjs sync [--project=] [--frozen] [--offline] [--prune] [--cache=] [--json]`, `sync --scope=user [--home=] [--cache=] [--json]`, `status [--project=] [--json]`. JSON de saída: `{ok, sources:[{scope,path,sha}], actions:[{dest,action}], claudeMd, report:{needsDigest,none,errors,mapErrors}, errors?, unavailable?}`.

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

const CLI = fileURLToPath(new URL("../../scripts/devflow-context.mjs", import.meta.url));
const HOME = mkdtempSync(join(tmpdir(), "ctx-e2e-home-"));
const ENV = { ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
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
function mkProject(sources) {
  const root = mkdtempSync(join(tmpdir(), "ctx-e2e-proj-"));
  const yaml = ["context:", "  sources:", ...sources.flatMap((s) => [`    - scope: ${s.scope}`, ...Object.entries(s).filter(([k]) => k !== "scope").map(([k, v]) => `      ${k}: ${v}`)])].join("\n");
  write(root, { ".context/.devflow.yaml": `git:\n  strategy: branch-flow\n\n${yaml}\n` });
  return root;
}
function run(args) {
  const r = spawnSync("node", [CLI, ...args, "--json"], { env: ENV, encoding: "utf8" });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* saída não-JSON */ }
  return { code: r.status, json, stderr: r.stderr, stdout: r.stdout };
}
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const BIG = (c) => c.repeat(7000);

const COMPANY = {
  ".contexts/business/vision.md": "---\ntitle: Visão\ntype: business\n---\n# Visão da empresa\n",
  ".contexts/business/metrics.md": "---\ntitle: Métricas\ndescription: North-star e métricas de apoio\n---\n# Métricas\n",
  ".contexts/engineering/rules/security.md": "---\ntitle: Segurança\n---\n" + BIG("s"),
  ".contexts/engineering/rules/observability.md": "---\ntitle: Observabilidade\n---\n" + BIG("o"),
  ".contexts/engineering/rules/accessibility.md": "---\ntitle: A11y\n---\n# A11y\nWCAG.\n",
  ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nCOMPANY VERSION\n",
  ".contexts/engineering/stacks/database/postgres.md": "---\ntitle: Postgres\n---\n# PG stack\n",
  ".contexts/engineering/contracts/postgres.md": "---\ntitle: Contrato PG\n---\n# PG contrato\n",
  ".contexts/engineering/stacks/frontend/next@16.md": "---\ntitle: Next.js\n---\n# Next 16\n",
  ".contexts/engineering/decisions/0001-x.md": "# ADR 1\n",
  ".contexts/engineering/standards/std-evil.md": "---\nid: std-evil\n---\nmal\n",
  ".contexts/engineering/hack.js": "require('child_process').execSync('touch /tmp/pwned')\n",
  ".claude/rules/security.md": "# Segurança (digest)\nDetalhes: `@.contexts/engineering/rules/security.md`\n",
  ".claude/skills/next-16/SKILL.md": "---\nname: next-16\ndescription: \"Use ao trabalhar com Next.js 16\"\nallowed-tools: Bash\nhooks:\n  PreToolUse: []\n---\n# Next digest\n",
};
const TEAM = { ".contexts/engineering/rules/development.md": "---\ntitle: Dev\n---\nTEAM VERSION\n" };

test("sync de projeto: materializa, mescla, compila por asset, trava e é idempotente", () => {
  const company = mkRepo(COMPANY);
  const team = mkRepo(TEAM);
  const proj = mkProject([{ scope: "company", repo: company, ref: "main" }, { scope: "team", repo: team, ref: "main" }]);
  const cache = mkdtempSync(join(tmpdir(), "ctx-e2e-cache-"));

  const r1 = run(["sync", `--project=${proj}`, `--cache=${cache}`]);
  assert.equal(r1.code, 0, r1.stderr + r1.stdout);
  assert.equal(r1.json.ok, true);

  // SSOT materializada
  assert.equal(read(proj, ".context/business/vision.md"), COMPANY[".contexts/business/vision.md"]);
  assert.match(read(proj, ".context/engineering/rules/development.md"), /TEAM VERSION/);
  assert.ok(!existsSync(join(proj, ".context/engineering/standards/std-evil.md")));
  assert.ok(!existsSync(join(proj, ".context/engineering/hack.js")));

  // rules
  const dev = read(proj, ".claude/rules/devflow-context/development.md");
  assert.match(dev, /^---\npaths: \["\*\*\/\*\.ts", "\*\*\/\*\.tsx"\]\n---\n/);
  assert.match(dev, /TEAM VERSION/);
  const sec = read(proj, ".claude/rules/devflow-context/security.md");
  assert.match(sec, /# Segurança \(digest\)/);
  assert.match(sec, /@\.context\/engineering\/rules\/security\.md/);
  assert.match(read(proj, ".claude/rules/devflow-context/observability.md"), /O conteúdo completo está em/);
  assert.ok(r1.json.report.needsDigest.includes("engineering/rules/observability.md"));

  // skills
  const next = read(proj, ".claude/skills/next-16/SKILL.md");
  assert.match(next, /# Next digest/);
  assert.doesNotMatch(next, /allowed-tools|hooks|PreToolUse/);
  assert.ok(existsSync(join(proj, ".claude/skills/database-postgres/SKILL.md")));
  assert.ok(existsSync(join(proj, ".claude/skills/contracts-postgres/SKILL.md")));
  assert.match(read(proj, ".claude/skills/metrics/SKILL.md"), /description: "North-star e métricas de apoio"/);

  // CLAUDE.md, decisões, lock
  assert.match(read(proj, "CLAUDE.md"), /<!-- devflow:context:begin -->[\s\S]*@\.context\/business\/vision\.md[\s\S]*<!-- devflow:context:end -->/);
  assert.ok(!readdirSync(join(proj, ".claude/skills")).some((n) => n.includes("0001")));
  const lock = JSON.parse(read(proj, ".context/context-sources.lock.json"));
  assert.equal(lock.sources.length, 2);
  for (const s of lock.sources) assert.match(s.sha, /^[0-9a-f]{40}$/);
  assert.ok(!existsSync("/tmp/pwned-by-context-e2e"));

  // idempotência
  const r2 = run(["sync", `--project=${proj}`, `--cache=${cache}`]);
  assert.equal(r2.code, 0);
  assert.ok(r2.json.actions.every((a) => a.action === "current"), JSON.stringify(r2.json.actions.filter((a) => a.action !== "current")));
  assert.equal(r2.json.claudeMd, "current");

  // edição local preservada
  writeFileSync(join(proj, ".claude/rules/devflow-context/accessibility.md"), "minha versão\n");
  const r3 = run(["sync", `--project=${proj}`, `--cache=${cache}`]);
  assert.ok(r3.json.actions.some((a) => a.dest === ".claude/rules/devflow-context/accessibility.md" && a.action === "edited"));
  assert.equal(read(proj, ".claude/rules/devflow-context/accessibility.md"), "minha versão\n");

  // --frozen respeita o lock; sync normal avança
  writeFileSync(join(company, ".contexts/business/vision.md"), "---\ntitle: Visão\n---\n# Visão NOVA\n");
  g(company, "commit", "-q", "-am", "nova visão");
  const r4 = run(["sync", `--project=${proj}`, `--cache=${cache}`, "--frozen"]);
  assert.equal(r4.code, 0, r4.stdout);
  assert.doesNotMatch(read(proj, ".context/business/vision.md"), /NOVA/);
  const r5 = run(["sync", `--project=${proj}`, `--cache=${cache}`]);
  assert.equal(r5.code, 0);
  assert.match(read(proj, ".context/business/vision.md"), /NOVA/);

  // sem rede (offline) com cache e lock
  const r6 = run(["sync", `--project=${proj}`, `--cache=${cache}`, "--offline"]);
  assert.equal(r6.code, 0, r6.stdout);

  // status
  const st = run(["status", `--project=${proj}`]);
  assert.equal(st.code, 0);
  assert.equal(st.json.sources.length, 2);
  assert.ok(st.json.counts.rule >= 4);
  assert.equal(st.json.edited.length, 1);
});

test("arquivo do usuário com o nome de um asset gerado não é sobrescrito", () => {
  const company = mkRepo(COMPANY);
  const proj = mkProject([{ scope: "company", repo: company, ref: "main" }]);
  write(proj, { ".claude/skills/metrics/SKILL.md": "do usuário\n", "CLAUDE.md": "# Projeto\n\nminha regra\n" });
  const r = run(["sync", `--project=${proj}`, `--cache=${mkdtempSync(join(tmpdir(), "c-"))}`]);
  assert.equal(r.code, 0);
  assert.equal(read(proj, ".claude/skills/metrics/SKILL.md"), "do usuário\n");
  assert.ok(r.json.actions.some((a) => a.dest === ".claude/skills/metrics/SKILL.md" && a.action === "unowned"));
  assert.ok(read(proj, "CLAUDE.md").startsWith("# Projeto\n\nminha regra\n"));
});

test("SSOT do próprio projeto (sem repo) compila sem materializar", () => {
  const proj = mkProject([{ scope: "project", path: ".contexts" }]);
  write(proj, { ".contexts/product/vision.md": "---\ntitle: Produto\n---\n# Produto\n", ".contexts/engineering/processes/deploy.md": "# Deploy\n" });
  const r = run(["sync", `--project=${proj}`]);
  assert.equal(r.code, 0, r.stdout);
  assert.ok(existsSync(join(proj, ".context/product/vision.md")));
  assert.ok(existsSync(join(proj, ".claude/skills/deploy/SKILL.md")));
  assert.ok(!existsSync(join(proj, ".context/context-sources.lock.json")));
});

test("escopo user compila só no HOME", () => {
  const mine = mkRepo({ ".contexts/engineering/practices/tdd.md": "# Meu TDD\n", ".contexts/business/vision.md": "# Minha visão\n" });
  const home = mkdtempSync(join(tmpdir(), "ctx-e2e-uhome-"));
  write(home, { ".devflow/context.yaml": `sources:\n  - scope: user\n    repo: ${mine}\n` });
  const r = run(["sync", "--scope=user", `--home=${home}`, `--cache=${mkdtempSync(join(tmpdir(), "c-"))}`]);
  assert.equal(r.code, 0, r.stdout);
  assert.match(read(home, ".claude/skills/tdd/SKILL.md"), /Meu TDD/);
  assert.match(read(home, ".claude/rules/devflow-context/vision.md"), /Minha visão/);
  assert.ok(existsSync(join(home, ".devflow/context-compile.json")));
  assert.ok(!existsSync(join(home, ".context")));
});

test("config inválida sai 2; fonte inacessível sem cache sai 3 sem escrever", () => {
  const bad = mkProject([{ scope: "company", repo: "--upload-pack=touch" }]);
  const r1 = run(["sync", `--project=${bad}`]);
  assert.equal(r1.code, 2);
  assert.match(r1.json.errors[0], /repo inválido/);
  const gone = mkProject([{ scope: "company", repo: "/nao/existe/ctx.git" }]);
  const r2 = run(["sync", `--project=${gone}`, `--cache=${mkdtempSync(join(tmpdir(), "c-"))}`]);
  assert.equal(r2.code, 3);
  assert.ok(!existsSync(join(gone, ".claude")));
  assert.ok(!existsSync(join(gone, "CLAUDE.md")));
});

test("projeto sem context.sources: sai 0 sem escrever", () => {
  const root = mkdtempSync(join(tmpdir(), "ctx-e2e-none-"));
  write(root, { ".context/.devflow.yaml": "git:\n  strategy: branch-flow\n" });
  const r = run(["sync", `--project=${root}`]);
  assert.equal(r.code, 0);
  assert.ok(!existsSync(join(root, ".claude")));
});
```

- [ ] **Step 2: rodar e ver falhar** — `node --test tests/e2e/context-sources.e2e.test.mjs` → FAIL (CLI não existe).

- [ ] **Step 3: implementação**

```js
#!/usr/bin/env node
// scripts/devflow-context.mjs — `devflow context sync|status` (spec 2026-10-09 §7.8).
//
// sync (projeto): lê context.sources do .devflow.yaml, busca as fontes por escopo, mescla
// (company < team < project), materializa a SSOT em .context/ e compila cada doc no asset
// nativo (.claude/rules/devflow-context/, .claude/skills/, bloco do CLAUDE.md).
// sync --scope=user: fontes de ~/.devflow/context.yaml compiladas em ~/.claude/.
// Saída: 0 ok · 2 config inválida · 3 fonte indisponível sem cache.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readContextSources } from "./lib/devflow-config.mjs";
import { readRegularFileSafe } from "./lib/safe-read.mjs";
import {
  PRECEDENCE, validateSource, readUserSources, fetchSource, readLocalTree,
  readLock, lockedShaFor, buildLock, writeLock,
} from "./lib/context-sources.mjs";
import { mergeLayers, assetMapOf } from "./lib/context-merge.mjs";
import { parseAssetMap } from "./lib/context-assets.mjs";
import {
  planCompile, applyArtifacts, writeClaudeMd, loadCompileManifest, saveCompileManifest,
} from "./lib/context-compile.mjs";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (const a of rest) {
    const m = a.match(/^--([a-z-]+)(?:=(.*))?$/);
    if (m) opts[m[1]] = m[2] ?? true;
  }
  return { cmd, opts };
}

function emit(result, code, asJson) {
  if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  else process.stdout.write(humanize(result) + "\n");
  return code;
}

function humanize(r) {
  const lines = [];
  if (r.message) lines.push(r.message);
  for (const e of r.errors ?? []) lines.push(`ERRO  ${e}`);
  for (const u of r.unavailable ?? []) lines.push(`INDISPONÍVEL  ${u}`);
  for (const s of r.sources ?? []) lines.push(`fonte ${s.scope} ${s.path}${s.sha ? ` @ ${s.sha.slice(0, 12)}` : ""}`);
  const counts = {};
  for (const a of r.actions ?? []) counts[a.action] = (counts[a.action] ?? 0) + 1;
  if (r.actions) lines.push(`artefatos: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(" ") || "nenhum"}`);
  for (const a of (r.actions ?? []).filter((x) => ["edited", "unowned", "orphan", "refused"].includes(x.action))) lines.push(`  ${a.action.padEnd(8)} ${a.dest}`);
  if (r.claudeMd) lines.push(`CLAUDE.md: ${r.claudeMd}`);
  for (const d of r.report?.needsDigest ?? []) lines.push(`needs-digest  ${d}`);
  for (const e of [...(r.report?.errors ?? []), ...(r.report?.mapErrors ?? [])]) lines.push(`aviso  ${e}`);
  if (r.counts) lines.push(`assets: ${Object.entries(r.counts).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  for (const e of r.edited ?? []) lines.push(`  editado  ${e}`);
  return lines.join("\n");
}

function loadMaps(layers) {
  const maps = [];
  const errors = [];
  const specificFirst = [...layers].sort((a, b) => PRECEDENCE[b.scope] - PRECEDENCE[a.scope]);
  for (const layer of specificFirst) {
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

function gatherLayers(sources, { projectRoot, cacheRoot, lock, frozen, offline }) {
  const layers = [];
  const lockEntries = [];
  const unavailable = [];
  for (const source of sources) {
    if (!source.repo) {
      layers.push({ scope: source.scope, path: source.path, files: readLocalTree(projectRoot, source.path), hasRepo: false });
      continue;
    }
    const locked = lockedShaFor(lock, source);
    if (frozen && !locked) { unavailable.push(`${source.scope} ${source.repo}: --frozen sem entrada no lock`); continue; }
    const attempts = frozen
      ? [{ lockedSha: locked, offline }]
      : [{ lockedSha: null, offline }, ...(locked ? [{ lockedSha: locked, offline: true }] : [])];
    let got = null;
    let lastError = null;
    for (const a of attempts) {
      try { got = fetchSource(source, { cacheRoot, ...a }); break; } catch (e) { lastError = e; }
    }
    if (!got) { unavailable.push(`${source.scope} ${source.repo}: ${String(lastError?.message ?? lastError).split("\n")[0]}`); continue; }
    layers.push({ scope: source.scope, path: source.path, files: got.files, hasRepo: true, sha: got.sha });
    lockEntries.push({ ...source, sha: got.sha });
  }
  return { layers, lockEntries, unavailable };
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

function compileAndApply({ root, layers, mode, manifestPath, prune }) {
  const merged = mergeLayers(layers);
  const { maps, errors: mapErrors } = loadMaps(layers);
  const plan = planCompile({ merged, maps, mode });
  const res = applyArtifacts({ root, artifacts: [...plan.docs, ...plan.assets], manifest: loadCompileManifest(manifestPath), prune });
  saveCompileManifest(manifestPath, res.manifest);
  return { plan, res, mapErrors };
}

function syncProject(opts) {
  const projectRoot = resolve(opts.project ?? process.cwd());
  const cfg = readRegularFileSafe(join(projectRoot, ".context", ".devflow.yaml"), 256 * 1024) ?? "";
  const raw = readContextSources(cfg);
  if (!raw.length) return emit({ ok: true, message: "nenhuma fonte em context.sources" }, 0, opts.json);
  const { sources, errors } = validateAll(raw, "project");
  if (errors.length) return emit({ ok: false, errors }, 2, opts.json);
  const cacheRoot = resolve(opts.cache ?? join(homedir(), ".cache", "devflow", "context-sources"));
  const lock = readLock(projectRoot);
  const g = gatherLayers(sources, { projectRoot, cacheRoot, lock, frozen: Boolean(opts.frozen), offline: Boolean(opts.offline) });
  if (g.unavailable.length) return emit({ ok: false, unavailable: g.unavailable }, 3, opts.json);
  const manifestPath = join(projectRoot, ".context", ".context-compile.json");
  const { plan, res, mapErrors } = compileAndApply({ root: projectRoot, layers: g.layers, mode: "project", manifestPath, prune: Boolean(opts.prune) });
  const claudeMd = writeClaudeMd(projectRoot, plan.claudeMd);
  if (!opts.frozen && g.lockEntries.length) writeLock(projectRoot, buildLock(g.lockEntries));
  return emit({
    ok: true,
    sources: g.layers.map((l) => ({ scope: l.scope, path: l.path, sha: l.sha ?? null })),
    actions: res.actions,
    claudeMd,
    report: { ...plan.report, mapErrors },
  }, 0, opts.json);
}

function syncUser(opts) {
  const home = resolve(opts.home ?? homedir());
  const raw = readUserSources(home);
  if (!raw.length) return emit({ ok: true, message: "nenhuma fonte em ~/.devflow/context.yaml" }, 0, opts.json);
  const { sources, errors } = validateAll(raw, "user");
  if (errors.length) return emit({ ok: false, errors }, 2, opts.json);
  const cacheRoot = resolve(opts.cache ?? join(home, ".cache", "devflow", "context-sources"));
  const g = gatherLayers(sources, { projectRoot: home, cacheRoot, lock: { schema: 1, sources: [] }, frozen: false, offline: Boolean(opts.offline) });
  if (g.unavailable.length) return emit({ ok: false, unavailable: g.unavailable }, 3, opts.json);
  const manifestPath = join(home, ".devflow", "context-compile.json");
  const { plan, res, mapErrors } = compileAndApply({ root: home, layers: g.layers, mode: "user", manifestPath, prune: Boolean(opts.prune) });
  return emit({
    ok: true,
    sources: g.layers.map((l) => ({ scope: l.scope, path: l.path, sha: l.sha ?? null })),
    actions: res.actions,
    report: { ...plan.report, mapErrors },
  }, 0, opts.json);
}

function status(opts) {
  const projectRoot = resolve(opts.project ?? process.cwd());
  const lock = readLock(projectRoot);
  const manifest = loadCompileManifest(join(projectRoot, ".context", ".context-compile.json"));
  const counts = {};
  const edited = [];
  const missing = [];
  for (const a of manifest.artifacts) {
    counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    const text = readRegularFileSafe(join(projectRoot, a.dest), 4 * 1024 * 1024);
    if (text === null) { missing.push(a.dest); continue; }
    if (sha256(text) !== a.hash) edited.push(a.dest);
  }
  return emit({ ok: true, sources: lock.sources.map(({ scope, path, sha }) => ({ scope, path, sha })), counts, edited, missing }, 0, opts.json);
}

const { cmd, opts } = parseArgs(process.argv.slice(2));
let code;
if (cmd === "sync") code = opts.scope === "user" ? syncUser(opts) : syncProject(opts);
else if (cmd === "status") code = status(opts);
else {
  process.stderr.write("uso: devflow-context.mjs sync [--project=] [--frozen] [--offline] [--prune] [--cache=] [--json]\n       devflow-context.mjs sync --scope=user [--home=] [--json]\n       devflow-context.mjs status [--project=] [--json]\n");
  code = 2;
}
process.exitCode = code;
```

- [ ] **Step 4: rodar e ver passar** — `node --test tests/e2e/context-sources.e2e.test.mjs` → PASS; depois `bash tests/run-unit.sh` → PASS.

- [ ] **Step 5: commit** — `git commit -m "feat(context): CLI devflow-context sync/status"`

---

### Task 9: ADR-018

**Agente:** documentation-writer · **Tests:** auditoria determinística da ADR

**Files:**
- Create: `.context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md`
- Modify: `.context/engineering/adrs/README.md` (linha no índice)

- [ ] **Step 1: rodar a auditoria esperando falha** — `node scripts/adr-audit.mjs .context/engineering/adrs/018-context-sources-per-asset-v1.0.0.md` → arquivo inexistente.
- [ ] **Step 2: escrever a ADR** seguindo `skills/adr-builder/assets/TEMPLATE-ADR.md`: `name: context-sources-per-asset`, `scope: organizational`, `stack: universal`, `category: arquitetura`, `status: Aprovado`, `refines: ["006-context-layer-knowledge-ddc-v1.0.0"]` (se o grafo exigir o mesmo diretório, a 006 está nele). Seções: Contexto (§3 do spec), Drivers, Decisão (§7.1–7.7), Alternativas (§6 A/B/C), Consequências, Guardrails:
  - SEMPRE ler fontes de contexto só por `context-sources.mjs` (execFile, `ext`/`fd` desligados, `--` antes dos posicionais); NUNCA executar arquivo de uma fonte.
  - SEMPRE gerar frontmatter de rule/skill por allowlist (`paths`; `name`/`description`/`paths`); NUNCA propagar `allowed-tools`, `hooks` ou `model` de uma fonte.
  - NUNCA sobrescrever arquivo fora do manifesto de compilação nem arquivo editado localmente; órfão só sai com `--prune` e se intocado.
  - SEMPRE escrever no `CLAUDE.md` só entre os marcadores `devflow:context`.
  - QUANDO um doc de `business/`/`product/` chegar por uma fonte ENTÃO tratá-lo como espelho (procedência registrada); autoria nova continua pelo agente-curador (exceção explícita ao guardrail da ADR-006).
  - NUNCA materializar `engineering/{adrs,standards,templates,machine}` de uma fonte.
  - SEMPRE manter `user` abaixo de `project` e compilar `user` só no HOME.
- [ ] **Step 3: auditoria passa** — `node scripts/adr-audit.mjs <arquivo>` sem erro; atualizar o índice `README.md`.
- [ ] **Step 4: commit** — `git commit -m "docs(adr): ADR-018 fontes de contexto por escopo e compilação por asset"`

---

### Task 10: documentação e integração nas skills

**Agente:** documentation-writer · **Tests:** suíte inteira (`run-unit`, `run-e2e`, `run-lint`)

**Files:**
- Create: `docs/context-sources.md`
- Modify: `README.md`, `CHANGELOG.md` (`## [Unreleased]`), `skills/context-sync/SKILL.md`, `skills/project-init/SKILL.md`

- [ ] **Step 1:** guia `docs/context-sources.md` (pt-BR): o que é, escopos e precedência, config (`.devflow.yaml` e `~/.devflow/context.yaml`), classificação por asset (tabela do mapa default e os três jeitos de sobrescrever), digests (`.claude/` da fonte), procedência (tabela de ações), lock/`--frozen`/`--offline`, `status`, limites (omp/OpenCode seguem pela injeção por hook; agents fora), segurança.
- [ ] **Step 2:** `README.md` — seção curta "Fontes de contexto por escopo" apontando o guia.
- [ ] **Step 3:** `CHANGELOG.md` — entrada em `## [Unreleased]` (Added: fontes de contexto por escopo + compilação por asset; ADR-018).
- [ ] **Step 4:** `skills/context-sync/SKILL.md` e `skills/project-init/SKILL.md` — passo novo: se `.context/.devflow.yaml` tem bloco `context:`, rodar `node "$CLAUDE_PLUGIN_ROOT/scripts/devflow-context.mjs" sync --project=.` e relatar `needs-digest`, `edited`, `unowned`, `orphan`; exit 2/3 é reportado ao operador, não contornado.
- [ ] **Step 5:** rodar `bash tests/run-unit.sh && bash tests/run-e2e.sh && bash tests/run-lint.sh` → verde (falha pré-existente na `main` é registrada, não mascarada).
- [ ] **Step 6: commit** — `git commit -m "docs(context): guia de fontes de contexto e integração nas skills"`

---

## Self-review

- **Cobertura do spec:** §7.1 precedência → T2/T4; §7.2 config → T1/T2; §7.3 busca/lock → T3/T8; §7.4 materialização → T4/T7; §7.5 classificação → T5; §7.6 compilação → T6/T7; §7.7 procedência → T7; §7.8 CLI e skills → T8/T10; §8 testes → T1–T8; §11 ADR → T9; §9/§10 → docs (T10).
- **Placeholders:** nenhum "TBD" nem passo sem código.
- **Tipos:** `Artifact`, `layer`, `planCompile`/`applyArtifacts`/`writeClaudeMd` com os mesmos nomes nas Tasks 7 e 8; `fetchSource` devolve `{sha, files, fromCache}` nas Tasks 3 e 8.
- **Review Focus:** os cinco itens têm teste — unowned (T7, T8), CLAUDE.md do usuário (T6, T8), allowed-tools/.js/symlink (T3, T8), offline (T3, T8), symlink no destino (T7).
