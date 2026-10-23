# DDC como padrão do DevFlow: regras nativas, fontes de contexto por escopo e importação por asset — Design

**Data:** 2026-10-09 · **Revisão 4:** 2026-10-23
**Workflow PREVC:** `context-engineering-nxz` · **Escala:** LARGE · fase R (parada a pedido do operador)
**Status:** spec em revisão com o operador. Nada implementado.

## Histórico de revisões

| Rev. | O que mudou | Por quê |
|---|---|---|
| 1 | compilava contexto direto para `.claude/` (bloco no `CLAUDE.md`, `.claude/rules/devflow-context/`) | primeira leitura do pedido |
| 2 | importador escreve só no `.context/`; entrega pelos motores existentes | operador: o motor do DevFlow (do dotcontext) prevalece, sem canal paralelo |
| 3 | decisão por regra (`manter`/`substituir-corpo`/`mesclar`/`criar`); segurança do contexto de sessão | comparação 1 a 1 mostrou conflitos de doutrina (Apêndice A) |
| **4** | **o DDC é a fonte de verdade e vira o default do plugin; o texto das regras chega pelo `.claude/rules/` nativo; os hooks param de injetar texto de regra no Claude Code** | operador: "o DDC é fonte de verdade"; medição mostrou que o hook entrega 2 de 25 regras; operador escolheu `.claude/rules` nativo |

---

## 1. Pedido

> Analisar o repositório de contextos que é o padrão de projeto novo da NXZ, importar esse
> contexto para o DevFlow e defini-lo como padrão. Manter a forma de fazer: contexto gerado por um
> git de contexto por company, time, projeto ou user. Melhorar a engenharia de contexto atual do
> DevFlow, que não está correta, inclusive fazendo por asset.

Correções do operador ao longo da revisão:
- deve prevalecer o motor de engenharia de contexto do DevFlow, que vem do dotcontext, sem
  coisas duplicadas;
- o DDC é a fonte de verdade: importar a forma de regra do DDC, que está bem revisada; o que o
  DDC não cobre, o DevFlow complementa;
- o texto das regras vai pelo `.claude/rules` nativo.

## 2. O repositório de referência (DDC v1.1.1)

1. **`.contexts/`** é a fonte única: 89 docs com frontmatter em `business/` (6), `product/` (5) e
   `engineering/{rules (18), architecture (6), practices (5), stacks/<concern>/ (25),
   contracts (8), processes (8), decisions (ADRs MADR)}`.
2. **`.claude/`** operacionaliza. Um construtor classifica cada doc num asset nativo:
   - `CLAUDE.md` importa os 7 docs que valem em todo turno;
   - `.claude/rules/<nome>.md` traz 22 regras: 13 sempre-ativas (sem `paths`) e 9 por arquivo (`paths:`);
   - `.claude/skills/<nome>/SKILL.md` traz um skill por stack, arquitetura, prática, contrato e processo;
   - completam o conjunto agents com skills pré-carregadas e hooks só para gatilho determinístico.
3. Cada regra em `.claude/rules/` é um **digest** de 1,6–3,5 KB com quatro seções (Princípios,
   Checklist, Anti-patterns, Mini-exemplo), que aponta para o doc completo (4–24 KB). Os 22 digests
   somam 53.757 caracteres; os Mini-exemplos são 21% disso.

## 3. Como o DevFlow entrega contexto hoje

### 3.1 Motores

| Parte | Dono | Entrega ao Claude Code |
|---|---|---|
| `.context/docs/` | dotcontext | `sync exportRules/exportDocs` → `CLAUDE.md` (arquivo único) |
| `.context/skills/` | dotcontext | `sync exportSkills` → `.claude/skills/` |
| `.context/agents/` | dotcontext | `sync exportAgents` → `.claude/agents/` |
| knowledge (`business/`, `product/`, `operations/`, `engineering/`) | DevFlow | knowledge-loader (`always`) e knowledge-filter (`on-demand`), por hook |
| standards (`assets/standards/` + `.context/engineering/standards/`) | DevFlow | texto por hook; linter, catraca e bloqueio por hook e CI |

