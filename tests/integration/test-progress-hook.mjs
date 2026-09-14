// tests/integration/test-progress-hook.mjs — shim de git hook + instalador (ADR-015, D12).
// SAFETY: todo repositório nasce em tmpdir, com HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, appendFileSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import { withoutInheritedGitEnv } from "../helpers/git-env.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const SHIM = join(REPO, "assets/tracker/hooks/devflow-progress-hook.sh");
const INSTALL = join(REPO, "scripts/install-git-hook.sh");
const UNINSTALL = join(REPO, "scripts/uninstall-git-hook.sh");
const MARKER = "devflow:progress-hook";

const HOME = mkdtempSync(join(tmpdir(), "ph-home-"));
const ENV = {
  ...withoutInheritedGitEnv(), HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  GIT_EDITOR: "true",
};
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();

function repo({ progressDir = true, hooksPath } = {}) {
  const d = mkdtempSync(join(tmpdir(), "ph-repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  if (hooksPath) g(d, "config", "core.hooksPath", hooksPath);
  if (progressDir) mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  return d;
}
const commit = (d, f, msg, body = `${f}\n`) => { writeFileSync(join(d, f), body); g(d, "add", "-A"); g(d, "commit", "-q", "-m", msg); return g(d, "rev-parse", "HEAD"); };
const install = (d, hook, env = ENV, src = SHIM) => spawnSync("bash", [INSTALL, d, src, hook, MARKER], { env, encoding: "utf8" });
const installBoth = (d) => { assert.equal(install(d, "post-commit").status, 0); assert.equal(install(d, "post-rewrite").status, 0); };
const ledger = (d) => join(d, ".context/runtime/progress/ledger.jsonl");
const events = (d) => (existsSync(ledger(d)) ? readFileSync(ledger(d), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const snippet = (stderr) => `${stderr.split("\n").filter((l) => l.includes(`# ${MARKER}`) || l.includes("devflow-hooks/")).map((l) => l.trim()).join("\n")}\n`;
const code = (src) => src.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

describe("shim do Progresso", () => {
  it("post-commit grava observed com hash completo e branch, sem texto do commit", () => {
    const d = repo(); installBoth(d);
    const h = commit(d, "a.txt", "feat: segredo-no-subject token=abc");
    const ev = events(d);
    assert.equal(ev.length, 1);
    assert.deepEqual([ev[0].ev, ev[0].hash, ev[0].branch], ["observed", h, "main"]);
    assert.ok(!readFileSync(ledger(d), "utf8").includes("segredo"), "nenhum texto livre no ledger");
  });

  it("--amend gera observed novo + rewritten(amend) antigo→novo", () => {
    const d = repo(); installBoth(d);
    const a = commit(d, "a.txt", "feat: a");
    writeFileSync(join(d, "a.txt"), "mudou\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "feat: a2");
    const b = g(d, "rev-parse", "HEAD");
    assert.deepEqual(events(d).filter((e) => e.ev === "rewritten").map((e) => [e.cmd, e.from, e.to]), [["amend", a, b]]);
  });

  it("rebase gera rewritten(rebase) para cada commit reescrito", () => {
    const d = repo(); installBoth(d);
    commit(d, "base.txt", "chore: base");
    g(d, "checkout", "-q", "-b", "feat/x");
    const f1 = commit(d, "x.txt", "feat: x");
    const f2 = commit(d, "y.txt", "feat: y");
    g(d, "checkout", "-q", "main"); commit(d, "m.txt", "chore: m");
    g(d, "checkout", "-q", "feat/x"); g(d, "rebase", "-q", "main");
    const rw = events(d).filter((e) => e.ev === "rewritten");
    assert.deepEqual(rw.map((e) => e.cmd), ["rebase", "rebase"]);
    assert.deepEqual(rw.map((e) => e.from), [f1, f2]);
  });

  // Medido no git 2.43: o fixup dispara post-rewrite DUAS vezes — "amend" (x→ponta) e
  // "rebase" (x→ponta, y→ponta). O par repetido é inofensivo: o fold é idempotente.
  it("squash (fixup no rebase -i) liga as duas origens à mesma ponta", () => {
    const d = repo(); installBoth(d);
    commit(d, "base.txt", "chore: base");
    const x = commit(d, "x.txt", "feat: x");
    const y = commit(d, "y.txt", "fix: y");
    const seq = join(mkdtempSync(join(tmpdir(), "ph-seq-")), "seq.sh");
    writeFileSync(seq, "#!/bin/sh\nsed -e '2s/^pick/fixup/' \"$1\" > \"$1.tmp\" && mv \"$1.tmp\" \"$1\"\n"); chmodSync(seq, 0o755);
    execFileSync("git", ["-C", d, "rebase", "-q", "-i", "HEAD~2"], { env: { ...ENV, GIT_SEQUENCE_EDITOR: seq }, stdio: "ignore" });
    const tip = g(d, "rev-parse", "HEAD");
    const pairs = [...new Set(events(d).filter((e) => e.ev === "rewritten").map((e) => `${e.from}>${e.to}`))].sort();
    assert.deepEqual(pairs, [`${x}>${tip}`, `${y}>${tip}`].sort());
  });

  it("merge concluído depois de conflito não vira Progresso", () => {
    const d = repo(); installBoth(d);
    commit(d, "f.txt", "chore: base", "base\n");
    g(d, "checkout", "-q", "-b", "feat/x"); commit(d, "f.txt", "feat: lado A", "A\n");
    g(d, "checkout", "-q", "main"); commit(d, "f.txt", "feat: lado B", "B\n");
    spawnSync("git", ["-C", d, "merge", "feat/x"], { env: ENV });
    writeFileSync(join(d, "f.txt"), "resolvido\n"); g(d, "add", "f.txt"); g(d, "commit", "-q", "--no-edit");
    const merge = g(d, "rev-parse", "HEAD");
    assert.equal(g(d, "rev-list", "--parents", "-n1", "HEAD").split(" ").length, 3, "é merge");
    assert.equal(events(d).some((e) => e.hash === merge), false);
  });

  it("commit numa worktree cai no ledger da árvore principal", () => {
    const d = repo(); installBoth(d);
    commit(d, "base.txt", "chore: base");
    const wt = join(mkdtempSync(join(tmpdir(), "ph-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "feat/wt");
    const h = commit(wt, "w.txt", "feat: na worktree");
    assert.deepEqual(events(d).filter((e) => e.hash === h).map((e) => e.branch), ["feat/wt"]);
    assert.equal(existsSync(join(wt, ".context/runtime/progress/ledger.jsonl")), false);
  });

  it("sem o diretório do ledger o shim é no-op e o commit segue", () => {
    const d = repo({ progressDir: false }); installBoth(d);
    commit(d, "a.txt", "feat: a");
    assert.equal(existsSync(ledger(d)), false);
  });

  it("ledger sem permissão de escrita: commit segue sem ruído; sob sh -e o shim sai 0", { skip: process.getuid?.() === 0 }, () => {
    const d = repo(); installBoth(d);
    const dir = join(d, ".context/runtime/progress");
    chmodSync(dir, 0o500);
    try {
      writeFileSync(join(d, "a.txt"), "a\n"); g(d, "add", "-A");
      const r = spawnSync("git", ["-C", d, "commit", "-q", "-m", "feat: a"], { env: ENV, encoding: "utf8" });
      assert.equal(r.status, 0);
      assert.equal(r.stderr.trim(), "");
      const direct = spawnSync("sh", ["-e", join(d, ".git/hooks/post-commit")], { cwd: d, env: ENV, encoding: "utf8" });
      assert.equal(direct.status, 0);
    } finally { chmodSync(dir, 0o700); }
  });

  it("clone hostil: runtime/progress como symlink para fora não recebe escrita", () => {
    const d = repo({ progressDir: false }); installBoth(d);
    const fora = mkdtempSync(join(tmpdir(), "ph-fora-"));
    mkdirSync(join(d, ".context/runtime"), { recursive: true });
    symlinkSync(fora, join(d, ".context/runtime/progress"));
    commit(d, "a.txt", "feat: a");
    assert.equal(existsSync(join(fora, "ledger.jsonl")), false);
  });

  it("clone hostil: ledger.jsonl como symlink para arquivo de fora fica intacto", () => {
    const d = repo(); installBoth(d);
    const vitima = join(mkdtempSync(join(tmpdir(), "ph-fora-")), "authorized_keys");
    writeFileSync(vitima, "original\n");
    symlinkSync(vitima, ledger(d));
    commit(d, "a.txt", "feat: a");
    assert.equal(readFileSync(vitima, "utf8"), "original\n");
  });

  it("o shim não lê config, não chama node e termina em exit 0", () => {
    const src = readFileSync(SHIM, "utf8");
    assert.doesNotMatch(code(src), /devflow\.yaml/);
    assert.doesNotMatch(code(src), /\bnode\b/, "o comentário pode citar node; o código não");
    assert.match(src, /exit 0\s*$/);
    assert.match(src, new RegExp(MARKER));
  });

  it("o caminho do ledger no shim é o contextPaths().progress", () => {
    const rel = relative("/proj", contextPaths("/proj").progress);
    assert.ok(readFileSync(SHIM, "utf8").includes(`"$ROOT/${rel}"`), `o shim deve usar "$ROOT/${rel}"`);
  });
});

describe("instalador de git hook (D12)", () => {
  it("instala em .git/hooks e grava a cópia estável nomeada pelo hook", () => {
    const d = repo();
    assert.equal(install(d, "post-commit").status, 0);
    assert.match(readFileSync(join(d, ".git/hooks/post-commit"), "utf8"), new RegExp(MARKER));
    const stable = join(d, ".git/devflow-hooks/post-commit");
    assert.ok(existsSync(stable));
    assert.ok(spawnSync("test", ["-x", stable]).status === 0, "cópia estável executável");
  });

  it("core.hooksPath local (husky): não escreve nada no diretório de hooks; sai 3 com o trecho", () => {
    const d = repo({ hooksPath: ".husky/_" });
    const r = install(d, "post-commit");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /core\.hooksPath/);
    assert.match(snippet(r.stderr), /devflow-hooks\/post-commit/);
    assert.equal(existsSync(join(d, ".husky")), false);
    assert.equal(existsSync(join(d, ".git/hooks/post-commit")), false);
  });

  it("core.hooksPath global também conta", () => {
    const d = repo();
    const gc = join(mkdtempSync(join(tmpdir(), "ph-gc-")), ".gitconfig");
    writeFileSync(gc, "[core]\n\thooksPath = /tmp/hooks-globais\n");
    assert.equal(install(d, "post-commit", { ...ENV, GIT_CONFIG_GLOBAL: gc }).status, 3);
    assert.equal(existsSync(join(d, ".git/hooks/post-commit")), false);
  });

  it("o trecho funciona num gerenciador com core.hooksPath e sob set -e", () => {
    const d = repo({ hooksPath: ".githooks" });
    const r = install(d, "post-commit");
    assert.equal(r.status, 3);
    mkdirSync(join(d, ".githooks"));
    writeFileSync(join(d, ".githooks/post-commit"), `#!/bin/sh\nset -e\n${snippet(r.stderr)}`);
    chmodSync(join(d, ".githooks/post-commit"), 0o755);
    const h = commit(d, "a.txt", "feat: a");
    assert.equal(events(d).find((e) => e.ev === "observed")?.hash, h);
  });

  it("hook alheio nunca é sobrescrito; o trecho inserido após o #! grava observed mesmo com exit 0 no fim", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    writeFileSync(hook, "#!/bin/sh\necho FOREIGN >/dev/null\nexit 0\n"); chmodSync(hook, 0o755);
    const r = install(d, "post-commit");
    assert.equal(r.status, 1);
    assert.match(readFileSync(hook, "utf8"), /FOREIGN/);
    assert.match(r.stderr, /existing/);
    assert.match(r.stderr, /logo após sua linha #!/);
    writeFileSync(hook, readFileSync(hook, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\n${snippet(r.stderr)}`));
    const h = commit(d, "a.txt", "feat: a");
    assert.equal(events(d).find((e) => e.ev === "observed")?.hash, h);
  });

  it("hook com o marcador mas conteúdo diferente da fonte vira .devflow-bak antes de ser substituído", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    writeFileSync(hook, `#!/bin/sh\n# ${MARKER}\necho USER-LOGIC >/dev/null\n`); chmodSync(hook, 0o755);
    assert.equal(install(d, "post-commit").status, 0);
    assert.match(readFileSync(`${hook}.devflow-bak`, "utf8"), /USER-LOGIC/);
    assert.equal(readFileSync(hook, "utf8"), readFileSync(SHIM, "utf8"));
  });

  it("reinstalar sobre hook alheio que já recebeu o trecho: sai 0 e preserva a lógica do usuário", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    writeFileSync(hook, "#!/bin/sh\necho USER-LOGIC >/dev/null\n"); chmodSync(hook, 0o755);
    appendFileSync(hook, snippet(install(d, "post-commit").stderr));
    const r = install(d, "post-commit");
    assert.equal(r.status, 0);
    assert.match(r.stdout, /já está encadeado/);
    assert.match(readFileSync(hook, "utf8"), /USER-LOGIC/);
  });

  it("uninstall de hook alheio encadeado: tira só o trecho e mantém o resto", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    writeFileSync(hook, "#!/bin/sh\necho USER-LOGIC >/dev/null\n"); chmodSync(hook, 0o755);
    appendFileSync(hook, snippet(install(d, "post-commit").stderr));
    const r = spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 0);
    const body = readFileSync(hook, "utf8");
    assert.match(body, /USER-LOGIC/);
    assert.doesNotMatch(body, /devflow-hooks|devflow:progress-hook/);
    assert.ok(!existsSync(join(d, ".git/devflow-hooks/post-commit")), "cópia estável removida");
  });

  it("lefthook detectado: sai 3 sem gravar em .git/hooks", () => {
    const d = repo();
    writeFileSync(join(d, "lefthook.yml"), "post-commit:\n  commands: {}\n");
    const r = install(d, "post-commit");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /lefthook/);
    assert.match(snippet(r.stderr), /devflow-hooks\/post-commit/);
    assert.equal(existsSync(join(d, ".git/hooks/post-commit")), false);
  });

  it("branch com mais de 200 caracteres vira HEAD no observed (não some na releitura)", () => {
    const d = repo(); installBoth(d);
    const longa = Array.from({ length: 5 }, (_, i) => `${i}${"x".repeat(49)}`).join("/");
    g(d, "checkout", "-q", "-b", longa);
    const h = commit(d, "a.txt", "feat: a");
    assert.equal(events(d).find((e) => e.hash === h)?.branch, "HEAD");
  });

  it("fonte sem o marcador é recusada (sai 2)", () => {
    const d = repo();
    const src = join(mkdtempSync(join(tmpdir(), "ph-src-")), "x.sh");
    writeFileSync(src, "#!/bin/sh\nexit 0\n");
    assert.equal(install(d, "post-commit", ENV, src).status, 2);
  });

  it("reinstalar sobre o próprio hook é idempotente", () => {
    const d = repo();
    assert.equal(install(d, "post-commit").status, 0);
    assert.equal(install(d, "post-commit").status, 0);
  });

  it("post-merge com os defaults sob core.hooksPath: sai 3 em vez de gravar onde o git não lê (regressão do auto-mine)", () => {
    const d = repo({ hooksPath: ".husky/_" });
    const r = spawnSync("bash", [INSTALL, d], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 3);
    assert.match(r.stderr, /# devflow:mempalace-automine/);
    assert.match(r.stderr, /devflow-hooks\/post-merge"/);
    assert.equal(existsSync(join(d, ".git/hooks/post-merge")), false);
  });

  it("uninstall remove o hook e a cópia estável com o marcador; hook alheio fica", () => {
    const d = repo(); installBoth(d);
    const r = spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 0);
    assert.ok(!existsSync(join(d, ".git/hooks/post-commit")));
    assert.ok(!existsSync(join(d, ".git/devflow-hooks/post-commit")));
    writeFileSync(join(d, ".git/hooks/post-commit"), "#!/bin/sh\n");
    assert.equal(spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" }).status, 1);
    assert.ok(existsSync(join(d, ".git/hooks/post-commit")), "hook alheio fica");
  });

  // Correção — rodada 1 (achados 1-5 da revisão)

  it("segundo install com fonte diferente não destrói o .devflow-bak do primeiro", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    writeFileSync(hook, `#!/bin/sh\n# ${MARKER}\necho USER-LOGIC >/dev/null\n`); chmodSync(hook, 0o755);
    assert.equal(install(d, "post-commit").status, 0);
    const bak = `${hook}.devflow-bak`;
    const original = readFileSync(bak, "utf8");
    assert.match(original, /USER-LOGIC/);
    const src2 = join(mkdtempSync(join(tmpdir(), "ph-src2-")), "hook2.sh");
    writeFileSync(src2, `#!/bin/sh\n# ${MARKER}\necho NEW-VERSION\nexit 0\n`);
    assert.equal(install(d, "post-commit", ENV, src2).status, 0);
    assert.equal(readFileSync(bak, "utf8"), original, "o backup original não pode ser sobrescrito");
    assert.match(readFileSync(bak, "utf8"), /USER-LOGIC/, "conteúdo original do usuário continua recuperável");
  });

  it("hook symlink para fora do repo: install recusa (sai 1) e uninstall também recusa, sem escrever no alvo", () => {
    const d = repo();
    const hook = join(d, ".git/hooks/post-commit");
    const fora = mkdtempSync(join(tmpdir(), "ph-symhook-"));
    const alvo = join(fora, "real-hook.sh");
    const conteudoOriginal = `#!/bin/sh\n# ${MARKER}\necho REAL >/dev/null\n`;
    writeFileSync(alvo, conteudoOriginal); chmodSync(alvo, 0o755);
    symlinkSync(alvo, hook);
    const r = install(d, "post-commit");
    assert.equal(r.status, 1);
    assert.equal(readFileSync(alvo, "utf8"), conteudoOriginal, "alvo externo intacto após o install");
    const ru = spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" });
    assert.equal(ru.status, 1);
    assert.equal(readFileSync(alvo, "utf8"), conteudoOriginal, "alvo externo intacto após o uninstall");
  });

  it("cada nome de config do lefthook faz o install sair 3", () => {
    for (const rel of [".config/lefthook.toml", ".config/lefthook.json", "lefthook-local.yaml", ".lefthook-local.yml"]) {
      const d = repo();
      const slash = rel.lastIndexOf("/");
      if (slash !== -1) mkdirSync(join(d, rel.slice(0, slash)), { recursive: true });
      writeFileSync(join(d, rel), "post-commit:\n  commands: {}\n");
      const r = install(d, "post-commit");
      assert.equal(r.status, 3, `esperava sair 3 para ${rel}`);
      assert.equal(existsSync(join(d, ".git/hooks/post-commit")), false, `não deve gravar para ${rel}`);
    }
  });

  it("diretório .git sem permissão de escrita faz o install sair 2, não 1", { skip: process.getuid?.() === 0 }, () => {
    const d = repo();
    chmodSync(join(d, ".git"), 0o500);
    try {
      const r = install(d, "post-commit");
      assert.equal(r.status, 2);
    } finally {
      chmodSync(join(d, ".git"), 0o700);
    }
  });

  it("mensagem nova do instalador está em pt-BR; a que cita existing continua em inglês", () => {
    const d = repo({ hooksPath: ".husky/_" });
    const r = install(d, "post-commit");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /não vou escrever/);
  });

  // Correção — rodada 2 (achados 1-3 da re-revisão)

  it("uninstall com dest symlink: sai 1 e a cópia estável continua intacta, sem nada removido antes", () => {
    const d = repo(); installBoth(d);
    const stable = join(d, ".git/devflow-hooks/post-commit");
    const stableAntes = readFileSync(stable, "utf8");
    const hook = join(d, ".git/hooks/post-commit");
    unlinkSync(hook);
    const fora = mkdtempSync(join(tmpdir(), "ph-symhook2-"));
    const alvo = join(fora, "real-hook.sh");
    const conteudoOriginal = "#!/bin/sh\necho REAL >/dev/null\n";
    writeFileSync(alvo, conteudoOriginal); chmodSync(alvo, 0o755);
    symlinkSync(alvo, hook);
    const r = spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.ok(existsSync(stable), "cópia estável do DevFlow continua existindo");
    assert.equal(readFileSync(stable, "utf8"), stableAntes, "cópia estável byte-idêntica (não foi tocada)");
    assert.equal(readFileSync(alvo, "utf8"), conteudoOriginal, "alvo externo do symlink intacto");
  });

  it("mensagem traduzida (já está encadeado) aparece em pt-BR; a linha com existing continua em inglês", () => {
    const chained = repo();
    const hookChained = join(chained, ".git/hooks/post-commit");
    writeFileSync(hookChained, "#!/bin/sh\necho USER-LOGIC >/dev/null\n"); chmodSync(hookChained, 0o755);
    appendFileSync(hookChained, snippet(install(chained, "post-commit").stderr));
    const rChained = install(chained, "post-commit");
    assert.equal(rChained.status, 0);
    assert.match(rChained.stdout, /já está encadeado/);

    const foreign = repo();
    const hookForeign = join(foreign, ".git/hooks/post-commit");
    writeFileSync(hookForeign, "#!/bin/sh\necho FOREIGN >/dev/null\nexit 0\n"); chmodSync(hookForeign, 0o755);
    const rForeign = install(foreign, "post-commit");
    assert.equal(rForeign.status, 1);
    assert.match(rForeign.stderr, /existing/);
  });

  // Reprodutível sem root: .git/hooks fica sem permissão de escrita (owner precisa de
  // write no diretório-pai para o rm funcionar; leitura/execução continuam liberadas).
  it("erro de I/O no uninstall (rm sem permissão) sai 2, não 1", { skip: process.getuid?.() === 0 }, () => {
    const d = repo(); installBoth(d);
    const hooksDir = join(d, ".git/hooks");
    chmodSync(hooksDir, 0o500);
    try {
      const r = spawnSync("bash", [UNINSTALL, d, "post-commit", MARKER], { env: ENV, encoding: "utf8" });
      assert.equal(r.status, 2);
    } finally {
      chmodSync(hooksDir, 0o700);
    }
  });
});
