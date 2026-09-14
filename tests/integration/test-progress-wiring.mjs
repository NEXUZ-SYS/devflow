// tests/integration/test-progress-wiring.mjs — skills e comando do Progresso na fiação (ADR-015).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(join(REPO, p), "utf-8");
const manifest = () => read("skills/MANIFEST.txt").split("\n").map((l) => l.trim());

describe("skills e comando do Progresso", () => {
  for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
    it(`${s}: name, user-invocable: false e registro no MANIFEST`, () => {
      const src = read(`skills/${s}/SKILL.md`);
      assert.match(src, new RegExp(`^name: ${s}$`, "m"));
      assert.match(src, /^user-invocable: false$/m);
      assert.ok(manifest().includes(s), `${s} fora do skills/MANIFEST.txt`);
    });
  }

  it("tracker-sync percorre o protocolo na ordem do contrato", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    const order = ["sync-plan", "--op=describe", "--op=resolve", "approve --plan", "anchor-request", "--op=create_anchor", "push-request", "--op=push"];
    const idx = order.map((t) => s.indexOf(t));
    assert.ok(idx.every((i) => i >= 0), `passos ausentes: ${order.filter((_, n) => idx[n] < 0).join(", ")}`);
    assert.deepEqual([...idx].sort((a, b) => a - b), idx, "passos fora de ordem");
  });

  it("tracker-sync tem o gate, o report-only, a moldura, os filtros e a permissão", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    assert.match(s, /<HARD-GATE>/);
    assert.match(s, /NUNCA chame `create_anchor` ou `push`/);
    for (const t of ["autonomous", "report-only", "UNTRUSTED_TRACKER_DATA", "Nunca invente", "--include-unreachable", "resolveFirst", "stale", "PreToolUse", "VAI CRIAR", "best-effort", "texto exato"]) {
      assert.ok(s.includes(t), `tracker-sync sem '${t}'`);
    }
  });

  it("progress-ops cita cada operação local", () => {
    const s = read("skills/progress-ops/SKILL.md");
    for (const t of ["note --title", "milestone --title", "daily --title", "enrich --hash", "status"]) assert.ok(s.includes(t), t);
  });

  it("tracker-fake cita as 4 operações", () => {
    const s = read("skills/tracker-fake/SKILL.md");
    for (const t of ["describe --remote", "resolve --remote", "create_anchor --remote", "push --remote", "PARE", "sync-plan"]) assert.ok(s.includes(t), t);
  });

  it("o comando roteia sync para tracker-sync e o resto para progress-ops", () => {
    const c = read("commands/devflow-progress.md");
    assert.match(c, /^name: devflow-progress$/m);
    assert.match(c, /devflow:tracker-sync/);
    assert.match(c, /devflow:progress-ops/);
  });

  it("I1: texto livre nunca entre aspas duplas cruas; heredoc nas skills que criam texto de terceiros", () => {
    for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(!src.includes('="<'), `${s}: template de texto cru entre aspas duplas`);
    }
    for (const s of ["progress-ops", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(src.includes("<<'DEVFLOW_EOF'"), `${s}: sem heredoc DEVFLOW_EOF`);
    }
  });

  it("I2: resultado do adaptador nunca em arquivo intermediário no runtime; tracker-fake usa caminho absoluto da árvore principal", () => {
    for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(!src.includes("adapter-<op>.json"), `${s}: ainda referencia adapter-<op>.json`);
      assert.ok(!src.includes('R=".context/runtime/progress'), `${s}: R relativo ao cwd`);
    }
    const sync = read("skills/tracker-sync/SKILL.md");
    assert.ok(sync.includes("--result=-"), "tracker-sync sem --result=-");
    const fake = read("skills/tracker-fake/SKILL.md");
    for (const t of ["--items=-", "--result=-", "git rev-parse --path-format=absolute --git-common-dir"]) {
      assert.ok(fake.includes(t), `tracker-fake sem '${t}'`);
    }
  });

  it("I3: lote sem destino não é aprovado; negação depois do approve não reabre o describe", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    for (const t of ["nada enviável", "willCreate", "ficou aberto"]) assert.ok(s.includes(t), `tracker-sync sem '${t}'`);
    assert.ok(!/PreToolUse[^\n]*Volte ao Passo 1/.test(s), "tracker-sync ainda manda voltar ao Passo 1 após negação do PreToolUse");
  });

  it("moldura: o Passo 4 envolve os dados do tracker em UNTRUSTED_TRACKER_DATA", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    const start = s.indexOf("## Passo 4");
    const end = s.indexOf("## Passo 5");
    assert.ok(start >= 0 && end > start, "Passo 4/Passo 5 não encontrados");
    const trecho = s.slice(start, end);
    assert.ok(trecho.includes("<UNTRUSTED_TRACKER_DATA>"), "Passo 4 sem tag de abertura");
    assert.ok(trecho.includes("</UNTRUSTED_TRACKER_DATA>"), "Passo 4 sem tag de fechamento");
  });
});