### 3.2 Medição (este repositório, 2026-10-23)

| Canal | Resultado |
|---|---|
| SessionStart principal | 28.342 caracteres; acima de 10 mil o Claude Code entrega só uma prévia de 2 KB |
| SessionStart de normas | 8.696 de 9.000; **nenhum std** (só entram `block`/`review`, e os 26 defaults são `warn`); o espaço vai para guardrails de ADR |
| Primeira edição de um `.tsx` | 25 stds aplicáveis; **2 com texto**, 23 só com ponteiro ("leia …"); os 25 ficam marcados como entregues e não voltam na sessão |
| Linter pós-edição | funciona; independe do texto |

### 3.3 O que está errado

1. **O texto das regras quase não chega ao modelo.** O teto de saída de hook do Claude Code
   (10.000 caracteres) e o de 9.000 da ADR-015 fazem o canal entregar 2 de 25 regras numa sessão.
   As 22 regras do DDC (54 KB) não cabem nesse canal em nenhuma configuração.
2. **A doutrina dos stds default diverge do DDC** em 6 pontos (envelope de erro, IDs, dinheiro,
   idioma do Zod, assinatura do logger, payload de evento) — Apêndice A.
3. **Sem fonte por escopo.** Não existe como uma empresa, um time ou uma pessoa manter o próprio
   git de contexto e vê-lo chegar aos projetos.
4. **O formato DDC não entra nos motores.** O knowledge-loader só indexa `type: knowledge`;
   arquitetura, prática, contrato, processo e stack não viram skill.
5. **`activation` do std não tem efeito.** Nenhum código de standards lê o campo.

## 4. Fatos usados no desenho

**Claude Code** (documentação oficial):
- `.claude/rules/*.md` é descoberto **recursivamente**. Sem `paths`, carrega no início da sessão
  com a prioridade do `.claude/CLAUDE.md`. Com `paths:`, carrega quando o Claude lê um arquivo que
  casa o glob. Não passa por saída de hook, então não tem o teto de 10.000.
- Saída de hook acima de 10.000 caracteres vira arquivo + prévia.
- Plugin não entrega `CLAUDE.md` nem rules: o arquivo precisa existir no projeto.

**dotcontext 1.1.1** (código):
- O alvo de rules do Claude Code é só `CLAUDE.md`, um arquivo único que concatena tudo.
- Alvo em diretório (um arquivo por regra) existe só por preset de ferramenta (ex.: Cursor →
  `.cursor/rules/*.mdc`); um caminho customizado sempre vira arquivo único.
- A origem padrão é `.context/docs` (o CLI aceita `--source`; o MCP `sync exportRules` não), filtrada
  por nome de arquivo (`rules`, `instructions`, `conventions`, `readme`).
- O conteúdo é copiado verbatim, sem transformar frontmatter; arquivo existente só é sobrescrito
  com `force`, sem checar edição local.

Conclusão: hoje o dotcontext **não gera** `.claude/rules/<id>.md` com `paths`.

## 5. Objetivo e não-objetivos

**Objetivo.**
1. As regras do DDC passam a ser o conteúdo e a forma dos standards **default do plugin**; o
   DevFlow só complementa o que o DDC não cobre.
2. O texto de cada regra chega ao modelo pelo **`.claude/rules/` nativo**, gerado a partir dos
   stds efetivos do projeto.
3. Os hooks do DevFlow ficam com o que fazem bem: linter, catraca, bloqueio, PREVC.
4. Fontes de contexto git por escopo (company < team < user < project) sobrescrevem o default e
   importam knowledge e skills nos formatos dos motores existentes.

