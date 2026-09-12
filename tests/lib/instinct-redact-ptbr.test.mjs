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

// ── Rodada 4 (redesenho: reconhece a chave, decide em JS, só então consome o valor) ──

test("rodada 4 / achado A: chaves com hífen são redigidas", () => {
  const cases = [
    ["x-api-key: SEG_S1", "x-api-key=[REDACTED]"],
    ["--api-key=SEG_S2", "--api-key=[REDACTED]"],
    ["api-key=SEG_S3", "api-key=[REDACTED]"],
    ["access-key: SEG_S4", "access-key=[REDACTED]"],
    ["aws-access=SEG_S5", "aws-access=[REDACTED]"],
    ["chave-api=SEG_S6", "chave-api=[REDACTED]"],
    ["chave-privada=SEG_S7", "chave-privada=[REDACTED]"],
  ];
  for (const [input, expected] of cases) {
    const out = redact(input);
    assert.doesNotMatch(out, /SEG_S\d/, `vazou: ${input} → ${out}`);
    assert.equal(out, expected);
  }
  // composto com sufixo de identificador continua redigido (não regride o antigo substring)
  assert.equal(redact("AWS_ACCESS_KEY_ID=ASIAEXEMPLO123"), "AWS_ACCESS_KEY_ID=[REDACTED]");
});

test("rodada 4 / achado A: nomes com hífen que não terminam no composto ficam intactos", () => {
  assert.equal(redact("access-key-rotation: doc"), "access-key-rotation: doc");
  assert.equal(redact("usuario-service: novo módulo"), "usuario-service: novo módulo");
});

test("rodada 4 / achado B: chave JSON entre aspas é redigida preservando a estrutura", () => {
  const a = redact('{"senha":"SEG_S8"}');
  assert.equal(a, '{"senha":"[REDACTED]"}');
  assert.deepEqual(JSON.parse(a), { senha: "[REDACTED]" });
  const b = redact('{"api_key": "SEG_S9"}');
  assert.equal(b, '{"api_key": "[REDACTED]"}');
  assert.deepEqual(JSON.parse(b), { api_key: "[REDACTED]" });
  assert.equal(redact("{'token':'SEG_S10'}"), "{'token':'[REDACTED]'}");
  assert.equal(redact('{"nome":"Walter"}'), '{"nome":"Walter"}');
  // valor entre aspas com espaço: nenhum pedaço do segredo sobra depois do primeiro espaço
  assert.equal(redact('senha="duas partes"'), 'senha="[REDACTED]"');
});

test("rodada 4 / achado C: placeholder forjado não desativa a redação; placeholder inteiro é idempotente", () => {
  assert.doesNotMatch(redact("senha=[TOKEN]SEG_S11"), /SEG_S11/);
  assert.doesNotMatch(redact("senha=[REDACTED]SEG_S12"), /SEG_S12/);
  assert.equal(redact("senha=[REDACTED]"), "senha=[REDACTED]");
  for (const s of ["fix: senha=abc123", 'x {"senha":"a"} x-api-key: b', "chave_api: xyz"]) {
    assert.equal(redact(redact(s)), redact(s), `não idempotente: ${s}`);
  }
});

test("rodada 4: contraprova de sobre-redação — auth/cred só como segmento inteiro, 'chave' só qualificada", () => {
  for (const s of ["author: fulano", "credito: 100", "chave: estrangeira", "chave primária: id"]) {
    assert.equal(redact(s), s);
  }
  // segmento inteiro ou composto conhecido continua redigido
  assert.equal(redact("auth: SEG_A"), "auth=[REDACTED]");
  assert.equal(redact("x-auth-cred: SEG_B"), "x-auth-cred=[REDACTED]");
  assert.equal(redact("GOOGLE_APPLICATION_CREDENTIALS=SEG_C"), "GOOGLE_APPLICATION_CREDENTIALS=[REDACTED]");
});

