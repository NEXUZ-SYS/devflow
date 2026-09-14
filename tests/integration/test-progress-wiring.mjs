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
});