**Não-objetivos:** orçamento do campo principal do SessionStart (spec própria de 2026-10-08);
ADRs MADR das fontes; agents; mudar o dotcontext nesta entrega (a contribuição upstream corre
em paralelo, §7.3).

## 6. Abordagens para entregar o texto das regras

| Opção | Como | Decisão |
|---|---|---|
| A. Hook (como hoje) | `session-start-norms` + `pre-edit-context` | rejeitada: teto de 10.000 por saída; entrega 2 de 25 |
| **B. `.claude/rules/` nativo, escrito por exportador do DevFlow, transitório, com o contrato do upstream** | §7.2–7.3 | **escolhida** |
| C. Esperar o dotcontext ganhar o alvo | contribuição upstream e nada até lá | rejeitada como única via: prazo fora do nosso controle; segue em paralelo |
| D. Fork do dotcontext | cópia com o alvo | rejeitada: perde o `@latest` e herda manutenção |

## 7. Desenho

### 7.1 DDC como default do plugin

Os `assets/standards/std-*.md` passam a ter o texto das regras do DDC.

| Caso | O que acontece |
|---|---|
| Regra DDC com std correspondente (17) | o corpo do std passa a ser a regra DDC com as 4 seções; itens exclusivos do DevFlow **sem conflito** entram em `### Complemento DevFlow` dentro da seção correspondente; itens **em conflito** saem |
| Regra DDC sem std (4) | std default novo: `std-governance`, `std-ai-friendly-code`, `std-environments`, `std-git-workflow` |
| Std DevFlow sem regra DDC (9) | continua; o que contradiz o DDC é corrigido (ex.: `std-naming-conventions` passa a pedir payload de evento em `camelCase`) |
| Linters (20) | todos ficam; são compatíveis com o DDC (Apêndice A, método) |

Mapa regra → std (o mesmo do Apêndice A): `validation` → `std-runtime-validation`; `testing` →
`std-test-discipline`; `api-design` → `std-api-conventions`; `development` →
`std-typescript-strict`; `commits` → `std-commit-hygiene`; `git` → `std-git-workflow`; as demais com o
mesmo nome (`security` → `std-security` etc.).

**Frontmatter do std ganha semântica de entrega:**

```yaml
---
id: std-accessibility
applyTo: ["**/*.{tsx,jsx,css,html}"]   # escopo do linter e do enforcement (como hoje)
activation: on-demand                  # always = regra sempre-ativa; on-demand = por arquivo
paths: ["**/*.tsx", "**/*.jsx"]        # NOVO, opcional: globs de entrega da regra; default = applyTo
enforcement:
  linter: machine/std-accessibility.js
---
```

- `activation: always` → a regra vale em todo turno (sem `paths` no export).
- `activation: on-demand` → a regra vale quando o arquivo casa `paths` (ou `applyTo`, se `paths`
  não existir).
- `applyTo` continua sendo o escopo do linter. Ele pode ser mais largo que `paths` (ex.: o linter
  de acessibilidade também olha `css`/`html`).
- As 13 regras sempre-ativas do DDC viram `activation: always`; as 9 por arquivo levam o `paths:` do
  digest DDC.

**Conteúdo default de stack.** Onde o texto do DDC cita versão de baseline da empresa (Node, TS,
Next, Zod 4), o texto entra como está: é a doutrina adotada como padrão.

### 7.2 Exportador de regras nativas (DevFlow, transitório)

`node scripts/devflow-context.mjs export-rules [--project=<raiz>] [--prune] [--json]`

1. Lê os stds **efetivos** do projeto com `loadStandardsMerged`: default + perfil + projeto +
   fonte de contexto, já mesclados e respeitando `standards.local.yaml disable:`.
2. Para cada std, escreve `.claude/rules/devflow/<id>.md`:

