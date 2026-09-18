// Cálculo de ondas (waves) a partir do DAG de dependências entre stories.
// Puro e determinístico — sem I/O.

/** Deps de uma story, filtradas para ids que existem no conjunto. */
function realDeps(story, ids) {
  return (story.depends_on || []).filter((d) => ids.has(d));
}

// ─── Falha fechada para stories com `depth` ───────────────────────

const VALID_DEPTHS = new Set(["completo", "contrato", "esboço"]);

// Campos novos (fase de profundidade adaptativa) que só fazem sentido
// junto de `depth` — presentes sem `depth` são um conjunto incoerente.
const DEPTH_REQUIRED_FIELDS = [
  "gate",
  "plan_task",
  "has_plan_task",
  "target_depth",
  "strict",
  "acceptance",
];

function hasField(story, field) {
  return Object.prototype.hasOwnProperty.call(story, field);
}

/** true se a story está em `esboço` (comparando após normalize NFC). */
function isEsboco(story) {
  return hasField(story, "depth") && String(story.depth).normalize("NFC") === "esboço";
}

/**
 * Validação de falha fechada compartilhada por `readyStories`, `readyGates`,
 * `storiesToDetail` (aqui) e `countWithDepth` (em orchestrator-dispatch.mjs).
 * Lança na primeira violação encontrada. Ids sempre via Set/Map — nunca
 * objeto literal (evita colisão com `toString`, `__proto__` etc.).
 *
 * "Conjunto com depth" = ao menos uma story do array carrega `depth`. Nesse
 * modo, dependência para id inexistente e id duplicado também lançam. Sem
 * nenhum `depth` no conjunto inteiro (stories legadas), essas duas últimas
 * regras não se aplicam — comportamento de hoje, com descarte silencioso de
 * dependência inexistente (ver `realDeps`).
 */
export function validateStoriesDepth(stories) {
  // 1. `gate`, quando presente, precisa ser boolean — em qualquer story.
  for (const story of stories) {
    if (hasField(story, "gate") && typeof story.gate !== "boolean") {
      throw new Error(`gate deve ser boolean na story ${story.id}`);
    }
  }

  // 2. `depth`, quando presente, precisa estar no vocabulário (após NFC).
  for (const story of stories) {
    if (hasField(story, "depth")) {
      const normalized = String(story.depth).normalize("NFC");
      if (!VALID_DEPTHS.has(normalized)) {
        throw new Error(`depth inválido na story ${story.id}: ${story.depth}`);
      }
    }
  }

  // 3. `depth` ausente é erro quando o conjunto usa depth, ou a própria
  //    story já carrega um campo que só faz sentido com depth.
  const depthMode = stories.some((s) => hasField(s, "depth"));
  for (const story of stories) {
    if (!hasField(story, "depth")) {
      const requiresDepth = depthMode || DEPTH_REQUIRED_FIELDS.some((f) => hasField(story, f));
      if (requiresDepth) {
        throw new Error(`depth ausente na story ${story.id}`);
      }
    }
  }

  // 4. Só em conjunto com depth: id duplicado e dependência para id inexistente.
  if (depthMode) {
    const ids = new Set();
    for (const story of stories) {
      if (ids.has(story.id)) {
        throw new Error(`id duplicado: ${story.id}`);
      }
      ids.add(story.id);
    }
    for (const story of stories) {
      for (const dep of story.depends_on || []) {
        if (!ids.has(dep)) {
          throw new Error(`story ${story.id} depende de id inexistente: ${dep}`);
        }
      }
    }
  }
}

/**
 * Agrupa stories em ondas por nível topológico.
 * Onda 0 = sem dependências; onda N = todas as deps em ondas anteriores.
 * Lança Error se houver ciclo. Deps para ids inexistentes são ignoradas.
 */
export function computeWaves(stories) {
  const ids = new Set(stories.map((s) => s.id));
  const waves = [];
  const done = new Set();
  while (done.size < stories.length) {
    const wave = stories
      .filter((s) => !done.has(s.id) && realDeps(s, ids).every((d) => done.has(d)))
      .map((s) => s.id);
    if (wave.length === 0) {
      const restantes = stories.filter((s) => !done.has(s.id)).map((s) => s.id);
      throw new Error(`Ciclo de dependências detectado entre: ${restantes.join(", ")}`);
    }
    waves.push(wave);
    wave.forEach((id) => done.add(id));
  }
  return waves;
}

/**
 * Stories prontas para despachar agora (pipeline + cap de largura).
 * Pronta = não feita, não em voo, fora de esboço, fora de gate, e todas as
 * deps reais em doneIds. Limita ao número de slots livres (maxWidth - inFlight).
 */
export function readyStories(stories, doneIds, inFlightIds, maxWidth = Infinity) {
  validateStoriesDepth(stories);
  const ids = new Set(stories.map((s) => s.id));
  const done = new Set(doneIds);
  const inFlight = new Set(inFlightIds);
  const slots = maxWidth - inFlight.size;
  if (slots <= 0) return [];
  const ready = stories
    .filter(
      (s) =>
        !done.has(s.id) &&
        !inFlight.has(s.id) &&
        !isEsboco(s) &&
        s.gate !== true &&
        realDeps(s, ids).every((d) => done.has(d))
    )
    .map((s) => s.id);
  return ready.slice(0, slots);
}

/**
 * Gates prontos para destravar (sem limite de largura): `gate: true`, fora
 * de esboço, fora de doneIds e inFlightIds, e todas as deps em doneIds.
 */
export function readyGates(stories, doneIds, inFlightIds) {
  validateStoriesDepth(stories);
  const ids = new Set(stories.map((s) => s.id));
  const done = new Set(doneIds);
  const inFlight = new Set(inFlightIds);
  return stories
    .filter(
      (s) =>
        s.gate === true &&
        !isEsboco(s) &&
        !done.has(s.id) &&
        !inFlight.has(s.id) &&
        realDeps(s, ids).every((d) => done.has(d))
    )
    .map((s) => s.id);
}

/**
 * Stories em esboço prontas para detalhar: fora de doneIds e todas as
 * dependências (tipicamente um gate) já em doneIds.
 */
export function storiesToDetail(stories, doneIds) {
  validateStoriesDepth(stories);
  const ids = new Set(stories.map((s) => s.id));
  const done = new Set(doneIds);
  return stories
    .filter(
      (s) =>
        isEsboco(s) &&
        !done.has(s.id) &&
        realDeps(s, ids).every((d) => done.has(d))
    )
    .map((s) => s.id);
}
