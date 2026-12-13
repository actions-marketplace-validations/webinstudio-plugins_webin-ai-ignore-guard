// src/constants.ts
var POLAR_CHECKOUT_URL = "https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy";
var TOOL_NAME = "Webin AI Ignore & Env Leak Guard";
var TOOL_SHORT_NAME = "AI Ignore Guard";
var TOOL_VERSION = "1.0.0";
var EXTENSION_ID = "webin-studio.webin-ai-ignore-guard";
var PRODUCT_PORTAL_URL = "https://webinstudio-plugins.github.io/webin-studio-products/#ai-ignore-guard";
var VSCODE_MARKETPLACE_URL = "https://marketplace.visualstudio.com/items?itemName=webin-studio.webin-ai-ignore-guard";
var PRO_PRICING_LABEL = "$29 one-time (Lifetime Pro \u2014 3 machine activations, no subscription)";
var POLAR_LICENSE_CONFIG = {
  organizationId: "60e19796-32b1-46f5-9ebe-adb01caa1f32",
  productId: "c2834549-308f-419a-9cb2-8ea330e4492c",
  licenseBenefitId: "5d51fc7c-682d-4eb5-92f3-83e29b90b026",
  keyPrefix: "WEBIN_AIGUARD_",
  validateEndpoint: "https://api.polar.sh/v1/customer-portal/license-keys/validate",
  checkoutUrl: POLAR_CHECKOUT_URL,
  productPortalUrl: PRODUCT_PORTAL_URL
};
var LINKS = {
  polarPro: POLAR_CHECKOUT_URL,
  productPortal: PRODUCT_PORTAL_URL,
  vscodeMarketplace: VSCODE_MARKETPLACE_URL,
  githubRepo: "https://github.com/webinstudio-plugins/webin-studio-products"
};
var DAY_MS = 24 * 60 * 60 * 1e3;
var OFFLINE_GRACE_PERIOD_MS = 7 * DAY_MS;
var TRIAL_DURATION_DAYS = 14;
var TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * DAY_MS;
var TRIAL_EXPIRING_SOON_DAYS = 3;
var MANAGED_BLOCK_START = "# >>> Webin AI Ignore Guard (Managed Rules \u2014 Safe to Re-Run) >>>";
var MANAGED_BLOCK_END = "# <<< Webin AI Ignore Guard <<<";

// src/gitignoreMatcher.ts
function normalizePosixPath(filePath) {
  return filePath.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}
function escapeRegexChar(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function globToRegexSource(glob) {
  let out = "";
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i];
    if (ch === "\\" && i + 1 < glob.length) {
      out += escapeRegexChar(glob[i + 1]);
      i += 2;
      continue;
    }
    if (ch === "*" && glob[i + 1] === "*") {
      const prev = i > 0 ? glob[i - 1] : "";
      const next = glob[i + 2] ?? "";
      if (next === "/") {
        out += "(?:.*/)?";
        i += 3;
        continue;
      }
      if (prev === "/" && i + 2 === glob.length) {
        out += ".*";
        i += 2;
        continue;
      }
      out += ".*";
      i += 2;
      continue;
    }
    if (ch === "*") {
      out += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      out += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "[") {
      let j = i + 1;
      if (j < glob.length && (glob[j] === "!" || glob[j] === "^")) {
        j += 1;
      }
      if (j < glob.length && glob[j] === "]") {
        j += 1;
      }
      while (j < glob.length && glob[j] !== "]") {
        j += 1;
      }
      if (j < glob.length && glob[j] === "]") {
        let cls = glob.slice(i + 1, j);
        if (cls.startsWith("!")) {
          cls = "^" + cls.slice(1);
        }
        out += `[${cls}]`;
        i = j + 1;
        continue;
      }
      out += "\\[";
      i += 1;
      continue;
    }
    out += escapeRegexChar(ch);
    i += 1;
  }
  return out;
}
function trimUnescapedTrailingSpaces(line) {
  let end = line.length;
  while (end > 0 && line[end - 1] === " ") {
    let bs = 0;
    let k = end - 2;
    while (k >= 0 && line[k] === "\\") {
      bs += 1;
      k -= 1;
    }
    if (bs % 2 === 1) {
      break;
    }
    end -= 1;
  }
  return line.slice(0, end).replace(/\\ /g, " ");
}
var GitIgnoreMatcher = class {
  rules;
  constructor(content) {
    this.rules = parseIgnoreRules(content);
  }
  /**
   * Returns true if `relPath` (POSIX relative path from workspace root) is ignored.
   */
  ignores(relPath, isDirectory = false) {
    const cleanPath = normalizePosixPath(relPath);
    if (!cleanPath) {
      return false;
    }
    const segments = cleanPath.split("/");
    const parentPrefixes = [];
    for (let i = 1; i < segments.length; i++) {
      parentPrefixes.push(segments.slice(0, i).join("/"));
    }
    let ignored = false;
    for (const rule of this.rules) {
      let matched = false;
      if (rule.dirOnly) {
        if (isDirectory && rule.regex.test(cleanPath)) {
          matched = true;
        } else if (!rule.negated) {
          for (const prefix of parentPrefixes) {
            if (rule.regex.test(prefix)) {
              matched = true;
              break;
            }
          }
        }
      } else {
        if (rule.regex.test(cleanPath)) {
          matched = true;
        } else if (!rule.negated) {
          for (const prefix of parentPrefixes) {
            if (rule.regex.test(prefix)) {
              matched = true;
              break;
            }
          }
        }
      }
      if (matched) {
        ignored = !rule.negated;
      }
    }
    return ignored;
  }
  /**
   * Returns true if any non-negated rule explicitly covers this pattern text (normalized).
   */
  hasPatternText(pattern) {
    const norm = pattern.trim().replace(/^\/+/, "");
    return this.rules.some((r) => !r.negated && r.pattern.replace(/^\/+/, "") === norm);
  }
};
function parseIgnoreRules(content) {
  const rules = [];
  const lines = content.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const trimmedRight = trimUnescapedTrailingSpaces(rawLine);
    const leadingTrimmed = trimmedRight.trimStart();
    if (!leadingTrimmed || leadingTrimmed.startsWith("#")) {
      continue;
    }
    let pattern = leadingTrimmed;
    let negated = false;
    if (pattern.startsWith("\\#") || pattern.startsWith("\\!")) {
      pattern = pattern.slice(1);
    } else if (pattern.startsWith("!")) {
      negated = true;
      pattern = pattern.slice(1);
    }
    if (!pattern) {
      continue;
    }
    let dirOnly = false;
    if (pattern.endsWith("/")) {
      dirOnly = true;
      pattern = pattern.replace(/\/+$/, "");
    }
    if (!pattern) {
      continue;
    }
    let anchored = false;
    if (pattern.startsWith("/")) {
      anchored = true;
      pattern = pattern.replace(/^\/+/, "");
    } else if (pattern.includes("/")) {
      anchored = true;
    }
    const regexBody = globToRegexSource(pattern);
    const regexStr = anchored ? `^${regexBody}$` : `(?:^|/)${regexBody}$`;
    try {
      const regex = new RegExp(regexStr);
      rules.push({
        rawLine,
        pattern: dirOnly ? `${pattern}/` : pattern,
        negated,
        dirOnly,
        anchored,
        lineIndex,
        regex
      });
    } catch {
    }
  }
  return rules;
}
var SAFE_NEGATION_PATTERNS = [
  /^(?:\*\*\/)?\.env\.(?:example|sample|template|dist|schema|defaults)$/i,
  /^(?:\*\*\/)?\*\.env\.(?:example|sample|template|dist)$/i,
  /^(?:\*\*\/)?(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)\.pub$/i,
  /^(?:\*\*\/)?\*\.pub$/i
];
var DANGEROUS_NEGATION_SPECS = [
  {
    test: /^(?:\*\*\/)?\.env(?:\.\*|\*|\.(?:local|prod|production|dev|development|staging|stage|test|secret|secrets).*)?$/i,
    reason: "Re-exposes .env secret files to Git or AI IDE indexing."
  },
  {
    test: /^(?:\*\*\/)?(?:\*\.)?(?:pem|key|p12|pfx|jks|keystore)$/i,
    reason: "Re-exposes private key or certificate files."
  },
  {
    test: /^(?:\*\*\/)?(?:id_rsa|id_ed25519|id_ecdsa|id_dsa|.*\.ppk)$/i,
    reason: "Re-exposes SSH private key material."
  },
  {
    test: /(?:secret|credential|service[-_]?account|firebase[-_]?adminsdk|kubeconfig|private[-_]?key|vault\.ya?ml)/i,
    reason: "Re-exposes credential, cloud service account, or secret configuration files."
  },
  {
    test: /^(?:\*\*\/)?(?:\*\.)?(?:sqlite|sqlite3|db)$/i,
    reason: "Re-exposes local database files that may contain PII or tokens."
  },
  {
    test: /^(?:\*\*\/)?\.(?:npmrc|pypirc|netrc|pgpass|htpasswd)$/i,
    reason: "Re-exposes package registry or authentication rc files."
  },
  {
    test: /^(?:\*|\*\*|\.\*|\*\*\/\*)$/,
    reason: "Over-permissive wildcard un-ignore re-exposes previously protected secret files."
  }
];
function detectDangerousNegations(content) {
  const matches = [];
  const lines = content.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith("!") || trimmed.startsWith("!#")) {
      continue;
    }
    const target = trimmed.slice(1).trim().replace(/^\.\//, "").replace(/^\/+/, "");
    if (!target) {
      continue;
    }
    if (SAFE_NEGATION_PATTERNS.some((safe) => safe.test(target))) {
      continue;
    }
    for (const spec of DANGEROUS_NEGATION_SPECS) {
      if (spec.test.test(target)) {
        const startChar = rawLine.indexOf("!");
        matches.push({
          lineIndex,
          rawLine,
          pattern: trimmed,
          reason: spec.reason,
          span: {
            line: lineIndex,
            character: Math.max(0, startChar),
            endLine: lineIndex,
            endCharacter: rawLine.length
          }
        });
        break;
      }
    }
  }
  return matches;
}

