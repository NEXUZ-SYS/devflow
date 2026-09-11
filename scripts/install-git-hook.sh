#!/usr/bin/env bash
# install-git-hook.sh — instala um git hook do DevFlow num repositório (ADR-015, D12).
#
# Uso: install-git-hook.sh <repo> [<fonte>] [<hook>] [<marcador>]
#   defaults (retrocompatíveis): fonte = scripts/post-merge-mempalace.sh,
#   hook = post-merge, marcador = devflow:mempalace-automine.
#
# Política (D12): só escreve em .git/hooks da árvore principal.
#   - Sempre grava a cópia estável <git-common-dir>/devflow-hooks/<hook>, fora da
#     árvore versionada. É para ela que aponta o trecho de encadeamento (o caminho
#     do plugin muda a cada versão).
#   - core.hooksPath definido em QUALQUER escopo (husky, lefthook, diretório
#     versionado, config global) → não escreve no diretório de hooks; imprime o
#     trecho para o gerenciador e sai 3.
#   - Hook ausente ou com o nosso marcador → instala (idempotente) e sai 0.
#   - Hook ALHEIO → nunca sobrescreve; imprime o trecho e sai 1.
# Saídas: 0 instalado · 1 hook alheio · 2 uso inválido · 3 passo manual (core.hooksPath).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:-}"
SOURCE="${2:-$SCRIPT_DIR/post-merge-mempalace.sh}"
HOOK="${3:-post-merge}"
MARKER="${4:-devflow:mempalace-automine}"

[ -n "$TARGET" ] || { echo "Usage: install-git-hook.sh <repo> [<source>] [<hook>] [<marker>]" >&2; exit 2; }
[ -f "$SOURCE" ] || { echo "Source hook script not found: $SOURCE" >&2; exit 2; }
case "$HOOK" in
  post-merge|post-commit|post-rewrite) ;;
  *) echo "Unsupported hook: $HOOK" >&2; exit 2 ;;
esac
grep -qF -- "$MARKER" "$SOURCE" || { echo "Source hook script lacks the marker '$MARKER': $SOURCE" >&2; exit 2; }

common_dir=$(git -C "$TARGET" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) \
  || { echo "Not a git repository: $TARGET" >&2; exit 1; }
# git < 2.31 ecoa a flag desconhecida em vez de um caminho absoluto de uma linha.
case "$common_dir" in *$'\n'*) common_dir="" ;; esac
case "$common_dir" in /*|[A-Za-z]:/*) ;; *) echo "git >= 2.31 is required (rev-parse --path-format)" >&2; exit 2 ;; esac

stable_dir="$common_dir/devflow-hooks"
mkdir -p "$stable_dir"
stable="$stable_dir/$HOOK"
cp "$SOURCE" "$stable"
chmod +x "$stable"

snippet() {
  printf '    # %s\n' "$MARKER"
  printf '    f="$(git rev-parse --git-common-dir)/devflow-hooks/%s"; if [ -x "$f" ]; then "$f" "$@"; fi\n' "$HOOK"
}

hooks_path=$(git -C "$TARGET" config --show-scope --get core.hooksPath 2>/dev/null || true)
if [ -n "$hooks_path" ]; then
  echo "⚠️  core.hooksPath is set (${hooks_path%%	*} scope): not writing into a hooks directory managed by another tool." >&2
  echo "    Insert these lines right after the #! line of the $HOOK script of your hook manager (husky: .husky/$HOOK)," >&2
  echo "    before any exit, exec or stdin read:" >&2
  snippet >&2
  exit 3
fi

# lefthook regenera .git/hooks sem usar core.hooksPath: gravar lá seria perdido.
top=$(git -C "$TARGET" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$TARGET")
dest="$common_dir/hooks/$HOOK"
for lf in lefthook.yml lefthook.yaml lefthook.toml lefthook.json .lefthook.yml .lefthook.yaml .lefthook.toml .lefthook.json \
          lefthook-local.yml .config/lefthook.yml .config/lefthook.yaml; do
  if [ -f "$top/$lf" ] || grep -qs lefthook "$dest"; then
    echo "⚠️  lefthook detected: it rewrites .git/hooks, so nothing was written there." >&2
    echo "    Add a '$HOOK' command to your lefthook config that runs these lines. For post-rewrite, the" >&2
    echo "    command must receive the hook's stdin and its first argument (see the lefthook docs)." >&2
    snippet >&2
    exit 3
  fi
done

# "Nosso" = cópia idêntica da fonte, ou marcador sem o trecho de encadeamento. Um hook
# alheio que já recebeu o trecho carrega o marcador e NUNCA pode ser sobrescrito.
chain_ref="devflow-hooks/$HOOK"
mkdir -p "$common_dir/hooks"
if [ -e "$dest" ] || [ -h "$dest" ]; then
  if grep -qF -- "$chain_ref" "$dest" 2>/dev/null; then
    echo "✓ DevFlow $HOOK is already chained in an existing hook: $dest"
    exit 0
  fi
  if ! cmp -s "$dest" "$SOURCE" && ! grep -qF -- "$MARKER" "$dest" 2>/dev/null; then
    echo "⚠️  An existing (non-DevFlow) $HOOK hook is present: $dest" >&2
    echo "    Not overwriting. To chain it, insert these lines right after its #! line (before any exit, exec or stdin read):" >&2
    snippet >&2
    exit 1
  fi
fi

# Rede de segurança: um hook "nosso" que não é a cópia exata da fonte (versão antiga, ou
# alguém escreveu nele) vira .devflow-bak antes de ser substituído.
if [ -e "$dest" ] && ! cmp -s "$dest" "$SOURCE"; then cp "$dest" "$dest.devflow-bak"; fi
cp "$SOURCE" "$dest"
chmod +x "$dest"
echo "✓ Installed DevFlow $HOOK hook: $dest"
