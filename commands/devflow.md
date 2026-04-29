---
name: devflow
description: Start a PREVC development workflow, initialize project, or show help
user_invocable: true
---

# /devflow

Unified entry point for DevFlow. Start workflows, initialize projects, and get help.

## Usage

```
/devflow help                          # Show full help
/devflow init                          # Initialize DevFlow in this project
/devflow config                        # Configure git strategy (.devflow.yaml)
/devflow <description>                 # Auto-detect scale and start workflow
/devflow language                      # Set conversation language (en/pt/es)
/devflow language <code>               # Set language directly (e.g., pt-BR)
/devflow update                        # Update DevFlow + superpowers + dotcontext
/devflow prd                           # Generate or update product PRD
/devflow prd --status                  # Show PRD phase status
/devflow scale:QUICK <description>     # Explicit scale
/devflow scale:SMALL <description>
/devflow scale:MEDIUM <description>
/devflow scale:LARGE <description>
/devflow auto <description>            # Alias for autonomy:autonomous
/devflow auto --from-prd               # Autonomous from existing PRD (no brainstorming)
/devflow autonomy:supervised <desc>    # Human approves each phase (default)
/devflow autonomy:assisted <desc>      # Human in P+R+V+C, autonomous E
/devflow autonomy:autonomous <desc>    # Fully autonomous with escalation
/devflow autonomy:autonomous           # Upgrade active workflow to autonomous
```

## Related Commands

```
/devflow-status                        # Show current phase and progress
/devflow-next                          # Advance to next phase
/devflow-dispatch [role]               # Dispatch or recommend agents
/devflow-sync [docs|agents|skills]     # Update .context/ with current project state
```

## Behavior

### Argument Routing (MANDATORY — read this FIRST)

Parse the first argument and route to the matching section below. Do NOT treat known arguments as task descriptions.

| First argument | Route to | Invokes skill? |
|----------------|----------|----------------|
| `help` | Print help text below | No |
| `init` | `/devflow init` section | Yes → `devflow:project-init` |
| `config` | `/devflow config` section | Yes → `devflow:config` |
| `update` | `/devflow update` section | **No** — runs bash commands directly |
| `language` | `/devflow language` section | Yes → `devflow:language` |
| `prd` | `/devflow prd` section | Yes → `devflow:prd-generation` |
| `auto` | `/devflow auto` section | Yes → `devflow:prevc-flow` |
| `autonomy:*` | `/devflow auto` section | Yes → `devflow:prevc-flow` |
| `scale:*` | `/devflow [description]` section | Yes → `devflow:prevc-flow` |
| `stack-ref:new` | `/devflow stack-ref:new` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:import` | `/devflow stack-ref:import` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:refresh` | `/devflow stack-ref:refresh` section | Yes → `devflow:stack-refs-builder` |
| `stack-ref:audit` | `/devflow stack-ref:audit` section | Yes → `devflow:stack-refs-builder` |
| anything else | `/devflow [description]` section | Yes → `devflow:prevc-flow` |

**Critical:** `update` is NOT a task description. It MUST route to the `/devflow update` section and execute shell commands directly. Never invoke `context-sync` or any other skill for `update`.

### `/devflow help`
Display the help text below. Output it **exactly as-is** (formatted for terminal). Do not invoke any other skill — just print the help and stop.

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  DevFlow — Unified Development Workflow
  Bridges superpowers (discipline/TDD) + dotcontext (agents/context)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

COMMANDS
  /devflow help               Show this help
  /devflow init               Initialize DevFlow (language first, then scaffold)
  /devflow language           Set conversation language (en/pt/es)
  /devflow language <code>    Set language directly (en-US, pt-BR, es-ES)
  /devflow update             Update marketplace, plugins, and dotcontext
  /devflow prd                Generate or update product PRD
  /devflow prd --status       Show PRD phase status
  /devflow <desc>             Start workflow (auto-detects scale)
  /devflow-status             Show current phase, progress, and mode
  /devflow-next               Advance to next phase (checks gates)
  /devflow-dispatch           Recommend best agent for current task
  /devflow-dispatch <role>    Dispatch a specific specialist agent
  /devflow-sync               Update .context/ with current project state
  /devflow-sync <scope>       Update only docs, agents, or skills
  /devflow-recall <query>   Search MemPalace for project memories

