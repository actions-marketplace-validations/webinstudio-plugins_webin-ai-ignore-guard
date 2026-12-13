import * as fs from 'node:fs';
import * as path from 'node:path';
import { PRODUCT_PORTAL_URL, TOOL_VERSION } from './constants';
import {
  detectDangerousNegations,
  GitIgnoreMatcher,
  normalizePosixPath,
} from './gitignoreMatcher';
import {
  isSuspiciousTemplateSecretValue,
  parseEnvKeyNamesOnly,
  parseEnvTemplateEntries,
  redactSecret,
  scanContentForSecrets,
} from './secretScanner';
import {
  AiIgnoreFileName,
  AiToolSpec,
  AuditCounts,
  AuditFinding,
  AuditOptions,
  EnvDriftInfo,
  IgnoreFileAudit,
  IgnoreFileName,
  NoiseBloatEntry,
  RuleDefinition,
  SecretFileExposure,
  Severity,
  WorkspaceAuditResult,
} from './types';

export const AI_TOOL_SPECS: readonly AiToolSpec[] = [
  { ignoreFile: '.cursorignore', toolName: 'Cursor', isAiTool: true },
  { ignoreFile: '.claudeignore', toolName: 'Claude Code', isAiTool: true },
  { ignoreFile: '.aiignore', toolName: 'JetBrains AI / Generic AI', isAiTool: true },
  { ignoreFile: '.copilotignore', toolName: 'GitHub Copilot', isAiTool: true },
  { ignoreFile: '.windsurfignore', toolName: 'Windsurf', isAiTool: true },
  { ignoreFile: '.gitignore', toolName: 'Git', isAiTool: false },
];

export const ALL_AI_IGNORE_FILES: readonly AiIgnoreFileName[] = [
  '.cursorignore',
  '.claudeignore',
  '.aiignore',
  '.copilotignore',
  '.windsurfignore',
];

export const DEFAULT_ENFORCED_AI_IGNORES: readonly AiIgnoreFileName[] = [
  '.cursorignore',
  '.claudeignore',
];

export const SEVERITY_RANK: Record<Severity | 'none', number> = {
  none: 0,
  info: 1,
  low: 2,
  medium: 3,
  high: 4,
  critical: 5,
};

export const RULE_DEFINITIONS: readonly RuleDefinition[] = [
  {
    code: 'AIG-001',
    name: 'UnprotectedSecretFileExposedToAi',
    title: 'Unprotected secret file exposed to AI IDEs',
    shortDescription:
      'Sensitive files (.env, private keys, cloud service accounts, local DBs, auth rc files) are not blocked by AI ignore files (.cursorignore, .claudeignore, .aiignore, .copilotignore, .windsurfignore) or .gitignore.',
    defaultSeverity: 'critical',
    category: 'secret-exposure',
    helpUri: `${PRODUCT_PORTAL_URL}#aig-001`,
  },
  {
    code: 'AIG-002',
    name: 'HardcodedLiveSecretInTrackedConfig',
    title: 'Hardcoded live secret in tracked config or template file',
    shortDescription:
      'Detected a live API key, OAuth token, PEM private key, or database password embedded in a tracked template, CI workflow, container config, or README.',
    defaultSeverity: 'critical',
    category: 'hardcoded-secret',
    helpUri: `${PRODUCT_PORTAL_URL}#aig-002`,
  },
  {
    code: 'AIG-003',
    name: 'AiIndexingNoiseAndTokenBloat',
    title: 'AI indexing noise & token/speed bloat',
    shortDescription:
      'Heavy build outputs, vendor trees, logs, or raw data dumps are missing from AI ignore files, degrading AI indexing speed and wasting context tokens.',
    defaultSeverity: 'medium',
    category: 'indexing-bloat',
    helpUri: `${PRODUCT_PORTAL_URL}#aig-003`,
  },
  {
    code: 'AIG-004',
    name: 'DangerousUnignoreNegationRule',
    title: 'Dangerous negation / over-permissive un-ignore rule',
    shortDescription:
      'An ignore file contains a negation rule (e.g. !.env, !*.pem, !*secret*) that re-exposes secrets to AI coding agents or Git.',
    defaultSeverity: 'high',
    category: 'dangerous-negation',
    helpUri: `${PRODUCT_PORTAL_URL}#aig-004`,
  },
  {
    code: 'AIG-005',
    name: 'EnvTemplateDriftOrSuspiciousValue',
    title: '.env vs .env.example drift or undocumented keys',
    shortDescription:
      'Environment keys in .env are undocumented in .env.example, or .env.example contains a suspicious non-placeholder literal value.',
    defaultSeverity: 'low',
    category: 'env-drift',
    helpUri: `${PRODUCT_PORTAL_URL}#aig-005`,
  },
];

