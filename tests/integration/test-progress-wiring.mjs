// tests/integration/test-progress-wiring.mjs — skills e comando do Progresso na fiação (ADR-015).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(join(REPO, p), "utf-8");
const manifest = () => read("skills/MANIFEST.txt").split("\n").map((l) => l.trim());
const between = (src, a, b) => {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i + 1);
  return i >= 0 && j > i ? src.slice(i, j) : "";
};

describe("skills e comando do Progresso", () => {
  for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
    it(`${s}: name, user-invocable: false e registro no MANIFEST`, () => {
      const src = read(`skills/${s}/SKILL.md`);
      assert.match(src, new RegExp(`^name: ${s}$`, "m"));
      assert.match(src, /^user-invocable: false$/m);
      assert.ok(manifest().includes(s), `${s} fora do skills/MANIFEST.txt`);
    });
  }

  it("tracker-sync percorre o protocolo na ordem do contrato", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    const order = ["sync-plan", "--op=describe", "--op=resolve", "approve --plan", "anchor-request", "--op=create_anchor", "push-request", "--op=push"];
    const idx = order.map((t) => s.indexOf(t));
    assert.ok(idx.every((i) => i >= 0), `passos ausentes: ${order.filter((_, n) => idx[n] < 0).join(", ")}`);
    assert.deepEqual([...idx].sort((a, b) => a - b), idx, "passos fora de ordem");
  });

  it("tracker-sync tem o gate, o report-only, a moldura, os filtros e a permissão", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    assert.match(s, /<HARD-GATE>/);
    assert.match(s, /NUNCA chame `create_anchor` ou `push`/);
    for (const t of ["autonomous", "report-only", "UNTRUSTED_TRACKER_DATA", "Nunca invente", "--include-unreachable", "resolveFirst", "stale", "PreToolUse", "VAI CRIAR", "best-effort", "texto exato"]) {
      assert.ok(s.includes(t), `tracker-sync sem '${t}'`);
    }
  });

  it("progress-ops cita cada operação local", () => {
    const s = read("skills/progress-ops/SKILL.md");
    for (const t of ["note --title", "milestone --title", "daily --title", "enrich --hash", "status"]) assert.ok(s.includes(t), t);
  });

  it("tracker-fake cita as 4 operações", () => {
    const s = read("skills/tracker-fake/SKILL.md");
    for (const t of ["describe --remote", "resolve --remote", "create_anchor --remote", "push --remote", "PARE", "sync-plan"]) assert.ok(s.includes(t), t);
  });

  it("o comando roteia sync para tracker-sync e o resto para progress-ops", () => {
    const c = read("commands/devflow-progress.md");
    assert.match(c, /^name: devflow-progress$/m);
    assert.match(c, /devflow:tracker-sync/);
    assert.match(c, /devflow:progress-ops/);
  });

  it("I1: texto livre nunca entre aspas duplas cruas; heredoc nas skills que criam texto de terceiros", () => {
    for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(!src.includes('="<'), `${s}: template de texto cru entre aspas duplas`);
    }
    for (const s of ["progress-ops", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(src.includes("<<'DEVFLOW_EOF'"), `${s}: sem heredoc DEVFLOW_EOF`);
    }
  });

  it("I2: resultado do adaptador nunca em arquivo intermediário no runtime; tracker-fake usa caminho absoluto da árvore principal", () => {
    for (const s of ["progress-ops", "tracker-sync", "tracker-fake"]) {
      const src = read(`skills/${s}/SKILL.md`);
      assert.ok(!src.includes("adapter-<op>.json"), `${s}: ainda referencia adapter-<op>.json`);
      assert.ok(!src.includes('R=".context/runtime/progress'), `${s}: R relativo ao cwd`);
    }
    const sync = read("skills/tracker-sync/SKILL.md");
    assert.ok(sync.includes("--result=-"), "tracker-sync sem --result=-");
    const fake = read("skills/tracker-fake/SKILL.md");
    for (const t of ["--items=-", "--result=-", "git rev-parse --path-format=absolute --git-common-dir"]) {
      assert.ok(fake.includes(t), `tracker-fake sem '${t}'`);
    }
  });

  it("I3: lote sem destino não é aprovado; negação depois do approve não reabre o describe", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    for (const t of ["nada enviável", "willCreate", "ficou aberto"]) assert.ok(s.includes(t), `tracker-sync sem '${t}'`);
    assert.ok(!/PreToolUse[^\n]*Volte ao Passo 1/.test(s), "tracker-sync ainda manda voltar ao Passo 1 após negação do PreToolUse");
  });

  it("moldura: o Passo 4 envolve os dados do tracker em UNTRUSTED_TRACKER_DATA", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    const start = s.indexOf("## Passo 4");
    const end = s.indexOf("## Passo 5");
    assert.ok(start >= 0 && end > start, "Passo 4/Passo 5 não encontrados");
    const trecho = s.slice(start, end);
    assert.ok(trecho.includes("<UNTRUSTED_TRACKER_DATA>"), "Passo 4 sem tag de abertura");
    assert.ok(trecho.includes("</UNTRUSTED_TRACKER_DATA>"), "Passo 4 sem tag de fechamento");
  });

  it("Task 18b: lote travado fecha com abort --plan, só com confirmação do usuário e depois do aviso de reconciliação", () => {
    const s = read("skills/tracker-sync/SKILL.md");
    const gate = between(s, "<HARD-GATE>", "</HARD-GATE>");
    assert.ok(gate.includes("abort --plan=<planId>"), "HARD-GATE sem a saída abort --plan");
    assert.ok(!s.includes("fica para a revisão seguinte"), "tracker-sync ainda diz que fechar o lote fica fora da skill");
    const sec = between(s, "## Lote aberto", "## on-finish");
    assert.ok(sec, "seção '## Lote aberto' ausente (antes do on-finish)");
    for (const t of ['node "$P" abort --plan=<planId>', "AskUserQuestion", "reconcilia", "idempotência", "resolveFirst", "`create_anchor`", "`push`", "`record`", "permissão", "pendentes", "Passo 1"]) {
      assert.ok(sec.includes(t), `seção 'Lote aberto' sem '${t}'`);
    }
    const cmd = sec.indexOf('node "$P" abort');
    assert.ok(sec.indexOf("reconcilia") < cmd, "o aviso de reconciliação vem ANTES do comando");
    assert.ok(sec.indexOf("AskUserQuestion") < cmd, "a confirmação do usuário vem ANTES do comando");
    const passo5 = between(s, "## Passo 5", "## Passo 6");
    assert.ok(passo5.includes("nada enviável") && passo5.includes("CLI também recusa"), "Passo 5 sem o reforço mecânico do 'nada enviável'");
  });
});

