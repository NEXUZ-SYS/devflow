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

// FORTES: redigem como segmento ou embutidas em qualquer parte do identificador
// (CLIENT_SECRET, PGPASSWORD, MYSQL_PWD, GITHUB_TOKEN, apiKey).
const STRONG_SUBSTRING_RE = /senha|password|passwd|pwd|secret|segredo|token|apikey/;
// `auth`/`cred`: SÓ como segmento inteiro ou composto conhecido, nunca substring —
// `author: fulano` e `credito: 100` (pt-BR de projeto financeiro) ficam intactos.
const WHOLE_SEGMENTS = new Set(['auth', 'cred', 'creds', 'authorization', 'credential', 'credentials']);
// Compostos ancorados no FIM da chave (segmentos colados): `x-api-key`, `ACCESS_KEY`,
// `aws-access`, `private_key`, `accessKey`. `access-key-rotation` não termina no composto e
// passa. Um segmento final `id` é ignorado (`AWS_ACCESS_KEY_ID`, `private_key_id`).
const END_COMPOUNDS = ['apikey', 'accesskey', 'awsaccess', 'privatekey'];
// FRACAS: `usuario`/`user` redigem sozinhas; `chave` nunca sozinha (`chave: estrangeira`).
// Qualquer das três redige com um segmento qualificador (`chave-api`, `chave_de_acesso`).
const WEAK_ALONE = new Set(['usuario', 'user']);
const WEAK = new Set(['usuario', 'user', 'chave']);
const QUALIFIERS = new Set(['api', 'privada', 'privado', 'acesso', 'secreta', 'secreto']);

function isSensitiveKey(rawKey) {
  const key = rawKey.replace(/^-+/, '').toLowerCase();
  if (STRONG_SUBSTRING_RE.test(key)) return true;
  const segs = key.split(/[-_]+/).filter(Boolean);
  if (segs.some((s) => WHOLE_SEGMENTS.has(s))) return true;
  const tail = segs.length > 1 && segs.at(-1) === 'id' ? segs.slice(0, -1) : segs;
  const joined = tail.join('');
  if (END_COMPOUNDS.some((c) => joined.endsWith(c))) return true;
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