```markdown
---
paths: ["**/*.tsx", "**/*.jsx"]            ← só quando activation: on-demand
---
<!-- devflow:rule std=std-accessibility source=.context/engineering/standards/std-accessibility.md -->
# Accessibility
## Princípios
…
## Checklist
…
## Anti-patterns
…
## Mini-exemplo
…
```

- O frontmatter de saída só tem `paths`. `id`, `applyTo`, `enforcement` e `level` não vão para o
  Claude Code.
- O corpo é o do std, inteiro e verbatim.
- O nome do arquivo é o `id` do std; a subpasta `devflow/` isola os arquivos do DevFlow dos do
  usuário. O Claude Code lê as subpastas recursivamente.

3. **Procedência** (manifesto `.context/.rules-export.json`, decisão por hash como no resto do
   desenho): arquivo novo é escrito; intocado é atualizado; editado à mão é preservado e reportado;
   arquivo em `.claude/rules/devflow/` fora do manifesto não é sobrescrito; std que deixou de
   existir vira órfão e só sai com `--prune`.
4. **Nunca escreve fora de `.claude/rules/devflow/`.** Recusa se algum componente do caminho for
   symlink.
5. **Quando roda:** `/devflow init`, `/devflow:devflow-sync`, depois do `devflow-context sync`
   (§7.5) e na fase C, logo após o `sync exportContext` do dotcontext. O resultado é versionado no
   projeto, para valer para todo o time.

**Transitório.** A ADR-018 registra a condição de saída: quando o dotcontext publicar o alvo
`.claude/rules/` com o contrato do §7.3, o DevFlow detecta a capacidade e para de escrever. Como o
caminho e o formato são os mesmos, os arquivos do projeto não mudam na troca.

### 7.3 Contrato proposto ao dotcontext (upstream)

- Registro do Claude Code: `rulesExport` em diretório, `.claude/rules/`, um `.md` por regra.
- Origem configurável no CLI **e** no MCP (`sync exportRules`), aceitando
  `.context/engineering/standards/`.
- Transformação de frontmatter: `activation`/`paths`/`applyTo` → `paths`; o resto descartado.
- Política de sobrescrita com procedência: preservar arquivo editado.

A contribuição é aberta em paralelo à implementação; não é pré-requisito desta entrega.

### 7.4 Hooks depois do export

| Hook | Hoje | Depois (Claude Code com export presente e atual) |
|---|---|---|
| `session-start` | índice de nomes de std | índice de nomes de std fica (é curto); o texto já está no `.claude/rules` |
| `session-start-norms` | Princípios de std `block`/`review` + guardrails de ADR + knowledge `always` | **sem std**; ficam ADRs e knowledge `always` |
| `pre-tool-use` (`pre-edit-context`) | resumo dos stds aplicáveis + knowledge on-demand | **sem std**; fica o knowledge on-demand |
| `post-tool-use-lint`, catraca, CI | linter, bloqueio, baseline | sem mudança |

- **"Export presente e atual"** = o manifesto `.context/.rules-export.json` existe e o hash de cada
  std efetivo bate com o registrado. Se não bater (std mudou e o export não rodou), o hook volta a
  injetar o texto daquele std e avisa para rodar o export.
- **Outros runtimes.** O omp (`scripts/omp-launch.mjs`) e o OpenCode não leem `.claude/rules`:
  para eles a injeção por hook continua como hoje.

### 7.5 Fontes de contexto por escopo

Mantém o desenho da revisão 3. Resumo:
- **Configuração:** `context.sources` no `.context/.devflow.yaml` (`company`, `team`, `project`) e
  `~/.devflow/context.yaml` (`user`), com validação fail-closed (sem credencial na URL; `ref`, `path`
  seguros; `path` nunca `.context`; comentário inline removido, ADR-011).
- **Busca:** `git` por `execFile`, sem checkout (`ls-tree` + `cat-file`); transportes `ext`/`fd`,
  hooks e fsmonitor desligados; env sem `GIT_DIR` e afins; só `.md` regulares e `asset-map.yaml`;
  lock com SHA; `--frozen` e `--offline` usam o SHA do lock; sem cache sai 3 sem escrever.
