// tests/integration/test-progress-git.mjs
// SAFETY: repositórios em tmpdir, com HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  progressRoot, worktreeRoot, trackedRuntime, currentBranch, headHash, resolveCommit, existingCommits,
  commitsInfo, patchIds, reachableSet, isAncestor,
} from "../../scripts/lib/progress-git.mjs";

const HOME = mkdtempSync(join(tmpdir(), "pg-home-"));
Object.assign(process.env, {
  HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Ana", GIT_AUTHOR_EMAIL: "ana@x.dev", GIT_COMMITTER_NAME: "Ana", GIT_COMMITTER_EMAIL: "ana@x.dev",
});
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" }).trim();
function repo() {
  const d = mkdtempSync(join(tmpdir(), "pg-repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", d]);
  writeFileSync(join(d, "base.txt"), "base\n");
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  return d;
}
const commit = (d, f, m, body = `${f}\n`) => { writeFileSync(join(d, f), body); g(d, "add", "-A"); g(d, "commit", "-q", "-m", m); return g(d, "rev-parse", "HEAD"); };
// Simula ambiente herdado de hooks do git (GIT_DIR, GIT_INDEX_FILE, ...): seta, chama, restaura.
function withEnv(vars, fn) {
  const prev = {};
  for (const k of Object.keys(vars)) prev[k] = process.env[k];
  Object.assign(process.env, vars);
  try { return fn(); }
  finally {
    for (const k of Object.keys(vars)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

describe("progress-git", () => {
  it("progressRoot: árvore principal, também de dentro de uma worktree; null fora de repositório", () => {
    const d = repo();
    const wt = join(mkdtempSync(join(tmpdir(), "pg-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "wtb");
    assert.equal(realpathSync(progressRoot(d)), realpathSync(d));
    assert.equal(realpathSync(progressRoot(wt)), realpathSync(d));
    assert.equal(progressRoot(mkdtempSync(join(tmpdir(), "pg-norepo-"))), null);
  });

  it("worktreeRoot: raiz da worktree corrente, também a partir de um subdiretório", () => {
    const d = repo();
    mkdirSync(join(d, "sub/dir"), { recursive: true });
    assert.equal(realpathSync(worktreeRoot(join(d, "sub/dir"))), realpathSync(d));
    assert.equal(worktreeRoot(mkdtempSync(join(tmpdir(), "pg-norepo-"))), null);
  });

  it("layout sem */.git (bare + worktree) não é suportado → null", () => {
    const d = repo();
    const bare = join(mkdtempSync(join(tmpdir(), "pg-bare-")), "b.git");
    execFileSync("git", ["clone", "-q", "--bare", d, bare]);
    const wt = join(mkdtempSync(join(tmpdir(), "pg-bwt-")), "wt");
    execFileSync("git", ["-C", bare, "worktree", "add", "-q", wt, "main"], { stdio: "ignore" });
    assert.equal(progressRoot(wt), null);
  });

  it("trackedRuntime: falso por padrão; verdadeiro com runtime forçado no índice, também com outra caixa", () => {
    const d = repo();
    assert.equal(trackedRuntime(d), false);
    mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
    writeFileSync(join(d, ".context/runtime/progress/ledger.jsonl"), "{}\n");
    g(d, "add", "-f", ".context/runtime/progress/ledger.jsonl");
    assert.equal(trackedRuntime(d), true);
    const e = repo();
    mkdirSync(join(e, ".Context/Runtime/progress"), { recursive: true });
    writeFileSync(join(e, ".Context/Runtime/progress/ledger.jsonl"), "{}\n");
    g(e, "add", "-f", ".Context/Runtime/progress/ledger.jsonl");
    assert.equal(trackedRuntime(e), true, "core.ignorecase: mesma pasta em macOS/Windows");
    assert.equal(trackedRuntime(mkdtempSync(join(tmpdir(), "pg-norepo-"))), true, "falha do git = dúvida = recusa");
  });

  it("existingCommits em lote: commit sim; hash inventado e blob não", () => {
    const d = repo();
    const h = g(d, "rev-parse", "HEAD");
    const blob = g(d, "rev-parse", "HEAD:base.txt");
    assert.deepEqual([...existingCommits(d, [h, "0".repeat(40), blob, "--help"])], [h]);
    assert.equal(existingCommits(d, []).size, 0);
  });

  it("commitsInfo em lote: subject, autor, e-mail, data e pais (merge tem 2)", () => {
    const d = repo();
    g(d, "checkout", "-q", "-b", "feat/x");
    const h = commit(d, "a.txt", "feat(vendas): desconto progressivo");
    g(d, "checkout", "-q", "main");
    commit(d, "m.txt", "chore: m");
    g(d, "merge", "-q", "--no-ff", "feat/x", "-m", "merge");
    const merge = g(d, "rev-parse", "HEAD");
    const info = commitsInfo(d, [h, merge]);
    assert.deepEqual([info.get(h).subject, info.get(h).author, info.get(h).email], ["feat(vendas): desconto progressivo", "Ana", "ana@x.dev"]);
    assert.match(info.get(h).committedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(info.get(h).parents.length, 1);
    assert.equal(info.get(merge).parents.length, 2);
  });

  it("patchIds: cherry-pick sobre OUTRO pai e com OUTRA data tem o mesmo patch-id", () => {
    const d = repo();
    g(d, "checkout", "-q", "-b", "feat/x");
    const h = commit(d, "x.txt", "feat: x");
    g(d, "checkout", "-q", "main");
    commit(d, "m.txt", "chore: main andou");
    execFileSync("git", ["-C", d, "cherry-pick", h], { env: { ...process.env, GIT_COMMITTER_DATE: "2030-01-01T00:00:00Z" }, stdio: "ignore" });
    const picked = g(d, "rev-parse", "HEAD");
    assert.notEqual(picked, h);
    assert.notEqual(g(d, "rev-parse", "HEAD^"), g(d, "rev-parse", `${h}^`), "o pai é outro");
    const y = commit(d, "y.txt", "feat: y");
    const ids = patchIds(d, [h, picked, y]);
    assert.equal(ids.size, 3);
    assert.equal(ids.get(picked), ids.get(h));
    assert.notEqual(ids.get(y), ids.get(h));
  });

  it("patchIds não perde diff acima de 1 MiB (maxBuffer)", () => {
    const d = repo();
    const big = commit(d, "big.txt", "feat: grande", "x\n".repeat(1024 * 1024));
    assert.match(patchIds(d, [big]).get(big) ?? "", /^[0-9a-f]{40}$/);
  });

  it("reachableSet: commit desfeito por reset some; since fora do formato é recusado", () => {
    const d = repo();
    const a = commit(d, "a.txt", "feat: a");
    const b = commit(d, "b.txt", "feat: b");
    g(d, "reset", "-q", "--hard", a);
    const set = reachableSet(d, new Date(Date.now() - 86400000).toISOString());
    assert.ok(set.has(a));
    assert.ok(!set.has(b));
    assert.throws(() => reachableSet(d, "--all"), /sinceIso/);
  });

  it("isAncestor; argumento que parece opção é recusado sem efeito colateral", () => {
    const d = repo();
    const base = g(d, "rev-parse", "HEAD");
    const h = commit(d, "x.txt", "feat: x");
    assert.equal(isAncestor(d, base, h), true);
    assert.equal(isAncestor(d, h, base), false);
    const alvo = join(d, "injetado.txt");
    assert.equal(isAncestor(d, base, `--output=${alvo}`), false);
    assert.equal(existsSync(alvo), false);
  });

  it("currentBranch, headHash e resolveCommit", () => {
    const d = repo();
    g(d, "checkout", "-q", "-b", "feat/x");
    const h = g(d, "rev-parse", "HEAD");
    assert.equal(currentBranch(d), "feat/x");
    assert.equal(headHash(d), h);
    assert.equal(resolveCommit(d, h.slice(0, 9)), h);
    assert.equal(resolveCommit(d, "--help"), null);
    g(d, "checkout", "-q", "--detach");
    assert.equal(currentBranch(d), null);
    assert.equal(headHash(mkdtempSync(join(tmpdir(), "pg-norepo-"))), null);
  });

  it("trackedRuntime resiste a ambiente herdado de hooks do git (GIT_LITERAL_PATHSPECS, GIT_INDEX_FILE, GIT_DIR)", () => {
    const d = repo();
    mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
    writeFileSync(join(d, ".context/runtime/progress/ledger.jsonl"), "{}\n");
    g(d, "add", "-f", ".context/runtime/progress/ledger.jsonl");
    assert.equal(trackedRuntime(d), true);

    withEnv({ GIT_LITERAL_PATHSPECS: "1" }, () => {
      assert.equal(trackedRuntime(d), true, "GIT_LITERAL_PATHSPECS herdado não pode desligar :(icase)");
    });

    const other = repo();
    withEnv({ GIT_INDEX_FILE: join(other, ".git", "index") }, () => {
      assert.equal(trackedRuntime(d), true, "GIT_INDEX_FILE de outro índice não pode ser herdado");
    });

    withEnv({ GIT_DIR: join(other, ".git") }, () => {
      assert.equal(trackedRuntime(d), true, "GIT_DIR de outro repositório não pode ser herdado");
    });
  });

  it("progressRoot e worktreeRoot ignoram GIT_DIR/GIT_WORK_TREE herdados", () => {
    const d = repo();
    const other = repo();
    withEnv({ GIT_DIR: join(other, ".git") }, () => {
      assert.equal(realpathSync(progressRoot(d)), realpathSync(d), "GIT_DIR herdado não pode trocar a raiz principal");
    });
    withEnv({ GIT_WORK_TREE: other }, () => {
      assert.equal(realpathSync(worktreeRoot(d)), realpathSync(d), "GIT_WORK_TREE herdado não pode trocar a worktree");
    });
  });

  it("commitsInfo: subject com o antigo separador de registro não sobrescreve outro commit", () => {
    const d = repo();
    const victim = commit(d, "v.txt", "feat: vítima");
    const forged = commit(d, "f.txt", `feat FORJADO\x1e${victim}`);
    const info = commitsInfo(d, [victim, forged]);
    assert.equal(info.get(victim).subject, "feat: vítima");
    assert.equal(info.get(victim).email, "ana@x.dev");
    assert.equal(info.get(victim).parents.length, 1);
    assert.match(info.get(victim).committedAt, /^\d{4}-\d{2}-\d{2}T/);
  });

  it("patchIds ignora log.abbrevCommit e format.pretty configurados no repositório", () => {
    const d = repo();
    const h = commit(d, "x.txt", "feat: x");
    const baseline = patchIds(d, [h]).get(h);
    assert.match(baseline, /^[0-9a-f]{40}$/);

    g(d, "config", "log.abbrevCommit", "true");
    g(d, "config", "format.pretty", "format:%h");
    const withConfig = patchIds(d, [h]).get(h);
    assert.equal(withConfig, baseline, "config do usuário não pode trocar o hash associado ao patch-id");
  });

  it("patchIds ignora diff.noprefix e diff.context configurados no repositório", () => {
    const d = repo();
    const h = commit(d, "y.txt", "feat: y");
    const baseline = patchIds(d, [h]).get(h);
    assert.match(baseline, /^[0-9a-f]{40}$/);

    g(d, "config", "diff.noprefix", "true");
    g(d, "config", "diff.context", "7");
    const withConfig = patchIds(d, [h]).get(h);
    assert.equal(withConfig, baseline, "config de diff do usuário não pode trocar o valor do patch-id");
  });
});
