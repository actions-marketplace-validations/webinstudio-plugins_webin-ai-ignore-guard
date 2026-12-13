import {
  LINKS,
  POLAR_CHECKOUT_URL,
  PRODUCT_PORTAL_URL,
  TOOL_NAME,
  TOOL_VERSION,
} from './constants';
import { formatBytes, RULE_DEFINITIONS } from './scanner';
import { redactSecretsInText } from './secretScanner';
import { HardenResult, Severity, WorkspaceAuditResult } from './types';

export const PR_COMMENT_MARKER = '<!-- webin-ai-ignore-guard-audit -->';

function toSarifLevel(severity: Severity): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'critical':
    case 'high':
      return 'error';
    case 'medium':
      return 'warning';
    default:
      return 'note';
  }
}

/**
 * Generates a standards-compliant SARIF 2.1.0 JSON report for GitHub Code Scanning,
 * CI security gates, and SOC 2 compliance. Guarantees all secrets stay strictly redacted.
 */
export function buildSarifReport(
  audit: WorkspaceAuditResult,
  options: { toolVersion?: string } = {}
): string {
  const toolVersion = options.toolVersion ?? audit.toolVersion ?? TOOL_VERSION;

  const rules = RULE_DEFINITIONS.map((rule) => ({
    id: rule.code,
    name: rule.name,
    shortDescription: { text: rule.title },
    fullDescription: { text: rule.shortDescription },
    helpUri: rule.helpUri,
    defaultConfiguration: {
      level: toSarifLevel(rule.defaultSeverity),
    },
    properties: {
      category: rule.category,
      severity: rule.defaultSeverity,
    },
  }));

  const results = audit.findings.map((finding) => {
    const safeMessage = redactSecretsInText(finding.message);
    const safeRemediation = redactSecretsInText(finding.remediation);
    const safePreview = redactSecretsInText(finding.matchedPreview);

    return {
      ruleId: finding.ruleId,
      level: toSarifLevel(finding.severity),
      message: {
        text: `${safeMessage} Remediation: ${safeRemediation}`,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: finding.relPath.replace(/\\/g, '/'),
            },
            region: {
              startLine: finding.span.line + 1,
              startColumn: finding.span.character + 1,
              endLine: finding.span.endLine + 1,
              endColumn: Math.max(finding.span.endCharacter + 1, finding.span.character + 1),
            },
          },
        },
      ],
      properties: {
        severity: finding.severity,
        category: finding.category,
        preview: safePreview,
        ...(finding.exposedTo ? { exposedTo: finding.exposedTo } : {}),
        ...(finding.bloatBytes !== undefined ? { bloatBytes: finding.bloatBytes } : {}),
        ...(finding.estimatedWastedTokens !== undefined
          ? { estimatedWastedTokens: finding.estimatedWastedTokens }
          : {}),
      },
    };
  });

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: `${TOOL_NAME} (Webin Studio)`,
            version: toolVersion,
            informationUri: PRODUCT_PORTAL_URL,
            rules,
          },
        },
        invocations: [
          {
            executionSuccessful: true,
            endTimeUtc: audit.scannedAt,
          },
        ],
        results,
        properties: {
          score: audit.score,
          grade: audit.grade,
          counts: audit.counts,
          totalBloatBytes: audit.totalBloatBytes,
          totalEstimatedWastedTokens: audit.totalEstimatedWastedTokens,
          envDriftMissingKeyCount: audit.envDrift.missingFromTemplate.length,
        },
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

/**
 * Generates a machine-readable JSON audit report (strictly redacted, zero raw secrets).
 */