- **Precedência:** `company` < `team` < `project`, o mais específico vence por caminho; `user` só
  adiciona e fica fora do git (`.git/info/exclude`).

**Regra vinda de uma fonte.** Uma fonte pode sobrescrever o texto de uma regra (ex.: a empresa
publica a própria versão de `security`). O importador grava o std **do projeto** com o corpo da
fonte (convertido para o formato do §7.1) e o frontmatter de enforcement **do std efetivo**
(`linter`, `level`, `applyTo`): nunca enfraquece o enforcement (ADR-015). Só age sobre std que já
é arquivo do projeto (default materializado pela ADR-007); sem isso, o relatório marca
`materialize-first` e nada é escrito. Em seguida o `export-rules` leva o texto novo ao
`.claude/rules`.

### 7.6 Knowledge e skills das fontes

| Origem DDC | Asset | Entrega |
|---|---|---|
| `business/{vision,glossary,compliance}`, `product/{vision,tone-of-voice,design-system,persona}` | knowledge `always` | knowledge-loader (decisão pendente: ou `CLAUDE.md` via export de docs do dotcontext, §9) |
| demais de `business/`, `product/`, `operations/` | knowledge `on-demand` | knowledge-filter |
| `engineering/{architecture,practices,contracts,processes,stacks}` (o que não é regra) | skill do dotcontext em `.context/skills/<slug>/SKILL.md` | `sync exportSkills` → `.claude/skills/` |
| doc completo de cada regra | knowledge `engineering` `on-demand`, `relatedStandards: [std-…]` | knowledge-filter; consulta |
| `engineering/decisions/**`, `MEMORY.md`, `VERSIONS.md`, `README.md` | nenhum | — |

Regras de render (da revisão 3, mantidas): `description` limpa (sem aspas, barra, controle, `<`/`>`,
`: ` e indicador YAML no início — o export do dotcontext a escreve sem aspas); `@` fora de
`.context/` neutralizado; ponteiros `@.contexts/` → `@.context/`; digest só de escopo igual ou
mais específico que o do doc; colisão de nome de skill desambiguada pela categoria-folha;
total de descrições de skill importadas ≤ 8.000 caracteres.

### 7.7 Procedência e idempotência

Mesma tabela da revisão 3 para os três manifestos (`.context/.context-import.json`,
`.context/.context-import.local.json` para `user`, `.context/.rules-export.json`): `added`,
`current`, `updated`, `edited` (preserva), `unowned` (não sobrescreve), `orphan` (preserva;
`--prune` remove só intocado), `refused` (symlink ou fora da raiz). Rodar duas vezes sem mudança
não altera nenhum arquivo.

### 7.8 Segurança e custo do contexto de sessão

| Canal | Confiança | Custo | Controle |
|---|---|---|---|
| `.claude/rules/devflow/` (nativo) | instrução de primeira classe, como `CLAUDE.md` | sempre-ativas: ~13 regras × ~2,5 KB ≈ 33 KB em todo turno (é o desenho do DDC); por arquivo: só quando casa | texto vem do plugin (revisado no PR do DevFlow) ou de fonte configurada pelo operador, com lock e diff no PR; o relatório do export mostra o total sempre-ativo |
| `.claude/skills/` (export do dotcontext) | instrução | só nome + descrição em todo turno | descrição limpa; teto de 8.000 no total importado |
| Hooks (normas, edição) | dado não-confiável emoldurado | ≤ 9.000 por campo | sem mudança (ADR-015) |
| `<KNOWLEDGE_INDEX>` no SessionStart principal | hoje **sem moldura e sem teto** | uma linha por doc | **pré-requisito:** campos com `inlineSafe` e teto de 2.500 no bloco |

