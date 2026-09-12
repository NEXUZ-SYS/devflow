// tests/lib/workflow-autonomy.test.mjs — autonomia lida do arquivo; o argumento só restringe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAutonomy, effectiveAutonomy } from "../../scripts/lib/workflow-autonomy.mjs";

function proj(body) {
  const d = mkdtempSync(join(tmpdir(), "wa-"));
  mkdirSync(join(d, ".context/workflow"), { recursive: true });
  if (body !== undefined) writeFileSync(join(d, ".context/workflow/status.yaml"), body);
  return d;
}

test("ausente → supervised; lê com CRLF, comentário e aspas", () => {
  assert.equal(readAutonomy(proj()), "supervised");
  assert.equal(readAutonomy(proj("phase: E\r\nautonomy: autonomous\r\n")), "autonomous");
  assert.equal(readAutonomy(proj('autonomy: "Assisted"  # x\n')), "assisted");
});

test("status.yaml como symlink não é seguido", () => {
  const alvo = join(mkdtempSync(join(tmpdir(), "wa-fora-")), "s.yaml");
  writeFileSync(alvo, "autonomy: autonomous\n");
  const d = proj();
  symlinkSync(alvo, join(d, ".context/workflow/status.yaml"));
  assert.equal(readAutonomy(d), "supervised");
});

test("prevc.json do dotcontext (settings.autonomous_mode) e stories.yaml também contam; vale o mais autônomo", () => {
  const d = proj("autonomy: supervised\n");
  mkdirSync(join(d, ".context/runtime/workflows"), { recursive: true });
  writeFileSync(join(d, ".context/runtime/workflows/prevc.json"),
    JSON.stringify({ status: { project: { name: "wf", scale: "LARGE", current_phase: "E", settings: { autonomous_mode: true, require_plan: true } }, phases: {} } }));
  assert.equal(readAutonomy(d), "autonomous");
  const e = proj();
  writeFileSync(join(e, ".context/workflow/stories.yaml"), "feature: x\nautonomy: assisted\nstats:\n  total: 3\n  current_autonomy: autonomous\n");
  assert.equal(readAutonomy(e), "autonomous");
  const f = proj();
  writeFileSync(join(f, ".context/workflow/stories.yaml"), "autonomy: assisted\n");
  assert.equal(readAutonomy(f), "assisted");
  assert.equal(readAutonomy(proj("autonomy: supervised\n"), d), "autonomous", "várias raízes: vale a mais autônoma");
});

test("effectiveAutonomy: autonomous em qualquer lado vence; senão o argumento", () => {
  assert.equal(effectiveAutonomy("autonomous", "supervised"), "autonomous");
  assert.equal(effectiveAutonomy("supervised", "autonomous"), "autonomous");
  assert.equal(effectiveAutonomy("supervised", undefined), "supervised");
  assert.equal(effectiveAutonomy("assisted", "supervised"), "supervised");
});
