import { TextSpan } from './types';

export interface ParsedIgnoreRule {
  rawLine: string;
  pattern: string;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  lineIndex: number;
  regex: RegExp;
}

export interface DangerousNegationMatch {
  lineIndex: number;
  rawLine: string;
  pattern: string;
  reason: string;
  span: TextSpan;
}

export function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegexSource(glob: string): string {
  let out = '';
  let i = 0;

  while (i < glob.length) {
    const ch = glob[i];

    // Escaped character
    if (ch === '\\' && i + 1 < glob.length) {
      out += escapeRegexChar(glob[i + 1]);
      i += 2;
      continue;
    }

    // Globstar **
    if (ch === '*' && glob[i + 1] === '*') {
      const prev = i > 0 ? glob[i - 1] : '';
      const next = glob[i + 2] ?? '';
      if (next === '/') {
        // **/ matches zero or more directories
        out += '(?:.*/)?';
        i += 3;
        continue;
      }
      if (prev === '/' && i + 2 === glob.length) {
        // /** at end matches anything inside
        out += '.*';
        i += 2;
        continue;
      }
      out += '.*';
      i += 2;
      continue;
    }

    if (ch === '*') {
      out += '[^/]*';
      i += 1;
      continue;
    }

    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }

    // Character class [...]
    if (ch === '[') {
      let j = i + 1;
      if (j < glob.length && (glob[j] === '!' || glob[j] === '^')) {
        j += 1;
      }
      if (j < glob.length && glob[j] === ']') {
        j += 1;
      }
      while (j < glob.length && glob[j] !== ']') {
        j += 1;
      }
      if (j < glob.length && glob[j] === ']') {
        let cls = glob.slice(i + 1, j);
        if (cls.startsWith('!')) {
          cls = '^' + cls.slice(1);
        }
        out += `[${cls}]`;
        i = j + 1;
        continue;
      }
      out += '\\[';
      i += 1;
      continue;
    }

    out += escapeRegexChar(ch);
    i += 1;
  }

  return out;
}

function trimUnescapedTrailingSpaces(line: string): string {
  let end = line.length;
  while (end > 0 && line[end - 1] === ' ') {
    // Check if preceded by odd number of backslashes
    let bs = 0;
    let k = end - 2;
    while (k >= 0 && line[k] === '\\') {
      bs += 1;
      k -= 1;
    }
    if (bs % 2 === 1) {
      break;
    }
    end -= 1;
  }
  return line.slice(0, end).replace(/\\ /g, ' ');
}

export class GitIgnoreMatcher {
  public readonly rules: ParsedIgnoreRule[];

  constructor(content: string) {
    this.rules = parseIgnoreRules(content);
  }

  /**
   * Returns true if `relPath` (POSIX relative path from workspace root) is ignored.
   */
  ignores(relPath: string, isDirectory = false): boolean {
    const cleanPath = normalizePosixPath(relPath);
    if (!cleanPath) {
      return false;
    }

    const segments = cleanPath.split('/');
    const parentPrefixes: string[] = [];
    for (let i = 1; i < segments.length; i++) {
      parentPrefixes.push(segments.slice(0, i).join('/'));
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
  hasPatternText(pattern: string): boolean {
    const norm = pattern.trim().replace(/^\/+/, '');
    return this.rules.some((r) => !r.negated && r.pattern.replace(/^\/+/, '') === norm);
  }
}

export function parseIgnoreRules(content: string): ParsedIgnoreRule[] {
  const rules: ParsedIgnoreRule[] = [];
  const lines = content.split(/\r?\n/);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const trimmedRight = trimUnescapedTrailingSpaces(rawLine);
    const leadingTrimmed = trimmedRight.trimStart();

    if (!leadingTrimmed || leadingTrimmed.startsWith('#')) {
      continue;
    }

    let pattern = leadingTrimmed;
    let negated = false;

    if (pattern.startsWith('\\#') || pattern.startsWith('\\!')) {
      pattern = pattern.slice(1);
    } else if (pattern.startsWith('!')) {
      negated = true;
      pattern = pattern.slice(1);
    }

    if (!pattern) {
      continue;
    }

    let dirOnly = false;
    if (pattern.endsWith('/')) {
      dirOnly = true;
      pattern = pattern.replace(/\/+$/, '');
    }

    if (!pattern) {
      continue;
    }

    let anchored = false;
    if (pattern.startsWith('/')) {
      anchored = true;
      pattern = pattern.replace(/^\/+/, '');
    } else if (pattern.includes('/')) {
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
        regex,
      });
    } catch {
      // Skip malformed regex patterns safely
    }
  }

  return rules;
}

