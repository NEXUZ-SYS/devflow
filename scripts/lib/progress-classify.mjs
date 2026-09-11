// Tags e tipo canônico a partir do conventional commit.
// Vocabulário canônico: o mapa de cada tracker traduz para os valores dele.
import { SCALES } from "./progress-ledger.mjs";

export { SCALES };

const CC_RE = /^(\w+)(?:\([^)]*\))?(!)?:\s/;
const TAGS = {
  feat: "feature", fix: "bug-fix", test: "test", docs: "docs", refactor: "refactor",
  perf: "performance", chore: "chore", ci: "ci", build: "build", style: "style",
};
const TYPES = { feat: "feature", fix: "bug", refactor: "improvement", perf: "improvement", docs: "documentation" };

export const CANONICAL_TYPES = new Set(["feature", "bug", "hotfix", "improvement", "documentation"]);

export function parseConventional(subject) {
  const m = CC_RE.exec(String(subject ?? ""));
  return m ? { type: m[1].toLowerCase(), breaking: Boolean(m[2]) } : null;
}

export function deriveTags(subject) {
  const cc = parseConventional(subject);
  if (!cc) return [];
  const tags = Object.hasOwn(TAGS, cc.type) ? [TAGS[cc.type]] : [];
  if (cc.breaking) tags.push("breaking");
  return tags;
}

export function deriveType(subject, branch) {
  if (/^hotfix\//.test(String(branch ?? ""))) return "hotfix";
  const cc = parseConventional(subject);
  return cc && Object.hasOwn(TYPES, cc.type) ? TYPES[cc.type] : null;
}
