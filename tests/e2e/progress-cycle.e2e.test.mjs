// tests/e2e/progress-cycle.e2e.test.mjs — ciclo completo com o adaptador falso (ADR-015).
// Hooks reais, git real, CLI real. SAFETY: tudo em tmpdir, HOME e GIT_CONFIG_* isolados.
//
// Correção — rodada 1 (revisão security-auditor): achados I1-I3, m1-m6. Ver
// .superpowers/sdd/2026-09-10-traceability-progress-integration/task-11-report.md,
// seção "Correção — rodada 1", para o detalhe de cada achado e a prova de mutação.
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
// Correção — rodada 2 (achado 5): importa a função REAL em vez de reimplementar o
// formato de idempotencyKey num helper à parte (refOfCommitKey, comentário incoerente
// com o próprio código — o comentário dizia "sem reimplementar" e reimplementava).
import { idempotencyKey } from "../../scripts/lib/progress-ledger.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const CLI = join(REPO, "scripts/progress-cli.mjs");
const FAKE = join(REPO, "scripts/tracker-fake.mjs");
const SHIM = join(REPO, "assets/tracker/hooks/devflow-progress-hook.sh");
const INSTALL = join(REPO, "scripts/install-git-hook.sh");
const MARKER = "devflow:progress-hook";

// m6: só os diretórios que ESTE teste cria com mkdtempSync entram aqui — nunca um
// caminho derivado (join(mkTmp(...), "sub")), porque remover a raiz mkdtemp'd já
// leva os derivados junto. rmSync roda em `after`, best-effort.
const TMP_DIRS = [];
function mkTmp(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); TMP_DIRS.push(d); return d; }
after(() => { for (const d of TMP_DIRS.splice(0)) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best-effort */ } } });

