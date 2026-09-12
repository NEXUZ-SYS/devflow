// scripts/lib/instinct-redact.mjs
// Redação best-effort para observações do instinct store (ADR-005 v1.1.0) e para o texto
// que o Progresso envia ao tracker externo (ADR-015).
// Ordem: URL-cred → tokens → chave=valor → email → IPv4 → sequências longas.
// SHAs/paths preservados. NÃO é PCI/PHI-grade (PII com separadores passa).
// Limite best-effort (ADR-005): um secret de alta entropia 100% alfanumérico SEM
// contexto de chave (ex.: AWS secret 40c base64 como token nu, sem `key=`/`secret=`)
// NÃO é redigido — um blanket [A-Za-z0-9/+]{40} mutilaria file paths (conteúdo primário
// das observações). Vetores ALCANÇÁVEIS pela captura binary-only (env-assignment
// `ENV=valor`) são cobertos pelo par chave=valor e por TOKEN_RE; ambientes regulados usam
// scrubber externo.

// Credencial embutida em URL: scheme://user:senha@host  (reusa heurística do projectId)
const URLCRED_RE = /:\/\/[^/@\s:]+:[^/@\s]+@/g;

// ── Par chave=valor (redesenho da rodada 4) ─────────────────────────────────────────────
// Três passos, nesta ordem:
//   1. KV_KEY_RE reconhece SÓ a chave candidata e o separador — nunca o valor. Aspas de
//      abertura/fechamento opcionais (JSON), hífens fazem parte da classe (`--api-key`,
//      `x-api-key`), teto de 120 chars, `=`, `:` ou `=>`.
//   2. isSensitiveKey decide em JS, sobre a chave normalizada.
//   3. Só quando a chave é sensível o valor é consumido, com regex sticky a partir do fim
//      do separador. Chave não sensível: o laço segue do fim do separador sem varrer o
//      valor — linear, e o par sensível colado logo depois ("fix: senha=x") continua
//      sendo examinado.
// Histórico que este desenho fecha: rodada 1 (ReDoS por quantificador aninhado), rodada 2
// (o valor de um par não sensível engolia o par sensível seguinte), rodada 3 (sem '-' na
// classe, `api-key=`/`x-api-key:` vazavam; laço quadrático reescaneando o valor).
const KV_KEY_RE = /(["']?)([A-Za-z0-9_-]{1,120})(["']?)\s*(?:=>|[=:])\s*/g;
// Valor entre aspas: redige só o conteúdo e preserva as aspas (o JSON continua válido).
// Para em quebra de linha e tem teto; sem aspa de fechamento, cai no valor sem aspas.
const QUOTED_VALUE_RE = /"([^"\r\n]{0,4096})"|'([^'\r\n]{0,4096})'/y;
// Valor sem aspas: \S+. Um esquema de Authorization (`Basic xxx`, `Token xxx`) leva junto
// a palavra seguinte — senão só o nome do esquema seria redigido e a credencial vazaria.
const BARE_VALUE_RE = /(?:(?:basic|bearer|digest|token)[ \t]+)?\S+/iy;
// Já redigido só quando o valor INTEIRO é um placeholder: `senha=[TOKEN]SEGREDO` redige.
// [TOKEN] entra porque TOKEN_RE roda antes (`Authorization: Bearer eyJ…` → `[TOKEN]`).
const PLACEHOLDER_RE = /^\[(?:REDACTED|TOKEN|EMAIL|IP|NUM)\]$/;

// Segmentação (rodada 5): camelCase é quebrado ANTES do lowercase — `basicAuth` → basic_auth,
// `HTTPAuth` → http_auth, `apiKeyRotation` → api_key_rotation — e depois por `[-_]`.
// Duas regex sem quantificador (lineares).
const CAMEL_RE = /([a-z0-9])([A-Z])/g;
const ACRONYM_RE = /([A-Z])([A-Z][a-z])/g;
// FORTES: redigem embutidas em qualquer parte do identificador (CLIENT_SECRET, PGPASSWORD,
// MYSQL_PWD, GITHUB_TOKEN). Testadas na chave SEM a quebra de camelCase: a quebra só
// insere '_', então a forma sem quebra casa tudo o que a quebrada casaria e mais
// (`passWord`).
const STRONG_SUBSTRING_RE = /senha|password|passwd|pwd|secret|segredo|token/;
// `apikey` é forte E composto: como substring, só na chave JÁ quebrada — `apikey`,
// `APIKEY_HEADER` redigem; `apiKeyRotation` (api_key_rotation) cai na regra do composto.
const APIKEY_SUBSTRING = 'apikey';
// `auth`/`cred`: SÓ como segmento inteiro ou composto conhecido, nunca substring —
// `author: fulano` e `credito: 100` (pt-BR de projeto financeiro) ficam intactos.
const WHOLE_SEGMENTS = new Set([
  'auth', 'cred', 'creds', 'authorization', 'credential', 'credentials', 'credencial', 'credenciais',
]);
// Compostos no FIM da chave (segmentos colados): `x-api-key`, `ACCESS_KEY`, `aws-access`,
// `private_key`, `accessKey` — opcionalmente seguidos de sufixo de uma lista FECHADA
// (`API_KEYS`, `API_KEY_PROD`, `OPENAI_API_KEY_2`, `AWS_ACCESS_KEY_ID`, `private_key_pem`).
// `access-key-rotation` não é sufixo da lista e passa intacto.
const SUFFIX_ALTS = 'ids?|s|\\d{1,6}|v\\d{1,6}|prod|dev|test|staging|live|old|new|b64|base64|pem';
const SUFFIX_SEGMENT_RE = new RegExp(`^(?:${SUFFIX_ALTS})$`);
const END_COMPOUND_RE = new RegExp(`(?:apikey|accesskey|awsaccess|privatekey)(?:${SUFFIX_ALTS})?$`);
// FRACAS: `usuario`/`user` redigem sozinhas; `chave` nunca sozinha (`chave: estrangeira`).
// Qualquer das três redige com um segmento qualificador (`chave-api`, `chave_de_acesso`).
const WEAK_ALONE = new Set(['usuario', 'user']);
const WEAK = new Set(['usuario', 'user', 'chave']);
const QUALIFIERS = new Set(['api', 'privada', 'privado', 'acesso', 'secreta', 'secreto']);

