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

dest="$common_dir/hooks/$HOOK"
# Link simbólico é tratado como hook alheio: nada é removido nem escrito — nem sequer
# a cópia estável do DevFlow. Esta checagem vem ANTES de qualquer outra leitura ou
# remoção (achado da re-revisão: o rm -f da cópia estável rodava antes desta checagem,
# contradizendo o "sai 1 e não escreve" combinado para o symlink em dest).
if [ -h "$dest" ]; then
  echo "⚠️  $dest é um link simbólico: tratado como hook alheio, não escrevo nele. Se você encadeou o trecho nele, apague manualmente as linhas com '$MARKER'." >&2
  exit 1
fi

stable="$common_dir/devflow-hooks/$HOOK"
if [ -f "$stable" ] && grep -qF -- "$MARKER" "$stable" 2>/dev/null; then
  rm -f "$stable" 2>/dev/null || { echo "Erro: não foi possível remover $stable (permissão negada?)" >&2; exit 2; }
fi

if [ ! -e "$dest" ]; then
  echo "Nada a remover em $dest. Se você colou o trecho num gerenciador (husky, lefthook), apague as linhas com '$MARKER'."
  exit 0
fi
# Hook alheio com o trecho encadeado: remove SÓ as linhas do trecho, preservando o resto.
if grep -qF -- "devflow-hooks/$HOOK" "$dest" 2>/dev/null; then
  tmp="$dest.devflow-tmp"
  grep -vF -e "# $MARKER" -e "devflow-hooks/$HOOK" "$dest" > "$tmp" || true
  cat "$tmp" > "$dest" 2>/dev/null || { rm -f "$tmp" 2>/dev/null || true; echo "Erro: não foi possível regravar $dest (permissão negada?)" >&2; exit 2; }
  rm -f "$tmp" 2>/dev/null || { echo "Erro: não foi possível remover o arquivo temporário $tmp (permissão negada?)" >&2; exit 2; }
  echo "✓ Trecho do DevFlow removido do hook existente (o resto foi preservado): $dest"
  exit 0
fi
if grep -qF -- "$MARKER" "$dest" 2>/dev/null; then
  rm -f "$dest" 2>/dev/null || { echo "Erro: não foi possível remover $dest (permissão negada?)" >&2; exit 2; }
  echo "✓ Hook $HOOK do DevFlow removido: $dest"
  exit 0
fi
echo "⚠️  $dest não é do DevFlow. Se você encadeou o trecho nele, apague as linhas com '$MARKER'." >&2
exit 1
