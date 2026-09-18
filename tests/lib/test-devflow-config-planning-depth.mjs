// Suite — planning.depth no parser único (ADR-011). Default 'adaptive'.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPlanningDepth } from "../../scripts/lib/devflow-config.mjs";

test("bloco ausente", () => {
  assert.deepEqual(readPlanningDepth("git:\n  strategy: branch-flow\n"), {
    depth: "adaptive",
    unknownValue: null,
  });
});

test("bloco sem a chave", () => {
  assert.equal(readPlanningDepth("planning:\n  outro: x\n").depth, "adaptive");
});

test("valor vazio", () => {
  assert.deepEqual(readPlanningDepth("planning:\n  depth:\n"), {
    depth: "adaptive",
    unknownValue: null,
  });
});

test("adaptive", () => {
  assert.equal(readPlanningDepth("planning:\n  depth: adaptive\n").depth, "adaptive");
});

test("full com comentário", () => {
  assert.deepEqual(readPlanningDepth("planning:\n  depth: full  # escape\n"), {
    depth: "full",
    unknownValue: null,
  });
});

test("aspas", () => {
  assert.deepEqual(readPlanningDepth('planning:\n  depth: "adaptive"\n'), {
    depth: "adaptive",
    unknownValue: null,
  });
  assert.deepEqual(readPlanningDepth("planning:\n  depth: 'full'\n"), {
    depth: "full",
    unknownValue: null,
  });
});

test("desconhecido", () => {
  assert.deepEqual(readPlanningDepth("planning:\n  depth: completo\n"), {
    depth: "full",
    unknownValue: "completo",
  });
});

test("chave em outro bloco", () => {
  assert.equal(readPlanningDepth("git:\n  depth: full\n").depth, "adaptive");
});

test("entrada não-string", () => {
  assert.equal(readPlanningDepth(undefined).depth, "adaptive");
});