const ALWAYS_SKIP_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.pnpm-store',
  '.yarn',
]);

const NOISE_DIR_NAMES = new Set([
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'out',
  'coverage',
  'vendor',
  'target',
  '.turbo',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  'storybook-static',
  '.output',
]);

interface NoiseExtSpec {
  suffix: string;
  pattern: string;
  bytesPerToken: number;
}

const NOISE_FILE_EXTS: readonly NoiseExtSpec[] = [
  { suffix: '.min.js', pattern: '*.min.js', bytesPerToken: 4 },
  { suffix: '.min.css', pattern: '*.min.css', bytesPerToken: 4 },
  { suffix: '.js.map', pattern: '*.map', bytesPerToken: 4 },
  { suffix: '.css.map', pattern: '*.map', bytesPerToken: 4 },
  { suffix: '.map', pattern: '*.map', bytesPerToken: 4 },
  { suffix: '.csv', pattern: '*.csv', bytesPerToken: 4 },
  { suffix: '.parquet', pattern: '*.parquet', bytesPerToken: 12 },
  { suffix: '.log', pattern: '*.log', bytesPerToken: 4 },
  { suffix: '.sql', pattern: '*.sql', bytesPerToken: 4 },
  { suffix: '.dump', pattern: '*.dump', bytesPerToken: 4 },
];

const ENV_TEMPLATE_BASENAMES = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  '.env.schema',
  '.env.defaults',
]);

export interface SensitiveFileMatch {
  category: string;
  highRisk: boolean;
  recommendedPattern: string;
}

/**
 * Classifies whether a relative file path is a sensitive secret file that must be
 * protected from AI IDE indexing (AIG-001).
 */
export function classifySensitiveFile(relPath: string): SensitiveFileMatch | null {
  const posix = normalizePosixPath(relPath);
  const base = path.posix.basename(posix);
  const lowerBase = base.toLowerCase();
  const lowerPosix = posix.toLowerCase();

  // Never treat template files as live secret files
  if (ENV_TEMPLATE_BASENAMES.has(lowerBase)) {
    return null;
  }

  // .env files
  if (lowerBase === '.env') {
    return { category: 'Environment Secrets (.env)', highRisk: false, recommendedPattern: '.env' };
  }
  if (lowerBase.startsWith('.env.')) {
    const isProd = /prod|production|secret|live/.test(lowerBase);
    return {
      category: `Environment Secrets (${base})`,
      highRisk: isProd,
      recommendedPattern: '.env.*',
    };
  }

  // Private keys & certificates
  if (/\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(lowerBase)) {
    const ext = path.posix.extname(lowerBase);
    return {
      category: `Private Key / Certificate (*${ext})`,
      highRisk: true,
      recommendedPattern: `*${ext}`,
    };
  }

  // SSH private keys (exclude .pub)
  if (
    /^(?:id_rsa|id_ed25519|id_ecdsa|id_dsa)$/i.test(lowerBase) ||
    lowerBase.endsWith('.ppk')
  ) {
    return {
      category: 'SSH Private Key',
      highRisk: true,
      recommendedPattern: lowerBase.endsWith('.ppk') ? '*.ppk' : base,
    };
  }

  // Cloud service accounts & Firebase Admin SDK
  if (
    /.*service[-_]?account.*\.json$/i.test(lowerBase) ||
    /.*firebase[-_]?adminsdk.*\.json$/i.test(lowerBase) ||
    lowerBase === 'credentials.json' ||
    /^client_secret.*\.json$/i.test(lowerBase) ||
    lowerPosix.endsWith('.aws/credentials')
  ) {
    let pattern = base;
    if (/service[-_]?account/i.test(lowerBase)) {
      pattern = '*service-account*.json';
    } else if (/firebase[-_]?adminsdk/i.test(lowerBase)) {
      pattern = '*firebase-adminsdk*.json';
    } else if (/^client_secret/i.test(lowerBase)) {
      pattern = 'client_secret*.json';
    }
    return {
      category: 'Cloud / Service Account Credentials',
      highRisk: true,
      recommendedPattern: pattern,
    };
  }

  // Secret manifests & kubeconfig
  if (
    /^(?:secrets|vault)\.(?:ya?ml|json)$/i.test(lowerBase) ||
    lowerBase === 'kubeconfig' ||
    lowerBase.endsWith('.kubeconfig')
  ) {
    return {
      category: 'Cluster / Secret Manifest',
      highRisk: true,
      recommendedPattern: lowerBase.endsWith('.kubeconfig') ? '*.kubeconfig' : base,
    };
  }

  // Local databases
  if (/\.(?:sqlite|sqlite3|db)$/i.test(lowerBase)) {
    const ext = path.posix.extname(lowerBase);
    return {
      category: `Local Database (*${ext})`,
      highRisk: false,
      recommendedPattern: `*${ext}`,
    };
  }

  // Auth RC files
  if (/^\.(?:npmrc|pypirc|netrc|pgpass|htpasswd)$/i.test(lowerBase)) {
    return {
      category: `Registry / Auth Config (${base})`,
      highRisk: false,
      recommendedPattern: base,
    };
  }

  return null;
}