STACK-REFS (version grounding)
  /devflow stack-ref:new <s> <v>   Create a new stack-ref via fetch
  /devflow stack-ref:import <path> Import from external collection (manual)
  /devflow stack-ref:refresh       Refresh stale stack-refs
  /devflow stack-ref:audit         Audit stack-refs schema/TTL/claims

SCALE
  /devflow scale:QUICK <d>    Bug fix, typo         → E → V
  /devflow scale:SMALL <d>    Simple feature         → P → E → V
  /devflow scale:MEDIUM <d>   Multi-component        → P → R → E → V → C
  /devflow scale:LARGE <d>    System-wide change     → P → R → E → V → C + checkpoints

AUTONOMY
  /devflow auto <d>                Fully autonomous with smart escalation
  /devflow auto --from-prd         Autonomous from existing PRD (skip brainstorming)
  /devflow autonomy:supervised <d> Human approves each phase (default)
  /devflow autonomy:assisted <d>   Human in planning+review, autonomous execution
  /devflow autonomy:autonomous <d> All phases autonomous, escalates on failure
  /devflow autonomy:autonomous     Upgrade active workflow to autonomous mode

PHASES (PREVC)
  P  Planning       Brainstorming, context enrichment, plan writing
  R  Review         Design review, security pre-check, agent validation
  E  Execution      TDD, agent handoffs, subagent-driven development
  V  Validation     Tests, security audit, spec compliance
  C  Confirmation   Branch finish, docs update, PR creation

AGENTS (15 specialists)
  architect               product-manager         feature-developer
  bug-fixer               code-reviewer           test-writer
  documentation-writer    refactoring-specialist  performance-optimizer
  security-auditor        backend-specialist      frontend-specialist
  database-specialist     devops-specialist       mobile-specialist

ON-DEMAND CAPABILITIES (used automatically or via natural language)
  API Design              "design the API for user endpoints"
  Bug Investigation       "investigate the timeout in login"
  Commit Messages         "write a commit message for these changes"
  Context Enrichment      "what context is relevant for this task?"
  Documentation           "update the docs for the auth module"
  Feature Breakdown       "break down the caching feature"
  Git Strategy            "what branch strategy for this feature?"
  Parallel Dispatch       "run these tasks in parallel"
  PRD Generation          "generate a product roadmap"
  PR Review               "review this PR" / "create a PR"
  Refactoring             "refactor the payment module safely"
  Security Audit          "audit the auth code for vulnerabilities"
  Test Generation         "generate tests for the user service"
  Brainstorming           "let's brainstorm the search feature"
  TDD                     "implement with TDD"
  Debugging               "debug the memory leak in worker"
  Code Review             "review my implementation"
  Memory Recall             "what did we decide about X?"

OPERATING MODES
  Full      dotcontext MCP + superpowers (agent orchestration, semantic analysis)
  Lite      .context/ files + superpowers (read-only agents, manual tracking)
  Minimal   superpowers only (brainstorming, TDD, code review)

  Mode is auto-detected at session start. Check with /devflow-status

SETUP (one-time, no terminal)
  1. claude plugin install superpowers@claude-plugins-official --scope user
  2. claude plugin marketplace add NEXUZ-SYS/devflow
  3. claude plugin install devflow@NEXUZ-SYS --scope user
  4. npm install -g @dotcontext/cli          (optional, enables Full mode)

  Ou dentro do Claude Code (sem "claude" na frente):
  1. /plugin install superpowers@claude-plugins-official --scope user
  2. /plugin marketplace add NEXUZ-SYS/devflow
  3. /plugin install devflow@NEXUZ-SYS --scope user