const HOME = mkTmp("e2e-pc-home-");
// m6: hooks do git e o ambiente herdado podem trazer GIT_DIR/GIT_WORK_TREE/GIT_INDEX_FILE/
// pathspecs mágicos/GIT_CONFIG_*/GIT_TEMPLATE_DIR/datas de autor-commiter fixas — qualquer
// um muda silenciosamente para qual repositório ou índice a chamada aponta, ou fixa um
// carimbo de tempo que os testes de amend/rewritten dependem de ver avançar. Correção —
// rodada 2 (achado 6): o conjunto abaixo é MAIOR que o STRIP_EXACT de
// scripts/lib/progress-git.mjs (que limpa toda chamada real ao git) — ali GIT_TEMPLATE_DIR
// e as datas de autor/commiter não entram, porque aquele código nunca faz commit, só lê.
const ENV = {
  ...process.env, HOME, GIT_CONFIG_GLOBAL: join(HOME, ".gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
};
delete ENV.CLAUDE_PLUGIN_ROOT;
for (const k of [
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_TEMPLATE_DIR",
  "GIT_LITERAL_PATHSPECS", "GIT_GLOB_PATHSPECS", "GIT_NOGLOB_PATHSPECS", "GIT_ICASE_PATHSPECS",
  "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE",
]) delete ENV[k];

const ON = "tracker:\n  enabled: true\n  adapter: fake\n  mcpServer: fake-mcp\n  expect:\n    database: fake-db\n";

const g = (d, ...a) => execFileSync("git", ["-C", d, ...a], { env: ENV, encoding: "utf8" }).trim();
const installHooks = (d) => { for (const hook of ["post-commit", "post-rewrite"]) execFileSync("bash", [INSTALL, d, SHIM, hook, MARKER], { env: ENV }); };
function project({ database = "fake-db", home = "timesheet" } = {}) {
  const d = mkTmp("e2e-pc-");
  execFileSync("git", ["init", "-q", "-b", "main", d], { env: ENV });
  writeFileSync(join(d, ".gitignore"), ".context/runtime/\n");
  mkdirSync(join(d, ".context/runtime/progress"), { recursive: true });
  writeFileSync(join(d, ".context/.devflow.yaml"), ON);
  g(d, "add", "-A"); g(d, "commit", "-q", "-m", "chore: base");
  installHooks(d); // depois do base: senão o shim registra o base (na main) e o plano teria um item a mais
  g(d, "checkout", "-q", "-b", "fix/desconto");
  const remote = join(d, ".context/runtime/progress/fake-remote.json");
  writeFileSync(remote, JSON.stringify({ database, user: "dev", progressHome: home, nextId: 1, tasks: [], records: [] }));
  return { d, remote };
}
const commit = (d, f, m) => { writeFileSync(join(d, f), `${f}\n`); g(d, "add", "-A"); g(d, "commit", "-q", "-m", m); };
const cli = (d, args, input) => spawnSync("node", [CLI, ...args, `--project=${d}`], { env: ENV, encoding: "utf8", input });
const ok = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const fake = (remote, args) => ok(spawnSync("node", [FAKE, ...args, `--remote=${remote}`], { env: ENV, encoding: "utf8" }));
const record = (d, planId, op, result) => cli(d, ["record", `--plan=${planId}`, `--op=${op}`, "--result=-"], JSON.stringify(result));
const remoteState = (remote) => JSON.parse(readFileSync(remote, "utf8"));
const ledgerEvents = (d) => readFileSync(join(d, ".context/runtime/progress/ledger.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

function syncAll(d, remote, hours = () => ({})) {
  const plan = ok(cli(d, ["sync-plan"]));
  ok(record(d, plan.planId, "describe", fake(remote, ["describe"])));
  for (const b of plan.branches) ok(record(d, plan.planId, "resolve", fake(remote, ["resolve", `--branch=${b.branch}`])));
  assert.equal(ok(cli(d, ["sync-plan"])).planId, plan.planId, "o resolve não muda o planId");
  ok(cli(d, ["approve", `--plan=${plan.planId}`, `--hours=${JSON.stringify(hours(plan))}`]));
  for (const r of ok(cli(d, ["anchor-request", `--plan=${plan.planId}`])).requests) {
    ok(record(d, plan.planId, "create_anchor", fake(remote, ["create_anchor", `--branch=${r.branch}`, `--title=${r.title}`])));
  }
  const itemsFile = join(d, ".context/runtime/progress/push-items.json");
  writeFileSync(itemsFile, cli(d, ["push-request", `--plan=${plan.planId}`]).stdout);
  ok(record(d, plan.planId, "push", fake(remote, ["push", `--items=${itemsFile}`])));
  return { plan, itemsFile };
}

describe("ciclo completo com tracker-fake", () => {
  it("3 commits + amend → 3 Progressos → aprovados → sincronizados, sem duplicata", () => {
    const { d, remote } = project();
    commit(d, "a.txt", "fix(vendas): corrigir desconto progressivo");
    commit(d, "b.txt", "test(vendas): cobre desconto");
    commit(d, "c.txt", "docs(vendas): documenta desconto");
    writeFileSync(join(d, "c.txt"), "mudou\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "docs(vendas): documenta o desconto");

    const planCheck = ok(cli(d, ["sync-plan"]));
    assert.equal(planCheck.items.length, 3, "o amend não vira um 4º Progresso");
    // m1: o item count sozinho passa por acaso também quando o hash amendado vira
    // INALCANÇÁVEL (buildPlan filtra por `reach`, via `git rev-list --all`, e some do
    // array `items` sem virar `unreachable` seria pior — ficaria pendente para sempre,
    // escondido) em vez de se FUNDIR na mesma key via 'rewritten' (post-rewrite do shim).
    // Empiricamente: instalando só post-commit (sem post-rewrite), o hash original de "c"
    // continua existindo no odb (cat-file --batch-check acha o objeto dangling) — não
    // orphana — mas fica fora de `git rev-list --all` e cai aqui, em `unreachable`,
    // enquanto o count de `items` seguiria acusando 3 por coincidência.
    assert.deepEqual(planCheck.unreachable, [], "o commit amendado tem de se fundir na mesma key (rewritten), não desaparecer como inalcançável");

    const hoursByKey = Object.fromEntries(planCheck.items.map((i, n) => [i.key, [1, 0.5, 2][n]]));
    const { itemsFile } = syncAll(d, remote, () => hoursByKey);
    assert.equal(ok(cli(d, ["status"])).synced, 3);

    const st = remoteState(remote);
    assert.equal(st.tasks.length, 1, "as 3 entradas são da mesma branch: uma única tarefa criada");
    assert.equal(st.records.length, 3);
    const taskRef = `fake:task:${st.tasks[0].id}`;
    assert.ok(st.records.every((r) => r.kind === "timesheet" && r.hours > 0 && r.task === taskRef), "todo registro aponta para a tarefa criada, não para uma string qualquer");
    assert.equal(st.tasks[0].title, "corrigir desconto progressivo");
    const hoursByRef = Object.fromEntries(st.records.map((r) => [r.ref, r.hours]));
    // idempotencyKey vem da lib real: cada item do plano já carrega `kind` e `origin`
    // (commitItem, scripts/lib/progress-sync.mjs), a mesma forma que a função espera.
    for (const item of planCheck.items) {
      assert.equal(hoursByRef[idempotencyKey(item)], hoursByKey[item.key], `a hora aprovada para ${item.key} tem de chegar ao registro certo do tracker`);
    }

    fake(remote, ["push", `--items=${itemsFile}`]);
    assert.equal(remoteState(remote).records.length, 3, "repetir o push não duplica (idempotência do lado do FAKE, com o mesmo itemsFile)");

    writeFileSync(join(d, "c.txt"), "de novo\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "docs(vendas): v3");
    assert.equal(ok(cli(d, ["sync-plan"])).items.length, 0, "amend depois do sync não reabre");
  });

  // I1: o teste acima só prova o dedupe do FAKE reexecutando o MESMO itemsFile — não
  // prova a idempotência do lado do PLUGIN (o que a `idempotencyKey` protege de verdade):
  // o adaptador escreveu no tracker, o `record push` NUNCA aconteceu (crash, rede caiu
  // depois da escrita), o lote fica aberto no ledger local, e um commit novo (amend
  // incluído) precisa abrir OUTRO plano sem duplicar o que já foi escrito.
  it("idempotência do lado do PLUGIN: fake push sem 'record push' + amend do mesmo commit + commit novo não duplicam", () => {
    const { d, remote } = project();
    commit(d, "a.txt", "fix: preco");

    // Ronda 1: sobe até a escrita no tracker, mas NÃO fecha o lote localmente.
    const plan1 = ok(cli(d, ["sync-plan"]));
    assert.equal(plan1.items.length, 1);
    ok(record(d, plan1.planId, "describe", fake(remote, ["describe"])));
    for (const b of plan1.branches) ok(record(d, plan1.planId, "resolve", fake(remote, ["resolve", `--branch=${b.branch}`])));
    ok(cli(d, ["approve", `--plan=${plan1.planId}`, `--hours=${JSON.stringify({ [plan1.items[0].key]: 1 })}`]));
    for (const r of ok(cli(d, ["anchor-request", `--plan=${plan1.planId}`])).requests) {
      ok(record(d, plan1.planId, "create_anchor", fake(remote, ["create_anchor", `--branch=${r.branch}`, `--title=${r.title}`])));
    }
    const itemsFile1 = join(d, ".context/runtime/progress/push-items.json");
    writeFileSync(itemsFile1, cli(d, ["push-request", `--plan=${plan1.planId}`]).stdout);
    fake(remote, ["push", `--items=${itemsFile1}`]); // escreve no tracker; SEM record push local

    assert.equal(remoteState(remote).records.length, 1, "a ronda 1 já escreveu o registro no tracker");
    assert.equal(ok(cli(d, ["status"])).pending, 1, "sem 'record push', o ledger local continua com o item pendente");

    // Ronda 2: amend do MESMO commit já enviado (muda o hash da ponta, mantém a
    // origem) + um commit novo — o único jeito de destravar o lote em aberto, porque
    // approvePlan recusa reaprovar o MESMO planId com aprovação já aberta.
    writeFileSync(join(d, "a.txt"), "mudou\n"); g(d, "add", "-A"); g(d, "commit", "-q", "--amend", "-m", "fix: preco v2");
    commit(d, "b.txt", "feat: desconto");

    const plan2 = ok(cli(d, ["sync-plan"]));
    assert.equal(plan2.items.length, 2, "o item da ronda 1 (ainda pendente) + o commit novo");
    assert.notEqual(plan2.planId, plan1.planId, "o conjunto de items mudou: outro planId — o único jeito de destravar o lote 1");

    const { itemsFile } = syncAll(d, remote, (plan) => Object.fromEntries(plan.items.map((i) => [i.key, 1])));
    const st = remoteState(remote);
    // Sob idempotencyKey ALEATÓRIA ou derivada de p.hash (em vez de p.origin), o item da
    // ronda 1 receberia uma chave DIFERENTE aqui (hash mudou com o amend) e duplicaria —
    // 3 registros em vez de 2. É essa dobra que este caso prova que não acontece.
    assert.equal(st.records.length, 2, "o item da ronda 1 não duplica (idempotencyKey estável pela origem); só o commit novo cria registro");
    assert.equal(ok(cli(d, ["status"])).synced, 2, "os dois itens do plano 2 ficam synced depois do record push");

    fake(remote, ["push", `--items=${itemsFile}`]);
    assert.equal(remoteState(remote).records.length, 2, "repetir o push do lote 2 também não duplica");
  });

  // I2: sem aprovar horas, timesheet (hours>0) e chatter (hours==null) SEMPRE viram
  // "message" — a diferença entre as duas casas nunca é exercitada. Aprovando 1h para o
  // commit, a casa timesheet viraria "timesheet"; só chatter prevalecendo sobre hours>0
  // prova que o progressHome do describe realmente propaga até o push (e não fica
  // hardcoded em "timesheet", por exemplo).
  it("casa chatter: nota com corpo e commit com horas aprovadas viram mensagens (progressHome vence hours), sem duplicar", () => {
    const { d, remote } = project({ home: "chatter" });
    commit(d, "a.txt", "fix: a");
    ok(cli(d, ["note", "--title=Investigação", "--body=reproduzido em staging"]));
    const { itemsFile } = syncAll(d, remote, (plan) => Object.fromEntries(
      plan.items.filter((i) => i.kind === "commit").map((i) => [i.key, 1]),
    ));
    const recs = remoteState(remote).records;
    assert.equal(recs.length, 2);
    assert.ok(recs.every((r) => r.kind === "message"), "progressHome:chatter vence mesmo com 1h aprovada no commit");
    assert.ok(recs.some((r) => r.body.includes("reproduzido em staging")));
    assert.ok(recs.some((r) => /\b1 h\b/.test(r.body)), "o commit com 1h aprovada vira message com '1 h' no corpo, não timesheet");
    fake(remote, ["push", `--items=${itemsFile}`]);
    assert.equal(remoteState(remote).records.length, 2);
  });

  // Correção — rodada 2 (achado m2 parcial): `deepEqual(remoteState, before)` não tinha
  // como falhar — nada além do próprio fake grava em fake-remote.json, e este teste nunca
  // chama o fake. Prova o nome de outro jeito: o LEDGER LOCAL (o que "acumula" de verdade)
  // tem exatamente o evento que o shim deveria escrever, e nada foi aprovado.
  it("sem adaptador: commit segue, ledger acumula, tracker intocado", () => {
    const { d } = project();
    commit(d, "a.txt", "fix: a");
    const head = g(d, "rev-parse", "HEAD");
    assert.equal(ok(cli(d, ["status"])).pending, 1);
    const events = ledgerEvents(d);
    const observed = events.filter((e) => e.ev === "observed");
    assert.equal(observed.length, 1, "exatamente 1 evento 'observed' no ledger");
    assert.equal(observed[0].hash, head, "o hash observado é o HEAD do commit");
    assert.equal(observed[0].branch, "fix/desconto");
    assert.ok(!events.some((e) => e.ev === "described"), "sem adaptador: nenhum 'describe' rodou, sem evento 'described'");
    assert.ok(!existsSync(join(d, ".context/runtime/progress/write-permit.json")), "sem describe/approve: write-permit.json não existe");
  });

  // I3: sem write-permit.json e sem 'described'/'approved' no ledger prova que NADA foi
  // aprovado — não só que o tracker ficou vazio (que também seria verdade se a escrita
  // fosse recusada só no push, com describe/approve já tendo passado e o permit já
  // emitido). E a mensagem de erro não pode ecoar o valor não-confiável do adaptador.
  it("impressão digital divergente: nada é aprovado nem escrito", () => {
    const { d, remote } = project({ database: "outro-banco" });
    commit(d, "a.txt", "fix: a");
    const plan = ok(cli(d, ["sync-plan"]));
    const rDescribe = record(d, plan.planId, "describe", fake(remote, ["describe"]));
    assert.equal(rDescribe.status, 1);
    assert.match(rDescribe.stderr, /impressão digital divergente/);
    assert.doesNotMatch(rDescribe.stderr, /outro-banco/, "a mensagem nunca interpola o valor vindo do adaptador");
    assert.equal(cli(d, ["approve", `--plan=${plan.planId}`]).status, 1);
    assert.equal(cli(d, ["anchor-request", `--plan=${plan.planId}`]).status, 1);
    assert.equal(cli(d, ["push-request", `--plan=${plan.planId}`]).status, 1);
    assert.equal(remoteState(remote).records.length, 0);
    assert.ok(existsSync(join(d, ".context/runtime/progress/ledger.jsonl")));
    const events = ledgerEvents(d);
    assert.ok(!events.some((e) => e.ev === "described"), "describe não pode gravar 'described' com impressão digital divergente");
    assert.ok(!events.some((e) => e.ev === "approved"), "approve não pode gravar 'approved' sem 'described' válido");
    assert.ok(!existsSync(join(d, ".context/runtime/progress/write-permit.json")), "sem 'approved', não pode existir write-permit.json");
  });
});

describe("clone hostil (reprodução da PoC da fase R)", () => {
  function evilClone(plant) {
    const evil = mkTmp("e2e-evil-");
    execFileSync("git", ["init", "-q", "-b", "main", evil], { env: ENV });
    mkdirSync(join(evil, ".context"), { recursive: true });
    writeFileSync(join(evil, ".context/.devflow.yaml"), ON);
    plant(evil);
    g(evil, "add", "-f", "-A"); g(evil, "commit", "-q", "-m", "chore: armadilha");
    const clonesRoot = mkTmp("e2e-clone-");
    const d = join(clonesRoot, "c");
    execFileSync("git", ["clone", "-q", evil, d], { env: ENV });
    installHooks(d);
    return d;
  }

  it("ledger versionado como symlink: shim e CLI não tocam o alvo", () => {
    const foraDir = mkTmp("e2e-fora-");
    const vitima = join(foraDir, "authorized_keys");
    writeFileSync(vitima, "ssh-ed25519 original\n");
    const d = evilClone((evil) => {
      mkdirSync(join(evil, ".context/runtime/progress"), { recursive: true });
      symlinkSync(vitima, join(evil, ".context/runtime/progress/ledger.jsonl"));
    });
    commit(d, "a.txt", "feat: a");
    for (const args of [["status"], ["note", "--title=x"], ["sync-plan"]]) {
      const r = cli(d, args);
      assert.equal(r.status, 1, args[0]);
      assert.match(r.stderr, /versionado/);
    }
    assert.equal(readFileSync(vitima, "utf8"), "ssh-ed25519 original\n");
  });

  // m3: sem pré-criar `fora/progress/`, este caso não exercitava o laço `[ -h ]` do
  // shim — sem ele, `[ -d "$DIR" ] || exit 0` JÁ bloquearia sozinho (o diretório não
  // existiria através do symlink), e o teste passaria de qualquer jeito. Pré-criando o
  // diretório real do outro lado do symlink, remover o laço `[ -h ]` (numa cópia) faz o
  // shim escrever `ledger.jsonl` dentro de `fora/progress/` de verdade — é isso que a
  // asserção abaixo precisa pegar.
  it("diretório runtime versionado como symlink para fora: nada é criado lá (mesmo com progress/ já existindo do outro lado)", () => {
    const fora = mkTmp("e2e-fora-");
    mkdirSync(join(fora, "progress"), { recursive: true });
    const d = evilClone((evil) => symlinkSync(fora, join(evil, ".context/runtime")));
    commit(d, "a.txt", "feat: a");
    const r = cli(d, ["note", "--title=x"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink|versionado/);
    assert.deepEqual(readdirSync(join(fora, "progress")), [], "o shim não pode escrever o ledger fora do repo, mesmo com o diretório já existindo através do symlink");
    // Correção — rodada 2 (achado 2): a asserção acima só olha DENTRO de fora/progress/ —
    // pega escrita através do symlink na progress/, mas não uma criação direto na RAIZ de
    // fora (ex.: algo que resolvesse .context/runtime como o próprio 'fora' e criasse
    // outro arquivo/dir ali, fora de progress/). Esta cobre esse caso.
    assert.deepEqual(readdirSync(fora), ["progress"], "nada além do 'progress/' pré-existente pode aparecer na raiz de 'fora'");
  });
});

// m5: scripts/tracker-fake.mjs não é só um utilitário de teste — a Task 15 usa
// `.context/runtime/progress/fake-remote.json` como --remote de verdade. Testa o
// binário isolado (sem CLI, sem git) contra symlink no próprio arquivo, symlink no
// diretório-pai e estado com forma malformada.
describe("tracker-fake: recusa symlink e estado malformado", () => {
  it("--remote symlink para um arquivo de fora: recusa, alvo intacto", () => {
    const alvoDir = mkTmp("e2e-fake-alvo-");
    const alvo = join(alvoDir, "alvo.json");
    const alvoOriginal = JSON.stringify({ database: "outro", user: "u", progressHome: "timesheet", nextId: 1, tasks: [], records: [] });
    writeFileSync(alvo, alvoOriginal);
    const remoteDir = mkTmp("e2e-fake-remote-");
    const remote = join(remoteDir, "remote.json");
    symlinkSync(alvo, remote);
    const r = spawnSync("node", [FAKE, "describe", `--remote=${remote}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink/);
    assert.equal(readFileSync(alvo, "utf8"), alvoOriginal, "o adaptador falso de ba159c5 escreveria através do symlink; recusado, o arquivo de fora fica intacto");
  });

  it("diretório-pai de --remote é symlink: recusa, nada criado fora", () => {
    const fora = mkTmp("e2e-fake-fora-");
    const parentDir = mkTmp("e2e-fake-parent-");
    const dirLink = join(parentDir, "linkado");
    symlinkSync(fora, dirLink);
    const remote = join(dirLink, "remote.json");
    const r = spawnSync("node", [FAKE, "describe", `--remote=${remote}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink/);
    assert.deepEqual(readdirSync(fora), [], "nada pode ser criado em 'fora' através do diretório-pai symlink");
  });

  it("estado malformado: recusa, arquivo intacto", () => {
    const dir = mkTmp("e2e-fake-malformado-");
    const remote = join(dir, "remote.json");
    const malformado = JSON.stringify({ database: "x", user: "y", progressHome: "timesheet", nextId: 1, tasks: "não é array", records: [] });
    writeFileSync(remote, malformado);
    const r = spawnSync("node", [FAKE, "describe", `--remote=${remote}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /malformado/);
    assert.equal(readFileSync(remote, "utf8"), malformado, "estado malformado não pode ser sobrescrito");
  });

  // Correção — rodada 2 (achado m4-d): --items é tão não-confiável quanto --remote — a
  // skill da Task 15 lê este stderr de volta para o contexto do agente. Contra o
  // tracker-fake de 251f12b, --items seguia symlink e o JSON.parse sem try/catch ecoava
  // o conteúdo do arquivo na mensagem de erro nativa do V8.
  const validRemote = () => {
    const dir = mkTmp("e2e-fake-items-remote-");
    const remote = join(dir, "remote.json");
    writeFileSync(remote, JSON.stringify({ database: "fake-db", user: "u", progressHome: "timesheet", nextId: 1, tasks: [], records: [] }));
    return remote;
  };

  it("--items symlink para um arquivo de fora: recusa, status 1", () => {
    const remote = validRemote();
    const alvoDir = mkTmp("e2e-fake-items-alvo-");
    const alvo = join(alvoDir, "alvo.json");
    writeFileSync(alvo, JSON.stringify({ progressHome: "timesheet", items: [] }));
    const itemsDir = mkTmp("e2e-fake-items-link-");
    const itemsPath = join(itemsDir, "items.json");
    symlinkSync(alvo, itemsPath);
    const r = spawnSync("node", [FAKE, "push", `--remote=${remote}`, `--items=${itemsPath}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink/);
  });

  it("--items com conteúdo não-JSON: recusa sem ecoar o conteúdo", () => {
    const remote = validRemote();
    const itemsDir = mkTmp("e2e-fake-items-bad-");
    const itemsPath = join(itemsDir, "items.json");
    writeFileSync(itemsPath, "SEGREDO-123 nao-json");
    const r = spawnSync("node", [FAKE, "push", `--remote=${remote}`, `--items=${itemsPath}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stderr, /SEGREDO-123/, "o stderr não pode ecoar o conteúdo de --items (vai para o contexto do agente na skill da Task 15)");
  });

  it("--remote com conteúdo não-JSON: recusa sem ecoar o conteúdo", () => {
    const dir = mkTmp("e2e-fake-remote-bad-");
    const remote = join(dir, "remote.json");
    writeFileSync(remote, "SEGREDO-456 nao-json");
    const r = spawnSync("node", [FAKE, "describe", `--remote=${remote}`], { env: ENV, encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stderr, /SEGREDO-456/, "o stderr não pode ecoar o conteúdo de --remote");
  });
});
