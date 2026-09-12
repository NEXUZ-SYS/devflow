// scripts/lib/instinct-redact.mjs
// Redação best-effort para observações do instinct store (ADR-005 v1.1.0).
// Ordem: URL-cred → key=value → tokens → email → IPv4 → sequências longas.
// SHAs/paths preservados. NÃO é PCI/PHI-grade (PII com separadores passa).
// Limite best-effort (ADR-005): um secret de alta entropia 100% alfanumérico SEM
// contexto de chave (ex.: AWS secret 40c base64 como token nu, sem `key=`/`secret=`)
// NÃO é redigido — um blanket [A-Za-z0-9/+]{40} mutilaria file paths (conteúdo primário
// das observações). Vetores ALCANÇÁVEIS pela captura binary-only (env-assignment
// `ENV=valor`) são cobertos por KV_RE/TOKEN_RE; ambientes regulados usam scrubber externo.

// Credencial embutida em URL: scheme://user:senha@host  (reusa heurística do projectId)
const URLCRED_RE = /:\/\/[^/@\s:]+:[^/@\s]+@/g;
// Par chave=valor sensível. F1: a chave pode ser um identificador UPPER_SNAKE
// (CLIENT_SECRET, AWS_SECRET_ACCESS_KEY, GITHUB_TOKEN) — a palavra sensível pode estar
// embutida em qualquer lugar do identificador (substring, sem exigir fronteira exata).
// Over-redação é segura aqui (store de observação); vazar credencial é hard-fail (ADR-005).
// Lookahead nega placeholders já redigidos ([TOKEN] etc.).
// F2-residual: `access[-_]?key`/`aws[-_]?access` cobrem nomes de var AWS sem secret/token
// (ACCESS_KEY=, AWS_ACCESS=) cujo valor (secret 40c) não casa o TOKEN_RE. Específicos
// o bastante p/ não pegar `monkey`/`keyboard`.
//
// Achado C (rodada 2 de correção): a versão anterior decidia "é chave secreta?" DENTRO de
// uma regex com quantificador aninhado (`[A-Za-z0-9_]*[-_]chave` dentro do `[A-Za-z0-9_]*`
// externo), o que tinha custo ~cúbico em texto adversarial (4000 '_' chegou a 29s). A
// captura do token agora é LINEAR (`{1,64}`, sem aninhamento) e a decisão de sensibilidade
// é uma função pura em JS — mesma semântica já validada (F3/achado 4): "chave" sozinha e
// "chave primária" passam intactas; chave_api/chave-api/CHAVE_API/api_chave/chave_secreta/
// chave_privada/chave_de_acesso/minha_chave_api são redigidas; senha/token/secret/password/
// usuario/segredo continuam bare (substring, como antes).
const KV_TOKEN_RE = /([A-Za-z0-9_-]{1,64})(\s*[=:]\s*)(?!\[(?:TOKEN|REDACTED|EMAIL|IP|NUM)\])(\S+)/g;
const BARE_SENSITIVE_RE = /password|passwd|pwd|secret|token|api[-_]?key|apikey|access[-_]?key|aws[-_]?access|auth|cred|credential|pgpassword|mysql_pwd|senha|segredo|usuario/i;
const CHAVE_COMPOSED_RE = /(?:^|[-_])chave(?:[-_]|$)/i;
function isSensitiveKey(token) {
  if (BARE_SENSITIVE_RE.test(token)) return true;
  if (!/chave/i.test(token)) return false;
  const core = token.replace(/^-+/, '').replace(/-+$/, ''); // só tira decoração de flag CLI (--foo)
  if (/^chave$/i.test(core)) return false; // "chave" bare (com ou sem --) nunca conta
  return CHAVE_COMPOSED_RE.test(core);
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
  return text
    .replace(URLCRED_RE, '://[REDACTED]@')
    .replace(TOKEN_RE, '[TOKEN]')                       // antes do KV: token reconhecido → [TOKEN]
    .replace(KV_TOKEN_RE, (m, k) => (isSensitiveKey(k) ? `${k}=[REDACTED]` : m))
    .replace(EMAIL_RE, '[EMAIL]')
    .replace(IPV4_RE, '[IP]')
    .replace(LONGNUM_RE, '[NUM]');
}