EXAMPLES
  /devflow init
    → First: selects language (interactive menu if no .devflow-language)
    → Then: installs dotcontext with --lang in the selected language
    → Then: scaffolds .context/ with agents, skills, and docs in the selected language
    → If .context/ already exists, runs sync to update existing content

  /devflow-sync
    → Updates all .context/ docs, agents, and skills with current project state

  /devflow-sync docs
    → Updates only .context/docs/ files

  /devflow fix the login timeout bug
    → Auto-detects QUICK, runs E → V

  /devflow add user profile page with avatar upload
    → Auto-detects MEDIUM, runs P → R → E → V → C

  /devflow scale:LARGE migrate from REST to GraphQL
    → Full PREVC with checkpoints and parallel agent dispatch

  /devflow-status
    → E Execution ● In Progress (7/12 tasks) — Full mode

  /devflow-dispatch security-auditor
    → Dispatches the security auditor for the current task

  /devflow-dispatch
    → Recommends: backend-specialist → test-writer (based on context)

  /devflow-next
    → Gate check passed. Advancing to V (Validation)...

  /devflow auto implement user CRUD with validation
    → Autonomous mode: P→R→E→V→C without human intervention
    → Generates stories.yaml, executes story-by-story
    → Escalates to human only on repeated failures or security issues

  /devflow autonomy:assisted add payment processing
    → Human involved in Planning and Review
    → Autonomous execution of stories
    → Human reviews Validation and Confirmation

  /devflow auto --from-prd
    → Reads existing PRD, picks next pending phase
    → Generates stories.yaml from PRD scope (no brainstorming)
    → Runs autonomous loop enriched with existing .context/ docs

  /devflow autonomy:autonomous
    → (during active workflow) Upgrades to autonomous mode
    → Preserves all progress — only changes execution mode
    → If stories.yaml missing, generates from existing plan

QUICK REFERENCE
  I want to...                  Use this
  ─────────────────────────────────────────────────────
  Change language               /devflow language
  Update everything             /devflow update
  Define product roadmap        /devflow prd
  Check roadmap progress        /devflow prd --status
  Start a new feature           /devflow <description>
  Fix a bug                     /devflow scale:QUICK <desc>
  Update project context        /devflow-sync
  Check current progress        /devflow-status
  Advance to next phase         /devflow-next
  List available agents         /devflow-dispatch
  Dispatch a specialist         /devflow-dispatch <role>
  Run fully autonomous           /devflow auto <desc>
  Autonomous from existing PRD   /devflow auto --from-prd
  Upgrade workflow to autonomous /devflow autonomy:autonomous
  Run with assisted autonomy     /devflow autonomy:assisted <desc>
  Design an API                 "design the API for X"
  Write tests                   "generate tests for X"
  Review code                   "review the implementation"
  Check security                "audit X for vulnerabilities"
  Debug a tricky issue          "debug the X issue"
  Break down a big feature      "break down the X feature"
  Search project memories      /devflow-recall <query>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  DevFlow v0.7.0 — https://github.com/NEXUZ-SYS/devflow
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### `/devflow update`

Update all DevFlow components in sequence. Run each command via Bash and report the result before proceeding to the next:

**Step 1 — Update marketplace registry:**
```bash
claude plugin marketplace update NEXUZ-SYS
```

**Step 2 — Update DevFlow plugin (auto-detect scope):**
```bash
# Try user scope first, fallback to project scope
claude plugin update devflow@NEXUZ-SYS 2>&1
# If it fails with "not installed at scope user", retry with --scope project:
claude plugin update devflow@NEXUZ-SYS --scope project 2>&1
```
Run without `--scope` first. If the output contains "not installed at scope", retry with `--scope project`. Only report the successful result (or both failures if neither works).

**Step 3 — Update superpowers plugin (auto-detect scope):**
```bash
# Try user scope first, fallback to project scope
claude plugin update superpowers@claude-plugins-official 2>&1
# If it fails with "not installed at scope user", retry with --scope project:
claude plugin update superpowers@claude-plugins-official --scope project 2>&1
```
Same auto-detect logic as Step 2.