describe("fiação nos fluxos", () => {
  it("config §4.8: servidor explícito, preparo ANTES do describe, hooks com as saídas 1 e 3", () => {
    const s = between(read("skills/config/SKILL.md"), "### 4.8", "### 5. Se `.context/.devflow.yaml` já existe");
    assert.ok(s, "a §4.8 precisa existir antes da §5");
    for (const t of ["mcp-servers", "NUNCA escolha", "<!-- tracker-prepare -->", "`describe`", "expect", 'mergeSection(yaml, "tracker"',
      "<!-- tracker-hooks -->", "install-git-hook.sh", "devflow:progress-hook", "Saída 1", "Saída 3", "uninstall-git-hook.sh", "timing-mark"]) {
      assert.ok(s.includes(t), `§4.8 sem '${t}'`);
    }
    assert.ok(s.indexOf("<!-- tracker-prepare -->") < s.indexOf("`describe`"), "o preparo vem antes do describe");
  });

  it("project-init oferece o tracker e delega à config §4.8", () => {
    const s = between(read("skills/project-init/SKILL.md"), "## Step 5.6", "## Step 6: Verify Compatibility");
    assert.match(s, /devflow:config/);
    assert.match(s, /§4\.8/);
  });

  it("prevc-validation roda o on-finish filtrado pela branch, só em QUICK/SMALL", () => {
    const s = between(read("skills/prevc-validation/SKILL.md"), "## Step 6.5", "## Anti-Patterns");
    for (const t of ["on-finish --branch", "QUICK", "SMALL", "devflow:tracker-sync", "report-only"]) assert.ok(s.includes(t), t);
    assert.doesNotMatch(s, /--autonomy=</, "sem autonomia livre no argumento");
    assert.ok(s.includes('[ -n "$BRANCH" ]'), "sem o guard de HEAD destacado (achado I3)");
  });

  it("prevc-confirmation roda o on-finish ANTES do Step 4 (merge), separado do autoFinish", () => {
    const src = read("skills/prevc-confirmation/SKILL.md");
    const i = src.indexOf("## Step 3.5");
    const j = src.indexOf("## Step 4: Finalize Branch");
    assert.ok(i > 0 && j > i, "o Step 3.5 vem antes do Step 4");
    const s = src.slice(i, j);
    for (const t of ["on-finish --branch", "devflow:tracker-sync", "autoFinish", "antes do merge"]) assert.ok(s.includes(t), t);
    assert.doesNotMatch(s, /--autonomy=</);
    assert.ok(s.includes('[ -n "$BRANCH" ]'), "sem o guard de HEAD destacado (achado I3)");
  });

  // Achado I1 (rodada 1): o passo 5 da §4.8 (impressão digital) invocava a operação `describe`
  // sem deixar claro que é só describe — a definição genérica de `describe` na tracker-fake
  // inclui um `| record`, que falha aqui (tracker ainda desligado, sem planId).
  it("config §4.8 passo 5: impressão digital só com describe (sem record); contrato completo fica pro primeiro sync", () => {
    const s = between(read("skills/config/SKILL.md"), "### 4.8", "### 5. Se `.context/.devflow.yaml` já existe");
    const passo5 = between(s, "5. Impressão digital", "6. Pergunte o cronômetro");
    assert.ok(passo5, "passo 5 não encontrado");
    assert.doesNotMatch(passo5, /\brecord\b/, "passo 5 não deve rodar record (tracker ainda não ligado)");
    assert.match(passo5, /primeiro sync/, "passo 5 precisa citar que o contrato completo só é validado no primeiro sync");
  });

  // Achado I2 (rodada 1): com .context/.devflow.yaml já existente, a §5 (painel/menu/patch)
  // não tinha nenhuma unidade de tracker — a promessa do project-init ("pode ser ligado depois
  // com /devflow config") ficava sem caminho de verdade.
  it("config §5: tracker alcançável no projeto já configurado (painel, 'Reconfigurar tudo' e patch incremental)", () => {
    const s = between(read("skills/config/SKILL.md"), "### 5. Se `.context/.devflow.yaml` já existe", "## Ações disponíveis");
    assert.ok(s, "a §5 precisa existir antes de 'Ações disponíveis'");
    assert.match(s, /Rastreabilidade/, "painel 5.1 sem a área de tracker");
    assert.match(s, /Steps 2→4\.8/, "menu 5.2 'Reconfigurar tudo' não cobre a §4.8");
    assert.match(s, /§4\.8/, "patch 5.3 não referencia a §4.8");
  });
});

