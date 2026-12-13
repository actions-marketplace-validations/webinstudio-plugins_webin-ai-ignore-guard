/**
 * Webin AI Ignore & Env Leak Guard — Zero-Dependency Node 20 GitHub Action Entrypoint
 * Runs natively in GitHub Actions without npm install or external @actions/* dependencies.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PR_COMMENT_MARKER,
  TOOL_NAME,
  TOOL_VERSION,
  buildMarkdownReport,
  buildSarifReport,
  formatTerminalReport,
  scanWorkspace,
  shouldFailOn,
} from '../dist/cli-core.mjs';

function getInput(env, name, defaultValue = '') {
  const hyphenKey = `INPUT_${name.toUpperCase()}`;
  const underscoreKey = `INPUT_${name.toUpperCase().replace(/-/g, '_')}`;
  const raw = env[hyphenKey] ?? env[underscoreKey];
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultValue;
  }
  return String(raw).trim();
}

function escapeWorkflowCommandValue(str) {
  return String(str || '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

function escapeWorkflowProperty(str) {
  return escapeWorkflowCommandValue(str)
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}

function appendGitHubOutput(outputPath, outputs) {
  if (!outputPath) return;
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${v}`);
  fs.appendFileSync(outputPath, lines.join('\n') + '\n', 'utf8');
}

function appendStepSummary(summaryPath, markdown) {
  if (!summaryPath) return;
  fs.appendFileSync(summaryPath, markdown + '\n', 'utf8');
}

function extractPrNumber(env) {
  if (!env.GITHUB_EVENT_PATH || !fs.existsSync(env.GITHUB_EVENT_PATH)) {
    return null;
  }
  try {
    const payload = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    const num = payload?.pull_request?.number ?? payload?.issue?.number ?? payload?.number;
    return Number.isInteger(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

async function upsertPrComment({ repo, prNumber, token, body, apiBase, fetchImpl, log }) {
  const baseUrl = (apiBase || 'https://api.github.com').replace(/\/$/, '');
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': `webin-ai-ignore-guard-github-action/${TOOL_VERSION}`,
    'Content-Type': 'application/json',
  };

  const listUrl = `${baseUrl}/repos/${repo}/issues/${prNumber}/comments?per_page=100`;
  const listRes = await fetchImpl(listUrl, { method: 'GET', headers });
  if (!listRes.ok) {
    log(
      `::notice::${TOOL_NAME} skipped PR comment (HTTP ${listRes.status} listing comments). Ensure workflow grants 'pull-requests: write'.`
    );
    return { status: 'skipped', httpStatus: listRes.status };
  }

  const comments = await listRes.json();
  const existing = Array.isArray(comments)
    ? comments.find((c) => typeof c?.body === 'string' && c.body.includes(PR_COMMENT_MARKER))
    : null;

  if (existing && existing.id) {
    const patchUrl = `${baseUrl}/repos/${repo}/issues/comments/${existing.id}`;
    const patchRes = await fetchImpl(patchUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ body }),
    });
    if (!patchRes.ok) {
      log(`::notice::${TOOL_NAME} could not update PR comment (HTTP ${patchRes.status}).`);
      return { status: 'skipped', httpStatus: patchRes.status };
    }
    return { status: 'updated', commentId: existing.id };
  }

  const createUrl = `${baseUrl}/repos/${repo}/issues/${prNumber}/comments`;
  const createRes = await fetchImpl(createUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body }),
  });
  if (!createRes.ok) {
    log(
      `::notice::${TOOL_NAME} could not create PR comment (HTTP ${createRes.status}). Ensure workflow grants 'pull-requests: write'.`
    );
    return { status: 'skipped', httpStatus: createRes.status };
  }

  const created = await createRes.json().catch(() => ({}));
  return { status: 'created', commentId: created?.id ?? null };
}

export async function runGitHubAction(env = process.env, deps = {}) {
  const log = deps.log || ((msg) => process.stdout.write(`${msg}\n`));
  const fetchImpl = deps.fetchImpl || globalThis.fetch;

  const targetPath = getInput(env, 'path', '.');
  const failOn = getInput(env, 'fail-on', 'high').toLowerCase();
  const hasSarifKey = 'INPUT_SARIF-FILE' in env || 'INPUT_SARIF_FILE' in env;
  const rawSarif = hasSarifKey
    ? String(env['INPUT_SARIF-FILE'] ?? env['INPUT_SARIF_FILE'] ?? '').trim()
    : 'ai-ignore-guard.sarif';
  const sarifFile = rawSarif === 'false' || rawSarif === 'none' ? '' : rawSarif;
  const commentPr = getInput(env, 'comment-pr', 'true').toLowerCase() === 'true';
  const githubToken = getInput(env, 'github-token', env.GITHUB_TOKEN || '');
  const noiseMinBytes = Number(getInput(env, 'noise-min-bytes', '1024'));
  const checkEnvDrift = getInput(env, 'check-env-drift', 'true').toLowerCase() !== 'false';

  const report = scanWorkspace(targetPath, {
    noiseMinBytes: Number.isFinite(noiseMinBytes) && noiseMinBytes >= 0 ? noiseMinBytes : 1024,
    checkEnvDrift,
  });

  // 1. Readable console output
  log(formatTerminalReport(report, { useColor: false }));

  // 2. Write SARIF 2.1.0 output
  let sarifWritten = null;
  if (sarifFile) {
    const absSarif = path.resolve(sarifFile);
    fs.mkdirSync(path.dirname(absSarif), { recursive: true });
    fs.writeFileSync(absSarif, buildSarifReport(report) + '\n', 'utf8');
    sarifWritten = absSarif;
    log(`Wrote SARIF 2.1.0 report to ${sarifFile}`);
  }

  // 3. Emit native GitHub inline annotations (max 25 per run)
  for (const f of report.findings.slice(0, 25)) {
    const level = f.severity === 'critical' || f.severity === 'high' ? 'error' : 'warning';
    const fileProp = escapeWorkflowProperty(f.relPath.replace(/\/$/, ''));
    const titleProp = escapeWorkflowProperty(`${f.ruleId} (${f.severity.toUpperCase()})`);
    const msg = escapeWorkflowCommandValue(`${f.message} Fix: ${f.remediation}`);
    log(
      `::${level} file=${fileProp},line=${f.span.line + 1},col=${f.span.character + 1},title=${titleProp}::${msg}`
    );
  }

  // 4. Write GitHub Action outputs
  const outputs = {
    score: String(report.score),
    grade: report.grade,
    'findings-count': String(report.counts.total),
    'critical-count': String(report.counts.critical),
    'high-count': String(report.counts.high),
    'bloat-bytes': String(report.totalBloatBytes),
  };
  appendGitHubOutput(env.GITHUB_OUTPUT, outputs);

  // 5. Write GitHub Job Step Summary
  const markdown = buildMarkdownReport(report);
  appendStepSummary(env.GITHUB_STEP_SUMMARY, markdown);

  // 6. Optional PR comment upsert
  let prCommentResult = { status: 'disabled' };
  const eventName = env.GITHUB_EVENT_NAME || '';
  const isPrEvent = eventName === 'pull_request' || eventName === 'pull_request_target';
  if (commentPr && isPrEvent) {
    const prNumber = extractPrNumber(env);
    const repo = env.GITHUB_REPOSITORY;
    if (prNumber && repo && githubToken && typeof fetchImpl === 'function') {
      prCommentResult = await upsertPrComment({
        repo,
        prNumber,
        token: githubToken,
        body: markdown,
        apiBase: env.GITHUB_API_URL || 'https://api.github.com',
        fetchImpl,
        log,
      });
    } else {
      prCommentResult = { status: 'skipped', reason: 'missing_pr_context_or_token' };
    }
  }

  // 7. Enforce fail-on threshold
  const failed = shouldFailOn(report.findings, failOn);
  if (failed) {
    log(
      `::error::${TOOL_NAME} failed (${report.score}/100 Grade ${report.grade}): found ${report.counts.total} issue(s) meeting fail-on="${failOn}" threshold.`
    );
  }

  return {
    report,
    outputs,
    sarifWritten,
    prCommentResult,
    failed,
  };
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectExecution) {
  runGitHubAction()
    .then((result) => {
      if (result.failed) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      process.stderr.write(
        `::error::${TOOL_NAME} action crashed: ${err instanceof Error ? err.message : String(err)}\n`
      );
      process.exitCode = 1;
    });
}