**Step 4 — Update dotcontext (if installed):**
```bash
# Only if dotcontext is installed globally
command -v dotcontext >/dev/null && npm update -g @dotcontext/cli
```

**Step 4b — Update MemPalace (if installed):**

MemPalace is distributed as a Python package. Prefer `pipx` (canonical); fallback to `pip`. If a legacy npm install exists, warn the user to remove it.
```bash
# Prefer pipx (canonical install path)
if pipx list 2>/dev/null | grep -q "package mempalace"; then
  pipx upgrade mempalace
elif pip show mempalace >/dev/null 2>&1; then
  pip install --user -U mempalace
fi

# Detect legacy npm install and warn (do NOT auto-update it — it is deprecated)
if npm list -g mempalace >/dev/null 2>&1 || npm list -g @mempalace/cli >/dev/null 2>&1; then
  echo "⚠️  Legacy npm MemPalace install detected. Remove it with: npm uninstall -g mempalace @mempalace/cli"
  echo "    Then install the canonical Python package: pipx install mempalace"
fi
```

**Step 4c — Update external skills (if installed):**

External skills (sourced from upstream GitHub repos) are refreshed by downloading the raw files over the existing local copy. Only runs if the skill directory exists locally — updates never auto-install new skills. A fetch failure is silent (warning only) and does not stop the pipeline. Writes are atomic (all-or-nothing per skill).

```bash
# Napkin (blader/napkin — runbook skill)
bash "${CLAUDE_PLUGIN_ROOT}/scripts/update-external-skill.sh" \
  napkin \
  "https://raw.githubusercontent.com/blader/napkin/main" \
  SKILL.md README.md LICENSE
```

**Step 5 — Report update results:**

After all steps complete, show a summary table with what was updated and their versions.

**Step 6 — Post-update: detect and show next steps:**

Read the post-update guide at `references/post-update-guide.md` (relative to the DevFlow plugin root, i.e. `$CLAUDE_PLUGIN_ROOT/references/post-update-guide.md`). For each feature listed in the guide, run its detection command in the **current project directory** to check if it's already configured.

Then show a consolidated "Next Steps" section with only the features that are **NOT yet configured**, using this format:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  ✅ Update complete!
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  📋 Features already configured:
    ✓ <feature name>
    ✓ <feature name>

  🔧 Available features (not yet configured):

    ▸ <Feature Name> — <one-line description>
      To activate: <command(s)>

    ▸ <Feature Name> — <one-line description>
      To activate: <command(s)>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Restart Claude Code for changes to take effect:
    1. Type /exit to close this session
    2. Run 'claude' again to start a fresh session
  Or press Ctrl+C and restart.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

**Rules for Step 6:**
- If ALL features are already configured, show only the "Features already configured" section and skip the "Available features" section
- If NO features are configured, skip the "Features already configured" section
- Show activation commands exactly as written in the guide — never abbreviate or omit steps
- Use the user's configured language (from `.devflow-language`) for the section headers and descriptions
- Read the guide file from the plugin directory, NOT from the project directory

**If any step fails:** Report the error, continue with the remaining steps, and include the failure in the summary. Do NOT stop on the first failure.

**Important:** This command runs shell commands directly. It does NOT invoke any skill.

### `/devflow language [code]`
1. Invoke `devflow:language` skill
2. If code provided (e.g., `pt-BR`, `es`, `português`), skip the interactive menu
3. Saves `.devflow-language` in project root (or `~/.devflow-language` for global)
4. Switches conversation language immediately
5. Hook messages switch on next session start

### `/devflow prd`
1. Invoke `devflow:prd-generation` skill
2. Auto-detects Modo A (new project) vs Modo B (existing codebase)
3. Generates complete PRD with phased roadmap in `.context/plans/<project>-prd.md`