**Fronteira de confiança.** Regra nativa e skill são instrução para o Claude Code: o conteúdo de uma
fonte de contexto tem a mesma confiança de um arquivo versionado no projeto. Por isso só o operador
configura fontes, `ref` é fixo com lock por SHA, nada é executado e o diff aparece no PR.

### 7.9 Interface

```
node scripts/devflow-context.mjs sync         [--project=] [--home=] [--frozen] [--offline] [--prune] [--cache=] [--json]
node scripts/devflow-context.mjs export-rules [--project=] [--prune] [--json]
node scripts/devflow-context.mjs status       [--project=] [--json]
```

`sync` termina chamando `export-rules`. Códigos de saída: 0 ok; 2 config inválida; 3 fonte
indisponível sem cache.

### 7.10 Unidades

| Arquivo | Responsabilidade |
|---|---|
| `assets/standards/std-*.md` | texto DDC + complemento DevFlow; `activation`/`paths` com semântica |
| `scripts/lib/rules-export.mjs` | std efetivo → `.claude/rules/devflow/<id>.md`, procedência |
| `scripts/lib/session-norms.mjs`, `scripts/lib/pre-edit-context.mjs` | pular texto de std quando o export está presente e atual (Claude Code) |
| `scripts/lib/print-knowledge-index.mjs` | pré-requisito: `inlineSafe` e teto |
| `scripts/lib/devflow-config.mjs` | `readContextSources` no parser único |
| `scripts/lib/context-sources.mjs` | validação, git sem checkout, lock |
| `scripts/lib/context-merge.mjs` | mescla por precedência; `user` aditivo |
| `scripts/lib/context-assets.mjs` | classificação por asset |
| `scripts/lib/context-import.mjs` | knowledge, skill e std de fonte; procedência; exclude |
| `scripts/devflow-context.mjs` | CLI |
| `assets/context/asset-map.yaml` | classificação default |

## 8. Testes (TDD)

- **Stds default:** cada std com regra DDC tem as 4 seções e, quando houver, `### Complemento
  DevFlow`; nenhum item listado como conflito no Apêndice A sobrevive; os 4 stds novos existem; o
  `standard-audit` passa; os linters continuam passando nos próprios testes.
- **Export:** sempre-ativa sai sem `paths`; por arquivo sai com `paths` (ou `applyTo`); frontmatter
  de saída só com `paths`; corpo verbatim; procedência (`added`/`current`/`updated`/`edited`/
  `unowned`/`orphan`/`pruned`/`refused`); nada fora de `.claude/rules/devflow/`;
  `standards.local.yaml disable:` remove a regra do export.
- **Hooks:** com export presente e atual, `session-start-norms` e `pre-edit-context` não trazem
  texto de std e mantêm ADR e knowledge; com std alterado depois do export, o texto daquele std volta
  e o aviso aparece; sem export, tudo como hoje; caminho do omp inalterado.
- **Fontes (da revisão 3):** validação, comentário inline, git sem checkout, lock, `--frozen`,
  `--offline` com SHA do lock, mescla, `user` aditivo e no exclude, classificação, render, regra de
  fonte sobre std materializado preservando enforcement, `materialize-first`.
- **E2E:** projeto em tmpdir com fonte `company` + `team`; `sync` → `.context/` importado →
  `.claude/rules/devflow/` gerado; segunda execução sem mudança; edição preservada; hooks sem texto
  de std.
- **Fase V, manual:** sessão real do Claude Code num projeto de teste, com o hook
  `InstructionsLoaded` registrando quais `.claude/rules/devflow/*.md` carregaram no início e ao
  abrir um `.tsx`.

`requiredSignals: [unit, e2e, lint]`

## 9. Decisões

**Tomadas:**
1. O DDC é a fonte de verdade; o DevFlow complementa o que o DDC não cobre; nos conflitos, sai o
   item do DevFlow.
