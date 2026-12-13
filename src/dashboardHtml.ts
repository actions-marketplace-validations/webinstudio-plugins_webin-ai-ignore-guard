import { PRO_PRICING_LABEL, PRODUCT_PORTAL_URL, TOOL_NAME } from './constants';
import { formatBytes } from './scanner';
import { redactSecretsInText } from './secretScanner';
import { ProEntitlements, WorkspaceAuditResult } from './types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderDashboardHtml(
  audits: WorkspaceAuditResult[],
  entitlements: ProEntitlements,
  checkoutUrl: string
): string {
  const badgeText = entitlements.isPaid
    ? 'LIFETIME PRO'
    : entitlements.isTrial
      ? `PRO TRIAL · ${entitlements.trial.daysRemaining}D LEFT`
      : 'FREE';
  const badgeBg = entitlements.isPaid
    ? '#10b981'
    : entitlements.isTrial
      ? entitlements.trial.isExpiringSoon
        ? '#f59e0b'
        : '#6366f1'
      : '#64748b';

  const safeCheckoutUrl = escapeHtml(checkoutUrl);

  const ctaHtml = entitlements.isPaid
    ? ''
    : entitlements.isTrial
      ? `<div class="cta ${entitlements.trial.isExpiringSoon ? 'cta-warn' : ''}">
          <div><strong>${
            entitlements.trial.isExpiringSoon
              ? `Your 14-Day Free Pro Trial ends in ${entitlements.trial.daysRemaining} day(s)`
              : `14-Day Free Pro Trial Active (${entitlements.trial.daysRemaining} days remaining · zero card required)`
          }</strong> — Keep SARIF 2.1.0 / Markdown CI exports, multi-workspace bulk hardening &amp; 5-IDE team ignore sync forever for <strong>${escapeHtml(PRO_PRICING_LABEL)}</strong>.</div>
          <a class="btn" href="${safeCheckoutUrl}">Unlock Lifetime Pro ($29)</a>
        </div>`
      : `<div class="cta">
          <div><strong>Unlock Lifetime Pro — ${escapeHtml(PRO_PRICING_LABEL)}</strong> · SARIF 2.1.0 &amp; Markdown audit exports, multi-workspace bulk hardening &amp; 5-file Team AI Ignore Policy Sync.</div>
          <a class="btn" href="${safeCheckoutUrl}">Unlock Lifetime Pro ($29)</a>
        </div>`;

  const allFindings = audits.flatMap((a) => a.findings);
  const allExposures = audits.flatMap((a) => a.secretExposures);
  const allNoise = audits.flatMap((a) => a.noiseBloat);
  const totalCriticalHigh = audits.reduce((acc, a) => acc + a.counts.critical + a.counts.high, 0);
  const totalBloatBytes = audits.reduce((acc, a) => acc + a.totalBloatBytes, 0);
  const totalWastedTokens = audits.reduce((acc, a) => acc + a.totalEstimatedWastedTokens, 0);
  const minScore = audits.length > 0 ? Math.min(...audits.map((a) => a.score)) : 100;
  const worstGrade =
    minScore >= 90 ? 'A' : minScore >= 75 ? 'B' : minScore >= 60 ? 'C' : minScore >= 40 ? 'D' : 'F';

  const primaryAudit = audits[0];
  const ignoreRows = primaryAudit
    ? primaryAudit.ignoreFiles
        .map((ig) => {
          const statusHtml = ig.exists
            ? '<span class="ok">PRESENT</span>'
            : ig.isAiTool
              ? '<span class="sev sev-high">MISSING</span>'
              : '<span class="muted">Not found</span>';
          const negHtml =
            ig.dangerousNegationCount > 0
              ? `<span class="sev sev-critical">${ig.dangerousNegationCount} UN-IGNORE</span>`
              : '<span class="ok">0</span>';
          return `<tr>
            <td><code>${escapeHtml(ig.fileName)}</code></td>
            <td>${escapeHtml(ig.toolName)}</td>
            <td>${statusHtml}</td>
            <td>${ig.ruleCount}</td>
            <td>${negHtml}</td>
          </tr>`;
        })
        .join('\n')
    : '<tr><td colspan="5" class="muted">No workspace folder open.</td></tr>';

  const exposureRows =
    allExposures.length === 0
      ? '<tr><td colspan="4" class="ok">No sensitive secret files detected in workspace.</td></tr>'
      : allExposures
          .map((s) => {
            const statusPill =
              s.severity === 'clean'
                ? '<span class="ok">PROTECTED</span>'
                : `<span class="sev sev-${escapeHtml(s.severity)}">${escapeHtml(s.severity.toUpperCase())}</span>`;
            const exposedText =
              s.exposedAiTools.length > 0
                ? escapeHtml(s.exposedAiTools.join(', '))
                : '<span class="ok">Blocked from all AI IDEs</span>';
            return `<tr>
              <td><code>${escapeHtml(s.relPath)}</code><br><span class="muted">${escapeHtml(s.category)}</span></td>
              <td>${s.gitIgnored ? '<span class="ok">Yes</span>' : '<span class="sev sev-critical">No</span>'}</td>
              <td>${exposedText}</td>
              <td>${statusPill}</td>
            </tr>`;
          })
          .join('\n');

  const diagRows =
    allFindings.length === 0
      ? '<tr><td colspan="4" class="ok">All checks passed (AIG-001 .. AIG-005) with 0 findings.</td></tr>'
      : allFindings
          .slice(0, 120)
          .map((f) => {
            const loc = f.span.line > 0 ? `${f.relPath}:${f.span.line + 1}` : f.relPath;
            return `<tr>
              <td><span class="sev sev-${escapeHtml(f.severity)}">${escapeHtml(f.severity.toUpperCase())}</span></td>
              <td><code>${escapeHtml(f.ruleId)}</code></td>
              <td><code>${escapeHtml(loc)}</code></td>
              <td>${escapeHtml(redactSecretsInText(f.message))}<br><span class="muted">Fix: ${escapeHtml(redactSecretsInText(f.remediation))}</span></td>
            </tr>`;
          })
          .join('\n');

  const bloatRows =
    allNoise.length === 0
      ? '<tr><td colspan="4" class="ok">No unignored AI indexing noise directories or heavy data files detected.</td></tr>'
      : allNoise
          .map(
            (n) => `<tr>
              <td><code>${escapeHtml(n.relPath)}</code></td>
              <td>${escapeHtml(`${n.bytesCapped ? '>=' : ''}${formatBytes(n.bytes)}`)}</td>
              <td>~${n.estimatedTokens.toLocaleString()} tok</td>
              <td><code>${escapeHtml(n.suggestedPattern)}</code> (missing from ${escapeHtml(n.missingFrom.join(', '))})</td>
            </tr>`
          )
          .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; padding: 20px 24px; color: var(--vscode-foreground); background: var(--vscode-editor-background); }
  h1 { font-size: 20px; margin: 0 0 6px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85; margin: 22px 0 10px; }
  .badge { font-size: 11px; padding: 2px 9px; border-radius: 999px; font-weight: 700; background: ${badgeBg}; color: #fff; }
  .sub { opacity: 0.78; font-size: 12px; margin-bottom: 18px; }
  .sub a { color: var(--vscode-textLink-foreground); text-decoration: none; }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(120px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .card { padding: 12px 14px; border-radius: 8px; border: 1px solid var(--vscode-panel-border); background: var(--vscode-sideBar-background); }
  .card .k { font-size: 11px; text-transform: uppercase; opacity: 0.7; }
  .card .v { font-size: 22px; font-weight: 700; margin-top: 4px; }
  .v-danger { color: #f87171; }
  .v-warn { color: #fbbf24; }
  .v-ok { color: #10b981; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border); vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; opacity: 0.75; }
  .muted { font-size: 11px; opacity: 0.72; }
  .sev { padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; white-space: nowrap; }
  .sev-critical { background: rgba(239,68,68,.22); color: #f87171; }
  .sev-high { background: rgba(249,115,22,.22); color: #fb923c; }
  .sev-medium { background: rgba(245,158,11,.22); color: #fbbf24; }
  .sev-low, .sev-info { background: rgba(59,130,246,.22); color: #60a5fa; }
  .ok { color: #10b981; font-weight: 600; }
  .cta { padding: 12px 16px; border-radius: 8px; border: 1px solid #6366f1; background: rgba(99,102,241,.1); display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 18px; }
  .cta-warn { border-color: #f59e0b; background: rgba(245,158,11,.12); }
  a.btn { background: #6366f1; color: #fff; text-decoration: none; padding: 8px 14px; border-radius: 6px; font-weight: 600; font-size: 12px; white-space: nowrap; }
</style>
</head>
<body>
  <h1>${escapeHtml(TOOL_NAME)} <span class="badge">${badgeText}</span></h1>
  <div class="sub">100% Offline Static Audit · Zero Telemetry · Built by <a href="${escapeHtml(PRODUCT_PORTAL_URL)}">Webin Studio</a> · Audited ${audits.length} workspace folder(s)</div>
  ${ctaHtml}
  <div class="grid">
    <div class="card"><div class="k">Security Score</div><div class="v ${minScore >= 90 ? 'v-ok' : minScore >= 60 ? 'v-warn' : 'v-danger'}">${minScore}/100 (${worstGrade})</div></div>
    <div class="card"><div class="k">Critical / High Leaks</div><div class="v ${totalCriticalHigh > 0 ? 'v-danger' : 'v-ok'}">${totalCriticalHigh}</div></div>
    <div class="card"><div class="k">Secret Files Audited</div><div class="v">${allExposures.length}</div></div>
    <div class="card"><div class="k">AI Indexing Bloat</div><div class="v ${totalBloatBytes > 0 ? 'v-warn' : 'v-ok'}">${escapeHtml(formatBytes(totalBloatBytes))}</div><div class="muted">~${totalWastedTokens.toLocaleString()} est. tokens</div></div>
  </div>

  <h2>AI IDE Ignore File Matrix</h2>
  <table>
    <thead><tr><th>Ignore File</th><th>AI Tool / Scope</th><th>Status</th><th>Rules</th><th>Dangerous Un-Ignores</th></tr></thead>
    <tbody>${ignoreRows}</tbody>
  </table>

  <h2>Sensitive Secret File Exposure (AIG-001)</h2>
  <table>
    <thead><tr><th>Secret File</th><th>In .gitignore</th><th>AI IDEs Currently Able to Index/Read</th><th>Risk</th></tr></thead>
    <tbody>${exposureRows}</tbody>
  </table>

  <h2>AI Indexing Noise &amp; Token Bloat (AIG-003)</h2>
  <table>
    <thead><tr><th>Path</th><th>Disk Size</th><th>Est. Token Noise</th><th>Recommended Rule</th></tr></thead>
    <tbody>${bloatRows}</tbody>
  </table>

  <h2>All Diagnostics (AIG-001 .. AIG-005)</h2>
  <table>
    <thead><tr><th>Severity</th><th>Rule</th><th>Location</th><th>Finding &amp; Remediation</th></tr></thead>
    <tbody>${diagRows}</tbody>
  </table>
</body>
</html>`;
}
