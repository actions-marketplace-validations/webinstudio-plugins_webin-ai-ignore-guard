import * as fs from 'node:fs';
import * as path from 'node:path';
import { MANAGED_BLOCK_END, MANAGED_BLOCK_START } from './constants';
import { detectDangerousNegations, GitIgnoreMatcher } from './gitignoreMatcher';
import { ALL_AI_IGNORE_FILES, DEFAULT_ENFORCED_AI_IGNORES, scanWorkspace } from './scanner';
import { scanContentForSecrets } from './secretScanner';
import { AiIgnoreFileName, HardenFileChange, HardenResult, WorkspaceAuditResult } from './types';

export const BASELINE_SECRET_IGNORE_PATTERNS: readonly string[] = [
  '.env',
  '.env.*',
  '!.env.example',
  '!.env.sample',
  '!.env.template',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  'id_rsa',
  'id_ed25519',
  '*service-account*.json',
  '*firebase-adminsdk*.json',
  'credentials.json',
  'secrets.yaml',
  'secrets.yml',
  'kubeconfig',
  '*.sqlite',
  '*.db',
  '.npmrc',
  '.pypirc',
  '.netrc',
];

export const BASELINE_NOISE_IGNORE_PATTERNS: readonly string[] = [
  'dist/',
  'build/',
  '.next/',
  'out/',
  'coverage/',
  'vendor/',
  'target/',
  '*.min.js',
  '*.map',
  '*.log',
];

export interface MergeIgnoreOptions {
  existingContent: string;
  patternsToEnsure: string[];
  /** Optional header comment above managed block when creating a fresh file */
  fileHeaderComment?: string;
}

/**
 * Cleanly merges missing ignore rules into an ignore file without wiping,
 * reordering, or modifying any of the user's existing lines!
 */
export function mergeIgnoreContent(options: MergeIgnoreOptions): {
  nextContent: string;
  addedPatterns: string[];
} {
  const { existingContent, patternsToEnsure } = options;
  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  const existingLines = existingContent.length > 0 ? existingContent.split(/\r?\n/) : [];
  const existingNormalizedSet = new Set(
    existingLines.map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith('#'))
  );

  // Deduplicate requested patterns while preserving order
  const uniqueRequested: string[] = [];
  const seenReq = new Set<string>();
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

  // If a managed block already exists, insert new patterns right before MANAGED_BLOCK_END
  const startIdx = existingLines.findIndex((l) => l.trim() === MANAGED_BLOCK_START);
  const endIdx = existingLines.findIndex(
    (l, idx) => idx > startIdx && l.trim() === MANAGED_BLOCK_END
  );

  if (startIdx >= 0 && endIdx > startIdx) {
    const updatedLines = [
      ...existingLines.slice(0, endIdx),
      ...addedPatterns,
      ...existingLines.slice(endIdx),
    ];
    let next = updatedLines.join(eol);
    if (!next.endsWith(eol)) {
      next += eol;
    }
    return { nextContent: next, addedPatterns };
  }

  // Otherwise append a clean managed block at the end of the file, preserving all user lines
  const blockLines = [
    MANAGED_BLOCK_START,
    ...addedPatterns,
    MANAGED_BLOCK_END,
  ];

  if (existingContent.trim().length === 0) {
    const header = options.fileHeaderComment
      ? [options.fileHeaderComment, '']
      : [];
    return {
      nextContent: [...header, ...blockLines, ''].join(eol),
      addedPatterns,
    };
  }

  const trimmedEnd = existingContent.replace(/(?:\r?\n)+$/, '');
  const nextContent = `${trimmedEnd}${eol}${eol}${blockLines.join(eol)}${eol}`;
  return { nextContent, addedPatterns };
}

export interface HardenWorkspaceOptions {
  /** Target AI ignore files to generate/harden (default: .cursorignore, .claudeignore + any existing AI ignore files) */
  targetIgnoreFiles?: AiIgnoreFileName[];
  /** Sync all 5 AI ignore files (.cursorignore, .claudeignore, .aiignore, .copilotignore, .windsurfignore) */
  syncAllFiveAiIgnores?: boolean;
  /** Also ensure detected secret files are protected in .gitignore (if .gitignore or .git exists) */
  hardenGitignoreSecrets?: boolean;
  /** Also redact hardcoded secrets (AIG-002) in tracked template/config files in place */
  redactTemplateSecrets?: boolean;
  /** Also comment out dangerous un-ignore rules (AIG-004) such as !.env or !*.pem */
  commentOutDangerousNegations?: boolean;
  /** Also append undocumented key placeholders from .env into .env.example (NEVER writes .env values!) */
  syncEnvExample?: boolean;
  /** Optional pre-computed audit result to reuse */
  auditResult?: WorkspaceAuditResult;
}

