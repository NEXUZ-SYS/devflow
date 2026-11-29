# O escopo de versão nunca chega ao enforcement — Investigation & Fix Plan

> **DevFlow workflow:** `version-scope-never-reaches-enforcement` | **Scale:** MEDIUM | **Phase:** P
> **Base:** `main` @ v3.4.0
> **Medido em:** `nexuz/odoo_17` — o mesmo projeto que serviu de medida para o 3.3.0

**Goal:** `findApplicableStandards` volta a aplicar standards de perfil com faixa em projeto real. Hoje **todo** standard com `appliesFrom`/`appliesUntil` é pulado, em **qualquer** projeto, independentemente de configuração.

## Sintoma

Em `nexuz/odoo_17` (Odoo 17, série resolvida com `confidence: high`), rodando o predicado de produção contra arquivos reais de `addons/nxz`:

| Alvo | Standards pulados por escopo de versão |
|---|---|
| `**/*.py` | `std-odoo-api-removed-17` |
| `**/static/src/**/*.js` | `std-odoo-js-modules`, `std-odoo-owl-patterns` |
| `**/*.xml` | `std-odoo-qweb-escaping`, `std-odoo-api-removed-18` |

Dos 5 standards com faixa, **4 deveriam aplicar** (17 ≥ 17, ≥ 16, ≥ 16, ≥ 15). Apenas o `-18` está corretamente fora. Mensagem emitida pelo `onSkip`:

```
[version-scope] std-odoo-api-removed-17: versao de 'undefined' desconhecida — standard com faixa pulado
```

`'undefined'` — não é a série que falta, é o **nome do framework**.

## Diagnóstico: três quebras independentes na cadeia

O predicado (`inRange`) está **correto**. O que falha é tudo entre o resolvedor e o ponto de decisão.

```
detect-framework.mjs → resolveStackVersions()
   { lib: "odoo", version: "17", confidence: "high",
     evidence: [.gitmodules→17, Dockerfile→17] }                    ✅ FUNCIONA
        │
        ✗ QUEBRA 1 — o resultado só alimenta o stacks manifest; nada
          o persiste num lugar que o caminho de lint leia.
        ▼
.context/engineering/stacks/manifest.yaml
   frameworks: { odoo-17: { version: "17.0" } }        ← chaveado por LIB
        │
        ✗ QUEBRA 2 — o leitor aponta para OUTRO arquivo:
          run-linter.mjs:144 lê `.context/.devflow.yaml`, onde
          nenhum código do plugin jamais escreve um bloco `frameworks:`.
          Único escritor: manifest-stacks.mjs:217 → stacks/manifest.yaml.
          readFrameworkVersionsFromPath(".devflow.yaml") → Map {}  (vazio)
        │
        ✗ QUEBRA 3 — standards-loader.mjs nunca carimba `framework`
          no objeto do standard (nem em loadStandards ~l.70, nem no
          gêmeo de loadStandardsMerged ~l.238). Nenhum .md declara
          `framework:` no frontmatter.
        ▼
standards-loader.mjs:127
   versions.get(std.framework)   →  versions.get(undefined)  →  undefined
   → fail-closed → return false → SKIP
```

**A quebra 3 sozinha já torna o skip incondicional.** Provado por tabela-verdade, com os standards reais do projeto:

| `ctx.versions` | `std-odoo-api-removed-17` aplica? |
|---|---|
| `Map { "odoo" => "17.0" }` | ✗ pulado |
| `Map { "odoo-17" => "17.0" }` | ✗ pulado |
| `Map { undefined => "17.0" }` | ✅ aplica |
| `null` (contrato antigo) | ✅ aplica |

Corolário operacional: **acrescentar `frameworks:` ao `.devflow.yaml` não conserta nada.** Enquanto `std.framework` for `undefined`, o `get` erra qualquer chave. E há um desencontro adicional de espaço de chaves — o escritor usa a lib (`odoo-17`), o leitor e os testes usam a família (`odoo`).

## Por que a suíte está verde

`tests/integration/test-profile-standards-wiring.mjs:130-144`:

```js
// Le os standards REAIS do perfil e os molda como o loader faz. Testa dado de
// producao contra o predicado de producao — nao um fixture paralelo que poderia
// divergir em silencio.
function profileStandards() {
  return readdirSync(ODOO_DIR).filter(f => f.endsWith(".md")).map(f => {
    const fm = parseFrontmatter(readFileSync(join(ODOO_DIR, f), "utf-8")).data || {};
    return {
      id: fm.id,
      applyTo: ...,
      appliesFrom: ...,
      appliesUntil: ...,
      framework: "odoo",        // ← hardcoded; o loader NÃO faz isto
    };
  });
}
```

O helper afirma moldar "como o loader faz" e então **carimba à mão o único campo que o loader não carimba**. O teste virou exatamente o "fixture paralelo que poderia divergir em silêncio" que o comentário diz estar evitando — e divergiu.

Agravante: o helper também entrega o `Map` direto, contornando as quebras 1 e 2. Os três elos ausentes ficam invisíveis para a suíte.

