// Run: node --test tests/orchestrator/orchestrator-waves.test.mjs
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeWaves,
  readyStories,
  readyGates,
  storiesToDetail,
} from "../../scripts/lib/orchestrator-waves.mjs";

describe("computeWaves", () => {
  it("tudo independente → uma única onda", () => {
    const w = computeWaves([{ id: "a" }, { id: "b" }, { id: "c" }]);
    assert.deepEqual(w, [["a", "b", "c"]]);
  });
  it("cadeia linear → uma onda por nível", () => {
    const w = computeWaves([
      { id: "a" },
      { id: "b", depends_on: ["a"] },
      { id: "c", depends_on: ["b"] },
    ]);
    assert.deepEqual(w, [["a"], ["b"], ["c"]]);
  });
  it("diamante → níveis corretos", () => {
    const w = computeWaves([
      { id: "a" },
      { id: "b", depends_on: ["a"] },
      { id: "c", depends_on: ["a"] },
      { id: "d", depends_on: ["b", "c"] },
    ]);
    assert.deepEqual(w, [["a"], ["b", "c"], ["d"]]);
  });
  it("ignora deps para ids inexistentes", () => {
    const w = computeWaves([{ id: "a", depends_on: ["x"] }]);
    assert.deepEqual(w, [["a"]]);
  });
  it("lança em ciclo", () => {
    assert.throws(
      () => computeWaves([{ id: "a", depends_on: ["b"] }, { id: "b", depends_on: ["a"] }]),
      /[Cc]iclo/
    );
  });
});

describe("readyStories", () => {
  const stories = [
    { id: "a" },
    { id: "b", depends_on: ["a"] },
    { id: "c", depends_on: ["a"] },
    { id: "d", depends_on: ["b", "c"] },
  ];
  it("início: só os sem deps", () => {
    assert.deepEqual(readyStories(stories, [], []), ["a"]);
  });
  it("após 'a' pronto: libera b e c (pipeline)", () => {
    assert.deepEqual(readyStories(stories, ["a"], []), ["b", "c"]);
  });
  it("respeita maxWidth e in-flight", () => {
    assert.deepEqual(readyStories(stories, ["a"], ["b"], 2), ["c"]);
    assert.deepEqual(readyStories(stories, ["a"], ["b", "c"], 2), []);
  });
  it("d só quando b e c terminam", () => {
    assert.deepEqual(readyStories(stories, ["a", "b"], []), ["c"]);
    assert.deepEqual(readyStories(stories, ["a", "b", "c"], []), ["d"]);
  });
});

// ─── Falha fechada (validação compartilhada) ──────────────────────

describe("falha fechada — readyStories", () => {
  it("gate não booleano lança", () => {
    assert.throws(
      () => readyStories([{ id: "a", gate: "true" }], [], []),
      /gate deve ser boolean/
    );
    assert.throws(
      () => readyStories([{ id: "a", gate: 1 }], [], []),
      /gate deve ser boolean/
    );
  });

  it("depth inválido lança", () => {
    assert.throws(
      () => readyStories([{ id: "a", depth: "raso" }], [], []),
      /depth inválido/
    );
    assert.throws(
      () => readyStories([{ id: "a", depth: null }], [], []),
      /depth inválido/
    );
    assert.throws(
      () => readyStories([{ id: "a", depth: "" }], [], []),
      /depth inválido/
    );
    assert.throws(
      () => readyStories([{ id: "a", depth: "Esboço" }], [], []),
      /depth inválido/
    );
  });

  it("depth ausente num conjunto com depth lança", () => {
    assert.throws(
      () => readyStories([{ id: "a", depth: "contrato" }, { id: "b" }], [], []),
      /depth ausente na story b/
    );
  });

  it("depth ausente com campo novo lança", () => {
    assert.throws(
      () => readyStories([{ id: "a", plan_task: "p.md#Task 1" }], [], []),
      /depth ausente/
    );
  });

  it("dependência inexistente lança", () => {
    assert.throws(
      () => readyStories([{ id: "s", depth: "esboço", depends_on: ["Task 2"] }], [], []),
      /id inexistente/
    );
    assert.throws(
      () => readyStories([{ id: "s", depth: "esboço", depends_on: ["toString"] }], [], []),
      /id inexistente/
    );
  });

  it("id duplicado lança", () => {
    assert.throws(
      () =>
        readyStories(
          [
            { id: "a", depth: "contrato" },
            { id: "a", depth: "completo" },
          ],
          [],
          []
        ),
      /id duplicado/
    );
  });

  it("legado mantém o descarte silencioso de dependência inexistente", () => {
    assert.deepEqual(readyStories([{ id: "a", depends_on: ["x"] }], [], []), ["a"]);
  });
});

describe("readyStories com depth", () => {
  it("exclui esboço", () => {
    const stories = [
      { id: "a", depth: "contrato" },
      { id: "b", depth: "esboço" },
    ];
    assert.deepEqual(readyStories(stories, [], []), ["a"]);
  });

  it("exclui gate", () => {
    const stories = [
      { id: "g", gate: true, depth: "contrato" },
      { id: "a", depth: "contrato" },
    ];
    assert.deepEqual(readyStories(stories, [], []), ["a"]);
  });

  it("esboço em NFD fica fora de readyStories", () => {
    const stories = [{ id: "x", depth: "esboço".normalize("NFD") }];
    assert.deepEqual(readyStories(stories, [], []), []);
  });
});

describe("readyGates", () => {
  const stories = [
    { id: "g", gate: true, depth: "contrato" },
    { id: "a", depth: "contrato" },
  ];
  it("gate pronto (deps satisfeitas, fora de voo)", () => {
    assert.deepEqual(readyGates(stories, [], []), ["g"]);
  });
  it("gate em voo não é oferecido de novo", () => {
    assert.deepEqual(readyGates(stories, [], ["g"]), []);
  });
});

describe("storiesToDetail", () => {
  const stories = [
    { id: "g", gate: true, depth: "contrato" },
    { id: "s", depth: "esboço", depends_on: ["g"] },
  ];
  it("espera o gate terminar", () => {
    assert.deepEqual(storiesToDetail(stories, []), []);
  });
  it("libera quando o gate está em doneIds", () => {
    assert.deepEqual(storiesToDetail(stories, ["g"]), ["s"]);
  });
  it("esboço em NFD entra em storiesToDetail", () => {
    const nfd = [{ id: "x", depth: "esboço".normalize("NFD") }];
    assert.deepEqual(storiesToDetail(nfd, []), ["x"]);
  });
});
