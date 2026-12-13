#!/usr/bin/env node
/**
 * Webin AI Ignore & Env Leak Guard CLI — Zero-Dependency Node 20+ Privacy & Secret Leak Auditor
 * Usage:
 *   npx webin-ai-ignore-guard [path] [--fix] [--sync-all] [--json] [--markdown] [--sarif <file>] [--fail-on <level>]
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  LINKS,
  POLAR_CHECKOUT_URL,
  SEVERITY_RANK,
  TOOL_NAME,
  TOOL_VERSION,
  buildMarkdownReport,
  buildSarifReport,
  formatJsonReport,
  formatTerminalReport,
  hardenWorkspace,
  scanWorkspace,
  shouldFailOn,
} from '../dist/cli-core.mjs';

function printHelp() {
  const help = `
${TOOL_NAME} v${TOOL_VERSION} — 100% Offline AI IDE Privacy & Env Leak Auditor (Webin Studio)

Usage:
  webin-ai-ignore-guard [path] [options]

Options:
  --fix                         Generate/harden .cursorignore & .claudeignore (and .gitignore secrets),
                                comment out dangerous un-ignores (AIG-004), redact live template secrets
                                (AIG-002), and sync missing key names to .env.example (zero .env values read)
  --sync-all                    Used with --fix: sync all 5 AI ignore files (.cursorignore, .claudeignore,
                                .aiignore, .copilotignore, .windsurfignore)
  --json                        Emit machine-readable JSON audit report to stdout
  --markdown, --md              Emit GitHub PR comment Markdown report to stdout
  --sarif <file>                Write SARIF 2.1.0 report for GitHub Security / Code Scanning
  --fail-on <level>             Exit with code 1 on findings >= level (critical|high|medium|low|info|none)
  --noise-min-bytes <number>    Minimum size in bytes for AIG-003 AI indexing bloat alerts (default: 1024)
  --no-env-drift                Skip .env vs .env.example drift check (AIG-005)
  --no-color                    Disable ANSI terminal colors
  -v, --version                 Show CLI version
  -h, --help                    Show this help message

Examples:
  webin-ai-ignore-guard .
  webin-ai-ignore-guard . --fix
  webin-ai-ignore-guard . --fix --sync-all
  webin-ai-ignore-guard . --fail-on high --sarif ai-ignore-guard.sarif
  webin-ai-ignore-guard . --json
  webin-ai-ignore-guard . --markdown > audit-report.md

Links:
  VS Code / Cursor Extension : ${LINKS.vscodeMarketplace}
  Lifetime Pro ($29 one-time): ${POLAR_CHECKOUT_URL}
  Product Portal             : ${LINKS.productPortal}
`.trimStart();
  process.stdout.write(help);
}

function parseArgs(argv) {
  const opts = {
    targetPath: '.',
    fix: false,
    syncAll: false,
    json: false,
    markdown: false,
    sarifPath: null,
    failOn: 'none',
    noiseMinBytes: 1024,
    checkEnvDrift: true,
    noColor: false,
    help: false,
    version: false,
  };

  let positionalSet = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      continue;
    }
    if (arg === '-v' || arg === '--version') {
      opts.version = true;
      continue;
    }
    if (arg === '--fix') {
      opts.fix = true;
      continue;
    }
    if (arg === '--sync-all') {
      opts.syncAll = true;
      continue;
    }
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (arg === '--markdown' || arg === '--md') {
      opts.markdown = true;
      continue;
    }
    if (arg === '--no-env-drift') {
      opts.checkEnvDrift = false;
      continue;
    }
    if (arg === '--no-color') {
      opts.noColor = true;
      continue;
    }

    if (arg === '--sarif') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing file path for --sarif <file>.');
      }
      opts.sarifPath = next;
      continue;
    }
    if (arg.startsWith('--sarif=')) {
      const val = arg.slice('--sarif='.length).trim();
      if (!val) throw new Error('Missing file path for --sarif=<file>.');
      opts.sarifPath = val;
      continue;
    }

    if (arg === '--fail-on') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing severity level for --fail-on <critical|high|medium|low|info|none>.');
      }
      opts.failOn = next.toLowerCase();
      continue;
    }
    if (arg.startsWith('--fail-on=')) {
      opts.failOn = arg.slice('--fail-on='.length).trim().toLowerCase();
      continue;
    }

    if (arg === '--noise-min-bytes') {
      const next = Number(argv[++i]);
      if (!Number.isFinite(next) || next < 0) {
        throw new Error('Invalid value for --noise-min-bytes (expected integer >= 0).');
      }
      opts.noiseMinBytes = Math.round(next);
      continue;
    }
    if (arg.startsWith('--noise-min-bytes=')) {
      const next = Number(arg.slice('--noise-min-bytes='.length));
      if (!Number.isFinite(next) || next < 0) {
        throw new Error('Invalid value for --noise-min-bytes (expected integer >= 0).');
      }
      opts.noiseMinBytes = Math.round(next);
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
    }

    if (!positionalSet) {
      opts.targetPath = arg;
      positionalSet = true;
    } else {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
  }

  if (!(opts.failOn in SEVERITY_RANK)) {
    throw new Error(
      `Invalid --fail-on severity "${opts.failOn}". Expected one of: critical, high, medium, low, info, none.`
    );
  }

  if (opts.json && opts.markdown) {
    throw new Error('Cannot combine --json and --markdown simultaneously. Choose one stdout format.');
  }

  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.version) {
    process.stdout.write(`${TOOL_VERSION}\n`);
    process.exit(0);
  }

  const scanOptions = {
    noiseMinBytes: opts.noiseMinBytes,
    checkEnvDrift: opts.checkEnvDrift,
  };

  let audit;
  let fixResult;
  try {
    audit = scanWorkspace(opts.targetPath, scanOptions);
    if (opts.fix) {
      fixResult = hardenWorkspace(opts.targetPath, {
        syncAllFiveAiIgnores: opts.syncAll,
        hardenGitignoreSecrets: true,
        redactTemplateSecrets: true,
        commentOutDangerousNegations: true,
        syncEnvExample: opts.checkEnvDrift,
        auditResult: audit,
      });
      // Re-scan after fixes so exit code & report reflect hardened workspace state
      audit = scanWorkspace(opts.targetPath, scanOptions);
    }
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(2);
  }

  if (opts.sarifPath) {
    const absSarif = path.resolve(opts.sarifPath);
    fs.mkdirSync(path.dirname(absSarif), { recursive: true });
    fs.writeFileSync(absSarif, buildSarifReport(audit) + '\n', 'utf8');
  }

  if (opts.json) {
    process.stdout.write(formatJsonReport(audit, fixResult) + '\n');
  } else if (opts.markdown) {
    process.stdout.write(buildMarkdownReport(audit) + '\n');
  } else {
    const terminalText = formatTerminalReport(audit, {
      useColor: !opts.noColor && Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
      fixResult,
    });
    process.stdout.write(terminalText);
    if (opts.sarifPath) {
      process.stdout.write(`  SARIF 2.1.0 report written to: ${opts.sarifPath}\n\n`);
    }
  }

  if (shouldFailOn(audit.findings, opts.failOn)) {
    process.exit(1);
  }
}

main();