export function formatJsonReport(audit: WorkspaceAuditResult, fixResult?: HardenResult): string {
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
      dangerousNegationCount: ig.dangerousNegationCount,
    })),
    secretExposures: audit.secretExposures.map((s) => ({
      relPath: s.relPath,
      category: s.category,
      gitIgnored: s.gitIgnored,
      exposedAiTools: s.exposedAiTools,
      protectedAiTools: s.protectedAiTools,
      enforcedGaps: s.enforcedGaps,
      severity: s.severity,
    })),
    noiseBloat: audit.noiseBloat.map((n) => ({
      relPath: n.relPath,
      bytes: n.bytes,
      bytesCapped: n.bytesCapped,
      estimatedTokens: n.estimatedTokens,
      suggestedPattern: n.suggestedPattern,
      missingFrom: n.missingFrom,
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
      ...(f.exposedTo ? { exposedTo: f.exposedTo } : {}),
    })),
    ...(fixResult
      ? {
          fixesApplied: {
            hardenedFiles: fixResult.changes.map((c) => ({
              relPath: c.relPath,
              created: c.created,
              addedPatterns: c.addedPatterns,
            })),
            redactedSecrets: fixResult.redactedSecrets.map((r) => ({
              relPath: r.relPath,
              count: r.count,
            })),
            commentedNegations: fixResult.commentedNegations.map((n) => ({
              relPath: n.relPath,
              count: n.count,
            })),
            syncedEnvExampleKeys: fixResult.syncedEnvExampleKeys,
          },
        }
      : {}),
  };

  return JSON.stringify(safePayload, null, 2);
}

