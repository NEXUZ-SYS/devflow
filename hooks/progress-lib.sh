# hooks/progress-lib.sh — raiz e diretório do Progresso em bash (ADR-015). Sourced pelos
# hooks tracker-write-gate, post-tool-use e session-start. Só builtins quando a sessão
# está na raiz da árvore principal; senão, um `git rev-parse`. O caminho do diretório
# é o contextPaths().progress — travado por tests/e2e/tracker-gate.e2e.test.mjs.

# Gatilho do enrich-auto: `git commit` como COMANDO (no início, depois de ; & | ( ou de uma
# quebra de linha), aceitando atribuições de ambiente antes (`VAR=x git commit`), -C <dir> e
# -c <k=v> antes do subcomando, e o prefixo `rtk` (proxy de terminal que reescreve comandos:
# o PostToolUse pode ver a forma reescrita). Não casa `echo "git commit"`.
DEVFLOW_GIT_COMMIT_RE=$'(^|[;&|(\n][[:space:]]*)([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*(rtk[[:space:]]+)?git([[:space:]]+-[Cc][[:space:]]+[^[:space:]]+)*[[:space:]]+commit([[:space:]]|$)'

# Árvore principal (onde mora o ledger), também de dentro de worktree ou subdiretório.
# Falha em layout sem */.git (bare + worktree, submódulo, --separate-git-dir) e em
# git < 2.31, que ecoa a flag desconhecida em vez de um caminho absoluto.
devflow_progress_root() {
  if [ -d "$1/.git" ]; then printf '%s' "$1"; return 0; fi
  local c
  c=$(git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  case "$c" in /*|[A-Za-z]:/*) ;; *) return 1 ;; esac
  case "$c" in */.git) printf '%s' "${c%/.git}" ;; *) return 1 ;; esac
}

# Diretório do Progresso, só se nenhum componente for symlink (ADR-014).
devflow_progress_dir() {
  local r p
  r=$(devflow_progress_root "$1") || return 1
  for p in "$r/.context" "$r/.context/runtime" "$r/.context/runtime/progress"; do
    [ -h "$p" ] && return 1
  done
  [ -d "$r/.context/runtime/progress" ] || return 1
  printf '%s' "$r/.context/runtime/progress"
}

# cwd do payload compacto do Claude Code ({"…","cwd":"<caminho>",…}). Falha se não achar
# ou se o caminho tiver escape (aspas, barra invertida): aí o chamador usa só o $PWD.
devflow_payload_cwd() {
  local s="${1#*\"cwd\":\"}"
  [ "$s" != "$1" ] || return 1
  s="${s%%\"*}"
  case "$s" in ''|*\\*) return 1 ;; esac
  printf '%s' "$s"
}

# Pré-filtro do gate: "pode haver tracker ligado aqui?". Não decide nada — só evita
# chamar o node em projeto que certamente não tem tracker. Na dúvida, diz sim.
# Correção — rodada 2 (achado B): o parser real (frontmatter.mjs, parseBlock) usa `\s` do
# JS para separar chave — um conjunto BEM mais largo que a classe POSIX [[:space:]] deste
# grep (inclui NBSP, VT, BOM, U+3000...) — e `indentOf` só conta espaço ASCII, então uma
# linha que começa com qualquer um desses caracteres fica "indentação 0" e ainda é lida
# como chave de TOPO. Um grep ANCORADO na coluna 0 desencontra desse parser: um falso
# negativo aqui é bypass do gate inteiro (o hook nunca chama o node). Por isso o pré-filtro
# larga a âncora e a classe de espaço: basta a SUBSTRING "tracker" aparecer em QUALQUER
# posição do arquivo. Falso positivo só custa subir o node à toa — a decisão de verdade
# é sempre do parser único (scripts/lib/devflow-config.mjs).
devflow_tracker_maybe_on() {
  local c="$1" out common top r
  if [ -d "$c/.git" ]; then top="$c"; r="$c"
  else
    # Fora de repositório git: olha a config do próprio diretório (o gate nega o layout).
    out=$(git -C "$c" rev-parse --path-format=absolute --git-common-dir --show-toplevel 2>/dev/null) \
      || { grep -qs "tracker" "$c/.context/.devflow.yaml"; return; }
    common=${out%%$'\n'*}; top=${out##*$'\n'}
    case "$common" in /*/.git|[A-Za-z]:/*/.git) r=${common%/.git} ;; *) return 0 ;; esac
  fi
  if grep -qs "tracker" "$top/.context/.devflow.yaml" "$r/.context/.devflow.yaml"; then return 0; fi
  if [ -e "$r/.context/runtime/progress" ] || [ -h "$r/.context/runtime/progress" ] \
     || [ -h "$r/.context/runtime" ] || [ -h "$r/.context" ]; then return 0; fi
  return 1
}
