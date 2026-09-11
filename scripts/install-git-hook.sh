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
#   - Hook ALHEIO (incluindo link simbólico: nunca escrevemos através de um link) →
#     nunca sobrescreve; imprime o trecho e sai 1.
# Saídas: 0 instalado · 1 hook alheio · 2 uso inválido/erro de ambiente ·
#   3 passo manual (core.hooksPath / lefthook).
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
  *) echo "Hook não suportado: $HOOK" >&2; exit 2 ;;
esac
grep -qF -- "$MARKER" "$SOURCE" || { echo "Script de hook fonte não contém o marcador '$MARKER': $SOURCE" >&2; exit 2; }

common_dir=$(git -C "$TARGET" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) \
  || { echo "Not a git repository: $TARGET" >&2; exit 1; }
# git < 2.31 ecoa a flag desconhecida em vez de um caminho absoluto de uma linha.
case "$common_dir" in *$'\n'*) common_dir="" ;; esac
case "$common_dir" in /*|[A-Za-z]:/*) ;; *) echo "É necessário git >= 2.31 (rev-parse --path-format)" >&2; exit 2 ;; esac

# Erro de ambiente (permissão negada etc.) é uso inválido do ponto de vista do
# instalador — sai 2, nunca 1 (1 é reservado a "hook alheio").
stable_dir="$common_dir/devflow-hooks"
mkdir -p "$stable_dir" 2>/dev/null || { echo "Erro: não foi possível criar $stable_dir (permissão negada?)" >&2; exit 2; }
stable="$stable_dir/$HOOK"
cp "$SOURCE" "$stable" 2>/dev/null || { echo "Erro: não foi possível copiar para $stable (permissão negada?)" >&2; exit 2; }
chmod +x "$stable" 2>/dev/null || { echo "Erro: não foi possível tornar $stable executável (permissão negada?)" >&2; exit 2; }

snippet() {
  printf '    # %s\n' "$MARKER"
  printf '    f="$(git rev-parse --git-common-dir)/devflow-hooks/%s"; if [ -x "$f" ]; then "$f" "$@"; fi\n' "$HOOK"
}

hooks_path=$(git -C "$TARGET" config --show-scope --get core.hooksPath 2>/dev/null || true)
if [ -n "$hooks_path" ]; then
  echo "⚠️  core.hooksPath está definido (escopo ${hooks_path%%	*}): não vou escrever num diretório de hooks gerenciado por outra ferramenta." >&2
  echo "    Insira estas linhas logo após a linha #! do script $HOOK do seu gerenciador de hooks (husky: .husky/$HOOK)," >&2
  echo "    antes de qualquer exit, exec ou leitura do stdin:" >&2
  snippet >&2
  exit 3
fi

top=$(git -C "$TARGET" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$TARGET")
dest="$common_dir/hooks/$HOOK"

# Link simbólico em dest é tratado como hook alheio: nunca escrevemos através dele
# (cp/cat sobre um symlink reescreveria o alvo, furando o D12 — achado da re-revisão).
if [ -h "$dest" ]; then
  echo "⚠️  Hook alheio: $dest é um link simbólico — não gravo através dele." >&2
  echo "    Para encadear, insira estas linhas logo após a linha #! do arquivo apontado, antes de qualquer exit, exec ou leitura do stdin:" >&2
  snippet >&2
  exit 1
fi

# lefthook regenera .git/hooks sem usar core.hooksPath: gravar lá seria perdido.
# Detecção por glob (não lista fixa) para cobrir lefthook.{yml,yaml,toml,json},
# variantes com ponto (.lefthook*, .lefthook-local.yml) e .config/lefthook*.
lefthook_found=0
for lf_glob in "$top"/lefthook* "$top"/.lefthook* "$top"/.config/lefthook*; do
  if [ -e "$lf_glob" ]; then lefthook_found=1; break; fi
done
if [ "$lefthook_found" -eq 0 ] && grep -qs lefthook "$dest" 2>/dev/null; then lefthook_found=1; fi
if [ "$lefthook_found" -eq 1 ]; then
  echo "⚠️  lefthook detectado: ele reescreve .git/hooks, então nada foi gravado ali." >&2
  echo "    Adicione um comando '$HOOK' na config do lefthook que rode estas linhas. Para o post-rewrite, o" >&2
  echo "    comando precisa receber o stdin do hook e seu primeiro argumento (veja a documentação do lefthook)." >&2
  snippet >&2
  exit 3
fi

# "Nosso" = cópia idêntica da fonte, ou marcador sem o trecho de encadeamento. Um hook
# alheio que já recebeu o trecho carrega o marcador e NUNCA pode ser sobrescrito.
chain_ref="devflow-hooks/$HOOK"
mkdir -p "$common_dir/hooks" 2>/dev/null || { echo "Erro: não foi possível criar $common_dir/hooks (permissão negada?)" >&2; exit 2; }
if [ -e "$dest" ]; then
  if grep -qF -- "$chain_ref" "$dest" 2>/dev/null; then
    echo "✓ DevFlow $HOOK já está encadeado num hook existente: $dest"
    exit 0
  fi
  if ! cmp -s "$dest" "$SOURCE" && ! grep -qF -- "$MARKER" "$dest" 2>/dev/null; then
    echo "⚠️  An existing (non-DevFlow) $HOOK hook is present: $dest" >&2
    echo "    Não sobrescrever. Para encadear, insira estas linhas logo após sua linha #! (antes de qualquer exit, exec ou leitura do stdin):" >&2
    snippet >&2
    exit 1
  fi
fi

# Rede de segurança: um hook "nosso" que não é a cópia exata da fonte (versão antiga, ou
# alguém escreveu nele) vira backup antes de ser substituído. Nunca sobrescreve um backup
# já existente (achado da re-revisão: reinstalar após atualizar o plugin apagava o único
# registro do conteúdo original do usuário) — um backup pré-existente ganha um segundo
# backup com sufixo de época (ou contador, se `date` não estiver disponível).
if [ -e "$dest" ] && ! cmp -s "$dest" "$SOURCE"; then
  bak="$dest.devflow-bak"
  if [ -e "$bak" ]; then
    ts=$(date +%s 2>/dev/null) || ts=""
    if [ -n "$ts" ]; then
      bak="$dest.devflow-bak.$ts"
      while [ -e "$bak" ]; do ts=$((ts + 1)); bak="$dest.devflow-bak.$ts"; done
    else
      n=1
      while [ -e "$dest.devflow-bak.$n" ]; do n=$((n + 1)); done
      bak="$dest.devflow-bak.$n"
    fi
  fi
  cp "$dest" "$bak" 2>/dev/null || { echo "Erro: não foi possível gravar o backup em $bak (permissão negada?)" >&2; exit 2; }
  echo "✓ Backup do hook anterior salvo em: $bak"
fi
cp "$SOURCE" "$dest" 2>/dev/null || { echo "Erro: não foi possível instalar em $dest (permissão negada?)" >&2; exit 2; }
chmod +x "$dest" 2>/dev/null || { echo "Erro: não foi possível tornar $dest executável (permissão negada?)" >&2; exit 2; }
echo "✓ Hook $HOOK do DevFlow instalado: $dest"