2. As regras DDC viram o default do plugin.
3. O texto das regras vai pelo `.claude/rules/` nativo.
4. Até o dotcontext ter o alvo, o DevFlow escreve `.claude/rules/devflow/` com o contrato do
   upstream (revisável: se o operador preferir esperar o upstream, a entrega fica sem o export).

**Pendentes (operador):**
1. **Publicação:** o texto do DDC entra no repositório público do DevFlow e no `devflow-standards`.
2. **Versão:** a doutrina muda para todos os clientes (envelope de erro, IDs, Zod 4) → major.
3. **Git:** `std-git-workflow` segue o DDC (trunk-based, sem `develop`); `/devflow config` sugere
   trunk-based; projeto com outra estratégia desliga o std em `standards.local.yaml`.
4. **Knowledge `always`:** continua pelo hook do DevFlow ou vai para o `CLAUDE.md` pelo export de
   docs do dotcontext.
5. **Conversa com o dotcontext:** quem abre a contribuição do §7.3.

## 10. Backlog

1. Alvo `.claude/rules/` no dotcontext (§7.3) e retirada do exportador transitório.
2. Orçamento do campo principal do SessionStart (spec de 2026-10-08).
3. Loader de knowledge reconhecer o frontmatter DDC nativo.
4. Agents: skills importadas pré-carregadas nos agents do dotcontext.
5. ADRs MADR das fontes no mecanismo de ADR.
6. Curador de digest para doc de fonte sem digest.

## 11. ADRs

**Antes de qualquer código:**
- **ADR-018 (nova)**, `refines` 006. Registra:
  - fontes de contexto por escopo;
  - o DDC como default;
  - o exportador transitório de `.claude/rules/devflow/` com a condição de saída;
  - hooks sem texto de std no Claude Code com export atual;
  - a fronteira de confiança de §7.8.
- **ADR-006 (evolve minor):** dois guardrails.
  - Doc vindo de fonte é espelho com procedência.
  - O importador cria skills em `.context/skills/` no formato do dotcontext, sem sobrescrever skill
    que não importou.
- **ADR-007 (evolve minor):** o conteúdo default passa a ser o DDC; `activation` e `paths` ganham
  semântica de entrega.
- **ADR-015 (evolve patch):** o guardrail "emoldurar corpo injetado; ≤ 9.000" continua para os hooks.
  O texto de std deixa de ser injetado por hook quando o export nativo está atual.

## 12. Riscos

- **Custo por turno.** As regras sempre-ativas somam ~33 KB por turno, como no DDC. Mitigação: o
  export reporta o total; a regra de governança do DDC limita regra sempre-ativa a 80 linhas.
- **Export desatualizado.** Std muda e o export não roda: o modelo lê o texto antigo. Mitigação: o
  hook detecta pelo hash, volta a injetar aquele std e avisa; o export roda em sync, init e fase C.
- **Segundo escritor em `.claude/` (transitório).** Mitigação: subpasta própria, procedência,
  condição de saída na ADR-018 e contrato idêntico ao upstream.
- **Mudança de doutrina para todos os clientes.** Mitigação: versão major, CHANGELOG com os 6
  conflitos resolvidos, repositório `devflow-standards` atualizado junto.
- **Fonte comprometida.** Mitigação: só o operador configura; lock por SHA; nada executado;
  enforcement nunca enfraquece; diff no PR.

---

**Apêndices:**
- **A** — `2026-10-09-context-sources-ddc-vs-standards.md`: comparação 1 a 1 das regras. Na revisão
  4, a coluna "Ação proposta" está obsoleta; o apêndice serve como lista de complementos do DevFlow e
  de itens que saem por conflito.
- **B** — `2026-10-09-context-sources-examples.md`: exemplos por ação. Obsoleto na revisão 4; os
  modos `substituir-corpo`/`mesclar`/`manter`/`criar` deixaram de existir.