function isSensitiveKey(rawKey) {
  const bare = rawKey.replace(/^-+/, '');
  if (STRONG_SUBSTRING_RE.test(bare.toLowerCase())) return true;
  const split = bare.replace(ACRONYM_RE, '$1_$2').replace(CAMEL_RE, '$1_$2').toLowerCase();
  if (split.includes(APIKEY_SUBSTRING)) return true;
  const segs = split.split(/[-_]+/).filter(Boolean);
  if (segs.some((s) => WHOLE_SEGMENTS.has(s))) return true;
  const tail = segs.slice();
  while (tail.length > 1 && SUFFIX_SEGMENT_RE.test(tail.at(-1))) tail.pop(); // API_KEY_PROD_2
  if (END_COMPOUND_RE.test(tail.join(''))) return true; // …api_keys, apiKey2 (sufixo colado)
  if (segs.length === 1 && WEAK_ALONE.has(segs[0])) return true;
  return segs.some((s) => WEAK.has(s)) && segs.some((s) => QUALIFIERS.has(s));
}

function redactKeyValue(text) {
  KV_KEY_RE.lastIndex = 0;
  let out = '';
  let committed = 0; // até onde 'out' já reflete o texto original
  let m;
  while ((m = KV_KEY_RE.exec(text))) {
    const [prefix, openQuote, key, closeQuote] = m;
    const valueStart = m.index + prefix.length; // == KV_KEY_RE.lastIndex
    if (!isSensitiveKey(key)) continue; // segue do fim do separador, sem varrer o valor

    QUOTED_VALUE_RE.lastIndex = valueStart;
    const q = QUOTED_VALUE_RE.exec(text);
    if (q) {
      const end = valueStart + q[0].length;
      if (!PLACEHOLDER_RE.test(q[1] ?? q[2])) {
        const quote = q[0][0];
        out += text.slice(committed, valueStart) + `${quote}[REDACTED]${quote}`;
        committed = end;
      }
      KV_KEY_RE.lastIndex = end;
      continue;
    }

    BARE_VALUE_RE.lastIndex = valueStart;
    const v = BARE_VALUE_RE.exec(text);
    if (!v) continue; // separador no fim do texto: nada a redigir
    const end = valueStart + v[0].length;
    if (!PLACEHOLDER_RE.test(v[0])) {
      // Formato histórico `chave=[REDACTED]`; com chave entre aspas, preserva o prefixo cru.
      const head = openQuote || closeQuote ? prefix : `${key}=`;
      out += text.slice(committed, m.index) + `${head}[REDACTED]`;
      committed = end;
    }
    KV_KEY_RE.lastIndex = end;
  }
  return out + text.slice(committed);
}

// Tokens conhecidos (uma alternativa por classe de credencial real).
const TOKEN_RE = new RegExp([
  'AKIA[0-9A-Z]{16}',                                   // AWS access key id
  'gh[opsur]_[A-Za-z0-9]{16,}',                         // GitHub classic/oauth/server/user/refresh
  'github_pat_[A-Za-z0-9_]{20,}',                       // GitHub fine-grained
  '(?:sk|pk|rk)[-_](?:live|test|proj|ant)[-_A-Za-z0-9]+', // Stripe/OpenAI/Anthropic (com label)
  'sk-[A-Za-z0-9]{16,}',                                // OpenAI legacy (sk- puro)
  'glpat-[A-Za-z0-9_-]{16,}',                           // GitLab PAT
  'npm_[A-Za-z0-9]{20,}',                               // npm token
  'AIza[0-9A-Za-z_-]{30,}',                             // Google API key
  'xox[baprs]-[A-Za-z0-9-]{8,}',                        // Slack bot/user
  'xapp-[A-Za-z0-9-]{8,}',                              // Slack app-level
  'eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+', // JWT
  '-----BEGIN[^-]+PRIVATE KEY-----',                    // PEM
  'bearer\\s+[A-Za-z0-9._-]{12,}',                      // bearer ...
].join('|'), 'gi');
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
// Sequência ≥9 dígitos PUROS (não dentro de hash/path). SHA git é hex c/ letras → não casa \d+.
const LONGNUM_RE = /(?<![\w./])\d{9,}(?![\w./])/g;

export function redact(text) {
  if (typeof text !== 'string' || !text) return text ?? '';
  return redactKeyValue(
    text
      .replace(URLCRED_RE, '://[REDACTED]@')
      .replace(TOKEN_RE, '[TOKEN]'), // antes do KV: token reconhecido → [TOKEN]
  )
    .replace(EMAIL_RE, '[EMAIL]')
    .replace(IPV4_RE, '[IP]')
    .replace(LONGNUM_RE, '[NUM]');
}