const SAFE_NEGATION_PATTERNS: RegExp[] = [
  /^(?:\*\*\/)?\.env\.(?:example|sample|template|dist|schema|defaults)$/i,
  /^(?:\*\*\/)?\*\.env\.(?:example|sample|template|dist)$/i,
  /^(?:\*\*\/)?(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)\.pub$/i,
  /^(?:\*\*\/)?\*\.pub$/i,
];

interface DangerousNegationSpec {
  test: RegExp;
  reason: string;
}

const DANGEROUS_NEGATION_SPECS: DangerousNegationSpec[] = [
  {
    test: /^(?:\*\*\/)?\.env(?:\.\*|\*|\.(?:local|prod|production|dev|development|staging|stage|test|secret|secrets).*)?$/i,
    reason: 'Re-exposes .env secret files to Git or AI IDE indexing.',
  },
  {
    test: /^(?:\*\*\/)?(?:\*\.)?(?:pem|key|p12|pfx|jks|keystore)$/i,
    reason: 'Re-exposes private key or certificate files.',
  },
  {
    test: /^(?:\*\*\/)?(?:id_rsa|id_ed25519|id_ecdsa|id_dsa|.*\.ppk)$/i,
    reason: 'Re-exposes SSH private key material.',
  },
  {
    test: /(?:secret|credential|service[-_]?account|firebase[-_]?adminsdk|kubeconfig|private[-_]?key|vault\.ya?ml)/i,
    reason: 'Re-exposes credential, cloud service account, or secret configuration files.',
  },
  {
    test: /^(?:\*\*\/)?(?:\*\.)?(?:sqlite|sqlite3|db)$/i,
    reason: 'Re-exposes local database files that may contain PII or tokens.',
  },
  {
    test: /^(?:\*\*\/)?\.(?:npmrc|pypirc|netrc|pgpass|htpasswd)$/i,
    reason: 'Re-exposes package registry or authentication rc files.',
  },
  {
    test: /^(?:\*|\*\*|\.\*|\*\*\/\*)$/,
    reason: 'Over-permissive wildcard un-ignore re-exposes previously protected secret files.',
  },
];

/**
 * Scans an ignore file (.gitignore, .cursorignore, .claudeignore, etc.) for dangerous
 * negation rules (`!.env`, `!*.pem`, `!*secret*`, etc.) that accidentally un-ignore secrets.
 */
export function detectDangerousNegations(content: string): DangerousNegationMatch[] {
  const matches: DangerousNegationMatch[] = [];
  const lines = content.split(/\r?\n/);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('!') || trimmed.startsWith('!#')) {
      continue;
    }

    const target = trimmed
      .slice(1)
      .trim()
      .replace(/^\.\//, '')
      .replace(/^\/+/, '');
    if (!target) {
      continue;
    }

    if (SAFE_NEGATION_PATTERNS.some((safe) => safe.test(target))) {
      continue;
    }

    for (const spec of DANGEROUS_NEGATION_SPECS) {
      if (spec.test.test(target)) {
        const startChar = rawLine.indexOf('!');
        matches.push({
          lineIndex,
          rawLine,
          pattern: trimmed,
          reason: spec.reason,
          span: {
            line: lineIndex,
            character: Math.max(0, startChar),
            endLine: lineIndex,
            endCharacter: rawLine.length,
          },
        });
        break;
      }
    }
  }

  return matches;
}