describe("adaptador tracker-odoo", () => {
  it("frontmatter, MANIFEST e as 4 operações", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.match(s, /^name: tracker-odoo$/m);
    assert.match(s, /^user-invocable: false$/m);
    assert.ok(manifest().includes("tracker-odoo"));
    for (const op of ["## describe", "## resolve", "## create_anchor", "## push"]) assert.ok(s.includes(op), op);
  });

  it("usa o mapa pela CLI, as ferramentas pelo prefixo do servidor e a chave de idempotência", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    for (const t of ["resolve-map", "mcp__<mcpServer>__", "get_session_info", "list_models", "get_model_schema",
      "search_records", "create_record", "message_post", '"ref"', "idempotencyKey", '"resolved"', '"models"', "authorEmail", "res.users"]) {
      assert.ok(s.includes(t), `tracker-odoo sem '${t}'`);
    }
  });

  it("tem o gate: sem delete, sem escrita antes do approve, PreToolUse não se contorna, dado do Odoo é não-confiável", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.match(s, /<HARD-GATE>/);
    assert.match(s, /NUNCA `delete_record`/);
    assert.match(s, /approve/);
    assert.match(s, /PreToolUse/);
    assert.match(s, /UNTRUSTED_TRACKER_DATA/);
  });

  // Ruling do controller (Task 18): sem arquivo intermediário no runtime — o describe usa o
  // resolve-map (Task 17) recebendo a lista de campos por stdin (heredoc de delimitador entre
  // aspas simples), nunca --fields=.context/... relativo ao cwd (escapa da contenção numa worktree).
  it("ruling do controller: sem arquivo intermediário no runtime (resolve-map por stdin, sem odoo-fields.json)", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.ok(!s.includes("odoo-fields.json"), "tracker-odoo ainda referencia odoo-fields.json");
    assert.ok(!s.includes("--fields=.context"), "tracker-odoo ainda passa --fields relativo ao cwd");
    assert.ok(s.includes("--fields=-"), "tracker-odoo sem --fields=-");
    assert.ok(s.includes("<<'DEVFLOW_EOF'"), "tracker-odoo sem heredoc de delimitador entre aspas simples");
  });

  // Ruling do controller (Task 18): nota do atrito para o operador (mapa default sem
  // modelScopedTools ⇒ qualquer escrita no servidor do tracker, em qualquer modelo, pede
  // approve; trabalho fora do tracker vai por outra conexão MCP) e o prefixo de conector do
  // claude.ai (mcp__claude_ai_<nome>__) na seção "Ferramentas, mapa e URIs".
  it("ruling do controller: nota do atrito para o operador e prefixo de conector claude.ai", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.ok(s.includes("outra conexão MCP"), "tracker-odoo sem a nota de outra conexão MCP para trabalho fora do tracker");
    assert.ok(s.includes("claude_ai_"), "tracker-odoo sem o prefixo de conector do claude.ai");
  });

  // Rodada de correção 1 — I4: o HARD-GATE vira allowlist de escrita (a permissão mecânica
  // libera TODAS as ferramentas do servidor por 15 min; a denylist antiga só barrava delete).
  it("rodada 1 (I4): HARD-GATE é allowlist — create_record só em project.task/account.analytic.line, message_post com mail.mt_note, update_record proibido, delete_record proibido", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    const gate = between(s, "<HARD-GATE>", "</HARD-GATE>");
    assert.ok(gate, "HARD-GATE não encontrado");
    for (const t of ["mail.mt_note", "project.task", "account.analytic.line"]) {
      assert.ok(gate.includes(t), `HARD-GATE sem '${t}'`);
    }
    assert.match(gate, /update_record/, "HARD-GATE sem menção a update_record");
    assert.match(gate, /NUNCA `delete_record`/, "HARD-GATE sem a proibição de delete_record");
  });

  // Rodada de correção 1 — I5: sem criação de sprint; o usuário só escolhe entre as existentes.
  it("rodada 1 (I5): sem criação de project.sprint", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.doesNotMatch(s, /create_record[^\n]*project\.sprint/, "ainda cria project.sprint");
  });

  // Rodada de correção 1 — I2/I1: create_anchor idempotente com o mapa default (resolveFirst)
  // e os casos vazios explícitos do contrato (sprint: null, path: []).
  it("rodada 1 (I1/I2): resolveFirst e casos vazios explícitos do contrato (sprint null, path vazio)", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.ok(s.includes("resolveFirst"), "sem resolveFirst");
    assert.ok(s.includes('"sprint": null'), 'sem "sprint": null explícito');
    assert.ok(s.includes('"path": []'), 'sem "path": [] explícito');
  });

  // Rodada de correção 1 — m3 promovido: o delimitador do heredoc do resolve-map precisa
  // ficar em coluna 0 (indentado, o heredoc nunca fecha e o resto do arquivo vira corpo dele).
  it("rodada 1 (m3): delimitador DEVFLOW_EOF do resolve-map em coluna 0", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.match(s, /^DEVFLOW_EOF$/m, "delimitador DEVFLOW_EOF não está em coluna 0");
  });

  // Rodada de correção 1 — I3: nome de campo sai do mapa resolvido (fields./resolved. do
  // resolve-map, progress. do mapa), nunca fixo no texto da skill.
  it("rodada 1 (I3): nomes de campo vêm do mapa resolvido (fields./progress.), nunca fixos", () => {
    const s = read("skills/tracker-odoo/SKILL.md");
    assert.ok(s.includes("progress."), "sem referência a progress. (mapa)");
    assert.ok(s.includes("fields."), "sem referência a fields. (resolvido pelo resolve-map)");
  });
});