Segundo agravante: as asserções de regressão do 3.3.0 são **negativas** (`assert.ok(!ids.includes("std-odoo-api-removed-18"))`). Passam vacuamente quando tudo é pulado. Só a asserção positiva da linha 191 (`ids.includes(...)` sob série 18) tem poder de detecção — e ela é neutralizada pelo `framework: "odoo"` hardcoded.

## Fix

### Task 1 — `standards-loader.mjs` carimba `framework`

Nos **dois** construtores de objeto (`loadStandards` ~l.70 e o gêmeo em `loadStandardsMerged` ~l.238), derivar do `source` do frontmatter, que já distingue perfil de default:

| `source` | framework |
|---|---|
| `devflow-default-odoo` | `odoo` |
| `devflow-default` | `null` (default não pertence a framework — check S8 já reprova faixa neles) |

```js
framework: typeof fm.source === "string" && fm.source.startsWith("devflow-default-")
  ? fm.source.slice("devflow-default-".length) || null
  : null,
```

Nota: os standards do perfil `nxz` (`std-odoo-oca-separation`, `std-odoo-fiscal-br-integrity`) declaram `source: devflow-default-odoo` — correto para este fim, porque a **série** que os governa é a do Odoo, não a do perfil que os requisitou.

### Task 2 — `ctx.versions` passa a ser populado de fato

Duas opções; a (a) é a preferida por ser correta por construção e não introduzir estado persistido que envelhece.

- **(a) Resolver ao vivo.** `run-linter.mjs` e `edit-nudge.mjs` chamam `resolveStackVersions` (já existe, já é usado pelo `detect-framework`) em vez de `readFrameworkVersionsFromPath`. Chavear por `lib` da família (`odoo`), não pela lib com série (`odoo-17`). Custo: sondas por invocação de lint — medir; se pesar, memoizar por `projectRoot` no processo.
- **(b) Persistir.** `project-init`/`context-sync` gravam `frameworks: { <familia>: { version } }` no `.devflow.yaml`. Mais barato em runtime, mas cria um segundo lugar de verdade sobre a série — que é precisamente o defeito que o 3.3.0 se propôs a eliminar. Se escolhida, o `reconcile` tem de manter os dois em sincronia.

Em qualquer das duas: **manter o fail-closed**. Série desconhecida continua pulando standard com faixa.

### Task 3 — fechar o buraco de teste que deixou isto passar

- `profileStandards()` **para de carimbar** `framework`; passa a usar `loadStandards`/`loadStandardsMerged` de verdade. Se o campo não vier do loader, o teste tem de falhar.
- Teste de integração ponta-a-ponta em fixture: projeto Odoo 17 real → `run-linter` → asserção **positiva** de que `std-odoo-api-removed-17` roda e `std-odoo-api-removed-18` não.
- Toda asserção de faixa ganha um par positivo. Asserção negativa sozinha não distingue "corretamente fora da faixa" de "silenciosamente quebrado".

## Achado menor (fora do escopo deste fix)

A sonda de maioria do perfil `odoo` glob `addons/*/__manifest__.py` e reporta `0/0` neste repo, onde os manifestos vivem em `addons/nxz/*/__manifest__.py` e `addons/oca/*/__manifest__.py` — um nível mais fundo. Não afeta o resultado aqui (as sondas `.gitmodules` e `Dockerfile` dão `high`), mas a evidência publicada fica enganosa e num repo sem submódulo/Dockerfile a série cairia para `unknown`. Considerar `addons/*/*/__manifest__.py` ou tornar a profundidade declarável no perfil.

## Impacto

Enquanto não corrigido, `appliesFrom`/`appliesUntil` é **inerte**: nenhum standard de perfil com faixa é aplicado em nenhum projeto, desde que o mecanismo entrou no 3.3.0. Em `nexuz/odoo_17` — que rodou 3.1.0 até 2026-09-09 e só recebeu os standards com faixa no upgrade para 3.4.0 — são 4 dos 18 standards de perfil desligados desde esse upgrade.

Ironia registrada: o gate manual dentro dos linters — que o 3.3.0 removeu por ser duplicado e divergente ("uma das cópias já havia divergido") — **funcionava**. A substituição declarativa que o sucedeu não chegou a rodar uma vez em produção.

## Validação do fix (protótipo executado em `nexuz/odoo_17`)

Task 1 + Task 2(a) simulados fora do plugin, contra os 44 standards reais do projeto e a série
resolvida pelas sondas (`odoo` → `17`, confidence `high`):

| Alvo | Aplicáveis do perfil | Pulados |
|---|---|---|
| `models/ifood.py` | **`std-odoo-api-removed-17`**, code-hygiene, computed-fields, fiscal-br-integrity, i18n, naming-conventions, orm-discipline, orm-performance, security | — |
| `static/src/js/foo.js` | **`std-odoo-js-modules`**, **`std-odoo-owl-patterns`** | — |
| `views/ifood_views.xml` | fiscal-br-integrity, **`std-odoo-qweb-escaping`** | `std-odoo-api-removed-18` ✅ |

Os 4 que deviam aplicar aplicam; o `-18` continua corretamente fora por série (17 < 18). O carimbo
derivado de `source` resolve as quebras 1 e 3 de uma vez — não é preciso tocar em nenhum `.md` de
standard nem inventar campo novo de frontmatter.