### `/devflow prd --status`
1. Read `.context/plans/*-prd.md`
2. If found: display phase summary with status indicators (✓ ⏳ ⬚)
3. If not found: suggest running `/devflow prd` first

### `/devflow config`
1. Invoke `devflow:config` skill
2. Runs interactive interview with heuristic detection
3. Generates or overwrites `.context/.devflow.yaml`

### `/devflow init`
1. Invoke `devflow:project-init` skill
2. **Primeiro passo (bloqueante):** seleção de idioma — se `.devflow-language` não existe, apresentar menu e aguardar escolha
3. Propagar idioma ao dotcontext (`--lang` no `.mcp.json`) ANTES de qualquer instalação ou scaffold
4. Se `.context/docs/` já existe → delega para `devflow:context-sync` (atualização)
5. Se não existe → scaffolds `.context/` com agents, skills, e docs do zero — **todo conteúdo no idioma selecionado**
6. Instalar plugins (dotcontext) já configurados no idioma correto
7. Output é 100% dotcontext-compatible
8. Enables Lite mode automatically
9. **Todas as interações subsequentes seguem o idioma escolhido**

### `/devflow-sync [scope]`
1. Invoke `devflow:context-sync` skill
2. Atualiza `.context/` existente com o estado atual do projeto
3. Scope opcional: `docs`, `agents`, `skills` (default: tudo)
4. Usa dotcontext MCP (Full) ou scan standalone (Lite)

### `/devflow stack-ref:new <stack> <version>`
1. Invoke `devflow:stack-refs-builder` skill em modo `new`
2. Verifica versão via `adr-verify-version.mjs`, fetcha fontes oficiais via WebFetch
3. Grava `.context/docs/stack-refs/<stack>/<version>.md` e regenera índice

### `/devflow stack-ref:import <path>`
1. Invoke `devflow:stack-refs-builder` skill em modo `import`
2. Lista candidatos do `<path>` (recursivo), infere stack/versão por arquivo
3. Apresenta plano de migration; usuário confirma por arquivo
4. Executa via `stack-refs-import.mjs`; regenera índice

### `/devflow stack-ref:refresh [stack] [version]`
1. Invoke `devflow:stack-refs-builder` skill em modo `refresh`
2. Sem args: re-fetcha todos com TTL vencido. Com args: alvo específico.

### `/devflow stack-ref:audit [stack]`
1. Invoke `devflow:stack-refs-builder` skill em modo `audit`
2. Valida schema, TTL, claims-coverage de todos os stack-refs

### `/devflow [description]`
1. Parse the description and optional scale parameter
2. Invoke `devflow:prevc-flow` skill
3. The skill handles mode detection, scale routing, and phase orchestration

### `/devflow auto <description>` / `/devflow autonomy:X <description>`
1. Parse autonomy parameter (or `auto` alias → `autonomous`)
2. Invoke `devflow:prevc-flow` skill with autonomy context
3. Phase skills adapt behavior based on autonomy mode:
   - `supervised`: current behavior (no change)
   - `assisted`: P+R with human, E autonomous, V+C with human
   - `autonomous`: all phases autonomous with escalation on failure

## Arguments

- `help` — display the full help reference
- `init` — triggers project initialization (devflow:project-init)
- `config` — configure git strategy and generate .context/.devflow.yaml (devflow:config)
- `prd` — generate or update product PRD (devflow:prd-generation)
- `language` — interactive language selection (devflow:language)
- `language <code>` — set language directly (en-US, pt-BR, es-ES)
- `update` — update marketplace, plugins, and dotcontext in sequence
- `prd --status` — display PRD phase status
- `scale:X` — optional explicit scale (QUICK/SMALL/MEDIUM/LARGE)
- `autonomy:X` — optional autonomy mode (supervised/assisted/autonomous)
- `auto` — alias for `autonomy:autonomous`
- `--from-prd` — generate stories.yaml from existing PRD (skip brainstorming)
- Everything else is passed as the task description to the PREVC flow orchestrator