// src/secretScanner.ts
import * as path from "node:path";
var SECRET_PATTERNS = [
  {
    id: "openai_project_key",
    label: "OpenAI Project API Key",
    regex: /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: "YOUR_OPENAI_API_KEY_HERE"
  },
  {
    id: "openai_svcacct_key",
    label: "OpenAI Service Account Key",
    regex: /\bsk-svcacct-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: "YOUR_OPENAI_API_KEY_HERE"
  },
  {
    id: "anthropic_api_key",
    label: "Anthropic API Key",
    regex: /\bsk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{20,}\b/g,
    placeholder: "YOUR_ANTHROPIC_API_KEY_HERE"
  },
  {
    id: "openai_legacy_key",
    label: "OpenAI Secret Key",
    regex: /\bsk-(?!ant-|proj-|svcacct-|test-|example|placeholder|your|dummy)[A-Za-z0-9]{20,}\b/g,
    placeholder: "YOUR_OPENAI_API_KEY_HERE"
  },
  {
    id: "stripe_live_secret",
    label: "Stripe Live Secret Key",
    regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g,
    placeholder: "YOUR_STRIPE_SECRET_KEY_HERE"
  },
  {
    id: "stripe_restricted_live",
    label: "Stripe Restricted Live Key",
    regex: /\brk_live_[A-Za-z0-9]{16,}\b/g,
    placeholder: "YOUR_STRIPE_RESTRICTED_KEY_HERE"
  },
  {
    id: "stripe_webhook_secret",
    label: "Stripe Webhook Secret",
    regex: /\bwhsec_[A-Za-z0-9]{24,}\b/g,
    placeholder: "YOUR_STRIPE_WEBHOOK_SECRET_HERE"
  },
  {
    id: "aws_access_key_id",
    label: "AWS Access Key ID",
    regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    placeholder: "YOUR_AWS_ACCESS_KEY_ID_HERE"
  },
  {
    id: "aws_secret_access_key",
    label: "AWS Secret Access Key",
    regex: /\bAWS_SECRET_ACCESS_KEY\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})["']?/g,
    captureGroup: 1,
    placeholder: "YOUR_AWS_SECRET_ACCESS_KEY_HERE"
  },
  {
    id: "github_pat_classic",
    label: "GitHub Personal Access Token",
    regex: /\bghp_[A-Za-z0-9]{30,}\b/g,
    placeholder: "YOUR_GITHUB_TOKEN_HERE"
  },
  {
    id: "github_pat_fine_grained",
    label: "GitHub Fine-Grained PAT",
    regex: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
    placeholder: "YOUR_GITHUB_TOKEN_HERE"
  },
  {
    id: "github_oauth_app_token",
    label: "GitHub OAuth / App Token",
    regex: /\b(?:gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    placeholder: "YOUR_GITHUB_TOKEN_HERE"
  },
  {
    id: "polar_access_token",
    label: "Polar.sh Access Token",
    regex: /\bpolar_oat_[A-Za-z0-9_-]{20,}\b/g,
    placeholder: "YOUR_POLAR_ACCESS_TOKEN_HERE"
  },
  {
    id: "cloudflare_api_token",
    label: "Cloudflare API Token",
    regex: /\b(?:CLOUDFLARE_API_TOKEN|CF_API_TOKEN|CLOUDFLARE_API_KEY)\s*[:=]\s*["']?([A-Za-z0-9_-]{32,})["']?/g,
    captureGroup: 1,
    placeholder: "YOUR_CLOUDFLARE_API_TOKEN_HERE"
  },
  {
    id: "slack_token",
    label: "Slack API Token",
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    placeholder: "YOUR_SLACK_TOKEN_HERE"
  },
  {
    id: "slack_webhook",
    label: "Slack Incoming Webhook URL",
    regex: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{16,}/g,
    placeholder: "YOUR_SLACK_WEBHOOK_URL_HERE"
  },
  {
    id: "supabase_jwt",
    label: "Supabase Service / API JWT",
    regex: /\b(?:SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|SUPABASE_SECRET_KEY|SUPABASE_KEY)\s*[:=]\s*["']?(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})["']?/g,
    captureGroup: 1,
    placeholder: "YOUR_SUPABASE_KEY_HERE"
  },
  {
    id: "supabase_pat",
    label: "Supabase Access Token",
    regex: /\b(?:sbp_[a-f0-9]{32,}|sb_secret_[A-Za-z0-9_-]{20,})\b/g,
    placeholder: "YOUR_SUPABASE_SECRET_HERE"
  },
  {
    id: "google_api_key",
    label: "Google / Firebase API Key",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    placeholder: "YOUR_GOOGLE_API_KEY_HERE"
  },
  {
    id: "pem_private_key",
    label: "Private Key PEM Header",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g,
    placeholder: "REPLACE_WITH_PRIVATE_KEY_ENV_VAR"
  },
  {
    id: "db_connection_string",
    label: "Database URL with Embedded Password",
    regex: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis(?:s)?|amqp(?:s)?|mssql):\/\/[^\s:/@"'`]+:([^\s@"'`]{4,})@[^\s/"'`]+/gi,
    captureGroup: 1,
    placeholder: "YOUR_DB_PASSWORD_HERE"
  },
  {
    id: "discord_webhook",
    label: "Discord Webhook URL",
    regex: /https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d{16,22}\/[A-Za-z0-9_-]{40,}/g,
    placeholder: "YOUR_DISCORD_WEBHOOK_URL_HERE"
  },
  {
    id: "sendgrid_api_key",
    label: "SendGrid API Key",
    regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{24,}\b/g,
    placeholder: "YOUR_SENDGRID_API_KEY_HERE"
  },
  {
    id: "twilio_api_key",
    label: "Twilio API Key",
    regex: /\b(?:TWILIO_API_KEY|TWILIO_AUTH_TOKEN|TWILIO_SECRET)\s*[:=]\s*["']?((?:SK)?[0-9a-fA-F]{32})["']?/g,
    captureGroup: 1,
    placeholder: "YOUR_TWILIO_SECRET_HERE"
  },
  {
    id: "huggingface_token",
    label: "Hugging Face Token",
    regex: /\bhf_[A-Za-z0-9]{24,}\b/g,
    placeholder: "YOUR_HUGGINGFACE_TOKEN_HERE"
  },
  {
    id: "replicate_token",
    label: "Replicate API Token",
    regex: /\br8_[A-Za-z0-9]{24,}\b/g,
    placeholder: "YOUR_REPLICATE_TOKEN_HERE"
  },
  {
    id: "resend_api_key",
    label: "Resend API Key",
    regex: /\bre_[A-Za-z0-9_]{24,}\b/g,
    placeholder: "YOUR_RESEND_API_KEY_HERE"
  },
  {
    id: "linear_api_key",
    label: "Linear API Key",
    regex: /\blin_api_[A-Za-z0-9]{30,}\b/g,
    placeholder: "YOUR_LINEAR_API_KEY_HERE"
  },
  {
    id: "npm_or_pypi_or_cloud_token",
    label: "Package / Cloud API Token",
    regex: /\b(?:npm_[A-Za-z0-9]{30,}|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}|dop_v1_[a-f0-9]{64}|dp\.pt\.[A-Za-z0-9]{30,}|vercel_[A-Za-z0-9_-]{24,})\b/g,
    placeholder: "YOUR_API_TOKEN_HERE"
  }
];
var PLACEHOLDER_TOKENS = [
  "your_",
  "your-",
  "changeme",
  "change_me",
  "change-me",
  "replace_me",
  "replace-me",
  "replace_with",
  "placeholder",
  "example",
  "sample",
  "dummy",
  "fake",
  "mock",
  "insert_",
  "enter_",
  "put_your",
  "redacted",
  "masked",
  "secret_here",
  "key_here",
  "token_here",
  "password_here",
  "pass_here",
  "todo",
  "fixme",
  "akiaiosfodnn7example",
  "wjalrxutnfemi/k7mdeng/bpxrficyexamplekey"
];
var COMMON_DEV_DB_PASSWORDS = /* @__PURE__ */ new Set([
  "password",
  "pass",
  "passwd",
  "secret",
  "postgres",
  "postgresql",
  "mysql",
  "mariadb",
  "mongo",
  "mongodb",
  "redis",
  "root",
  "admin",
  "test",
  "testing",
  "dev",
  "local",
  "localhost",
  "changeme",
  "example",
  "dummy",
  "sample",
  "1234",
  "12345",
  "123456",
  "12345678",
  "qwerty",
  "mysecretpassword",
  "supersecret"
]);
function isPlaceholderValue(value, patternId) {
  const trimmed = value.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    return true;
  }
  if (/^\$\{[^}]+\}$/.test(trimmed) || /^\$[A-Z0-9_]+$/.test(trimmed) || /^\{\{[^}]+\}\}$/.test(trimmed) || /^<[^>]+>$/.test(trimmed) || /^%[^%]+%$/.test(trimmed) || /^\[[^\]]+\]$/.test(trimmed) || trimmed.includes("${") || trimmed.includes("{{") || /^<.*>$/.test(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TOKENS.some((tok) => lower.includes(tok))) {
    return true;
  }
  if (patternId === "db_connection_string") {
    if (COMMON_DEV_DB_PASSWORDS.has(lower)) {
      return true;
    }
    if (/^(?:your|my)[_-]?pass/i.test(trimmed)) {
      return true;
    }
  }
  const payload = trimmed.replace(/^(?:sk-proj-|sk-ant-api03-|sk-ant-|sk_live_|rk_live_|sk-|ghp_|github_pat_|polar_oat_|xox[baprs]-|AIza|whsec_|hf_|r8_|re_|lin_api_|npm_|sbp_|sb_secret_|AKIA|ASIA)/, "");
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
function redactSecret(secret) {
  const s = secret.trim();
  if (s.length <= 8) {
    return "\u2022\u2022\u2022\u2022\u2022\u2022";
  }
  if (s.startsWith("-----BEGIN ")) {
    return "-----BEGIN \u2022\u2022\u2022\u2022 PRIVATE KEY-----";
  }
  const head = Math.min(6, Math.floor(s.length / 3));
  const tail = Math.min(4, Math.floor(s.length / 4));
  return `${s.slice(0, head)}\u2022\u2022\u2022\u2022${s.slice(-tail)}`;
}
function redactSecretsInText(text) {
  let result = text;
  for (const spec of SECRET_PATTERNS) {
    const rx = new RegExp(spec.regex.source, spec.regex.flags);
    result = result.replace(rx, (fullMatch, ...args) => {
      const target = spec.captureGroup ? String(args[spec.captureGroup - 1] ?? "") : fullMatch;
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
function buildContextualReplacement(spec, filePath, lineText) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath).toLowerCase();
  const isWorkflowOrCompose = ext === ".yml" || ext === ".yaml" || base.includes("docker-compose") || base.includes("compose");
  const keyMatch = lineText.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*[:=]/);
  if (keyMatch) {
    const envKey = keyMatch[1];
    if (isWorkflowOrCompose) {
      if (filePath.replace(/\\/g, "/").includes(".github/workflows/")) {
        return `\${{ secrets.${envKey} }}`;
      }
      return `\${${envKey}}`;
    }
    if (spec.id !== "db_connection_string") {
      return `YOUR_${envKey}_HERE`;
    }
  }
  return spec.placeholder;
}
function scanContentForSecrets(content, filePath) {
  const matches = [];
  const lines = content.split(/\r?\n/);
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line.trim()) {
      continue;
    }
    const occupied = [];
    for (const spec of SECRET_PATTERNS) {
      const rx = new RegExp(spec.regex.source, spec.regex.flags);
      let m;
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
            endCharacter: endCol
          }
        });
      }
    }
  }
  return matches;
}
function parseEnvKeyNamesOnly(content) {
  const keys = /* @__PURE__ */ new Set();
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) {
      keys.add(m[1]);
    }
  }
  return Array.from(keys);
}
function parseEnvTemplateEntries(content) {
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const m = line.match(/^(\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*)(.*)$/);
    if (!m) {
      continue;
    }
    const prefix = m[1];
    const key = m[2];
    let rawVal = m[3].trim();
    if (!rawVal.startsWith('"') && !rawVal.startsWith("'")) {
      const hashIdx = rawVal.indexOf(" #");
      if (hashIdx >= 0) {
        rawVal = rawVal.slice(0, hashIdx).trim();
      }
    }
    const cleanVal = rawVal.replace(/^["']|["']$/g, "").trim();
    const valStart = prefix.length;
    const valEnd = valStart + m[3].trimEnd().length;
    entries.push({
      key,
      value: cleanVal,
      lineIndex,
      valueStartCol: valStart,
      valueEndCol: Math.max(valStart, valEnd)
    });
  }
  return entries;
}
var SENSITIVE_ENV_KEY_RE = /(?:SECRET|TOKEN|API_KEY|APIKEY|PRIVATE_KEY|PASSWORD|PASSWD|AUTH_KEY|SIGNING_KEY|WEBHOOK|ACCESS_KEY|CLIENT_SECRET|ENCRYPTION_KEY|MASTER_KEY|JWT_SECRET|SERVICE_ROLE)/i;
function shannonEntropy(str) {
  if (!str) return 0;
  const freq = /* @__PURE__ */ new Map();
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
function isSuspiciousTemplateSecretValue(key, value) {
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
  if (/\s/.test(value)) {
    return false;
  }
  const hasLetters = /[a-zA-Z]/.test(value);
  const hasDigitsOrSymbols = /[0-9_\-/+=.]/.test(value);
  return hasLetters && hasDigitsOrSymbols && shannonEntropy(value) >= 3.2;
}

// src/scanner.ts
import * as fs from "node:fs";
import * as path2 from "node:path";
var AI_TOOL_SPECS = [
  { ignoreFile: ".cursorignore", toolName: "Cursor", isAiTool: true },
  { ignoreFile: ".claudeignore", toolName: "Claude Code", isAiTool: true },
  { ignoreFile: ".aiignore", toolName: "JetBrains AI / Generic AI", isAiTool: true },
  { ignoreFile: ".copilotignore", toolName: "GitHub Copilot", isAiTool: true },
  { ignoreFile: ".windsurfignore", toolName: "Windsurf", isAiTool: true },
  { ignoreFile: ".gitignore", toolName: "Git", isAiTool: false }
];
var ALL_AI_IGNORE_FILES = [
  ".cursorignore",
  ".claudeignore",
  ".aiignore",
  ".copilotignore",
  ".windsurfignore"
];
var DEFAULT_ENFORCED_AI_IGNORES = [
  ".cursorignore",
  ".claudeignore"
];
var SEVERITY_RANK = {
  none: 0,
  info: 1,
  low: 2,
  medium: 3,
  high: 4,
  critical: 5
};
var RULE_DEFINITIONS = [
  {
    code: "AIG-001",
    name: "UnprotectedSecretFileExposedToAi",
    title: "Unprotected secret file exposed to AI IDEs",
    shortDescription: "Sensitive files (.env, private keys, cloud service accounts, local DBs, auth rc files) are not blocked by AI ignore files (.cursorignore, .claudeignore, .aiignore, .copilotignore, .windsurfignore) or .gitignore.",
    defaultSeverity: "critical",
    category: "secret-exposure",
    helpUri: `${PRODUCT_PORTAL_URL}#aig-001`
  },
  {
    code: "AIG-002",
    name: "HardcodedLiveSecretInTrackedConfig",
    title: "Hardcoded live secret in tracked config or template file",
    shortDescription: "Detected a live API key, OAuth token, PEM private key, or database password embedded in a tracked template, CI workflow, container config, or README.",
    defaultSeverity: "critical",
    category: "hardcoded-secret",
    helpUri: `${PRODUCT_PORTAL_URL}#aig-002`
  },
  {
    code: "AIG-003",
    name: "AiIndexingNoiseAndTokenBloat",
    title: "AI indexing noise & token/speed bloat",
    shortDescription: "Heavy build outputs, vendor trees, logs, or raw data dumps are missing from AI ignore files, degrading AI indexing speed and wasting context tokens.",
    defaultSeverity: "medium",
    category: "indexing-bloat",
    helpUri: `${PRODUCT_PORTAL_URL}#aig-003`
  },
  {
    code: "AIG-004",
    name: "DangerousUnignoreNegationRule",
    title: "Dangerous negation / over-permissive un-ignore rule",
    shortDescription: "An ignore file contains a negation rule (e.g. !.env, !*.pem, !*secret*) that re-exposes secrets to AI coding agents or Git.",
    defaultSeverity: "high",
    category: "dangerous-negation",
    helpUri: `${PRODUCT_PORTAL_URL}#aig-004`
  },
  {
    code: "AIG-005",
    name: "EnvTemplateDriftOrSuspiciousValue",
    title: ".env vs .env.example drift or undocumented keys",
    shortDescription: "Environment keys in .env are undocumented in .env.example, or .env.example contains a suspicious non-placeholder literal value.",
    defaultSeverity: "low",
    category: "env-drift",
    helpUri: `${PRODUCT_PORTAL_URL}#aig-005`
  }
];
var ALWAYS_SKIP_DIRS = /* @__PURE__ */ new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  ".pnpm-store",
  ".yarn"
]);
var NOISE_DIR_NAMES = /* @__PURE__ */ new Set([
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  "out",
  "coverage",
  "vendor",
  "target",
  ".turbo",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  "storybook-static",
  ".output"
]);
var NOISE_FILE_EXTS = [
  { suffix: ".min.js", pattern: "*.min.js", bytesPerToken: 4 },
  { suffix: ".min.css", pattern: "*.min.css", bytesPerToken: 4 },
  { suffix: ".js.map", pattern: "*.map", bytesPerToken: 4 },
  { suffix: ".css.map", pattern: "*.map", bytesPerToken: 4 },
  { suffix: ".map", pattern: "*.map", bytesPerToken: 4 },
  { suffix: ".csv", pattern: "*.csv", bytesPerToken: 4 },
  { suffix: ".parquet", pattern: "*.parquet", bytesPerToken: 12 },
  { suffix: ".log", pattern: "*.log", bytesPerToken: 4 },
  { suffix: ".sql", pattern: "*.sql", bytesPerToken: 4 },
  { suffix: ".dump", pattern: "*.dump", bytesPerToken: 4 }
];
var ENV_TEMPLATE_BASENAMES = /* @__PURE__ */ new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
  ".env.schema",
  ".env.defaults"
]);
function classifySensitiveFile(relPath) {
  const posix2 = normalizePosixPath(relPath);
  const base = path2.posix.basename(posix2);
  const lowerBase = base.toLowerCase();
  const lowerPosix = posix2.toLowerCase();
  if (ENV_TEMPLATE_BASENAMES.has(lowerBase)) {
    return null;
  }
  if (lowerBase === ".env") {
    return { category: "Environment Secrets (.env)", highRisk: false, recommendedPattern: ".env" };
  }
  if (lowerBase.startsWith(".env.")) {
    const isProd = /prod|production|secret|live/.test(lowerBase);
    return {
      category: `Environment Secrets (${base})`,
      highRisk: isProd,
      recommendedPattern: ".env.*"
    };
  }
  if (/\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(lowerBase)) {
    const ext = path2.posix.extname(lowerBase);
    return {
      category: `Private Key / Certificate (*${ext})`,
      highRisk: true,
      recommendedPattern: `*${ext}`
    };
  }
  if (/^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)$/i.test(lowerBase) || lowerBase.endsWith(".ppk")) {
    return {
      category: "SSH Private Key",
      highRisk: true,
      recommendedPattern: lowerBase.endsWith(".ppk") ? "*.ppk" : base
    };
  }
  if (/.*service[-_]?account.*\.json$/i.test(lowerBase) || /.*firebase[-_]?adminsdk.*\.json$/i.test(lowerBase) || lowerBase === "credentials.json" || /^client_secret.*\.json$/i.test(lowerBase) || lowerPosix.endsWith(".aws/credentials")) {
    let pattern = base;
    if (/service[-_]?account/i.test(lowerBase)) {
      pattern = "*service-account*.json";
    } else if (/firebase[-_]?adminsdk/i.test(lowerBase)) {
      pattern = "*firebase-adminsdk*.json";
    } else if (/^client_secret/i.test(lowerBase)) {
      pattern = "client_secret*.json";
    }
    return {
      category: "Cloud / Service Account Credentials",
      highRisk: true,
      recommendedPattern: pattern
    };
  }
  if (/^(?:secrets|vault)\.(?:ya?ml|json)$/i.test(lowerBase) || lowerBase === "kubeconfig" || lowerBase.endsWith(".kubeconfig")) {
    return {
      category: "Cluster / Secret Manifest",
      highRisk: true,
      recommendedPattern: lowerBase.endsWith(".kubeconfig") ? "*.kubeconfig" : base
    };
  }
  if (/\.(?:sqlite|sqlite3|db)$/i.test(lowerBase)) {
    const ext = path2.posix.extname(lowerBase);
    return {
      category: `Local Database (*${ext})`,
      highRisk: false,
      recommendedPattern: `*${ext}`
    };
  }
  if (/^\.(?:npmrc|pypirc|netrc|pgpass|htpasswd)$/i.test(lowerBase)) {
    return {
      category: `Registry / Auth Config (${base})`,
      highRisk: false,
      recommendedPattern: base
    };
  }
  return null;
}
function isTrackedConfigOrTemplateFile(relPath) {
  const posix2 = normalizePosixPath(relPath);
  const lowerPosix = posix2.toLowerCase();
  const lowerBase = path2.posix.basename(lowerPosix);
  if (lowerBase === ".env.example" || lowerBase === ".env.sample" || lowerBase === ".env.template" || lowerBase === ".env.dist") {
    return true;
  }
  if (/^(?:docker-)?compose(?:\.[a-z0-9_-]+)?\.ya?ml$/.test(lowerBase) || lowerBase === "wrangler.toml" || lowerBase === "wrangler.json" || lowerBase === "wrangler.jsonc" || lowerBase === "vercel.json" || lowerBase === "netlify.toml" || lowerBase === "fly.toml" || lowerBase === "render.yaml" || /^appsettings(?:\.[a-z0-9_-]+)?\.json$/.test(lowerBase) || lowerBase === "readme.md") {
    return true;
  }
  if (/^(?:.*\/)?\.github\/workflows\/[^/]+\.ya?ml$/.test(lowerPosix)) {
    return true;
  }
  return false;
}
function isIgnoreFile(filePath) {
  const base = path2.basename(filePath).toLowerCase();
  return AI_TOOL_SPECS.some((spec) => spec.ignoreFile === base);
}
function isRelevantAuditFile(filePath) {
  if (isIgnoreFile(filePath)) {
    return true;
  }
  const base = path2.basename(filePath);
  if (classifySensitiveFile(base) !== null) {
    return true;
  }
  const normalized = normalizePosixPath(filePath);
  return isTrackedConfigOrTemplateFile(normalized);
}
function readTextWithOverrides(absPath, overrides, maxBytes = 1024 * 1024) {
  const normAbs = path2.resolve(absPath);
  if (overrides) {
    const direct = overrides.get(normAbs) ?? overrides.get(normAbs.toLowerCase());
    if (direct !== void 0) {
      return direct;
    }
  }
  try {
    const stat = fs.statSync(normAbs);
    if (!stat.isFile() || stat.size > maxBytes) {
      return null;
    }
    return fs.readFileSync(normAbs, "utf8");
  } catch {
    return null;
  }
}
function measureDirectoryBytes(dirPath, maxEntries = 4e3) {
  let bytes = 0;
  let seen = 0;
  let capped = false;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      seen += 1;
      if (seen > maxEntries) {
        capped = true;
        return { bytes, capped };
      }
      const full = path2.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(full).size;
        } catch {
        }
      }
    }
  }
  return { bytes, capped };
}
function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
function computeSecurityScore(findings) {
  const counts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    total: findings.length
  };
  let penalty = 0;
  for (const f of findings) {
    counts[f.severity] += 1;
    switch (f.severity) {
      case "critical":
        penalty += 25;
        break;
      case "high":
        penalty += 15;
        break;
      case "medium":
        penalty += 7;
        break;
      case "low":
        penalty += 3;
        break;
      case "info":
        penalty += 1;
        break;
    }
  }
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";
  return { score, grade, counts };
}
function shouldFailOn(findings, failOn) {
  const level = (failOn || "none").toLowerCase();
  const threshold = SEVERITY_RANK[level] ?? 0;
  if (threshold <= 0) {
    return false;
  }
  return findings.some((f) => (SEVERITY_RANK[f.severity] ?? 0) >= threshold);
}
function scanWorkspace(targetDir, options = {}) {
  const workspaceRoot = path2.resolve(targetDir);
  if (!fs.existsSync(workspaceRoot)) {
    throw new Error(`Target path does not exist: ${workspaceRoot}`);
  }
  const rootStat = fs.statSync(workspaceRoot);
  if (!rootStat.isDirectory()) {
    throw new Error(`Target path must be a workspace directory: ${workspaceRoot}`);
  }
  const noiseMinBytes = options.noiseMinBytes ?? 1024;
  const checkEnvDrift = options.checkEnvDrift ?? true;
  const overrides = options.fileOverrides;
  let normalizedOverrides;
  if (overrides && overrides.size > 0) {
    normalizedOverrides = /* @__PURE__ */ new Map();
    for (const [k, v] of overrides.entries()) {
      const resolved = path2.resolve(k);
      normalizedOverrides.set(resolved, v);
      normalizedOverrides.set(resolved.toLowerCase(), v);
    }
  }
  const findings = [];
  const matchers = /* @__PURE__ */ new Map();
  const ignoreFiles = [];
  for (const spec of AI_TOOL_SPECS) {
    const absPath = path2.join(workspaceRoot, spec.ignoreFile);
    const content = readTextWithOverrides(absPath, normalizedOverrides);
    const exists = content !== null;
    let ruleCount = 0;
    let dangerousNegationCount = 0;
    if (content !== null) {
      const matcher = new GitIgnoreMatcher(content);
      matchers.set(spec.ignoreFile, matcher);
      ruleCount = matcher.rules.length;
      const dangerous = detectDangerousNegations(content);
      dangerousNegationCount = dangerous.length;
      for (const neg of dangerous) {
        findings.push({
          ruleId: "AIG-004",
          severity: "high",
          category: "dangerous-negation",
          filePath: absPath,
          relPath: spec.ignoreFile,
          span: neg.span,
          message: `Dangerous un-ignore rule "${neg.pattern}" in ${spec.ignoreFile}: ${neg.reason}`,
          remediation: `Remove or comment out "${neg.pattern}" in ${spec.ignoreFile} so secrets stay excluded.`,
          matchedPreview: neg.pattern,
          quickFix: {
            kind: "replace_span",
            title: `Webin AI Ignore Guard: Comment out dangerous un-ignore rule "${neg.pattern}"`,
            replacement: `# [Blocked by Webin AI Ignore Guard] ${neg.rawLine.trim()}`
          }
        });
      }
    }
    ignoreFiles.push({
      fileName: spec.ignoreFile,
      toolName: spec.toolName,
      isAiTool: spec.isAiTool,
      exists,
      filePath: absPath,
      ruleCount,
      dangerousNegationCount
    });
  }
  const configuredEnforced = options.enforcedIgnoreFiles && options.enforcedIgnoreFiles.length > 0 ? [...options.enforcedIgnoreFiles] : [...DEFAULT_ENFORCED_AI_IGNORES];
  const enforcedSet = new Set(configuredEnforced);
  for (const ig of ignoreFiles) {
    if (ig.isAiTool && ig.exists) {
      enforcedSet.add(ig.fileName);
    }
  }
  const enforcedAiIgnores = Array.from(enforcedSet);
  const gitMatcher = matchers.get(".gitignore");
  const hasGitOrGitignore = fs.existsSync(path2.join(workspaceRoot, ".git")) || matchers.has(".gitignore");
  const sensitiveFiles = [];
  const templateFiles = [];
  const noiseEntries = [];
  const maxDepth = 6;
  const maxVisitedEntries = 12e3;
  let visitedEntries = 0;
  function walk(dirAbs, relDir, depth) {
    if (depth > maxDepth || visitedEntries > maxVisitedEntries) {
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      visitedEntries += 1;
      if (visitedEntries > maxVisitedEntries) {
        return;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const name = entry.name;
      const absPath = path2.join(dirAbs, name);
      const relPath = relDir ? `${relDir}/${name}` : name;
      if (entry.isDirectory()) {
        if (ALWAYS_SKIP_DIRS.has(name)) {
          continue;
        }
        if (NOISE_DIR_NAMES.has(name)) {
          const missingFrom = enforcedAiIgnores.filter((ig) => {
            const m = matchers.get(ig);
            return !m || !m.ignores(relPath, true);
          });
          if (missingFrom.length > 0) {
            const { bytes, capped } = measureDirectoryBytes(absPath);
            if (bytes >= noiseMinBytes) {
              noiseEntries.push({
                relPath: `${relPath}/`,
                filePath: absPath,
                isDirectory: true,
                bytes,
                bytesCapped: capped,
                estimatedTokens: Math.max(1, Math.round(bytes / 4)),
                suggestedPattern: depth === 0 ? `${name}/` : `${relPath}/`,
                missingFrom
              });
            }
          }
          continue;
        }
        walk(absPath, relPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const sensitive = classifySensitiveFile(relPath);
      if (sensitive) {
        sensitiveFiles.push({ absPath, relPath, meta: sensitive });
      }
      if (isTrackedConfigOrTemplateFile(relPath)) {
        templateFiles.push({ absPath, relPath });
      }
      const lowerName = name.toLowerCase();
      const matchedNoiseExt = NOISE_FILE_EXTS.find((ext) => lowerName.endsWith(ext.suffix));
      if (matchedNoiseExt) {
        const missingFrom = enforcedAiIgnores.filter((ig) => {
          const m = matchers.get(ig);
          return !m || !m.ignores(relPath, false);
        });
        if (missingFrom.length > 0) {
          try {
            const size = fs.statSync(absPath).size;
            if (size >= noiseMinBytes) {
              noiseEntries.push({
                relPath,
                filePath: absPath,
                isDirectory: false,
                bytes: size,
                bytesCapped: false,
                estimatedTokens: Math.max(1, Math.round(size / matchedNoiseExt.bytesPerToken)),
                suggestedPattern: matchedNoiseExt.pattern,
                missingFrom
              });
            }
          } catch {
          }
        }
      }
    }
  }
  walk(workspaceRoot, "", 0);
  const secretExposures = [];
  for (const sf of sensitiveFiles) {
    const gitIgnored = gitMatcher ? gitMatcher.ignores(sf.relPath, false) : false;
    const exposedAiTools = [];
    const protectedAiTools = [];
    const enforcedGaps = [];
    for (const spec of AI_TOOL_SPECS) {
      if (!spec.isAiTool) {
        continue;
      }
      const m = matchers.get(spec.ignoreFile);
      const isProtected = Boolean(m && m.ignores(sf.relPath, false));
      const label = `${spec.toolName} (${spec.ignoreFile})`;
      if (isProtected) {
        protectedAiTools.push(label);
      } else {
        exposedAiTools.push(label);
        if (enforcedSet.has(spec.ignoreFile)) {
          enforcedGaps.push(spec.ignoreFile);
        }
      }
    }
    let exposureSeverity = "clean";
    if (enforcedGaps.length > 0) {
      exposureSeverity = !gitIgnored || sf.meta.highRisk ? "critical" : "high";
      const gitNote = gitIgnored ? "Ignored by .gitignore only \u2014 AI agents can still read/index gitignored local secrets unless blocked in AI ignore files." : "NOT ignored by .gitignore either (risk of both Git commit leak and AI IDE indexing)!";
      findings.push({
        ruleId: "AIG-001",
        severity: exposureSeverity,
        category: "secret-exposure",
        filePath: sf.absPath,
        relPath: sf.relPath,
        span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
        message: `Unprotected secret file "${sf.relPath}" (${sf.meta.category}) is missing from ${enforcedGaps.join(", ")}. Exposed to: ${exposedAiTools.join(", ")}. ${gitNote}`,
        remediation: `Add "${sf.meta.recommendedPattern}" to ${enforcedGaps.join(" and ")}${!gitIgnored && hasGitOrGitignore ? " (and .gitignore)" : ""}.`,
        matchedPreview: sf.relPath,
        exposedTo: exposedAiTools,
        protectedBy: protectedAiTools,
        suggestedPattern: sf.meta.recommendedPattern,
        quickFix: {
          kind: "harden_ignores",
          title: "Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore"
        }
      });
    } else if (hasGitOrGitignore && !gitIgnored) {
      exposureSeverity = sf.meta.highRisk ? "critical" : "high";
      findings.push({
        ruleId: "AIG-001",
        severity: exposureSeverity,
        category: "secret-exposure",
        filePath: sf.absPath,
        relPath: sf.relPath,
        span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
        message: `Secret file "${sf.relPath}" (${sf.meta.category}) is blocked in AI ignore files, but is NOT listed in .gitignore (risk of accidental git commit).`,
        remediation: `Add "${sf.meta.recommendedPattern}" to .gitignore.`,
        matchedPreview: sf.relPath,
        exposedTo: ["Git (.gitignore)"],
        protectedBy: protectedAiTools,
        suggestedPattern: sf.meta.recommendedPattern,
        quickFix: {
          kind: "harden_ignores",
          title: "Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore"
        }
      });
    }
    secretExposures.push({
      filePath: sf.absPath,
      relPath: sf.relPath,
      category: sf.meta.category,
      gitIgnored,
      exposedAiTools,
      protectedAiTools,
      enforcedGaps,
      severity: exposureSeverity
    });
  }
  const scannedTemplateFiles = [];
  const aig002LinesByFile = /* @__PURE__ */ new Map();
  for (const tf of templateFiles) {
    const content = readTextWithOverrides(tf.absPath, normalizedOverrides);
    if (content === null) {
      continue;
    }
    scannedTemplateFiles.push(tf.relPath);
    const matches = scanContentForSecrets(content, tf.absPath);
    const lineSet = /* @__PURE__ */ new Set();
    for (const m of matches) {
      lineSet.add(m.span.line);
      findings.push({
        ruleId: "AIG-002",
        severity: "critical",
        category: "hardcoded-secret",
        filePath: tf.absPath,
        relPath: tf.relPath,
        span: m.span,
        message: `Hardcoded ${m.label} detected in tracked file "${tf.relPath}" (${m.redactedPreview}).`,
        remediation: `Replace the live secret with placeholder "${m.replacement}" and rotate the exposed credential immediately.`,
        matchedPreview: m.redactedPreview,
        secretType: m.label,
        quickFix: {
          kind: "replace_span",
          title: `Webin AI Ignore Guard: Redact ${m.label} to placeholder`,
          replacement: m.replacement
        }
      });
    }
    if (lineSet.size > 0) {
      aig002LinesByFile.set(tf.absPath, lineSet);
    }
  }
  let totalBloatBytes = 0;
  let totalEstimatedWastedTokens = 0;
  for (const entry of noiseEntries) {
    totalBloatBytes += entry.bytes;
    totalEstimatedWastedTokens += entry.estimatedTokens;
    const sizeText = `${entry.bytesCapped ? ">=" : ""}${formatBytes(entry.bytes)}`;
    const tokenText = `~${entry.estimatedTokens.toLocaleString()} tokens`;
    findings.push({
      ruleId: "AIG-003",
      severity: "medium",
      category: "indexing-bloat",
      filePath: entry.filePath,
      relPath: entry.relPath,
      span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
      message: `AI indexing bloat: "${entry.relPath}" (${sizeText}, ${tokenText}) is missing from ${entry.missingFrom.join(", ")}.`,
      remediation: `Add "${entry.suggestedPattern}" to ${entry.missingFrom.join(" and ")} to speed up AI indexing and reduce context noise.`,
      matchedPreview: `${entry.relPath} (${sizeText})`,
      bloatBytes: entry.bytes,
      estimatedWastedTokens: entry.estimatedTokens,
      suggestedPattern: entry.suggestedPattern,
      quickFix: {
        kind: "harden_ignores",
        title: "Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore"
      }
    });
  }
  const envDrift = {
    envKeyCount: 0,
    templateKeyCount: 0,
    missingFromTemplate: [],
    suspiciousTemplateKeys: []
  };
  if (checkEnvDrift) {
    const envCandidates = [".env", ".env.local"];
    const templateCandidates = [".env.example", ".env.sample", ".env.template"];
    let envPath;
    let envContent = null;
    for (const c of envCandidates) {
      const p = path2.join(workspaceRoot, c);
      const txt = readTextWithOverrides(p, normalizedOverrides);
      if (txt !== null) {
        envPath = p;
        envContent = txt;
        envDrift.envFile = c;
        break;
      }
    }
    let tplPath;
    let tplContent = null;
    for (const c of templateCandidates) {
      const p = path2.join(workspaceRoot, c);
      const txt = readTextWithOverrides(p, normalizedOverrides);
      if (txt !== null) {
        tplPath = p;
        tplContent = txt;
        envDrift.templateFile = c;
        break;
      }
    }
    const templateEntries = tplContent !== null ? parseEnvTemplateEntries(tplContent) : [];
    const templateKeySet = new Set(templateEntries.map((e) => e.key));
    envDrift.templateKeyCount = templateKeySet.size;
    if (envContent !== null && envPath) {
      const envKeys = parseEnvKeyNamesOnly(envContent);
      envDrift.envKeyCount = envKeys.length;
      if (tplPath && envDrift.templateFile) {
        const missing = envKeys.filter((k) => !templateKeySet.has(k));
        envDrift.missingFromTemplate = missing;
        if (missing.length > 0) {
          const previewList = missing.length <= 6 ? missing.join(", ") : `${missing.slice(0, 6).join(", ")} (+${missing.length - 6} more)`;
          findings.push({
            ruleId: "AIG-005",
            severity: "low",
            category: "env-drift",
            filePath: tplPath,
            relPath: envDrift.templateFile,
            span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
            message: `Env template drift: ${missing.length} key(s) in ${envDrift.envFile} are missing from ${envDrift.templateFile}: ${previewList}.`,
            remediation: `Document missing key names (${previewList}) as placeholders in ${envDrift.templateFile}.`,
            matchedPreview: previewList,
            missingEnvKeys: missing,
            quickFix: {
              kind: "sync_env_example",
              title: `Webin AI Ignore Guard: Append ${missing.length} missing key placeholder(s) to ${envDrift.templateFile}`,
              targetFile: tplPath,
              missingKeys: missing
            }
          });
        }
      } else if (envKeys.length > 0) {
        envDrift.missingFromTemplate = envKeys;
        findings.push({
          ruleId: "AIG-005",
          severity: "info",
          category: "env-drift",
          filePath: envPath,
          relPath: envDrift.envFile,
          span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
          message: `No .env.example template found for ${envDrift.envFile} (${envKeys.length} key(s) undocumented for teammates & CI).`,
          remediation: `Create a placeholder-only .env.example containing the key names without live values.`,
          matchedPreview: `${envKeys.length} key(s) in ${envDrift.envFile}`,
          missingEnvKeys: envKeys,
          quickFix: {
            kind: "sync_env_example",
            title: `Webin AI Ignore Guard: Create .env.example with ${envKeys.length} placeholder key(s)`,
            targetFile: path2.join(workspaceRoot, ".env.example"),
            missingKeys: envKeys
          }
        });
      }
    }
    if (tplPath && envDrift.templateFile) {
      const alreadyFlagged = aig002LinesByFile.get(tplPath) ?? /* @__PURE__ */ new Set();
      for (const entry of templateEntries) {
        if (alreadyFlagged.has(entry.lineIndex)) {
          continue;
        }
        if (isSuspiciousTemplateSecretValue(entry.key, entry.value)) {
          envDrift.suspiciousTemplateKeys.push(entry.key);
          const redacted = redactSecret(entry.value);
          const placeholder = `YOUR_${entry.key}_HERE`;
          findings.push({
            ruleId: "AIG-005",
            severity: "low",
            category: "env-drift",
            filePath: tplPath,
            relPath: envDrift.templateFile,
            span: {
              line: entry.lineIndex,
              character: entry.valueStartCol,
              endLine: entry.lineIndex,
              endCharacter: entry.valueEndCol
            },
            message: `Suspicious non-placeholder value for sensitive key "${entry.key}" in ${envDrift.templateFile} (${redacted}).`,
            remediation: `Replace "${entry.key}" value in ${envDrift.templateFile} with "${placeholder}".`,
            matchedPreview: `${entry.key}=${redacted}`,
            quickFix: {
              kind: "replace_span",
              title: `Webin AI Ignore Guard: Redact "${entry.key}" value to placeholder`,
              replacement: placeholder
            }
          });
        }
      }
    }
  }
  findings.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const ruleDiff = a.ruleId.localeCompare(b.ruleId);
    if (ruleDiff !== 0) return ruleDiff;
    const pathDiff = a.relPath.localeCompare(b.relPath);
    if (pathDiff !== 0) return pathDiff;
    return a.span.line - b.span.line;
  });
  const { score, grade, counts } = computeSecurityScore(findings);
  return {
    workspaceRoot,
    scannedAt: (/* @__PURE__ */ new Date()).toISOString(),
    toolVersion: TOOL_VERSION,
    score,
    grade,
    counts,
    ignoreFiles,
    secretExposures,
    noiseBloat: noiseEntries,
    totalBloatBytes,
    totalEstimatedWastedTokens,
    envDrift,
    scannedTemplateFiles,
    findings
  };
}

// src/hardener.ts
import * as fs2 from "node:fs";
import * as path3 from "node:path";
var BASELINE_SECRET_IGNORE_PATTERNS = [
  ".env",
  ".env.*",
  "!.env.example",
  "!.env.sample",
  "!.env.template",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "id_rsa",
  "id_ed25519",
  "*service-account*.json",
  "*firebase-adminsdk*.json",
  "credentials.json",
  "secrets.yaml",
  "secrets.yml",
  "kubeconfig",
  "*.sqlite",
  "*.db",
  ".npmrc",
  ".pypirc",
  ".netrc"
];
var BASELINE_NOISE_IGNORE_PATTERNS = [
  "dist/",
  "build/",
  ".next/",
  "out/",
  "coverage/",
  "vendor/",
  "target/",
  "*.min.js",
  "*.map",
  "*.log"
];
function mergeIgnoreContent(options) {
  const { existingContent, patternsToEnsure } = options;
  const eol = existingContent.includes("\r\n") ? "\r\n" : "\n";
  const existingLines = existingContent.length > 0 ? existingContent.split(/\r?\n/) : [];
  const existingNormalizedSet = new Set(
    existingLines.map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"))
  );
  const uniqueRequested = [];
  const seenReq = /* @__PURE__ */ new Set();
  for (const raw of patternsToEnsure) {
    const p = raw.trim();
    if (!p || seenReq.has(p)) {
      continue;
    }
    seenReq.add(p);
    uniqueRequested.push(p);
  }
  const addedPatterns = uniqueRequested.filter((p) => !existingNormalizedSet.has(p));
  if (addedPatterns.length === 0) {
    return { nextContent: existingContent, addedPatterns: [] };
  }
  const startIdx = existingLines.findIndex((l) => l.trim() === MANAGED_BLOCK_START);
  const endIdx = existingLines.findIndex(
    (l, idx) => idx > startIdx && l.trim() === MANAGED_BLOCK_END
  );
  if (startIdx >= 0 && endIdx > startIdx) {
    const updatedLines = [
      ...existingLines.slice(0, endIdx),
      ...addedPatterns,
      ...existingLines.slice(endIdx)
    ];
    let next = updatedLines.join(eol);
    if (!next.endsWith(eol)) {
      next += eol;
    }
    return { nextContent: next, addedPatterns };
  }
  const blockLines = [
    MANAGED_BLOCK_START,
    ...addedPatterns,
    MANAGED_BLOCK_END
  ];
  if (existingContent.trim().length === 0) {
    const header = options.fileHeaderComment ? [options.fileHeaderComment, ""] : [];
    return {
      nextContent: [...header, ...blockLines, ""].join(eol),
      addedPatterns
    };
  }
  const trimmedEnd = existingContent.replace(/(?:\r?\n)+$/, "");
  const nextContent = `${trimmedEnd}${eol}${eol}${blockLines.join(eol)}${eol}`;
  return { nextContent, addedPatterns };
}
function redactSecretsInFileContent(content, filePath) {
  const matches = scanContentForSecrets(content, filePath);
  if (matches.length === 0) {
    return { nextContent: content, redactedCount: 0 };
  }
  const lines = content.split(/\r?\n/);
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const byLine = /* @__PURE__ */ new Map();
  for (const m of matches) {
    const arr = byLine.get(m.span.line) ?? [];
    arr.push(m);
    byLine.set(m.span.line, arr);
  }
  let redactedCount = 0;
  for (const [lineIdx, lineMatches] of byLine.entries()) {
    let line = lines[lineIdx];
    const sorted = [...lineMatches].sort((a, b) => b.span.character - a.span.character);
    for (const m of sorted) {
      line = line.slice(0, m.span.character) + m.replacement + line.slice(m.span.endCharacter);
      redactedCount += 1;
    }
    lines[lineIdx] = line;
  }
  return { nextContent: lines.join(eol), redactedCount };
}
function appendMissingEnvKeys(templateFilePath, missingKeys) {
  if (missingKeys.length === 0) {
    return [];
  }
  const existing = fs2.existsSync(templateFilePath) ? fs2.readFileSync(templateFilePath, "utf8") : "# Environment variable template (placeholders only \u2014 never commit live secrets)\n";
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const existingKeys = /* @__PURE__ */ new Set();
  for (const line of existing.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) existingKeys.add(m[1]);
  }
  const toAppend = missingKeys.filter((k) => !existingKeys.has(k));
  if (toAppend.length === 0) {
    return [];
  }
  const linesToAdd = toAppend.map((key) => `${key}=YOUR_${key}_HERE`);
  const trimmed = existing.replace(/(?:\r?\n)+$/, "");
  const next = `${trimmed}${eol}${eol}# Added by Webin AI Ignore Guard (placeholders only)${eol}${linesToAdd.join(eol)}${eol}`;
  fs2.writeFileSync(templateFilePath, next, "utf8");
  return toAppend;
}
function hardenWorkspace(workspaceRoot, options = {}) {
  const absRoot = path3.resolve(workspaceRoot);
  const audit = options.auditResult ?? scanWorkspace(absRoot);
  const commentedNegations = [];
  if (options.commentOutDangerousNegations) {
    for (const ig of audit.ignoreFiles) {
      if (!ig.exists || ig.dangerousNegationCount === 0 || !fs2.existsSync(ig.filePath)) {
        continue;
      }
      const raw = fs2.readFileSync(ig.filePath, "utf8");
      const eol = raw.includes("\r\n") ? "\r\n" : "\n";
      const dangerous = detectDangerousNegations(raw);
      if (dangerous.length === 0) continue;
      const lines = raw.split(/\r?\n/);
      for (const neg of dangerous) {
        lines[neg.lineIndex] = `# [Blocked by Webin AI Ignore Guard] ${neg.rawLine.trim()}`;
      }
      fs2.writeFileSync(ig.filePath, lines.join(eol), "utf8");
      commentedNegations.push({
        filePath: ig.filePath,
        relPath: ig.fileName,
        count: dangerous.length
      });
    }
  }
  const targets = /* @__PURE__ */ new Set();
  if (options.syncAllFiveAiIgnores) {
    for (const f of ALL_AI_IGNORE_FILES) {
      targets.add(f);
    }
  } else if (options.targetIgnoreFiles && options.targetIgnoreFiles.length > 0) {
    for (const f of options.targetIgnoreFiles) {
      targets.add(f);
    }
  } else {
    for (const f of DEFAULT_ENFORCED_AI_IGNORES) {
      targets.add(f);
    }
    for (const ig of audit.ignoreFiles) {
      if (ig.isAiTool && ig.exists) {
        targets.add(ig.fileName);
      }
    }
  }
  const patterns = [...BASELINE_SECRET_IGNORE_PATTERNS];
  for (const finding of audit.findings) {
    if (finding.ruleId === "AIG-001" && finding.suggestedPattern) {
      patterns.push(finding.suggestedPattern);
    }
  }
  for (const noise of audit.noiseBloat) {
    patterns.push(noise.suggestedPattern);
  }
  for (const baseNoise of BASELINE_NOISE_IGNORE_PATTERNS) {
    patterns.push(baseNoise);
  }
  const changes = [];
  for (const fileName of targets) {
    const filePath = path3.join(absRoot, fileName);
    const existed = fs2.existsSync(filePath);
    const existingContent = existed ? fs2.readFileSync(filePath, "utf8") : "";
    const matcher = new GitIgnoreMatcher(existingContent);
    const neededPatterns = patterns.filter((pat) => {
      if (pat.startsWith("!")) {
        return !existingContent.split(/\r?\n/).some((l) => l.trim() === pat);
      }
      if (matcher.hasPatternText(pat)) {
        return false;
      }
      return true;
    });
    const { nextContent, addedPatterns } = mergeIgnoreContent({
      existingContent,
      patternsToEnsure: neededPatterns,
      fileHeaderComment: `# ${fileName} \u2014 Hardened by Webin AI Ignore & Env Leak Guard (100% local, zero telemetry)`
    });
    if (!existed || addedPatterns.length > 0) {
      fs2.writeFileSync(filePath, nextContent, "utf8");
      changes.push({
        filePath,
        relPath: fileName,
        created: !existed,
        addedPatterns,
        totalPatterns: new GitIgnoreMatcher(nextContent).rules.length
      });
    }
  }
  if (options.hardenGitignoreSecrets) {
    const gitignorePath = path3.join(absRoot, ".gitignore");
    const hasGitOrGitignore = fs2.existsSync(path3.join(absRoot, ".git")) || fs2.existsSync(gitignorePath);
    const ungitignoredSecrets = audit.secretExposures.filter((s) => !s.gitIgnored);
    if (hasGitOrGitignore && ungitignoredSecrets.length > 0) {
      const existed = fs2.existsSync(gitignorePath);
      const existingContent = existed ? fs2.readFileSync(gitignorePath, "utf8") : "";
      const secretPatternsToAdd = [];
      for (const f of audit.findings) {
        if (f.ruleId === "AIG-001" && f.suggestedPattern) {
          secretPatternsToAdd.push(f.suggestedPattern);
        }
      }
      if (secretPatternsToAdd.includes(".env.*")) {
        secretPatternsToAdd.push("!.env.example", "!.env.sample", "!.env.template");
      }
      const { nextContent, addedPatterns } = mergeIgnoreContent({
        existingContent,
        patternsToEnsure: secretPatternsToAdd
      });
      if (!existed || addedPatterns.length > 0) {
        fs2.writeFileSync(gitignorePath, nextContent, "utf8");
        changes.push({
          filePath: gitignorePath,
          relPath: ".gitignore",
          created: !existed,
          addedPatterns,
          totalPatterns: new GitIgnoreMatcher(nextContent).rules.length
        });
      }
    }
  }
  const redactedSecrets = [];
  if (options.redactTemplateSecrets) {
    const aig002Files = new Set(
      audit.findings.filter((f) => f.ruleId === "AIG-002").map((f) => f.filePath)
    );
    for (const filePath of aig002Files) {
      if (!fs2.existsSync(filePath)) continue;
      const content = fs2.readFileSync(filePath, "utf8");
      const { nextContent, redactedCount } = redactSecretsInFileContent(content, filePath);
      if (redactedCount > 0) {
        fs2.writeFileSync(filePath, nextContent, "utf8");
        redactedSecrets.push({
          filePath,
          relPath: path3.relative(absRoot, filePath).replace(/\\/g, "/"),
          count: redactedCount
        });
      }
    }
  }
  let syncedEnvExampleKeys = [];
  if (options.syncEnvExample && audit.envDrift.missingFromTemplate.length > 0) {
    const targetTemplate = path3.join(absRoot, audit.envDrift.templateFile ?? ".env.example");
    syncedEnvExampleKeys = appendMissingEnvKeys(
      targetTemplate,
      audit.envDrift.missingFromTemplate
    );
  }
  return {
    workspaceRoot: absRoot,
    changes,
    redactedSecrets,
    commentedNegations,
    syncedEnvExampleKeys
  };
}

