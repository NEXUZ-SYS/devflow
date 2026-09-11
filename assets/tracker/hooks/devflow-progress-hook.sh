#!/bin/sh
# devflow:progress-hook — shim de git hook do DevFlow (ADR-015).
# Instalado como post-commit E post-rewrite; o nome do hook vem de $0. Anexa
# eventos ao ledger da ÁRVORE PRINCIPAL, também quando o commit é numa worktree.
# Invariantes: sempre exit 0; sem node; sem ler config; sem texto livre; recusa
# symlink no caminho do ledger; merge não gera evento. Além de builtins, no
# máximo 2 chamadas ao git por commit. O caminho do ledger é contextPaths().progress —
# travado por tests/integration/test-progress-hook.mjs.
NAME=${0##*/}

OUT=$(git rev-parse --path-format=absolute --git-common-dir HEAD --abbrev-ref HEAD 2>/dev/null) || exit 0
{ read -r COMMON; read -r HASH; read -r BRANCH; } <<EOF
$OUT
EOF
case $COMMON in */.git) ROOT=${COMMON%/.git} ;; *) exit 0 ;; esac

DIR="$ROOT/.context/runtime/progress"
LEDGER="$DIR/ledger.jsonl"
for P in "$ROOT/.context" "$ROOT/.context/runtime" "$DIR" "$LEDGER"; do
  [ -h "$P" ] && exit 0
done
[ -d "$DIR" ] || exit 0
[ -e "$LEDGER" ] && [ ! -f "$LEDGER" ] && exit 0

is_hex() {
  case $1 in ''|*[!0-9a-f]*) return 1 ;; esac
  [ ${#1} -eq 40 ] || [ ${#1} -eq 64 ]
}

case $NAME in
  post-commit)
    is_hex "$HASH" || exit 0
    git rev-parse -q --verify HEAD^2 >/dev/null 2>&1 && exit 0
    case $BRANCH in ''|-*|*[!A-Za-z0-9._/+-]*) BRANCH=HEAD ;; esac
    [ ${#BRANCH} -gt 200 ] && BRANCH=HEAD
    printf '{"ev":"observed","hash":"%s","branch":"%s"}\n' "$HASH" "$BRANCH" 2>/dev/null >> "$LEDGER" || :
    ;;
  post-rewrite)
    CMD=${1:-other}
    case $CMD in amend|rebase) ;; *) CMD=other ;; esac
    while read -r FROM TO REST; do
      is_hex "$FROM" && is_hex "$TO" || continue
      printf '{"ev":"rewritten","cmd":"%s","from":"%s","to":"%s"}\n' "$CMD" "$FROM" "$TO" 2>/dev/null >> "$LEDGER" || :
    done
    ;;
esac
exit 0
