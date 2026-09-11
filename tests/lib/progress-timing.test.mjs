import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import { appendLine } from "../../scripts/lib/progress-fs.mjs";
import {
  aggregate, readStamps, setMarker, pruneStamps, timingEnvAllows, TIMING_FILE, TIMING_MARKER, ACTIVE_GAP_S,
} from "../../scripts/lib/progress-timing.mjs";

const T0 = Date.parse("2026-09-10T10:00:00Z");
const s = (sec, branch = "feat/x") => ({ t: T0 + sec * 1000, branch });
const root = () => mkdtempSync(join(tmpdir(), "tm-"));

test("ativo soma rajadas < 60 s; líquido soma lacunas < limiar", () => {
  // gaps: 30 s, 20 s, 600 s (10 min), 1200 s (20 min)
  const stamps = [s(0), s(30), s(50), s(650), s(1850)];
  const r = aggregate(stamps, { branch: "feat/x", fromMs: T0 - 1, toMs: T0 + 1850 * 1000, idleThresholdMin: 15 });
  assert.equal(ACTIVE_GAP_S, 60);
  assert.deepEqual(r, { agent_active_s: 50, elapsed_net_s: 650 });
});

test("filtra por branch e por janela", () => {
  const stamps = [s(0), s(10), s(20, "outra"), s(40), s(5000)];
  const r = aggregate(stamps, { branch: "feat/x", fromMs: T0 - 1, toMs: T0 + 40 * 1000, idleThresholdMin: 15 });
  assert.deepEqual(r, { agent_active_s: 40, elapsed_net_s: 40 });
});

test("sem carimbos → zero", () => {
  assert.deepEqual(aggregate([], { branch: "b", fromMs: 0, toMs: 1, idleThresholdMin: 15 }), { agent_active_s: 0, elapsed_net_s: 0 });
});

test("readStamps aceita t (epoch do hook) e ts (ISO), ordena, ignora linha ruim e branch hostil", () => {
  const r = root();
  appendLine(r, TIMING_FILE, `{"t":${(T0 + 10000) / 1000},"branch":"b"}`);
  appendLine(r, TIMING_FILE, "lixo");
  appendLine(r, TIMING_FILE, '{"ts":"2026-09-10T10:00:00Z","branch":"b"}');
  appendLine(r, TIMING_FILE, '{"ts":"2026-09-10T10:00:05Z","branch":"a;rm"}');
  const st = readStamps(r);
  assert.equal(st.length, 3);
  assert.ok(st[0].t < st[1].t);
  assert.equal(st[1].branch, null, "branch fora do charset vira null");
});

test("setMarker cria e remove o marcador; remover o que não existe é no-op", () => {
  const r = root();
  const m = join(contextPaths(r).progress, TIMING_MARKER);
  setMarker(r, true);
  assert.ok(existsSync(m));
  setMarker(r, false);
  assert.ok(!existsSync(m));
  setMarker(r, false);
});

test("setMarker(false) num projeto sem Progresso não cria o diretório", () => {
  const r = root();
  setMarker(r, false);
  assert.equal(existsSync(contextPaths(r).progress), false);
});

test("pruneStamps poda por branch: só a branch do piso perde carimbos antigos", () => {
  const r = root();
  for (const sec of [0, 100, 200]) appendLine(r, TIMING_FILE, `{"t":${(T0 + sec * 1000) / 1000},"branch":"b"}`);
  for (const sec of [0, 100]) appendLine(r, TIMING_FILE, `{"t":${(T0 + sec * 1000) / 1000},"branch":"c"}`);
  assert.equal(pruneStamps(r, { b: T0 + 150 * 1000 }), 2);
  assert.deepEqual(readStamps(r).map((x) => `${x.branch}@${(x.t - T0) / 1000}`).sort(), ["b@200", "c@0", "c@100"]);
  assert.equal(pruneStamps(r, { b: T0 }), 0, "nada a podar → não reescreve");
  assert.match(readFileSync(join(contextPaths(r).progress, TIMING_FILE), "utf8"), /^\{"t":/);
});

test("timing.jsonl acima do teto é truncado na poda (o cronômetro volta a funcionar)", () => {
  const r = root();
  appendLine(r, TIMING_FILE, `{"t":${T0 / 1000},"branch":"b"}`);
  const line = `{"t":${T0 / 1000},"branch":"b"}\n`;
  writeFileSync(join(contextPaths(r).progress, TIMING_FILE), line.repeat(Math.ceil((9 * 1048576) / line.length)));
  assert.throws(() => readStamps(r), /acima/);
  assert.equal(pruneStamps(r, { b: T0 }), -1);
  assert.deepEqual(readStamps(r), []);
});

test("gate por env: só restringe", () => {
  assert.equal(timingEnvAllows({}), true);
  assert.equal(timingEnvAllows({ DEVFLOW_PROGRESS_TIMING: "0" }), false);
  assert.equal(timingEnvAllows({ DEVFLOW_INSTINCT_PROFILE: "off" }), false);
  assert.equal(timingEnvAllows({ DEVFLOW_PROGRESS_TIMING: "1" }), true);
});

test("erro de E/S que não é de tamanho propaga sem truncar; skip se root", () => {
  if (userInfo().uid === 0) {
    test.skip("rodar como não-root para testar permissões");
    return;
  }
  const r = root();
  appendLine(r, TIMING_FILE, `{"t":${T0 / 1000},"branch":"b"}`);
  const file = join(contextPaths(r).progress, TIMING_FILE);
  chmodSync(file, 0o000);
  try {
    assert.throws(() => pruneStamps(r, { b: T0 }), /EACCES|permission/i);
    chmodSync(file, 0o644);
    const content = readFileSync(file, "utf8");
    assert.match(content, /^\{"t":/);
  } finally {
    chmodSync(file, 0o644);
  }
});