function escapeMdCell(text: string): string {
  return redactSecretsInText(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * Generates a formatted Markdown security & AI ignore audit report (for VS Code Export & GitHub PR comments).
 */
export function buildMarkdownReport(audit: WorkspaceAuditResult): string {
  const lines: string[] = [];
  const statusIcon =
    audit.counts.critical > 0
      ? '🔴'
      : audit.counts.high > 0
        ? '🟠'
        : audit.counts.medium > 0
          ? '🟡'
          : '🟢';

  lines.push(PR_COMMENT_MARKER);
  lines.push(`# ${statusIcon} ${TOOL_NAME} — Security Audit Report`);
  lines.push('');
  lines.push(
    `**Security Score:** \`${audit.score}/100\` (**Grade ${audit.grade}**) · **Findings:** \`${audit.counts.total}\` (${audit.counts.critical} Critical · ${audit.counts.high} High · ${audit.counts.medium} Medium · ${audit.counts.low} Low · ${audit.counts.info} Info)`
  );
  lines.push(
    `**AI Indexing Bloat:** \`${formatBytes(audit.totalBloatBytes)}\` (est. \`~${audit.totalEstimatedWastedTokens.toLocaleString()} tokens\`) · **Scanned:** \`${audit.scannedAt}\``
  );
  lines.push('');

  lines.push('## AI IDE Ignore Coverage');
  lines.push('');
  lines.push('| Ignore File | AI Tool / Scope | Status | Rules | Dangerous Un-Ignores |');
  lines.push('| :--- | :--- | :--- | ---: | ---: |');
  for (const ig of audit.ignoreFiles) {
    const status = ig.exists ? '✅ Present' : '⚠️ Missing';
    const negs = ig.dangerousNegationCount > 0 ? `🚨 ${ig.dangerousNegationCount}` : '0';
    lines.push(`| \`${ig.fileName}\` | ${ig.toolName} | ${status} | ${ig.ruleCount} | ${negs} |`);
  }
  lines.push('');

  lines.push('## Findings');
  lines.push('');
  if (audit.findings.length === 0) {
    lines.push('✅ **All checks passed with 0 findings.** Sensitive files, tracked configs, AI ignore rules, and `.env` templates are clean.');
  } else {
    lines.push('| Severity | Rule | File | Details | Remediation |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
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

  lines.push('');
  lines.push('---');
  lines.push(
    `Generated 100% locally with zero telemetry by **${TOOL_NAME} v${audit.toolVersion}** ([Webin Studio](${LINKS.productPortal}) · [VS Code Extension](${LINKS.vscodeMarketplace}) · [Lifetime Pro $29](${POLAR_CHECKOUT_URL})).`
  );
  lines.push('');

  return lines.join('\n');
}

/**
 * Generates a clean, ANSI-optional CLI terminal report.
 */
export function formatTerminalReport(
  audit: WorkspaceAuditResult,
  options: { useColor?: boolean; fixResult?: HardenResult } = {}
): string {
  const color = Boolean(options.useColor);
  const c = {
    reset: color ? '\x1b[0m' : '',
    bold: color ? '\x1b[1m' : '',
    dim: color ? '\x1b[2m' : '',
    red: color ? '\x1b[31m' : '',
    yellow: color ? '\x1b[33m' : '',
    green: color ? '\x1b[32m' : '',
    cyan: color ? '\x1b[36m' : '',
    magenta: color ? '\x1b[35m' : '',
  };

  const sevColor = (sev: Severity): string => {
    switch (sev) {
      case 'critical':
        return c.red;
      case 'high':
        return c.magenta;
      case 'medium':
        return c.yellow;
      default:
        return c.cyan;
    }
  };

  const out: string[] = [];
  out.push('');
  out.push(`${c.bold}${c.cyan}${TOOL_NAME} v${audit.toolVersion}${c.reset} ${c.dim}(100% local · zero telemetry)${c.reset}`);
  out.push(`${c.dim}Target: ${audit.workspaceRoot}${c.reset}`);
  out.push('');

  const scoreColor = audit.score >= 90 ? c.green : audit.score >= 60 ? c.yellow : c.red;
  out.push(
    `  Score: ${c.bold}${scoreColor}${audit.score}/100 (Grade ${audit.grade})${c.reset}  |  ` +
      `Findings: ${c.bold}${audit.counts.total}${c.reset} ` +
      `(${audit.counts.critical}C / ${audit.counts.high}H / ${audit.counts.medium}M / ${audit.counts.low}L / ${audit.counts.info}I)`
  );

  if (audit.totalBloatBytes > 0) {
    out.push(
      `  AI Indexing Bloat: ${c.yellow}${formatBytes(audit.totalBloatBytes)}${c.reset} ` +
        `(~${audit.totalEstimatedWastedTokens.toLocaleString()} wasted tokens)`
    );
  }

  out.push('');
  out.push(`  ${c.bold}Ignore Coverage:${c.reset}`);
  const coverageLine = audit.ignoreFiles
    .map((ig) => `${ig.exists ? `${c.green}✓` : `${c.yellow}✗`}${c.reset} ${ig.fileName}`)
    .join('  ');
  out.push(`    ${coverageLine}`);
  out.push('');

  if (options.fixResult) {
    const fx = options.fixResult;
    if (
      fx.changes.length > 0 ||
      fx.redactedSecrets.length > 0 ||
      fx.commentedNegations.length > 0 ||
      fx.syncedEnvExampleKeys.length > 0
    ) {
      out.push(`  ${c.bold}${c.green}Auto-Fixes Applied (--fix):${c.reset}`);
      for (const ch of fx.changes) {
        out.push(
          `    ${c.green}✓${c.reset} ${ch.created ? 'Created' : 'Hardened'} ${ch.relPath} (+${ch.addedPatterns.length} rule(s))`
        );
      }
      for (const rs of fx.redactedSecrets) {
        out.push(
          `    ${c.green}✓${c.reset} Redacted ${rs.count} hardcoded secret(s) in ${rs.relPath}`
        );
      }
      for (const cn of fx.commentedNegations) {
        out.push(
          `    ${c.green}✓${c.reset} Commented out ${cn.count} dangerous un-ignore rule(s) in ${cn.relPath}`
        );
      }
      if (fx.syncedEnvExampleKeys.length > 0) {
        out.push(
          `    ${c.green}✓${c.reset} Synced ${fx.syncedEnvExampleKeys.length} placeholder key(s) into .env.example`
        );
      }
      out.push('');
    }
  }

  if (audit.findings.length === 0) {
    out.push(`  ${c.green}${c.bold}✓ Clean!${c.reset} Zero AI leak risks, hardcoded secrets, or ignore gaps detected.`);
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

  out.push('');
  out.push(`${c.dim}  VS Code / Cursor Extension : ${LINKS.vscodeMarketplace}${c.reset}`);
  out.push(`${c.dim}  Lifetime Pro ($29 one-time): ${POLAR_CHECKOUT_URL}${c.reset}`);
  out.push('');

  return out.join('\n');
}
