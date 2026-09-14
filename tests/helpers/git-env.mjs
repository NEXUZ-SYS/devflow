// tests/helpers/git-env.mjs — ambiente git isolado para testes que chamam git de verdade
// (integration/e2e). Sem isto, `...process.env` herda GIT_DIR/GIT_INDEX_FILE/etc do processo
// pai — sob um hook do git, ou `git rebase --exec`, esse valor faz os comandos git do teste
// operarem no repositório REAL do chamador, não no tmpdir que o teste criou. Achado I4 (task
// 16, rodada 1 de correção); a lista nasceu do achado m6 original de
// tests/e2e/progress-cycle.e2e.test.mjs, que agora importa daqui em vez de duplicar — origem
// única para todo arquivo de teste que fala com git de verdade.
export const GIT_ENV_VARS = [
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_TEMPLATE_DIR",
  "GIT_LITERAL_PATHSPECS", "GIT_GLOB_PATHSPECS", "GIT_NOGLOB_PATHSPECS", "GIT_ICASE_PATHSPECS",
  "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE",
];

/** Cópia de `env` (default: process.env) sem as variáveis git herdadas em GIT_ENV_VARS. */
export function withoutInheritedGitEnv(env = process.env) {
  const out = { ...env };
  for (const k of GIT_ENV_VARS) delete out[k];
  return out;
}