/**
 * Redacts all hardcoded live secrets (AIG-002) in a file's text using contextual placeholders.
 */
export function redactSecretsInFileContent(content: string, filePath: string): {
  nextContent: string;
  redactedCount: number;
} {
  const matches = scanContentForSecrets(content, filePath);
  if (matches.length === 0) {
    return { nextContent: content, redactedCount: 0 };
  }

  const lines = content.split(/\r?\n/);
  const eol = content.includes('\r\n') ? '\r\n' : '\n';

  // Group matches per line and apply right-to-left so earlier column offsets stay valid
  const byLine = new Map<number, typeof matches>();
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

/**
 * Appends undocumented key names as safe placeholders into `.env.example` (NEVER reads/writes `.env` values!).
 */
export function appendMissingEnvKeys(templateFilePath: string, missingKeys: string[]): string[] {
  if (missingKeys.length === 0) {
    return [];
  }
  const existing = fs.existsSync(templateFilePath)
    ? fs.readFileSync(templateFilePath, 'utf8')
    : '# Environment variable template (placeholders only — never commit live secrets)\n';
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';

  const existingKeys = new Set<string>();
  for (const line of existing.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) existingKeys.add(m[1]);
  }

  const toAppend = missingKeys.filter((k) => !existingKeys.has(k));
  if (toAppend.length === 0) {
    return [];
  }

  const linesToAdd = toAppend.map((key) => `${key}=YOUR_${key}_HERE`);
  const trimmed = existing.replace(/(?:\r?\n)+$/, '');
  const next = `${trimmed}${eol}${eol}# Added by Webin AI Ignore Guard (placeholders only)${eol}${linesToAdd.join(eol)}${eol}`;
  fs.writeFileSync(templateFilePath, next, 'utf8');
  return toAppend;
}

/**
 * Generates or hardens `.cursorignore` & `.claudeignore` (or all 5 AI ignore files in Team Policy Sync),
 * cleanly preserving all existing user rules and adding detected secret + noise patterns.
 */
