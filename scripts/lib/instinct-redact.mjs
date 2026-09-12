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
// (CLIENT_SECRET, AWS_SECRET_ACCESS_KEY, GITHUB_TOKEN) — a palavra FORTE pode estar
// embutida em qualquer lugar do identificador (substring, sem exigir fronteira exata).
// Over-redação é segura aqui (store de observação); vazar credencial é hard-fail (ADR-005).
// Lookahead nega placeholders já redigidos ([TOKEN] etc.).
// F2-residual: `access[-_]?key`/`aws[-_]?access` cobrem nomes de var AWS sem secret/token
// (ACCESS_KEY=, AWS_ACCESS=) cujo valor (secret 40c) não casa o TOKEN_RE. Específicos
// o bastante p/ não pegar `monkey`/`keyboard`.
//
// Achado C (rodada 2): a versão anterior decidia "é chave secreta?" DENTRO de uma regex
// com quantificador aninhado — custo ~cúbico em texto adversarial. A captura do token é
// LINEAR (sem aninhamento); a decisão de sensibilidade é função pura em JS.
//
// Achado Critical (rodada 3): a captura incluía '-' na classe do token, o que também
// engolia palavras vizinhas ligadas por hífen ("usuario-service", "access-key-rotation")
// como se fossem UM token só, desfigurando o nome da tarefa. '-' saiu da classe do token
// (volta ao design original: alnum + '_'); um "--password=..." de CLI continua funcionando
// porque o '-' de decoração simplesmente fica FORA do token capturado (a captura começa
// depois dele), não porque o token o inclua e seja tolerado depois.
//
// F3 (achado 4, rodada 1) + achado 3 (rodada 3): palavras FORTES (password, passwd, pwd,
// secret, token, api[-_]?key, apikey, access[-_]?key, aws[-_]?access, auth, cred,
// credential, pgpassword, mysql_pwd, senha, segredo) redigem sozinhas OU embutidas em
// qualquer parte do identificador — como sempre. Palavras FRACAS (chave, usuario, user)
// só redigem quando o TOKEN INTEIRO é exatamente a palavra (usuario, user) — "chave" nunca
// sozinha, mesmo exata (achado 4: "chave: estrangeira" tem de passar intacta) — ou quando
// "chave" aparece como um SEGMENTO (separado por '_') junto de um qualificador reconhecido
// (chave_api, chave_secreta, chave_privada, chave_de_acesso, api_chave, …). Isso evita que
// "usuario-service"/"access-key-rotation" (nomes de módulo, não credencial) sejam
// desfigurados. Resíduo ACEITO e declarado (rodada 3): "minhachave_api" (palavra colada,
// sem separador entre "minha" e "chave") passa intacto — não dá para distinguir de
// "chaveiro" sem dicionário.
const KV_TOKEN_RE = /([A-Za-z0-9_]{1,120})(\s*[=:]\s*)(?!\[(?:TOKEN|REDACTED|EMAIL|IP|NUM)\])(\S+)/g;
const STRONG_RE = /password|passwd|pwd|secret|token|api[-_]?key|apikey|access[-_]?key|aws[-_]?access|auth|cred|credential|pgpassword|mysql_pwd|senha|segredo/i;
const WEAK_EXACT = new Set(['usuario', 'user']); // redigem quando o token INTEIRO é a palavra
// "chave" só conta quando aparece como SEGMENTO (separado por '_') junto de outro segmento
// reconhecido como qualificador forte — regra, não lista fechada: cobre os 5 exemplos do
// achado 3 (chave_api, chave_secreta, chave_privada, chave_de_acesso, api_chave) e qualquer
// combinação razoável com um segmento a mais (ex.: minha_chave_api), sem precisar prever
// cada uma. Exige FRONTEIRA de '_' — "minhachave_api" (fundido, sem fronteira) fica de fora
// (resíduo aceito, achado 3: não dá para separar "chave" de "chaveiro" sem dicionário).
const QUALIFIER_SEGMENTS = new Set([
  'api', 'secreta', 'secreto', 'privada', 'privado', 'acesso',
  'senha', 'password', 'secret', 'segredo', 'token', 'credential', 'auth', 'cred',
]);
function isSensitiveKey(token) {
  if (STRONG_RE.test(token)) return true;
  const lower = token.toLowerCase();
  if (WEAK_EXACT.has(lower)) return true;
  const segs = lower.split('_');
  if (!segs.includes('chave')) return false;
  return segs.some((s) => s !== 'chave' && QUALIFIER_SEGMENTS.has(s));
}

// Achado Critical (rodada 3): String.replace com regex global consumia o VALOR (\S+) de um
// par não-sensível inteiro — inclusive quando esse "valor" continha, colado sem espaço, o
// PRÓXIMO par (sensível!) de verdade ("fix: senha=abc123": o candidato "fix:" não é
// sensível, mas o \S+ dele engolia "senha=abc123" inteiro, e o replace nunca reexaminava
// aquele trecho). A troca por um laço com exec()/lastIndex manual resolve: quando o
// candidato NÃO é sensível, o próximo exec() recomeça no INÍCIO do valor (não depois dele),
// então o par de verdade — se houver um colado ali dentro — ainda é examinado.
function redactKeyValue(text) {
  KV_TOKEN_RE.lastIndex = 0;
  let out = '';
  let committed = 0; // até onde 'out' já reflete o texto original (posição, não índice de match)
  let m;
  while ((m = KV_TOKEN_RE.exec(text))) {
    const [full, key, sep] = m;
    if (isSensitiveKey(key)) {
      out += text.slice(committed, m.index) + `${key}=[REDACTED]`;
      committed = m.index + full.length;
      KV_TOKEN_RE.lastIndex = committed;
    } else {
      // Não consome o valor como "seguro": recomeça a busca no início dele, sem avançar
      // 'committed' — o texto entre 'committed' e o início do valor só é gravado no fim
      // (ou quando um match sensível mais adiante o incluir no próximo `text.slice`).
      KV_TOKEN_RE.lastIndex = m.index + key.length + sep.length;
    }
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
