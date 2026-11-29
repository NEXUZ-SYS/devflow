# Referências de doc dos standards de perfil apontam para série errada — Fix Plan

> **DevFlow workflow:** `profile-standards-doc-refs-wrong-series` | **Scale:** SMALL | **Phase:** P
> **Base:** `main` @ v3.4.0
> **Relacionado:** `2026-09-09-version-scope-never-reaches-enforcement.md` (defeito distinto, mesmo perfil)

**Goal:** A seção `## Referência` de um standard de perfil aponta para a doc da **série que o projeto realmente usa**, não para uma série fixa escolhida na autoria.

## Sintoma

Levantamento das 18 URLs de `www.odoo.com/documentation` em `assets/standards/profiles/odoo/`, cruzadas com a faixa declarada de cada standard:

| standard | `appliesFrom` | série da doc citada |
|---|---|---|
| `computed-fields` | — | 18.0 |
| `i18n` | — | 17.0 |
| `js-modules` | **16** | 18.0 |
| `manifest-hygiene` | — | 18.0 |
| `module-structure` | — | 18.0 |
| `naming-conventions` | — | **12.0 e 18.0** |
| `orm-discipline` | — | **12.0 e 17.0** |
| `orm-performance` | — | 18.0 (×2) |
| `owl-patterns` | **16** | 18.0 (×2) |
| `qweb-escaping` | **15** | 18.0 (×2) |
| `security` | — | 18.0 (×2) |
| `test-discipline` | — | 18.0 |

Distribuição: **18.0 → 10 standards**, 17.0 → 2, 12.0 → 2. Nenhum critério; a série foi escolhida arquivo a arquivo na autoria.

A incoerência é **interna ao próprio arquivo**: `std-odoo-owl-patterns` declara `appliesFrom: "16"` — vale para 16, 17 e 18 — e então ancora as duas referências exclusivamente em 18.0. Idem `qweb-escaping` (faixa 15, doc 18.0) e `js-modules` (faixa 16, doc 18.0). Um standard cuja faixa cobre três ou quatro séries não pode ter referência numa só.

## Por que importa (e por que mais do que parece)

Sob `grounding: docs-first` — o modo recomendado e o que `nexuz/odoo_17` usa — essas URLs são ponteiro de fonte. Enquanto a série do projeto não está indexada no docs-mcp-server, elas são o ponteiro concreto mais próximo que o agente tem.

O argumento é o mesmo que o `stacks reconcile` do 3.3.0 já aceitou para o manifesto: declarar série que o projeto não usa deixa de ser ruído e vira risco de resposta factualmente errada. **As URLs dentro dos `.md` escaparam daquela poda** — o reconcile poda o manifesto, não o corpo dos standards.

Concretamente em `nexuz/odoo_17` (Odoo 17 exclusivo, `blockWeb: true`): 10 dos 18 standards de perfil apontam o agente para a doc do 18.

## Complicador: a URL não muda só no segmento da série

Um `sed s/18.0/17.0/` **não** resolve. O caminho mudou de forma entre eras, e o próprio `profiles/odoo.yaml` registra isso nos `discoveryHints`:

| série | base declarada em `profiles/odoo.yaml` |
|---|---|
| 12.0, 13.0 | `https://www.odoo.com/documentation/<v>/` |
| 14.0 … 18.0 | `https://www.odoo.com/documentation/<v>/developer/` |

E os caminhos citados hoje seguem duas convenções distintas:

- moderna (17/18): `developer/reference/backend/orm.html`, `developer/reference/frontend/owl_components.html`
- antiga (12): `reference/guidelines.html` — path que **não existe** sob a árvore `developer/` das séries novas

Ou seja: `naming-conventions` e `orm-discipline`, que citam 12.0, apontam para um esquema de URL de outra era. Substituir a série neles produz link morto.

## Fix

### Task 1 — referência passa a ser relativa à série

Na `## Referência` dos standards de perfil, trocar a URL absoluta por um **path relativo à base da série**, resolvido em tempo de leitura contra `stacks[].discoveryHints` do perfil, usando a série resolvida do projeto (`resolveStackVersions` — já existe, já dá `high` neste caso).

Forma proposta no `.md` (a decidir na fase R — placeholder textual vs. campo de frontmatter):

```markdown
## Referência

- OWL Components (frontend reference): `reference/frontend/owl_components.html`
- Patching code (frontend reference): `reference/frontend/patching_code.html`
```

resolvido para `<discoveryHint da série>/reference/frontend/owl_components.html`.

**Alternativa mais barata**, se a resolução dinâmica for cara demais para o ganho: ancorar no **piso da faixa** (`appliesFrom`) em vez de numa série arbitrária. `owl-patterns` (faixa 16) referenciaria 16.0. Menos preciso que a série do projeto, mas ao menos coerente com o que o próprio arquivo declara, e é uma correção puramente textual sem código novo.

### Task 2 — auditar e reescrever as 18 URLs

Por standard, decidir o path correto na convenção moderna. Os dois casos de 12.0 (`naming-conventions`, `orm-discipline`, ambos `reference/guidelines.html`) precisam de decisão explícita: o equivalente moderno é `contributing/development/coding_guidelines.html` — que o próprio `naming-conventions` **já cita em paralelo**, na 18.0. São a mesma fonte em duas eras; manter as duas é redundância que confunde.

Verificar cada URL resultante (`curl -sI`) antes de commitar. Link morto num standard é pior que link de série errada: o docs-first cai para o disclosure sem nem tentar.

### Task 3 — check de autoria no `standard-audit`

Novo check (S9?): standard de **perfil** não pode conter URL de doc com série fixa embutida. Falha se casar `documentation/\d+\.\d+/`. É a única forma de o defeito não voltar na próxima autoria — foi assim que 10 arquivos convergiram para 18.0 sem ninguém notar.

Nota de escopo: o check vale só para standards de perfil. Standards **default** não pertencem a framework nenhum (mesma premissa do S8) e não têm série contra a qual resolver.

## Fora de escopo

- O bug de version-scope (`framework` nunca carimbado) — plano próprio, já aberto.
- `mcpIndexed`/scrape das docs no docs-mcp-server: ortogonal. Este plano corrige o ponteiro; indexar é outra tarefa.

## Impacto se não corrigido

Todo projeto Odoo que não seja 18 recebe 10 standards apontando para a doc do 18. Com `grounding: docs-first`, é ponteiro para fonte errada no ponto exato em que o agente busca ancoragem — e some da vista, porque `stacks reconcile` poda o manifesto mas não olha dentro dos `.md`.