export function hardenWorkspace(
  workspaceRoot: string,
  options: HardenWorkspaceOptions = {}
): HardenResult {
  const absRoot = path.resolve(workspaceRoot);
  const audit = options.auditResult ?? scanWorkspace(absRoot);

  // 0. Optionally comment out dangerous un-ignore negations (AIG-004) first
  const commentedNegations: HardenResult['commentedNegations'] = [];
  if (options.commentOutDangerousNegations) {
    for (const ig of audit.ignoreFiles) {
      if (!ig.exists || ig.dangerousNegationCount === 0 || !fs.existsSync(ig.filePath)) {
        continue;
      }
      const raw = fs.readFileSync(ig.filePath, 'utf8');
      const eol = raw.includes('\r\n') ? '\r\n' : '\n';
      const dangerous = detectDangerousNegations(raw);
      if (dangerous.length === 0) continue;
      const lines = raw.split(/\r?\n/);
      for (const neg of dangerous) {
        lines[neg.lineIndex] = `# [Blocked by Webin AI Ignore Guard] ${neg.rawLine.trim()}`;
      }
      fs.writeFileSync(ig.filePath, lines.join(eol), 'utf8');
      commentedNegations.push({
        filePath: ig.filePath,
        relPath: ig.fileName,
        count: dangerous.length,
      });
    }
  }

  // Determine target AI ignore files
  const targets = new Set<AiIgnoreFileName>();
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
    // Also keep any existing AI ignore file in the repo hardened consistently
    for (const ig of audit.ignoreFiles) {
      if (ig.isAiTool && ig.exists) {
        targets.add(ig.fileName as AiIgnoreFileName);
      }
    }
  }

  // Build dynamic pattern set: baseline secret rules + any specific detected secret/noise paths
  const patterns: string[] = [...BASELINE_SECRET_IGNORE_PATTERNS];
  for (const finding of audit.findings) {
    if (finding.ruleId === 'AIG-001' && finding.suggestedPattern) {
      patterns.push(finding.suggestedPattern);
    }
  }
  // Add detected noise patterns + baseline noise rules
  for (const noise of audit.noiseBloat) {
    patterns.push(noise.suggestedPattern);
  }
  for (const baseNoise of BASELINE_NOISE_IGNORE_PATTERNS) {
    patterns.push(baseNoise);
  }

  const changes: HardenFileChange[] = [];

  for (const fileName of targets) {
    const filePath = path.join(absRoot, fileName);
    const existed = fs.existsSync(filePath);
    const existingContent = existed ? fs.readFileSync(filePath, 'utf8') : '';

    // Filter out any patterns that are already effectively ignored by existing rules
    // (except template un-ignores like !.env.example which we still ensure if .env.* is added)
    const matcher = new GitIgnoreMatcher(existingContent);
    const neededPatterns = patterns.filter((pat) => {
      if (pat.startsWith('!')) {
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
      fileHeaderComment: `# ${fileName} — Hardened by Webin AI Ignore & Env Leak Guard (100% local, zero telemetry)`,
    });

    if (!existed || addedPatterns.length > 0) {
      fs.writeFileSync(filePath, nextContent, 'utf8');
      changes.push({
        filePath,
        relPath: fileName,
        created: !existed,
        addedPatterns,
        totalPatterns: new GitIgnoreMatcher(nextContent).rules.length,
      });
    }
  }

  // Optionally harden .gitignore for detected live secret files only (never touches build/dist in .gitignore)
  if (options.hardenGitignoreSecrets) {
    const gitignorePath = path.join(absRoot, '.gitignore');
    const hasGitOrGitignore =
      fs.existsSync(path.join(absRoot, '.git')) || fs.existsSync(gitignorePath);
    const ungitignoredSecrets = audit.secretExposures.filter((s) => !s.gitIgnored);

    if (hasGitOrGitignore && ungitignoredSecrets.length > 0) {
      const existed = fs.existsSync(gitignorePath);
      const existingContent = existed ? fs.readFileSync(gitignorePath, 'utf8') : '';
      const secretPatternsToAdd: string[] = [];
      for (const f of audit.findings) {
        if (f.ruleId === 'AIG-001' && f.suggestedPattern) {
          secretPatternsToAdd.push(f.suggestedPattern);
        }
      }
      if (secretPatternsToAdd.includes('.env.*')) {
        secretPatternsToAdd.push('!.env.example', '!.env.sample', '!.env.template');
      }
      const { nextContent, addedPatterns } = mergeIgnoreContent({
        existingContent,
        patternsToEnsure: secretPatternsToAdd,
      });
      if (!existed || addedPatterns.length > 0) {
        fs.writeFileSync(gitignorePath, nextContent, 'utf8');
        changes.push({
          filePath: gitignorePath,
          relPath: '.gitignore',
          created: !existed,
          addedPatterns,
          totalPatterns: new GitIgnoreMatcher(nextContent).rules.length,
        });
      }
    }
  }

  // Optionally redact hardcoded secrets in tracked templates/configs
  const redactedSecrets: HardenResult['redactedSecrets'] = [];
  if (options.redactTemplateSecrets) {
    const aig002Files = new Set(
      audit.findings.filter((f) => f.ruleId === 'AIG-002').map((f) => f.filePath)
    );
    for (const filePath of aig002Files) {
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, 'utf8');
      const { nextContent, redactedCount } = redactSecretsInFileContent(content, filePath);
      if (redactedCount > 0) {
        fs.writeFileSync(filePath, nextContent, 'utf8');
        redactedSecrets.push({
          filePath,
          relPath: path.relative(absRoot, filePath).replace(/\\/g, '/'),
          count: redactedCount,
        });
      }
    }
  }

  // Optionally sync missing .env keys to .env.example (key names ONLY)
  let syncedEnvExampleKeys: string[] = [];
  if (options.syncEnvExample && audit.envDrift.missingFromTemplate.length > 0) {
    const targetTemplate = path.join(absRoot, audit.envDrift.templateFile ?? '.env.example');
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
    syncedEnvExampleKeys,
  };
}