// src/formatters.ts
var PR_COMMENT_MARKER = "<!-- webin-ai-ignore-guard-audit -->";
function toSarifLevel(severity) {
  switch (severity) {
    case "critical":
    case "high":
      return "error";
    case "medium":
      return "warning";
    default:
      return "note";
  }
}
function buildSarifReport(audit, options = {}) {
  const toolVersion = options.toolVersion ?? audit.toolVersion ?? TOOL_VERSION;
  const rules = RULE_DEFINITIONS.map((rule) => ({
    id: rule.code,
    name: rule.name,
    shortDescription: { text: rule.title },
    fullDescription: { text: rule.shortDescription },
    helpUri: rule.helpUri,
    defaultConfiguration: {
      level: toSarifLevel(rule.defaultSeverity)
    },
    properties: {
      category: rule.category,
      severity: rule.defaultSeverity
    }
  }));
  const results = audit.findings.map((finding) => {
    const safeMessage = redactSecretsInText(finding.message);
    const safeRemediation = redactSecretsInText(finding.remediation);
    const safePreview = redactSecretsInText(finding.matchedPreview);
    return {
      ruleId: finding.ruleId,
      level: toSarifLevel(finding.severity),
      message: {
        text: `${safeMessage} Remediation: ${safeRemediation}`
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: finding.relPath.replace(/\\/g, "/")
            },
            region: {
              startLine: finding.span.line + 1,
              startColumn: finding.span.character + 1,
              endLine: finding.span.endLine + 1,
              endColumn: Math.max(finding.span.endCharacter + 1, finding.span.character + 1)
            }
          }
        }
      ],
      properties: {
        severity: finding.severity,
        category: finding.category,
        preview: safePreview,
        ...finding.exposedTo ? { exposedTo: finding.exposedTo } : {},
        ...finding.bloatBytes !== void 0 ? { bloatBytes: finding.bloatBytes } : {},
        ...finding.estimatedWastedTokens !== void 0 ? { estimatedWastedTokens: finding.estimatedWastedTokens } : {}
      }
    };
  });
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: `${TOOL_NAME} (Webin Studio)`,
            version: toolVersion,
            informationUri: PRODUCT_PORTAL_URL,
            rules
          }
        },
        invocations: [
          {
            executionSuccessful: true,
            endTimeUtc: audit.scannedAt
          }
        ],
        results,
        properties: {
          score: audit.score,
          grade: audit.grade,
          counts: audit.counts,
          totalBloatBytes: audit.totalBloatBytes,
          totalEstimatedWastedTokens: audit.totalEstimatedWastedTokens,
          envDriftMissingKeyCount: audit.envDrift.missingFromTemplate.length
        }
      }
    ]
  };
  return JSON.stringify(sarif, null, 2);
}
function formatJsonReport(audit, fixResult) {
  const safePayload = {
    tool: TOOL_NAME,
    version: audit.toolVersion,
    scannedAt: audit.scannedAt,
    workspaceRoot: audit.workspaceRoot,
    score: audit.score,
    grade: audit.grade,
    counts: audit.counts,
    totalBloatBytes: audit.totalBloatBytes,
    totalEstimatedWastedTokens: audit.totalEstimatedWastedTokens,
    ignoreFiles: audit.ignoreFiles.map((ig) => ({
      fileName: ig.fileName,
      toolName: ig.toolName,
      exists: ig.exists,
      ruleCount: ig.ruleCount,
      dangerousNegationCount: ig.dangerousNegationCount
    })),
    secretExposures: audit.secretExposures.map((s) => ({
      relPath: s.relPath,
      category: s.category,
      gitIgnored: s.gitIgnored,
      exposedAiTools: s.exposedAiTools,
      protectedAiTools: s.protectedAiTools,
      enforcedGaps: s.enforcedGaps,
      severity: s.severity
    })),
    noiseBloat: audit.noiseBloat.map((n) => ({
      relPath: n.relPath,
      bytes: n.bytes,
      bytesCapped: n.bytesCapped,
      estimatedTokens: n.estimatedTokens,
      suggestedPattern: n.suggestedPattern,
      missingFrom: n.missingFrom
    })),
    envDrift: audit.envDrift,
    findings: audit.findings.map((f) => ({
      ruleId: f.ruleId,
      severity: f.severity,
      category: f.category,
      relPath: f.relPath,
      line: f.span.line + 1,
      column: f.span.character + 1,
      message: redactSecretsInText(f.message),
      remediation: redactSecretsInText(f.remediation),
      preview: redactSecretsInText(f.matchedPreview),
      ...f.exposedTo ? { exposedTo: f.exposedTo } : {}
    })),
    ...fixResult ? {
      fixesApplied: {
        hardenedFiles: fixResult.changes.map((c) => ({
          relPath: c.relPath,
          created: c.created,
          addedPatterns: c.addedPatterns
        })),
        redactedSecrets: fixResult.redactedSecrets.map((r) => ({
          relPath: r.relPath,
          count: r.count
        })),
        commentedNegations: fixResult.commentedNegations.map((n) => ({
          relPath: n.relPath,
          count: n.count
        })),
        syncedEnvExampleKeys: fixResult.syncedEnvExampleKeys
      }
    } : {}
  };
  return JSON.stringify(safePayload, null, 2);
}
function escapeMdCell(text) {
  return redactSecretsInText(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function buildMarkdownReport(audit) {
  const lines = [];
  const statusIcon = audit.counts.critical > 0 ? "\u{1F534}" : audit.counts.high > 0 ? "\u{1F7E0}" : audit.counts.medium > 0 ? "\u{1F7E1}" : "\u{1F7E2}";
  lines.push(PR_COMMENT_MARKER);
  lines.push(`# ${statusIcon} ${TOOL_NAME} \u2014 Security Audit Report`);
  lines.push("");
  lines.push(
    `**Security Score:** \`${audit.score}/100\` (**Grade ${audit.grade}**) \xB7 **Findings:** \`${audit.counts.total}\` (${audit.counts.critical} Critical \xB7 ${audit.counts.high} High \xB7 ${audit.counts.medium} Medium \xB7 ${audit.counts.low} Low \xB7 ${audit.counts.info} Info)`
  );
  lines.push(
    `**AI Indexing Bloat:** \`${formatBytes(audit.totalBloatBytes)}\` (est. \`~${audit.totalEstimatedWastedTokens.toLocaleString()} tokens\`) \xB7 **Scanned:** \`${audit.scannedAt}\``
  );
  lines.push("");
  lines.push("## AI IDE Ignore Coverage");
  lines.push("");
  lines.push("| Ignore File | AI Tool / Scope | Status | Rules | Dangerous Un-Ignores |");
  lines.push("| :--- | :--- | :--- | ---: | ---: |");
  for (const ig of audit.ignoreFiles) {
    const status = ig.exists ? "\u2705 Present" : "\u26A0\uFE0F Missing";
    const negs = ig.dangerousNegationCount > 0 ? `\u{1F6A8} ${ig.dangerousNegationCount}` : "0";
    lines.push(`| \`${ig.fileName}\` | ${ig.toolName} | ${status} | ${ig.ruleCount} | ${negs} |`);
  }
  lines.push("");
  lines.push("## Findings");
  lines.push("");
  if (audit.findings.length === 0) {
    lines.push("\u2705 **All checks passed with 0 findings.** Sensitive files, tracked configs, AI ignore rules, and `.env` templates are clean.");
  } else {
    lines.push("| Severity | Rule | File | Details | Remediation |");
    lines.push("| :--- | :--- | :--- | :--- | :--- |");
    for (const f of audit.findings.slice(0, 60)) {
      const loc = f.span.line > 0 ? `${f.relPath}:${f.span.line + 1}` : f.relPath;
      lines.push(
        `| **${f.severity.toUpperCase()}** | \`${f.ruleId}\` | \`${escapeMdCell(loc)}\` | ${escapeMdCell(f.message)} | ${escapeMdCell(f.remediation)} |`
      );
    }
    if (audit.findings.length > 60) {
      lines.push(`| ... | ... | ... | _+${audit.findings.length - 60} more finding(s) omitted_ | Run CLI locally or inspect SARIF |`);
    }
  }
  lines.push("");
  lines.push("---");
  lines.push(
    `Generated 100% locally with zero telemetry by **${TOOL_NAME} v${audit.toolVersion}** ([Webin Studio](${LINKS.productPortal}) \xB7 [VS Code Extension](${LINKS.vscodeMarketplace}) \xB7 [Lifetime Pro $29](${POLAR_CHECKOUT_URL})).`
  );
  lines.push("");
  return lines.join("\n");
}
function formatTerminalReport(audit, options = {}) {
  const color = Boolean(options.useColor);
  const c = {
    reset: color ? "\x1B[0m" : "",
    bold: color ? "\x1B[1m" : "",
    dim: color ? "\x1B[2m" : "",
    red: color ? "\x1B[31m" : "",
    yellow: color ? "\x1B[33m" : "",
    green: color ? "\x1B[32m" : "",
    cyan: color ? "\x1B[36m" : "",
    magenta: color ? "\x1B[35m" : ""
  };
  const sevColor = (sev) => {
    switch (sev) {
      case "critical":
        return c.red;
      case "high":
        return c.magenta;
      case "medium":
        return c.yellow;
      default:
        return c.cyan;
    }
  };
  const out = [];
  out.push("");
  out.push(`${c.bold}${c.cyan}${TOOL_NAME} v${audit.toolVersion}${c.reset} ${c.dim}(100% local \xB7 zero telemetry)${c.reset}`);
  out.push(`${c.dim}Target: ${audit.workspaceRoot}${c.reset}`);
  out.push("");
  const scoreColor = audit.score >= 90 ? c.green : audit.score >= 60 ? c.yellow : c.red;
  out.push(
    `  Score: ${c.bold}${scoreColor}${audit.score}/100 (Grade ${audit.grade})${c.reset}  |  Findings: ${c.bold}${audit.counts.total}${c.reset} (${audit.counts.critical}C / ${audit.counts.high}H / ${audit.counts.medium}M / ${audit.counts.low}L / ${audit.counts.info}I)`
  );
  if (audit.totalBloatBytes > 0) {
    out.push(
      `  AI Indexing Bloat: ${c.yellow}${formatBytes(audit.totalBloatBytes)}${c.reset} (~${audit.totalEstimatedWastedTokens.toLocaleString()} wasted tokens)`
    );
  }
  out.push("");
  out.push(`  ${c.bold}Ignore Coverage:${c.reset}`);
  const coverageLine = audit.ignoreFiles.map((ig) => `${ig.exists ? `${c.green}\u2713` : `${c.yellow}\u2717`}${c.reset} ${ig.fileName}`).join("  ");
  out.push(`    ${coverageLine}`);
  out.push("");
  if (options.fixResult) {
    const fx = options.fixResult;
    if (fx.changes.length > 0 || fx.redactedSecrets.length > 0 || fx.commentedNegations.length > 0 || fx.syncedEnvExampleKeys.length > 0) {
      out.push(`  ${c.bold}${c.green}Auto-Fixes Applied (--fix):${c.reset}`);
      for (const ch of fx.changes) {
        out.push(
          `    ${c.green}\u2713${c.reset} ${ch.created ? "Created" : "Hardened"} ${ch.relPath} (+${ch.addedPatterns.length} rule(s))`
        );
      }
      for (const rs of fx.redactedSecrets) {
        out.push(
          `    ${c.green}\u2713${c.reset} Redacted ${rs.count} hardcoded secret(s) in ${rs.relPath}`
        );
      }
      for (const cn of fx.commentedNegations) {
        out.push(
          `    ${c.green}\u2713${c.reset} Commented out ${cn.count} dangerous un-ignore rule(s) in ${cn.relPath}`
        );
      }
      if (fx.syncedEnvExampleKeys.length > 0) {
        out.push(
          `    ${c.green}\u2713${c.reset} Synced ${fx.syncedEnvExampleKeys.length} placeholder key(s) into .env.example`
        );
      }
      out.push("");
    }
  }
  if (audit.findings.length === 0) {
    out.push(`  ${c.green}${c.bold}\u2713 Clean!${c.reset} Zero AI leak risks, hardcoded secrets, or ignore gaps detected.`);
  } else {
    out.push(`  ${c.bold}Findings:${c.reset}`);
    for (const f of audit.findings) {
      const loc = f.span.line > 0 ? `${f.relPath}:${f.span.line + 1}` : f.relPath;
      out.push(
        `    ${sevColor(f.severity)}[${f.severity.toUpperCase()}]${c.reset} ${c.bold}${f.ruleId}${c.reset} ${loc}`
      );
      out.push(`      ${redactSecretsInText(f.message)}`);
      out.push(`      ${c.dim}Fix: ${redactSecretsInText(f.remediation)}${c.reset}`);
    }
  }
  out.push("");
  out.push(`${c.dim}  VS Code / Cursor Extension : ${LINKS.vscodeMarketplace}${c.reset}`);
  out.push(`${c.dim}  Lifetime Pro ($29 one-time): ${POLAR_CHECKOUT_URL}${c.reset}`);
  out.push("");
  return out.join("\n");
}

// src/license.ts
var DEFAULT_FREE_STATE = {
  tier: "free",
  status: "inactive"
};
function resolveCheckoutUrl(configuredUrl) {
  const trimmed = configuredUrl?.trim();
  if (!trimmed) {
    return POLAR_CHECKOUT_URL;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
  } catch {
  }
  return POLAR_CHECKOUT_URL;
}
function getTrialState(startedAtMs, nowMs = Date.now(), durationMs = TRIAL_DURATION_MS) {
  if (typeof startedAtMs !== "number" || !Number.isFinite(startedAtMs) || startedAtMs <= 0) {
    return {
      status: "not_started",
      daysRemaining: 0,
      isProActive: false,
      isExpiringSoon: false
    };
  }
  const expiresAtMs = startedAtMs + durationMs;
  const remainingMs = expiresAtMs - nowMs;
  if (remainingMs <= 0) {
    return {
      status: "expired",
      startedAtMs,
      expiresAtMs,
      daysRemaining: 0,
      isProActive: false,
      isExpiringSoon: false
    };
  }
  const clampedRemainingMs = Math.min(remainingMs, durationMs);
  const daysRemaining = Math.max(1, Math.ceil(clampedRemainingMs / DAY_MS));
  const isExpiringSoon = daysRemaining <= TRIAL_EXPIRING_SOON_DAYS;
  return {
    status: isExpiringSoon ? "expiring_soon" : "active",
    startedAtMs,
    expiresAtMs,
    daysRemaining,
    isProActive: true,
    isExpiringSoon
  };
}
function defaultFetch(input, init) {
  return globalThis.fetch(input, init);
}
function getProEntitlements(state, trialStartedAtMs, nowMs = Date.now()) {
  const isPaid = state.tier === "pro" && (state.status === "active" || state.status === "grace_offline");
  const trial = getTrialState(trialStartedAtMs, nowMs);
  const isTrial = !isPaid && trial.isProActive;
  const isPro = isPaid || isTrial;
  const source = isPaid ? "paid" : isTrial ? "trial" : "free";
  return {
    tier: isPro ? "pro" : "free",
    source,
    isPaid,
    isTrial,
    trial,
    sarifAndMarkdownExport: isPro,
    multiWorkspaceBulkHarden: isPro,
    teamIgnorePolicySync: isPro
  };
}
var PolarLicenseClient = class {
  storage;
  trialStorage;
  fetchImpl;
  now;
  gracePeriodMs;
  allowMockKeys;
  constructor(options) {
    this.storage = options.storage;
    this.trialStorage = options.trialStorage;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.now = options.now ?? (() => Date.now());
    this.gracePeriodMs = options.gracePeriodMs ?? OFFLINE_GRACE_PERIOD_MS;
    this.allowMockKeys = options.allowMockKeys ?? false;
  }
  async getState() {
    const saved = await this.storage.get();
    return saved ?? { ...DEFAULT_FREE_STATE };
  }
  async getTrialStartedAt() {
    if (!this.trialStorage) {
      return void 0;
    }
    return this.trialStorage.get();
  }
  async getTrialState() {
    const startedAt = await this.getTrialStartedAt();
    return getTrialState(startedAt, this.now());
  }
  /**
   * Starts the zero-card 14-day Pro trial once and never resets an existing timestamp.
   */
  async ensureAutoTrial() {
    if (!this.trialStorage) {
      return { started: false, trial: getTrialState(void 0, this.now()) };
    }
    const existing = await this.trialStorage.get();
    if (typeof existing === "number" && Number.isFinite(existing) && existing > 0) {
      return { started: false, trial: getTrialState(existing, this.now()) };
    }
    const startedAt = this.now();
    await this.trialStorage.set(startedAt);
    return { started: true, trial: getTrialState(startedAt, startedAt) };
  }
  async getEntitlements() {
    const [state, startedAt] = await Promise.all([this.getState(), this.getTrialStartedAt()]);
    return getProEntitlements(state, startedAt, this.now());
  }
  async activate(rawKey, instanceName) {
    const licenseKey = rawKey.trim();
    if (!licenseKey || licenseKey.length < 10) {
      return {
        ok: false,
        state: await this.getState(),
        message: `Please enter a valid Polar.sh license key (e.g. ${POLAR_LICENSE_CONFIG.keyPrefix}...).`
      };
    }
    if (this.allowMockKeys && (licenseKey.startsWith("WEBIN_AIGUARD_TEST_") || licenseKey.startsWith("WEBIN-PRO-TEST-"))) {
      const mockState = {
        tier: "pro",
        licenseKey,
        instanceId: `mock-inst-${licenseKey.slice(-6)}`,
        instanceName,
        customerEmail: "tester@webinstudio.co.kr",
        variantName: "Lifetime Pro ($29 one-time)",
        status: "active",
        lastValidatedAt: this.now(),
        expiresAt: null
      };
      await this.storage.set(mockState);
      return {
        ok: true,
        state: mockState,
        message: "Webin AI Ignore Guard Lifetime Pro activated (test mock mode)."
      };
    }
    try {
      const res = await this.fetchImpl(POLAR_LICENSE_CONFIG.validateEndpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          key: licenseKey,
          organization_id: POLAR_LICENSE_CONFIG.organizationId
        })
      });
      const payload = await res.json();
      const status = typeof payload.status === "string" ? payload.status : "";
      if (!res.ok || status !== "granted") {
        const detail = typeof payload.detail === "string" && payload.detail ? payload.detail : `Polar license validation failed (HTTP ${res.status}).`;
        return {
          ok: false,
          state: await this.getState(),
          message: detail
        };
      }
      const customer = payload.customer ?? {};
      const nextState = {
        tier: "pro",
        licenseKey: typeof payload.key === "string" ? payload.key : licenseKey,
        instanceId: typeof payload.id === "string" ? payload.id : `polar-${licenseKey.slice(-8)}`,
        instanceName,
        customerEmail: typeof customer.email === "string" ? customer.email : void 0,
        variantName: "Lifetime Pro (Polar)",
        status: "active",
        lastValidatedAt: this.now(),
        expiresAt: typeof payload.expires_at === "string" ? payload.expires_at : null
      };
      await this.storage.set(nextState);
      return {
        ok: true,
        state: nextState,
        message: "Webin AI Ignore Guard Lifetime Pro activated via Polar.sh."
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        state: await this.getState(),
        message: `Could not reach Polar License API: ${reason}`
      };
    }
  }
  async validateStored() {
    const current = await this.getState();
    if (!current.licenseKey || !current.instanceId) {
      return {
        ok: false,
        state: { ...DEFAULT_FREE_STATE },
        message: "No active license key stored."
      };
    }
    if (this.allowMockKeys && (current.licenseKey.startsWith("WEBIN_AIGUARD_TEST_") || current.licenseKey.startsWith("WEBIN-PRO-TEST-"))) {
      const refreshed = {
        ...current,
        tier: "pro",
        status: "active",
        lastValidatedAt: this.now()
      };
      await this.storage.set(refreshed);
      return { ok: true, state: refreshed, message: "Lifetime Pro license valid (test mock mode)." };
    }
    try {
      const res = await this.fetchImpl(POLAR_LICENSE_CONFIG.validateEndpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          key: current.licenseKey,
          organization_id: POLAR_LICENSE_CONFIG.organizationId
        })
      });
      const payload = await res.json();
      const status = typeof payload.status === "string" ? payload.status : "";
      if (res.ok && status === "granted") {
        const refreshed = {
          ...current,
          tier: "pro",
          status: "active",
          lastValidatedAt: this.now(),
          expiresAt: typeof payload.expires_at === "string" ? payload.expires_at : current.expiresAt
        };
        await this.storage.set(refreshed);
        return { ok: true, state: refreshed, message: "Lifetime Pro license validated via Polar.sh." };
      }
      const downgraded = {
        ...current,
        tier: "free",
        status: status === "revoked" || status === "disabled" ? "disabled" : "expired",
        lastValidatedAt: this.now()
      };
      await this.storage.set(downgraded);
      return {
        ok: false,
        state: downgraded,
        message: `Polar license is no longer active (${downgraded.status}).`
      };
    } catch {
      const elapsed = this.now() - (current.lastValidatedAt ?? 0);
      if (current.tier === "pro" && current.lastValidatedAt !== void 0 && elapsed >= 0 && elapsed <= this.gracePeriodMs) {
        const graceState = {
          ...current,
          tier: "pro",
          status: "grace_offline"
        };
        await this.storage.set(graceState);
        const daysLeft = Math.max(1, Math.ceil((this.gracePeriodMs - elapsed) / DAY_MS));
        return {
          ok: true,
          state: graceState,
          message: `Offline grace mode active (${daysLeft}d remaining).`
        };
      }
      const expiredGrace = {
        ...current,
        tier: "free",
        status: "expired"
      };
      await this.storage.set(expiredGrace);
      return {
        ok: false,
        state: expiredGrace,
        message: "Offline grace period expired. Connect to the internet to re-validate your Pro license."
      };
    }
  }
  async deactivate() {
    await this.storage.set({ ...DEFAULT_FREE_STATE });
    return {
      ok: true,
      state: { ...DEFAULT_FREE_STATE },
      message: "Pro license deactivated on this device."
    };
  }
};
export {
  AI_TOOL_SPECS,
  ALL_AI_IGNORE_FILES,
  BASELINE_NOISE_IGNORE_PATTERNS,
  BASELINE_SECRET_IGNORE_PATTERNS,
  DAY_MS,
  DEFAULT_ENFORCED_AI_IGNORES,
  EXTENSION_ID,
  GitIgnoreMatcher,
  LINKS,
  MANAGED_BLOCK_END,
  MANAGED_BLOCK_START,
  OFFLINE_GRACE_PERIOD_MS,
  POLAR_CHECKOUT_URL,
  POLAR_LICENSE_CONFIG,
  PRODUCT_PORTAL_URL,
  PRO_PRICING_LABEL,
  PR_COMMENT_MARKER,
  PolarLicenseClient,
  RULE_DEFINITIONS,
  SECRET_PATTERNS,
  SEVERITY_RANK,
  TOOL_NAME,
  TOOL_SHORT_NAME,
  TOOL_VERSION,
  TRIAL_DURATION_DAYS,
  TRIAL_DURATION_MS,
  TRIAL_EXPIRING_SOON_DAYS,
  VSCODE_MARKETPLACE_URL,
  appendMissingEnvKeys,
  buildMarkdownReport,
  buildSarifReport,
  classifySensitiveFile,
  computeSecurityScore,
  detectDangerousNegations,
  formatBytes,
  formatJsonReport,
  formatTerminalReport,
  getProEntitlements,
  getTrialState,
  hardenWorkspace,
  isIgnoreFile,
  isPlaceholderValue,
  isRelevantAuditFile,
  isSuspiciousTemplateSecretValue,
  isTrackedConfigOrTemplateFile,
  mergeIgnoreContent,
  normalizePosixPath,
  parseEnvKeyNamesOnly,
  parseEnvTemplateEntries,
  parseIgnoreRules,
  redactSecret,
  redactSecretsInFileContent,
  redactSecretsInText,
  resolveCheckoutUrl,
  scanContentForSecrets,
  scanWorkspace,
  shouldFailOn
};
