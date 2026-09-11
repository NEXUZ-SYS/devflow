#!/usr/bin/env bash
# uninstall-git-hook.sh — remove um git hook do DevFlow SÓ se ele tiver o marcador.
# Remove também a cópia estável: um trecho colado num gerenciador fica inerte.
# Uso: uninstall-git-hook.sh <repo> <hook> <marcador>
set -euo pipefail
TARGET="${1:-}"; HOOK="${2:-}"; MARKER="${3:-}"
if [ -z "$TARGET" ] || [ -z "$HOOK" ] || [ -z "$MARKER" ]; then
  echo "Uso: uninstall-git-hook.sh <repo> <hook> <marcador>" >&2
  exit 2
fi
common_dir=$(git -C "$TARGET" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) \
  || { echo "Não é um repositório git: $TARGET" >&2; exit 1; }

stable="$common_dir/devflow-hooks/$HOOK"
if [ -f "$stable" ] && grep -qF -- "$MARKER" "$stable" 2>/dev/null; then rm -f "$stable"; fi

dest="$common_dir/hooks/$HOOK"
# Link simbólico é tratado como hook alheio: nunca escrevemos através dele
# (achado da re-revisão: cat > sobre um symlink reescreveria o alvo externo).
if [ -h "$dest" ]; then
  echo "⚠️  $dest é um link simbólico: tratado como hook alheio, não escrevo nele. Se você encadeou o trecho nele, apague manualmente as linhas com '$MARKER'." >&2
  exit 1
fi
if [ ! -e "$dest" ]; then
  echo "Nada a remover em $dest. Se você colou o trecho num gerenciador (husky, lefthook), apague as linhas com '$MARKER'."
  exit 0
fi
# Hook alheio com o trecho encadeado: remove SÓ as linhas do trecho, preservando o resto.
if grep -qF -- "devflow-hooks/$HOOK" "$dest" 2>/dev/null; then
  tmp="$dest.devflow-tmp"
  grep -vF -e "# $MARKER" -e "devflow-hooks/$HOOK" "$dest" > "$tmp" || true
  cat "$tmp" > "$dest"
  rm -f "$tmp"
  echo "✓ Trecho do DevFlow removido do hook existente (o resto foi preservado): $dest"
  exit 0
fi
if grep -qF -- "$MARKER" "$dest" 2>/dev/null; then
  rm -f "$dest"
  echo "✓ Hook $HOOK do DevFlow removido: $dest"
  exit 0
fi
echo "⚠️  $dest não é do DevFlow. Se você encadeou o trecho nele, apague as linhas com '$MARKER'." >&2
exit 1
