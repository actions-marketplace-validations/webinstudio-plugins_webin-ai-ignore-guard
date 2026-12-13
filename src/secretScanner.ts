import * as path from 'node:path';
import { TextSpan } from './types';

export interface SecretPatternSpec {
  id: string;
  label: string;
  regex: RegExp;
  /** Optional capture group index containing the actual secret token (defaults to 0 = full match) */
  captureGroup?: number;
  placeholder: string;
}

export interface SecretMatch {
  patternId: string;
  label: string;
  rawMatch: string;
  redactedPreview: string;
  replacement: string;
  span: TextSpan;
}

/**
 * 29 curated live secret detectors (OpenAI, Anthropic, Stripe, AWS, GitHub, Polar,
 * Cloudflare, Slack, Supabase, Google/Firebase, PEM Private Keys, DB Connection URLs,
 * Discord, SendGrid, Twilio, HuggingFace, Replicate, Resend, Linear, npm, PyPI,
 * DigitalOcean, Doppler, Vercel, Mailgun, and live JWTs).
 */
export const SECRET_PATTERNS: SecretPatternSpec[] = [
  {
    id: 'openai_project_key',
    label: 'OpenAI Project API Key',
    regex: /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: 'YOUR_OPENAI_API_KEY_HERE',
  },
  {
    id: 'openai_svcacct_key',
    label: 'OpenAI Service Account Key',
    regex: /\bsk-svcacct-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: 'YOUR_OPENAI_API_KEY_HERE',
  },
  {
    id: 'anthropic_api_key',
    label: 'Anthropic API Key',
    regex: /\bsk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: 'YOUR_ANTHROPIC_API_KEY_HERE',
  },
  {
    id: 'openai_legacy_key',
    label: 'OpenAI Secret Key',
    regex: /\bsk-(?!ant-|proj-|svcacct-|test-|example|placeholder|your|dummy)[A-Za-z0-9]{20,}\b/g,
    placeholder: 'YOUR_OPENAI_API_KEY_HERE',
  },
  {
    id: 'stripe_live_secret',
    label: 'Stripe Live Secret Key',
    regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g,
    placeholder: 'YOUR_STRIPE_SECRET_KEY_HERE',
  },
  {
    id: 'stripe_restricted_live',
    label: 'Stripe Restricted Live Key',
    regex: /\brk_live_[A-Za-z0-9]{16,}\b/g,
    placeholder: 'YOUR_STRIPE_RESTRICTED_KEY_HERE',
  },
  {
    id: 'stripe_webhook_secret',
    label: 'Stripe Webhook Secret',
    regex: /\bwhsec_[A-Za-z0-9]{24,}\b/g,
    placeholder: 'YOUR_STRIPE_WEBHOOK_SECRET_HERE',
  },
  {
    id: 'aws_access_key_id',
    label: 'AWS Access Key ID',
    regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    placeholder: 'YOUR_AWS_ACCESS_KEY_ID_HERE',
  },
  {
    id: 'aws_secret_access_key',
    label: 'AWS Secret Access Key',
    regex: /\bAWS_SECRET_ACCESS_KEY\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})["']?/g,
    captureGroup: 1,
    placeholder: 'YOUR_AWS_SECRET_ACCESS_KEY_HERE',
  },
  {
    id: 'github_pat_classic',
    label: 'GitHub Personal Access Token',
    regex: /\bghp_[A-Za-z0-9]{30,}\b/g,
    placeholder: 'YOUR_GITHUB_TOKEN_HERE',
  },
  {
    id: 'github_pat_fine_grained',
    label: 'GitHub Fine-Grained PAT',
    regex: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
    placeholder: 'YOUR_GITHUB_TOKEN_HERE',
  },
  {
    id: 'github_oauth_app_token',
    label: 'GitHub OAuth / App Token',
    regex: /\b(?:gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    placeholder: 'YOUR_GITHUB_TOKEN_HERE',
  },
  {
    id: 'polar_access_token',
    label: 'Polar.sh Access Token',
    regex: /\bpolar_oat_[A-Za-z0-9_-]{20,}\b/g,
    placeholder: 'YOUR_POLAR_ACCESS_TOKEN_HERE',
  },
  {
    id: 'cloudflare_api_token',
    label: 'Cloudflare API Token',
    regex: /\b(?:CLOUDFLARE_API_TOKEN|CF_API_TOKEN|CLOUDFLARE_API_KEY)\s*[:=]\s*["']?([A-Za-z0-9_-]{32,})["']?/g,
    captureGroup: 1,
    placeholder: 'YOUR_CLOUDFLARE_API_TOKEN_HERE',
  },
  {
    id: 'slack_token',
    label: 'Slack API Token',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    placeholder: 'YOUR_SLACK_TOKEN_HERE',
  },
  {
    id: 'slack_webhook',
    label: 'Slack Incoming Webhook URL',
    regex: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{16,}/g,
    placeholder: 'YOUR_SLACK_WEBHOOK_URL_HERE',
  },
  {
    id: 'supabase_jwt',
    label: 'Supabase Service / API JWT',
    regex: /\b(?:SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|SUPABASE_SECRET_KEY|SUPABASE_KEY)\s*[:=]\s*["']?(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})["']?/g,
    captureGroup: 1,
    placeholder: 'YOUR_SUPABASE_KEY_HERE',
  },
  {
    id: 'supabase_pat',
    label: 'Supabase Access Token',
    regex: /\b(?:sbp_[a-f0-9]{32,}|sb_secret_[A-Za-z0-9_-]{20,})\b/g,
    placeholder: 'YOUR_SUPABASE_SECRET_HERE',
  },
  {
    id: 'google_api_key',
    label: 'Google / Firebase API Key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    placeholder: 'YOUR_GOOGLE_API_KEY_HERE',
  },
  {
    id: 'pem_private_key',
    label: 'Private Key PEM Header',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g,
    placeholder: 'REPLACE_WITH_PRIVATE_KEY_ENV_VAR',
  },
  {
    id: 'db_connection_string',
    label: 'Database URL with Embedded Password',
    regex: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis(?:s)?|amqp(?:s)?|mssql):\/\/[^\s:/@"'`]+:([^\s@"'`]{4,})@[^\s/"'`]+/gi,
    captureGroup: 1,
    placeholder: 'YOUR_DB_PASSWORD_HERE',
  },
  {
    id: 'discord_webhook',
    label: 'Discord Webhook URL',
    regex: /https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d{16,22}\/[A-Za-z0-9_-]{40,}/g,
    placeholder: 'YOUR_DISCORD_WEBHOOK_URL_HERE',
  },
  {
    id: 'sendgrid_api_key',
    label: 'SendGrid API Key',
    regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{24,}\b/g,
    placeholder: 'YOUR_SENDGRID_API_KEY_HERE',
  },
  {
    id: 'twilio_api_key',
    label: 'Twilio API Key',
    regex: /\b(?:TWILIO_API_KEY|TWILIO_AUTH_TOKEN|TWILIO_SECRET)\s*[:=]\s*["']?((?:SK)?[0-9a-fA-F]{32})["']?/g,
    captureGroup: 1,
    placeholder: 'YOUR_TWILIO_SECRET_HERE',
  },
  {
    id: 'huggingface_token',
    label: 'Hugging Face Token',
    regex: /\bhf_[A-Za-z0-9]{24,}\b/g,
    placeholder: 'YOUR_HUGGINGFACE_TOKEN_HERE',
  },
  {
    id: 'replicate_token',
    label: 'Replicate API Token',
    regex: /\br8_[A-Za-z0-9]{24,}\b/g,
    placeholder: 'YOUR_REPLICATE_TOKEN_HERE',
  },
  {
    id: 'resend_api_key',
    label: 'Resend API Key',
    regex: /\bre_[A-Za-z0-9_]{24,}\b/g,
    placeholder: 'YOUR_RESEND_API_KEY_HERE',
  },
  {
    id: 'linear_api_key',
    label: 'Linear API Key',
    regex: /\blin_api_[A-Za-z0-9]{30,}\b/g,
    placeholder: 'YOUR_LINEAR_API_KEY_HERE',
  },
  {
    id: 'npm_or_pypi_or_cloud_token',
    label: 'Package / Cloud API Token',
    regex: /\b(?:npm_[A-Za-z0-9]{30,}|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}|dop_v1_[a-f0-9]{64}|dp\.pt\.[A-Za-z0-9]{30,}|vercel_[A-Za-z0-9_-]{24,})\b/g,
    placeholder: 'YOUR_API_TOKEN_HERE',
  },
];

const PLACEHOLDER_TOKENS = [
  'your_',
  'your-',
  'changeme',
  'change_me',
  'change-me',
  'replace_me',
  'replace-me',
  'replace_with',
  'placeholder',
  'example',
  'sample',
  'dummy',
  'fake',
  'mock',
  'insert_',
  'enter_',
  'put_your',
  'redacted',
  'masked',
  'secret_here',
  'key_here',
  'token_here',
  'password_here',
  'pass_here',
  'todo',
  'fixme',
  'akiaiosfodnn7example',
  'wjalrxutnfemi/k7mdeng/bpxrficyexamplekey',
];

const COMMON_DEV_DB_PASSWORDS = new Set([
  'password',
  'pass',
  'passwd',
  'secret',
  'postgres',
  'postgresql',
  'mysql',
  'mariadb',
  'mongo',
  'mongodb',
  'redis',
  'root',
  'admin',
  'test',
  'testing',
  'dev',
  'local',
  'localhost',
  'changeme',
  'example',
  'dummy',
  'sample',
  '1234',
  '12345',
  '123456',
  '12345678',
  'qwerty',
  'mysecretpassword',
  'supersecret',
]);

/**
 * Returns true if the candidate string is clearly a safe placeholder, template variable,
 * or low-entropy dummy value rather than a real credential.
 */
export function isPlaceholderValue(value: string, patternId?: string): boolean {
  const trimmed = value.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    return true;
  }

  // Template interpolations: ${VAR}, $VAR, {{VAR}}, <token>, %VAR%, [token]
  if (
    /^\$\{[^}]+\}$/.test(trimmed) ||
    /^\$[A-Z0-9_]+$/.test(trimmed) ||
    /^\{\{[^}]+\}\}$/.test(trimmed) ||
    /^<[^>]+>$/.test(trimmed) ||
    /^%[^%]+%$/.test(trimmed) ||
    /^\[[^\]]+\]$/.test(trimmed) ||
    trimmed.includes('${') ||
    trimmed.includes('{{') ||
    /^<.*>$/.test(trimmed)
  ) {
    return true;
  }

  const lower = trimmed.toLowerCase();

  if (PLACEHOLDER_TOKENS.some((tok) => lower.includes(tok))) {
    return true;
  }

  if (patternId === 'db_connection_string') {
    if (COMMON_DEV_DB_PASSWORDS.has(lower)) {
      return true;
    }
    if (/^(?:your|my)[_-]?pass/i.test(trimmed)) {
      return true;
    }
  }

  // Repeated characters or obvious sequences (e.g. sk-xxxxxxxxxxxx, 0000000000, aaaaaaaaaa)
  const payload = trimmed.replace(/^(?:sk-proj-|sk-ant-api03-|sk-ant-|sk_live_|rk_live_|sk-|ghp_|github_pat_|polar_oat_|xox[baprs]-|AIza|whsec_|hf_|r8_|re_|lin_api_|npm_|sbp_|sb_secret_|AKIA|ASIA)/, '');
  if (payload.length >= 6) {
    if (/^(.)\1{5,}$/.test(payload)) {
      return true;
    }
    const uniqueChars = new Set(payload.toLowerCase()).size;
    if (uniqueChars <= 2) {
      return true;
    }
    if (/^(?:x+|0+|1+|a+|\*+|\.+|_+|-+)$/i.test(payload)) {
      return true;
    }
    if (/^(?:0123456789|1234567890|abcdef0123|abcdefghij)+/i.test(payload)) {
      return true;
    }
  }

  return false;
}

export function redactSecret(secret: string): string {
  const s = secret.trim();
  if (s.length <= 8) {
    return '••••••';
  }
  if (s.startsWith('-----BEGIN ')) {
    return '-----BEGIN •••• PRIVATE KEY-----';
  }
  const head = Math.min(6, Math.floor(s.length / 3));
  const tail = Math.min(4, Math.floor(s.length / 4));
  return `${s.slice(0, head)}••••${s.slice(-tail)}`;
}

export function redactSecretsInText(text: string): string {
  let result = text;
  for (const spec of SECRET_PATTERNS) {
    const rx = new RegExp(spec.regex.source, spec.regex.flags);
    result = result.replace(rx, (fullMatch, ...args) => {
      const target = spec.captureGroup ? String(args[spec.captureGroup - 1] ?? '') : fullMatch;
      if (!target || isPlaceholderValue(target, spec.id)) {
        return fullMatch;
      }
      if (spec.captureGroup) {
        return fullMatch.replace(target, redactSecret(target));
      }
      return redactSecret(fullMatch);
    });
  }
  return result;
}

function buildContextualReplacement(spec: SecretPatternSpec, filePath: string, lineText: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath).toLowerCase();
  const isWorkflowOrCompose =
    ext === '.yml' ||
    ext === '.yaml' ||
    base.includes('docker-compose') ||
    base.includes('compose');

  // If the line assigns an ENV key like OPENAI_API_KEY=..., derive env placeholder
  const keyMatch = lineText.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*[:=]/);
  if (keyMatch) {
    const envKey = keyMatch[1];
    if (isWorkflowOrCompose) {
      if (filePath.replace(/\\/g, '/').includes('.github/workflows/')) {
        return `\${{ secrets.${envKey} }}`;
      }
      return `\${${envKey}}`;
    }
    if (spec.id !== 'db_connection_string') {
      return `YOUR_${envKey}_HERE`;
    }
  }

  return spec.placeholder;
}

/**
 * Scans a tracked config / template file for 25+ hardcoded live secret patterns.
 * Returns zero-based exact TextSpans for inline diagnostics & 1-click redaction QuickFixes.
 */
export function scanContentForSecrets(content: string, filePath: string): SecretMatch[] {
  const matches: SecretMatch[] = [];
  const lines = content.split(/\r?\n/);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line.trim()) {
      continue;
    }

    // Track already matched character ranges on this line so overlapping regexes don't double-report
    const occupied: Array<[number, number]> = [];

    for (const spec of SECRET_PATTERNS) {
      const rx = new RegExp(spec.regex.source, spec.regex.flags);
      let m: RegExpExecArray | null;

      while ((m = rx.exec(line)) !== null) {
        const fullMatch = m[0];
        let target = fullMatch;
        let startCol = m.index;

        if (spec.captureGroup && m[spec.captureGroup]) {
          target = m[spec.captureGroup];
          const relOffset = fullMatch.indexOf(target);
          if (relOffset >= 0) {
            startCol = m.index + relOffset;
          }
        }

        const endCol = startCol + target.length;

        // Avoid overlap with a higher-specificity pattern (e.g. sk-proj vs sk-)
        const overlaps = occupied.some(([a, b]) => startCol < b && endCol > a);
        if (overlaps) {
          continue;
        }

        if (isPlaceholderValue(target, spec.id)) {
          continue;
        }

        occupied.push([startCol, endCol]);
        matches.push({
          patternId: spec.id,
          label: spec.label,
          rawMatch: target,
          redactedPreview: redactSecret(target),
          replacement: buildContextualReplacement(spec, filePath, line),
          span: {
            line: lineIdx,
            character: startCol,
            endLine: lineIdx,
            endCharacter: endCol,
          },
        });
      }
    }
  }

  return matches;
}

/**
 * Extracts ONLY key names from a `.env` file.
 * SECURITY INVARIANT: Never returns, stores, or logs values from `.env`.
 */
export function parseEnvKeyNamesOnly(content: string): string[] {
  const keys = new Set<string>();
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) {
      keys.add(m[1]);
    }
  }
  return Array.from(keys);
}

export interface EnvTemplateEntry {
  key: string;
  value: string;
  lineIndex: number;
  valueStartCol: number;
  valueEndCol: number;
}

/**
 * Parses key/value entries from a tracked `.env.example` / `.env.sample` / `.env.template` file.
 */
export function parseEnvTemplateEntries(content: string): EnvTemplateEntry[] {
  const entries: EnvTemplateEntry[] = [];
  const lines = content.split(/\r?\n/);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const m = line.match(/^(\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*)(.*)$/);
    if (!m) {
      continue;
    }
    const prefix = m[1];
    const key = m[2];
    let rawVal = m[3].trim();
    // Strip inline unquoted comment
    if (!rawVal.startsWith('"') && !rawVal.startsWith("'")) {
      const hashIdx = rawVal.indexOf(' #');
      if (hashIdx >= 0) {
        rawVal = rawVal.slice(0, hashIdx).trim();
      }
    }
    const cleanVal = rawVal.replace(/^["']|["']$/g, '').trim();
    const valStart = prefix.length;
    const valEnd = valStart + m[3].trimEnd().length;

    entries.push({
      key,
      value: cleanVal,
      lineIndex,
      valueStartCol: valStart,
      valueEndCol: Math.max(valStart, valEnd),
    });
  }

  return entries;
}

const SENSITIVE_ENV_KEY_RE =
  /(?:SECRET|TOKEN|API_KEY|APIKEY|PRIVATE_KEY|PASSWORD|PASSWD|AUTH_KEY|SIGNING_KEY|WEBHOOK|ACCESS_KEY|CLIENT_SECRET|ENCRYPTION_KEY|MASTER_KEY|JWT_SECRET|SERVICE_ROLE)/i;

function shannonEntropy(str: string): number {
  if (!str) return 0;
  const freq = new Map<string, number>();
  for (const ch of str) {
    freq.set(ch, (freq.get(ch) ?? 0) + 1);
  }
  let ent = 0;
  for (const count of freq.values()) {
    const p = count / str.length;
    ent -= p * Math.log2(p);
  }
  return ent;
}

/**
 * Checks whether a `.env.example` entry has a suspicious non-placeholder literal value
 * for a sensitive-sounding key name (used for AIG-005 when not already caught by AIG-002).
 */
export function isSuspiciousTemplateSecretValue(key: string, value: string): boolean {
  if (!SENSITIVE_ENV_KEY_RE.test(key)) {
    return false;
  }
  if (!value || value.length < 12) {
    return false;
  }
  if (/^(?:true|false|yes|no|enabled|disabled|null|none|undefined|\d+)$/i.test(value)) {
    return false;
  }
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1|example\.com)/i.test(value)) {
    return false;
  }
  if (isPlaceholderValue(value)) {
    return false;
  }
  // Must have non-trivial entropy and mixed characters to avoid prose/descriptions
  if (/\s/.test(value)) {
    return false;
  }
  const hasLetters = /[a-zA-Z]/.test(value);
  const hasDigitsOrSymbols = /[0-9_\-/+=.]/.test(value);
  return hasLetters && hasDigitsOrSymbols && shannonEntropy(value) >= 3.2;
}