/**
 * Checks whether a relative path is a tracked config/template/workflow/README file
 * targeted for hardcoded live secret detection (AIG-002).
 */
export function isTrackedConfigOrTemplateFile(relPath: string): boolean {
  const posix = normalizePosixPath(relPath);
  const lowerPosix = posix.toLowerCase();
  const lowerBase = path.posix.basename(lowerPosix);

  if (
    lowerBase === '.env.example' ||
    lowerBase === '.env.sample' ||
    lowerBase === '.env.template' ||
    lowerBase === '.env.dist'
  ) {
    return true;
  }

  if (
    /^(?:docker-)?compose(?:\.[a-z0-9_-]+)?\.ya?ml$/.test(lowerBase) ||
    lowerBase === 'wrangler.toml' ||
    lowerBase === 'wrangler.json' ||
    lowerBase === 'wrangler.jsonc' ||
    lowerBase === 'vercel.json' ||
    lowerBase === 'netlify.toml' ||
    lowerBase === 'fly.toml' ||
    lowerBase === 'render.yaml' ||
    /^appsettings(?:\.[a-z0-9_-]+)?\.json$/.test(lowerBase) ||
    lowerBase === 'readme.md'
  ) {
    return true;
  }

  if (/^(?:.*\/)?\.github\/workflows\/[^/]+\.ya?ml$/.test(lowerPosix)) {
    return true;
  }

  return false;
}

/**
 * Checks whether a file path is an AI/Git ignore file managed by this extension.
 */
export function isIgnoreFile(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase();
  return AI_TOOL_SPECS.some((spec) => spec.ignoreFile === base);
}

/**
 * Checks whether editing/saving a given file should trigger a live VS Code re-audit.
 */
export function isRelevantAuditFile(filePath: string): boolean {
  if (isIgnoreFile(filePath)) {
    return true;
  }
  const base = path.basename(filePath);
  if (classifySensitiveFile(base) !== null) {
    return true;
  }
  const normalized = normalizePosixPath(filePath);
  return isTrackedConfigOrTemplateFile(normalized);
}

function readTextWithOverrides(
  absPath: string,
  overrides?: Map<string, string>,
  maxBytes = 1024 * 1024
): string | null {
  const normAbs = path.resolve(absPath);
  if (overrides) {
    const direct = overrides.get(normAbs) ?? overrides.get(normAbs.toLowerCase());
    if (direct !== undefined) {
      return direct;
    }
  }
  try {
    const stat = fs.statSync(normAbs);
    if (!stat.isFile() || stat.size > maxBytes) {
      return null;
    }
    return fs.readFileSync(normAbs, 'utf8');
  } catch {
    return null;
  }
}

