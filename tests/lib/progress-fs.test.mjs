// tests/lib/progress-fs.test.mjs — contenção do diretório do Progresso (ADR-014, ADR-015).
// Reproduz a PoC da fase R: symlink versionado em runtime/progress escrevendo fora do repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, lstatSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextPaths } from "../../scripts/lib/context-paths.mjs";
import {
  ContainmentError, SizeLimitError, progressDir, ensureProgressDir, appendLine, readText, writeAtomic, removeFile,
} from "../../scripts/lib/progress-fs.mjs";

const root = () => mkdtempSync(join(tmpdir(), "pfs-"));
const outside = () => mkdtempSync(join(tmpdir(), "pfs-fora-"));

test("contextPaths expõe progress (runtime) e tracker (versionado)", () => {
  const p = contextPaths("/proj");
  assert.equal(p.progress, "/proj/.context/runtime/progress");
  assert.equal(p.tracker, "/proj/.context/tracker");
});

test("ausente → progressDir null; ensure cria; append e read fazem ida e volta", () => {
  const r = root();
  assert.equal(progressDir(r), null);
  assert.equal(readText(r, "x.jsonl", 1024), null);
  appendLine(r, "x.jsonl", "a");
  appendLine(r, "x.jsonl", "b\n");
  assert.equal(readText(r, "x.jsonl", 1024), "a\nb\n");
  assert.equal(progressDir(r), contextPaths(r).progress);
});

test("diretório runtime como symlink para fora → recusa e não escreve lá", () => {
  const r = root(); const fora = outside();
  mkdirSync(join(r, ".context"), { recursive: true });
  symlinkSync(fora, join(r, ".context", "runtime"));
  assert.throws(() => progressDir(r), ContainmentError);
  assert.throws(() => appendLine(r, "ledger.jsonl", "x"), ContainmentError);
  assert.equal(existsSync(join(fora, "progress")), false);
});

test("ledger.jsonl como symlink para arquivo de fora → recusa; o alvo fica intacto", () => {
  const r = root(); const fora = outside();
  const vitima = join(fora, "authorized_keys");
  writeFileSync(vitima, "ssh-ed25519 original\n");
  ensureProgressDir(r);
  symlinkSync(vitima, join(contextPaths(r).progress, "ledger.jsonl"));
  assert.throws(() => appendLine(r, "ledger.jsonl", "x"), ContainmentError);
  assert.throws(() => readText(r, "ledger.jsonl", 1024), ContainmentError);
  assert.equal(readFileSync(vitima, "utf8"), "ssh-ed25519 original\n");
});

test("writeAtomic sobre symlink troca o link, nunca escreve através dele", () => {
  const r = root(); const fora = outside();
  const vitima = join(fora, "bashrc");
  writeFileSync(vitima, "original\n");
  ensureProgressDir(r);
  symlinkSync(vitima, join(contextPaths(r).progress, "anchors.json"));
  writeAtomic(r, "anchors.json", "{}\n");
  assert.equal(readFileSync(vitima, "utf8"), "original\n");
  assert.equal(lstatSync(join(contextPaths(r).progress, "anchors.json")).isSymbolicLink(), false);
});

test("removeFile de um symlink remove o link, não o alvo", () => {
  const r = root(); const fora = outside();
  const alvo = join(fora, "alvo");
  writeFileSync(alvo, "x");
  ensureProgressDir(r);
  symlinkSync(alvo, join(contextPaths(r).progress, "timing.on"));
  removeFile(r, "timing.on");
  assert.equal(existsSync(alvo), true);
  assert.equal(existsSync(join(contextPaths(r).progress, "timing.on")), false);
});

test("nome de arquivo com barra ou .. é recusado; arquivo acima do limite também", () => {
  const r = root();
  assert.throws(() => appendLine(r, "../fora", "x"), ContainmentError);
  assert.throws(() => readText(r, "a/b", 10), ContainmentError);
  appendLine(r, "grande.txt", "x".repeat(100));
  assert.throws(() => readText(r, "grande.txt", 10), (err) => err instanceof SizeLimitError && /acima/.test(err.message));
});
