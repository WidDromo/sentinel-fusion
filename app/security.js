'use strict';
// Sentinel Fusion — reglas de seguridad compartidas (indexación, exportación, memoria).
// Objetivo: no leer ni exportar secretos por accidente. Las reglas son conservadoras:
// es preferible omitir un archivo legítimo que indexar una credencial.

// Carpetas que nunca se recorren (dependencias, artefactos, datos de herramientas, secretos de usuario).
const EXCLUDED_DIRS = new Set([
  '.git', 'node_modules', '.next', 'dist', 'build', 'target', 'vendor', '.venv', 'venv', '__pycache__',
  '.idea', '.vs', '.vscode', 'coverage', '.cache', '.sentinel', 'out', 'tmp', 'graphify-out',
  '.ssh', '.aws', '.gnupg', '.azure', '.kube', '.docker'
]);

const SECRET_DIRS = new Set(['.ssh', '.aws', '.gnupg', '.azure', '.kube', '.docker']);

const SECRET_NAME_PATTERNS = [
  /^\.env(\..*)?$/i,                                   // .env, .env.local, .env.production
  /\.(key|pem|p12|pfx|keystore|jks|kdbx|ppk|asc|gpg|crt|cer|der)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^(credentials?|secrets?)([._-][\w-]+)*\.(json|ya?ml|toml|xml|txt|ini|cfg)$/i,
  /^\.(npmrc|pypirc|netrc|git-credentials|htpasswd)$/i,
  /service[-_]?account.*\.json$/i,
  /client[-_]?secret.*\.json$/i,
  /^.*\.secrets?\.(json|ya?ml)$/i
];

function isSecretPath(rel) {
  const parts = String(rel).replace(/\\/g, '/').split('/');
  if (parts.some(p => SECRET_DIRS.has(p))) return true;
  const base = parts[parts.length - 1];
  return SECRET_NAME_PATTERNS.some(re => re.test(base));
}

// Señales de contenido secreto. Se usan para saltar archivos al indexar y para redactar exportaciones.
const SECRET_CONTENT_PATTERNS = [
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g,
  /\bAKIA[0-9A-Z]{16}\b/g,                              // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,                    // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g,          // OpenAI / Anthropic style keys
  /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g,                 // Slack
  /\bAIza[0-9A-Za-z_-]{35}\b/g,                         // Google API key
  /\b(?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*["']?[^\s"']{6,}["']?/gi
];

function hasPrivateKey(text) {
  return /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY/.test(text);
}

function redact(text) {
  let count = 0;
  let out = String(text ?? '');
  for (const re of SECRET_CONTENT_PATTERNS) {
    out = out.replace(re, () => { count++; return '[REDACTED]'; });
  }
  return { text: out, count };
}

// Redacta recursivamente todas las cadenas de un objeto JSON-serializable.
function redactDeep(value) {
  let total = 0;
  const walk = v => {
    if (typeof v === 'string') { const r = redact(v); total += r.count; return r.text; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x); return o; }
    return v;
  };
  const out = walk(value);
  return { value: out, count: total };
}

module.exports = { EXCLUDED_DIRS, isSecretPath, hasPrivateKey, redact, redactDeep };