function measureDirectoryBytes(
  dirPath: string,
  maxEntries = 4000
): { bytes: number; capped: boolean } {
  let bytes = 0;
  let seen = 0;
  let capped = false;
  const stack: string[] = [dirPath];

  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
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
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(full).size;
        } catch {
          // Ignore unreadable file
        }
      }
    }
  }

  return { bytes, capped };
}

export function formatBytes(bytes: number): string {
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

export function computeSecurityScore(findings: readonly AuditFinding[]): {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  counts: AuditCounts;
} {
  const counts: AuditCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    total: findings.length,
  };

  let penalty = 0;
  for (const f of findings) {
    counts[f.severity] += 1;
    switch (f.severity) {
      case 'critical':
        penalty += 25;
        break;
      case 'high':
        penalty += 15;
        break;
      case 'medium':
        penalty += 7;
        break;
      case 'low':
        penalty += 3;
        break;
      case 'info':
        penalty += 1;
        break;
    }
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade: 'A' | 'B' | 'C' | 'D' | 'F' =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

  return { score, grade, counts };
}

export function shouldFailOn(
  findings: readonly AuditFinding[],
  failOn: Severity | 'none' | string
): boolean {
  const level = (failOn || 'none').toLowerCase() as Severity | 'none';
  const threshold = SEVERITY_RANK[level] ?? 0;
  if (threshold <= 0) {
    return false;
  }
  return findings.some((f) => (SEVERITY_RANK[f.severity] ?? 0) >= threshold);
}

/**
 * Audits a workspace directory completely offline (0 network calls, 0 telemetry)
 * for AIG-001 through AIG-005.
 */
export function scanWorkspace(
  targetDir: string,
  options: AuditOptions = {}
): WorkspaceAuditResult {
  const workspaceRoot = path.resolve(targetDir);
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

  // Normalize override lookup map for Windows case-insensitivity
  let normalizedOverrides: Map<string, string> | undefined;
  if (overrides && overrides.size > 0) {
    normalizedOverrides = new Map<string, string>();
    for (const [k, v] of overrides.entries()) {
      const resolved = path.resolve(k);
      normalizedOverrides.set(resolved, v);
      normalizedOverrides.set(resolved.toLowerCase(), v);
    }
  }

  const findings: AuditFinding[] = [];
  const matchers = new Map<IgnoreFileName, GitIgnoreMatcher>();
  const ignoreFiles: IgnoreFileAudit[] = [];

  // 1. Parse all 6 ignore files & detect AIG-004 dangerous negations
  for (const spec of AI_TOOL_SPECS) {
    const absPath = path.join(workspaceRoot, spec.ignoreFile);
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
          ruleId: 'AIG-004',
          severity: 'high',
          category: 'dangerous-negation',
          filePath: absPath,
          relPath: spec.ignoreFile,
          span: neg.span,
          message: `Dangerous un-ignore rule "${neg.pattern}" in ${spec.ignoreFile}: ${neg.reason}`,
          remediation: `Remove or comment out "${neg.pattern}" in ${spec.ignoreFile} so secrets stay excluded.`,
          matchedPreview: neg.pattern,
          quickFix: {
            kind: 'replace_span',
            title: `Webin AI Ignore Guard: Comment out dangerous un-ignore rule "${neg.pattern}"`,
            replacement: `# [Blocked by Webin AI Ignore Guard] ${neg.rawLine.trim()}`,
          },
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
      dangerousNegationCount,
    });
  }

  // Enforced AI ignore files: configured defaults (e.g. .cursorignore, .claudeignore)
  // plus any other AI ignore file that ALREADY exists in this workspace
  const configuredEnforced: AiIgnoreFileName[] =
    options.enforcedIgnoreFiles && options.enforcedIgnoreFiles.length > 0
      ? [...options.enforcedIgnoreFiles]
      : [...DEFAULT_ENFORCED_AI_IGNORES];
  const enforcedSet = new Set<AiIgnoreFileName>(configuredEnforced);
  for (const ig of ignoreFiles) {
    if (ig.isAiTool && ig.exists) {
      enforcedSet.add(ig.fileName as AiIgnoreFileName);
    }
  }
  const enforcedAiIgnores = Array.from(enforcedSet);

  const gitMatcher = matchers.get('.gitignore');
  const hasGitOrGitignore =
    fs.existsSync(path.join(workspaceRoot, '.git')) || matchers.has('.gitignore');

  // 2. Walk workspace (fast, bounded depth, skips node_modules/.git)
  const sensitiveFiles: Array<{
    absPath: string;
    relPath: string;
    meta: SensitiveFileMatch;
  }> = [];
  const templateFiles: Array<{ absPath: string; relPath: string }> = [];
  const noiseEntries: NoiseBloatEntry[] = [];

  const maxDepth = 6;
  const maxVisitedEntries = 12000;
  let visitedEntries = 0;

  function walk(dirAbs: string, relDir: string, depth: number): void {
    if (depth > maxDepth || visitedEntries > maxVisitedEntries) {
      return;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }

    // Deterministic order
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
      const absPath = path.join(dirAbs, name);
      const relPath = relDir ? `${relDir}/${name}` : name;

      if (entry.isDirectory()) {
        if (ALWAYS_SKIP_DIRS.has(name)) {
          continue;
        }

        // Check if this is a heavy build/vendor/data noise directory (AIG-003)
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
                missingFrom,
              });
            }
          }
          // Do not recurse into build/vendor directories for secret/template scans
          continue;
        }

        walk(absPath, relPath, depth + 1);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      // Check AIG-001 sensitive file
      const sensitive = classifySensitiveFile(relPath);
      if (sensitive) {
        sensitiveFiles.push({ absPath, relPath, meta: sensitive });
      }

      // Check AIG-002 tracked config / template file
      if (isTrackedConfigOrTemplateFile(relPath)) {
        templateFiles.push({ absPath, relPath });
      }

      // Check AIG-003 heavy noise files (outside already-skipped build dirs)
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
                missingFrom,
              });
            }
          } catch {
            // Ignore unreadable stat
          }
        }
      }
    }
  }

  walk(workspaceRoot, '', 0);

  // 3. Evaluate AIG-001 (Secret File Exposure across AI tools & Git)
  const secretExposures: SecretFileExposure[] = [];

  for (const sf of sensitiveFiles) {
    const gitIgnored = gitMatcher ? gitMatcher.ignores(sf.relPath, false) : false;
    const exposedAiTools: string[] = [];
    const protectedAiTools: string[] = [];
    const enforcedGaps: AiIgnoreFileName[] = [];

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
        if (enforcedSet.has(spec.ignoreFile as AiIgnoreFileName)) {
          enforcedGaps.push(spec.ignoreFile as AiIgnoreFileName);
        }
      }
    }

    let exposureSeverity: 'critical' | 'high' | 'clean' = 'clean';

    if (enforcedGaps.length > 0) {
      exposureSeverity = !gitIgnored || sf.meta.highRisk ? 'critical' : 'high';

      const gitNote = gitIgnored
        ? 'Ignored by .gitignore only — AI agents can still read/index gitignored local secrets unless blocked in AI ignore files.'
        : 'NOT ignored by .gitignore either (risk of both Git commit leak and AI IDE indexing)!';

      findings.push({
        ruleId: 'AIG-001',
        severity: exposureSeverity,
        category: 'secret-exposure',
        filePath: sf.absPath,
        relPath: sf.relPath,
        span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
        message: `Unprotected secret file "${sf.relPath}" (${sf.meta.category}) is missing from ${enforcedGaps.join(', ')}. Exposed to: ${exposedAiTools.join(', ')}. ${gitNote}`,
        remediation: `Add "${sf.meta.recommendedPattern}" to ${enforcedGaps.join(' and ')}${!gitIgnored && hasGitOrGitignore ? ' (and .gitignore)' : ''}.`,
        matchedPreview: sf.relPath,
        exposedTo: exposedAiTools,
        protectedBy: protectedAiTools,
        suggestedPattern: sf.meta.recommendedPattern,
        quickFix: {
          kind: 'harden_ignores',
          title: 'Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore',
        },
      });
    } else if (hasGitOrGitignore && !gitIgnored) {
      // Protected from enforced AI IDEs, but still untracked/unignored in .gitignore!
      exposureSeverity = sf.meta.highRisk ? 'critical' : 'high';
      findings.push({
        ruleId: 'AIG-001',
        severity: exposureSeverity,
        category: 'secret-exposure',
        filePath: sf.absPath,
        relPath: sf.relPath,
        span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
        message: `Secret file "${sf.relPath}" (${sf.meta.category}) is blocked in AI ignore files, but is NOT listed in .gitignore (risk of accidental git commit).`,
        remediation: `Add "${sf.meta.recommendedPattern}" to .gitignore.`,
        matchedPreview: sf.relPath,
        exposedTo: ['Git (.gitignore)'],
        protectedBy: protectedAiTools,
        suggestedPattern: sf.meta.recommendedPattern,
        quickFix: {
          kind: 'harden_ignores',
          title: 'Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore',
        },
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
      severity: exposureSeverity,
    });
  }

  // 4. Evaluate AIG-002 (Hardcoded Live Secrets in Tracked Config / Template Files)
  const scannedTemplateFiles: string[] = [];
  const aig002LinesByFile = new Map<string, Set<number>>();

  for (const tf of templateFiles) {
    const content = readTextWithOverrides(tf.absPath, normalizedOverrides);
    if (content === null) {
      continue;
    }
    scannedTemplateFiles.push(tf.relPath);
    const matches = scanContentForSecrets(content, tf.absPath);
    const lineSet = new Set<number>();

    for (const m of matches) {
      lineSet.add(m.span.line);
      findings.push({
        ruleId: 'AIG-002',
        severity: 'critical',
        category: 'hardcoded-secret',
        filePath: tf.absPath,
        relPath: tf.relPath,
        span: m.span,
        message: `Hardcoded ${m.label} detected in tracked file "${tf.relPath}" (${m.redactedPreview}).`,
        remediation: `Replace the live secret with placeholder "${m.replacement}" and rotate the exposed credential immediately.`,
        matchedPreview: m.redactedPreview,
        secretType: m.label,
        quickFix: {
          kind: 'replace_span',
          title: `Webin AI Ignore Guard: Redact ${m.label} to placeholder`,
          replacement: m.replacement,
        },
      });
    }

    if (lineSet.size > 0) {
      aig002LinesByFile.set(tf.absPath, lineSet);
    }
  }

  // 5. Evaluate AIG-003 (AI Indexing Noise & Token/Speed Bloat)
  let totalBloatBytes = 0;
  let totalEstimatedWastedTokens = 0;

  for (const entry of noiseEntries) {
    totalBloatBytes += entry.bytes;
    totalEstimatedWastedTokens += entry.estimatedTokens;
    const sizeText = `${entry.bytesCapped ? '>=' : ''}${formatBytes(entry.bytes)}`;
    const tokenText = `~${entry.estimatedTokens.toLocaleString()} tokens`;

    findings.push({
      ruleId: 'AIG-003',
      severity: 'medium',
      category: 'indexing-bloat',
      filePath: entry.filePath,
      relPath: entry.relPath,
      span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
      message: `AI indexing bloat: "${entry.relPath}" (${sizeText}, ${tokenText}) is missing from ${entry.missingFrom.join(', ')}.`,
      remediation: `Add "${entry.suggestedPattern}" to ${entry.missingFrom.join(' and ')} to speed up AI indexing and reduce context noise.`,
      matchedPreview: `${entry.relPath} (${sizeText})`,
      bloatBytes: entry.bytes,
      estimatedWastedTokens: entry.estimatedTokens,
      suggestedPattern: entry.suggestedPattern,
      quickFix: {
        kind: 'harden_ignores',
        title: 'Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore',
      },
    });
  }

  // 6. Evaluate AIG-005 (.env vs .env.example Drift & Undocumented Keys)
  const envDrift: EnvDriftInfo = {
    envKeyCount: 0,
    templateKeyCount: 0,
    missingFromTemplate: [],
    suspiciousTemplateKeys: [],
  };

  if (checkEnvDrift) {
    const envCandidates = ['.env', '.env.local'];
    const templateCandidates = ['.env.example', '.env.sample', '.env.template'];

    let envPath: string | undefined;
    let envContent: string | null = null;
    for (const c of envCandidates) {
      const p = path.join(workspaceRoot, c);
      const txt = readTextWithOverrides(p, normalizedOverrides);
      if (txt !== null) {
        envPath = p;
        envContent = txt;
        envDrift.envFile = c;
        break;
      }
    }

    let tplPath: string | undefined;
    let tplContent: string | null = null;
    for (const c of templateCandidates) {
      const p = path.join(workspaceRoot, c);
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

    // 6a. Check undocumented keys in .env vs .env.example (KEY NAMES ONLY, NEVER VALUES!)
    if (envContent !== null && envPath) {
      const envKeys = parseEnvKeyNamesOnly(envContent);
      envDrift.envKeyCount = envKeys.length;

      if (tplPath && envDrift.templateFile) {
        const missing = envKeys.filter((k) => !templateKeySet.has(k));
        envDrift.missingFromTemplate = missing;
        if (missing.length > 0) {
          const previewList =
            missing.length <= 6
              ? missing.join(', ')
              : `${missing.slice(0, 6).join(', ')} (+${missing.length - 6} more)`;
          findings.push({
            ruleId: 'AIG-005',
            severity: 'low',
            category: 'env-drift',
            filePath: tplPath,
            relPath: envDrift.templateFile,
            span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
            message: `Env template drift: ${missing.length} key(s) in ${envDrift.envFile} are missing from ${envDrift.templateFile}: ${previewList}.`,
            remediation: `Document missing key names (${previewList}) as placeholders in ${envDrift.templateFile}.`,
            matchedPreview: previewList,
            missingEnvKeys: missing,
            quickFix: {
              kind: 'sync_env_example',
              title: `Webin AI Ignore Guard: Append ${missing.length} missing key placeholder(s) to ${envDrift.templateFile}`,
              targetFile: tplPath,
              missingKeys: missing,
            },
          });
        }
      } else if (envKeys.length > 0) {
        // .env exists with keys, but no .env.example exists at all
        envDrift.missingFromTemplate = envKeys;
        findings.push({
          ruleId: 'AIG-005',
          severity: 'info',
          category: 'env-drift',
          filePath: envPath,
          relPath: envDrift.envFile!,
          span: { line: 0, character: 0, endLine: 0, endCharacter: 0 },
          message: `No .env.example template found for ${envDrift.envFile} (${envKeys.length} key(s) undocumented for teammates & CI).`,
          remediation: `Create a placeholder-only .env.example containing the key names without live values.`,
          matchedPreview: `${envKeys.length} key(s) in ${envDrift.envFile}`,
          missingEnvKeys: envKeys,
          quickFix: {
            kind: 'sync_env_example',
            title: `Webin AI Ignore Guard: Create .env.example with ${envKeys.length} placeholder key(s)`,
            targetFile: path.join(workspaceRoot, '.env.example'),
            missingKeys: envKeys,
          },
        });
      }
    }

    // 6b. Check suspicious non-placeholder values in .env.example (not already caught by AIG-002)
    if (tplPath && envDrift.templateFile) {
      const alreadyFlagged = aig002LinesByFile.get(tplPath) ?? new Set<number>();
      for (const entry of templateEntries) {
        if (alreadyFlagged.has(entry.lineIndex)) {
          continue;
        }
        if (isSuspiciousTemplateSecretValue(entry.key, entry.value)) {
          envDrift.suspiciousTemplateKeys.push(entry.key);
          const redacted = redactSecret(entry.value);
          const placeholder = `YOUR_${entry.key}_HERE`;
          findings.push({
            ruleId: 'AIG-005',
            severity: 'low',
            category: 'env-drift',
            filePath: tplPath,
            relPath: envDrift.templateFile,
            span: {
              line: entry.lineIndex,
              character: entry.valueStartCol,
              endLine: entry.lineIndex,
              endCharacter: entry.valueEndCol,
            },
            message: `Suspicious non-placeholder value for sensitive key "${entry.key}" in ${envDrift.templateFile} (${redacted}).`,
            remediation: `Replace "${entry.key}" value in ${envDrift.templateFile} with "${placeholder}".`,
            matchedPreview: `${entry.key}=${redacted}`,
            quickFix: {
              kind: 'replace_span',
              title: `Webin AI Ignore Guard: Redact "${entry.key}" value to placeholder`,
              replacement: placeholder,
            },
          });
        }
      }
    }
  }

  // Deterministic sort: highest severity first, then ruleId, then file path & line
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
    scannedAt: new Date().toISOString(),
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
    findings,
  };
}
