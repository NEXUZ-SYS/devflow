// tests/lib/instinct-redact-ptbr.test.mjs — redação antes de enviar ao tracker (ADR-015).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { redact } from "../../scripts/lib/instinct-redact.mjs";
import { appendEvent } from "../../scripts/lib/progress-ledger.mjs";

test("chaves em português são redigidas", () => {
  assert.equal(redact("senha=abc123"), "senha=[REDACTED]");
  assert.equal(redact("chave_api: xyz"), "chave_api=[REDACTED]");
  assert.equal(redact("segredo = s3cr3t"), "segredo=[REDACTED]");
  assert.equal(redact("usuario=joao"), "usuario=[REDACTED]");
});

test("texto comum passa intacto", () => {
  assert.equal(redact("feat(vendas): corrige desconto progressivo"), "feat(vendas): corrige desconto progressivo");
});

// Achado 4 (rodada 1 de correção): "chave" só conta como segredo quando composta
// (chave_api, chave_secreta, api_chave, chave_privada, chave_de_acesso, …) — a
// palavra "chave" sozinha aparece em contextos legítimos (chave estrangeira/primária
// de banco de dados) e não pode virar ruído no nome da tarefa enviado ao ERP.
test("'chave' bare não é redigida — só composta conta como segredo (achado 4)", () => {
  assert.equal(redact("chave: estrangeira"), "chave: estrangeira");
  assert.equal(redact("chave primária: id"), "chave primária: id");
});

test("compostos de 'chave' continuam redigidos nos dois sentidos", () => {
  assert.equal(redact("chave_secreta=xyz"), "chave_secreta=[REDACTED]");
  assert.equal(redact("api_chave: xyz"), "api_chave=[REDACTED]");
  assert.equal(redact("chave_privada=xyz"), "chave_privada=[REDACTED]");
  assert.equal(redact("chave_de_acesso=xyz"), "chave_de_acesso=[REDACTED]");
});

// Achado C (rodada 2 de correção): a regex antiga (chave composta com quantificador
// aninhado) tinha custo ~cúbico — 4000 caracteres chegou a 29s. A reescrita para captura
// linear + decisão em JS precisa continuar rápida sob texto adversarial.
test("redação de texto adversarial (4000 '_') não tem custo quadrático/cúbico — achado C (ReDoS)", () => {
  const s = "_".repeat(4000);
  const t0 = performance.now();
  redact(s);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `redact(4000 chars) levou ${elapsed.toFixed(1)}ms, esperava < 100ms`);
});

// Achado Critical (rodada 3 de correção): um par não-sensível ("fix:") não pode "engolir"
// como VALOR um par sensível de verdade colado logo em seguida — a forma clássica de um
// assunto de conventional commit sem escopo. Antes da correção, o segundo par nunca era
// reexaminado (o replace global retomava depois do valor já consumido).
test("prefixo não-sensível não engole o par sensível colado em seguida (achado Critical)", () => {
  assert.equal(redact("fix: senha=abc123"), "fix: senha=[REDACTED]");
  assert.equal(redact("chore: PGPASSWORD=segredo no compose"), "chore: PGPASSWORD=[REDACTED] no compose");
  assert.equal(redact("ref: token=abc"), "ref: token=[REDACTED]");
  assert.equal(redact("docs: usuario=joao"), "docs: usuario=[REDACTED]");
  assert.equal(redact("BREAKING CHANGE: secret=abc"), "BREAKING CHANGE: secret=[REDACTED]");
});

test("dois pares sensíveis no mesmo texto: ambos são redigidos (achado Critical)", () => {
  assert.equal(redact("fix: token=a e senha=b"), "fix: token=[REDACTED] e senha=[REDACTED]");
});

test("sonda ponta a ponta: commit 'fix: senha=abc123 …' e nota 'Erro: senha=hunter2' não vazam pelo push-request", () => {
  const HOME = mkdtempSync(join(tmpdir(), "irc-home-"));
  const ENV = {
    ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  };
  const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();
  const REPO = resolve(import.meta.dirname, "../..");
  const CLI = join(REPO, "scripts/progress-cli.mjs");
  const run = (d, args, input) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8", input });
  const json = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  const record = (d, planId, op, result) => run(d, ["record", `--plan=${planId}`, `--op=${op}`, "--result=-"], JSON.stringify(result));

  const d = mkdtempSync(join(tmpdir(), "irc-repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"),
    "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n");
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  g(d, "checkout", "-q", "-b", "fix/desconto");
  writeFileSync(join(d, "a.txt"), "a\n"); g(d, "add", "-A");
  execFileSync("git", ["-C", d, "commit", "-q", "-m", "fix: senha=abc123 no ambiente de homologação"], { env: ENV });
  const hash = g(d, "rev-parse", "HEAD");
  appendEvent(d, { ev: "observed", hash, branch: "fix/desconto" });
  assert.equal(run(d, ["note", "--title=Investigação", "--body=Erro: senha=hunter2"]).status, 0);

  const plan = json(run(d, ["sync-plan"]));
  const DESCRIBE = {
    op: "describe", session: { database: "fake-db", user: "dev" },
    capabilities: { progressHome: "timesheet", canCreateSprint: false }, missingRequired: [],
    resolved: { title: "name", branch: "branch" }, models: { work_item: "task", timesheet: "record" },
  };
  assert.equal(record(d, plan.planId, "describe", DESCRIBE).status, 0);
  assert.equal(record(d, plan.planId, "resolve", { op: "resolve", branch: "fix/desconto", anchor: null }).status, 0);
  json(run(d, ["approve", `--plan=${plan.planId}`]));
  for (const r of json(run(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
    assert.equal(record(d, plan.planId, "create_anchor", { op: "create_anchor", branch: r.branch, anchor: { work_item: "fake:task:7", path: [], sprint: null } }).status, 0);
  }
  const preq = json(run(d, ["push-request", `--plan=${plan.planId}`]));
  const payload = JSON.stringify(preq);
  assert.doesNotMatch(payload, /abc123/);
  assert.doesNotMatch(payload, /hunter2/);
  assert.match(payload, /senha=\[REDACTED\]/);
});

test("chave sensível com até 120 caracteres é redigida — teto subiu de 64 para 120 (achado 2)", () => {
  // 'senha_' fica no INÍCIO de um token de 100 chars: com o teto antigo (64), a captura
  // pega só os últimos 64 chars (o preenchimento, sem 'senha') e o segredo vaza — o teto
  // precisa cobrir o TOKEN INTEIRO, não só a cauda mais próxima do separador.
  const longKey = "senha_" + "x".repeat(94);
  assert.equal(longKey.length, 100);
  assert.equal(redact(`${longKey}=segredo123`), `${longKey}=[REDACTED]`);
});

test("nomes compostos com hífen não são desfigurados (achado 3)", () => {
  assert.equal(redact("refactor: extrai usuario-service: novo módulo"), "refactor: extrai usuario-service: novo módulo");
  assert.equal(redact("chore: renomeia access-key-rotation: doc"), "chore: renomeia access-key-rotation: doc");
});