test("rodada 4: casos das rodadas anteriores continuam valendo", () => {
  assert.equal(redact("fix: senha=abc123"), "fix: senha=[REDACTED]");
  assert.equal(redact("fix: token=a e senha=b"), "fix: token=[REDACTED] e senha=[REDACTED]");
  assert.equal(redact("chave_api=xyz"), "chave_api=[REDACTED]");
  assert.equal(redact("api_chave: k"), "api_chave=[REDACTED]");
  const longKey = "senha_" + "x".repeat(94);
  assert.equal(redact(`${longKey}=segredo123`), `${longKey}=[REDACTED]`);
});

test("rodada 4 / achado D: o laço é linear — pior caso de chaves não sensíveis em sequência", () => {
  redact("aquecimento: senha=x"); // tira o custo de compilação da medição
  for (const [nome, s, teto] of [
    ['"a:" × 2000', "a:".repeat(2000), 50],
    ['"_" × 4000', "_".repeat(4000), 50],
    ['"a:" × 32000 (64 mil chars; 507 ms na versão quadrática)', "a:".repeat(32000), 150],
  ]) {
    const t0 = performance.now();
    redact(s);
    const ms = performance.now() - t0;
    assert.ok(ms < teto, `redact(${nome}) levou ${ms.toFixed(1)}ms, esperava < ${teto}ms`);
  }
});

test("rodada 4: esquema de Authorization e separador '=>' não deixam a credencial para trás", () => {
  const basic = redact("Authorization: Basic dXNlcjpTRUdfQkFTSUM=");
  assert.equal(basic, "Authorization=[REDACTED]");
  assert.equal(redact("Authorization: Token SEG_DRF abc"), "Authorization=[REDACTED] abc");
  assert.equal(redact("'password' => 'SEG_RUBY outro'"), "'password' => '[REDACTED]'");
  // TOKEN_RE continua valendo antes do par (placeholder inteiro não é re-redigido)
  assert.match(redact("Authorization: Bearer eyJhbGci.eyJzdWIi.SflKxwRJ"), /\[TOKEN\]/);
});

// ── Rodada 5 (regressão da rodada 4: camelCase, 'credencial' pt-BR, composto com sufixo) ──

test("rodada 5: auth/cred em camelCase, credencial em pt-BR e composto seguido de sufixo são redigidos", () => {
  const cases = [
    ["basicAuth: SEG_R1", "basicAuth=[REDACTED]"],
    ["authKey=SEG_R2", "authKey=[REDACTED]"],
    ["dbCredentials=SEG_R3", "dbCredentials=[REDACTED]"],
    ["awsCreds=SEG_R4", "awsCreds=[REDACTED]"],
    ["clientCredentials: SEG_R5", "clientCredentials=[REDACTED]"],
    ["credencial: SEG_R6", "credencial=[REDACTED]"],
    ["credenciais=SEG_R7", "credenciais=[REDACTED]"],
    ["credenciais_do_banco: SEG_R8", "credenciais_do_banco=[REDACTED]"],
    ["API_KEYS=SEG_R9", "API_KEYS=[REDACTED]"],
    ["api_keys: SEG_R10", "api_keys=[REDACTED]"],
    ["API_KEY_PROD=SEG_R11", "API_KEY_PROD=[REDACTED]"],
    ["AWS_ACCESS_KEY_PROD=SEG_R12", "AWS_ACCESS_KEY_PROD=[REDACTED]"],
    ["OPENAI_API_KEY_2=SEG_R13", "OPENAI_API_KEY_2=[REDACTED]"],
    // mesma quebra de camelCase com sigla antes da palavra
    ["AWSCreds=SEG_R14", "AWSCreds=[REDACTED]"],
    ["HTTPAuth: SEG_R15", "HTTPAuth=[REDACTED]"],
    // apiKeys e api_keys agora têm o mesmo resultado
    ["apiKeys=SEG_R16", "apiKeys=[REDACTED]"],
  ];
  for (const [input, expected] of cases) {
    const out = redact(input);
    assert.doesNotMatch(out, /SEG_R\d+/, `vazou: ${input} → ${out}`);
    assert.equal(out, expected);
  }
});

test("rodada 5: contraprova — a quebra de camelCase e os sufixos não sobre-redigem", () => {
  for (const s of ["author: fulano", "credito: 100", "access-key-rotation: doc", "apiKeyRotation: doc", "usuario-service: novo módulo"]) {
    assert.equal(redact(s), s);
  }
});
