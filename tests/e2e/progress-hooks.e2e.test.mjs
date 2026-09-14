// tests/e2e/progress-hooks.e2e.test.mjs — cronômetro e enrich-auto nos hooks (ADR-015).
// Hooks reais. SAFETY: projetos em tmpdir, HOME e GIT_CONFIG_* isolados.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appendEvent } from "../../scripts/lib/progress-ledger.mjs";
import { withoutInheritedGitEnv } from "../helpers/git-env.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const POST = join(REPO, "hooks/post-tool-use");
const START = join(REPO, "hooks/session-start");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const HOME = mkdtempSync(join(tmpdir(), "e2e-ph-home-"));
const ENV = {
  ...withoutInheritedGitEnv(), HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
delete ENV.CLAUDE_PLUGIN_ROOT;
delete ENV.DEVFLOW_PROGRESS_TIMING;
delete ENV.DEVFLOW_INSTINCT_PROFILE;

const TRACKER = (timing) =>
  `tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n  timing:\n    enabled: ${timing}\n`;
const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();
function project(yaml, { progress = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "e2e-ph-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), yaml);
  if (progress) mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  g(d, "checkout", "-q", "-b", "feat/x");
  return d;
}
const P = (d, f) => join(d, ".context/runtime/progress", f);
const post = (d, payload, env = ENV) => spawnSync("bash", [POST], { cwd: d, env, encoding: "utf8", input: JSON.stringify({ cwd: d, ...payload }) });
const mark = (d, env = ENV) => spawnSync("node", [CLI, "timing-mark", `--project=${d}`], { env, encoding: "utf8" });
const ledgerOf = (d) => (existsSync(P(d, "ledger.jsonl")) ? readFileSync(P(d, "ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const enrichCount = (d) => ledgerOf(d).filter((e) => e.ev === "enrich").length;
function prevc(d) {
  mkdirSync(join(d, ".context/runtime/workflows"), { recursive: true });
  writeFileSync(join(d, ".context/runtime/workflows/prevc.json"),
    JSON.stringify({ status: { project: { name: "wf-x", scale: "Small", current_phase: "E" }, phases: {} } }));
}
function commitObserved(d, f) {
  writeFileSync(join(d, f), `${f}\n`); g(d, "add", "-A"); g(d, "commit", "-q", "-m", `feat: ${f}`);
  appendEvent(d, { ev: "observed", hash: g(d, "rev-parse", "HEAD"), branch: "feat/x" }); // no lugar do git hook
}
async function waitFor(pred, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (pred()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return pred();
}

describe("marcador do cronômetro", () => {
  it("timing-mark liga com tracker e timing ligados, e desliga quando o timing sai", () => {
    const d = project(TRACKER(true));
    assert.equal(JSON.parse(mark(d).stdout).timing, true);
    assert.ok(existsSync(P(d, "timing.on")));
    writeFileSync(join(d, ".context/.devflow.yaml"), TRACKER(false));
    mark(d);
    assert.ok(!existsSync(P(d, "timing.on")));
  });

  it("o env só restringe (ADR-005): DEVFLOW_PROGRESS_TIMING=0 e DEVFLOW_INSTINCT_PROFILE=off desligam", () => {
    const d = project(TRACKER(true));
    assert.equal(JSON.parse(mark(d, { ...ENV, DEVFLOW_PROGRESS_TIMING: "0" }).stdout).timing, false);
    assert.equal(JSON.parse(mark(d, { ...ENV, DEVFLOW_INSTINCT_PROFILE: "off" }).stdout).timing, false);
    assert.ok(!existsSync(P(d, "timing.on")));
  });

  it("config inválida desliga o marcador (fail-safe, exit 0)", () => {
    const d = project(TRACKER(true));
    mark(d);
    writeFileSync(join(d, ".context/.devflow.yaml"), "tracker:\n  enabled: true\n");
    assert.equal(mark(d).status, 0);
    assert.ok(!existsSync(P(d, "timing.on")));
  });

  it("o session-start materializa o marcador em segundo plano", async () => {
    const d = project(TRACKER(true));
    const r = spawnSync("bash", [START], { cwd: d, env: ENV, encoding: "utf8", input: "{}" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(await waitFor(() => existsSync(P(d, "timing.on"))), "o marcador aparece logo depois");
  });

  it("o session-start num projeto sem tracker não cria nada", () => {
    const d = project("git:\n  strategy: branch-flow\n", { progress: false });
    assert.equal(spawnSync("bash", [START], { cwd: d, env: ENV, encoding: "utf8", input: "{}" }).status, 0);
    assert.ok(!existsSync(join(d, ".context/runtime/progress")));
  });
});

describe("post-tool-use", () => {
  it("com marcador: cada chamada anexa um carimbo {t, branch}", () => {
    const d = project(TRACKER(true));
    writeFileSync(P(d, "timing.on"), "");
    assert.equal(post(d, { tool_name: "Bash", tool_input: { command: "ls" } }).status, 0);
    const line = JSON.parse(readFileSync(P(d, "timing.jsonl"), "utf8").trim());
    assert.equal(line.branch, "feat/x");
    assert.ok(Number.isInteger(line.t) && Math.abs(line.t - Date.now() / 1000) < 60);
  });

  it("sem marcador, ou com o env restringindo: nenhum carimbo", () => {
    const d = project(TRACKER(false));
    post(d, { tool_name: "Bash", tool_input: { command: "ls" } });
    assert.ok(!existsSync(P(d, "timing.jsonl")));
    writeFileSync(P(d, "timing.on"), "");
    post(d, { tool_name: "Bash", tool_input: { command: "ls" } }, { ...ENV, DEVFLOW_PROGRESS_TIMING: "0" });
    assert.ok(!existsSync(P(d, "timing.jsonl")));
  });

  it("o hook roda fora do projeto, mas o payload aponta o projeto: o carimbo vai para o projeto", () => {
    const d = project(TRACKER(true));
    writeFileSync(P(d, "timing.on"), "");
    const fora = mkdtempSync(join(tmpdir(), "e2e-ph-fora-"));
    const r = spawnSync("bash", [POST], { cwd: fora, env: ENV, encoding: "utf8", input: JSON.stringify({ cwd: d, tool_name: "Bash", tool_input: { command: "ls" } }) });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(P(d, "timing.jsonl")));
  });

  it("numa worktree o carimbo vai para o diretório da árvore principal", () => {
    const d = project(TRACKER(true));
    writeFileSync(P(d, "timing.on"), "");
    const wt = join(mkdtempSync(join(tmpdir(), "e2e-ph-wt-")), "wt");
    g(d, "worktree", "add", "-q", wt, "-b", "feat/wt");
    post(wt, { tool_name: "Bash", tool_input: { command: "ls" } });
    assert.equal(JSON.parse(readFileSync(P(d, "timing.jsonl"), "utf8").trim()).branch, "feat/wt");
  });

  it("o comando git commit dispara o enrich-auto; a menção a ele não", () => {
    const d = project(TRACKER(false));
    prevc(d);
    commitObserved(d, "a.txt");
    post(d, { tool_name: "Bash", tool_input: { command: "echo 'git commit'" } });
    assert.equal(enrichCount(d), 0);
    post(d, { tool_name: "Bash", tool_input: { command: "git commit -m 'feat: a'" } });
    assert.equal(enrichCount(d), 1);
    commitObserved(d, "b.txt");
    post(d, { tool_name: "Bash", tool_input: { command: "git add -A && git commit -m 'feat: b'" } });
    assert.equal(enrichCount(d), 2);
    const [e] = ledgerOf(d).filter((x) => x.ev === "enrich");
    assert.deepEqual([e.workflow, e.phase, e.scale], ["wf-x", "E", "SMALL"]);
  });

  it("projeto sem o diretório do Progresso: o hook não cria nada", () => {
    const off = project("git:\n  strategy: branch-flow\n", { progress: false });
    prevc(off);
    writeFileSync(join(off, "a.txt"), "a\n"); g(off, "add", "-A"); g(off, "commit", "-q", "-m", "feat: a");
    assert.equal(post(off, { tool_name: "Bash", tool_input: { command: "git commit -m x" } }).status, 0);
    assert.ok(!existsSync(join(off, ".context/runtime/progress")));
  });

  it("clone com o diretório do Progresso versionado (ADR-014): nenhum carimbo, clone permanece limpo", () => {
    const origin = project("git:\n  strategy: branch-flow\n");
    writeFileSync(P(origin, "timing.on"), "");
    const before = '{"t":1,"branch":"main"}\n';
    writeFileSync(P(origin, "timing.jsonl"), before);
    g(origin, "add", "-f", "--", ".context/runtime/progress/timing.on", ".context/runtime/progress/timing.jsonl");
    g(origin, "commit", "-q", "-m", "chore: runtime versionado (fixture do bug)");
    const clone = join(mkdtempSync(join(tmpdir(), "e2e-ph-clone-")), "clone");
    execFileSync("git", ["clone", "-q", origin, clone], { env: ENV });
    const r = post(clone, { tool_name: "Bash", tool_input: { command: "ls" } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(P(clone, "timing.jsonl"), "utf8"), before);
    assert.equal(g(clone, "status", "--porcelain"), "");
  });
});
