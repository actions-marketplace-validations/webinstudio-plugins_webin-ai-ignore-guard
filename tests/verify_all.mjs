import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAY_MS,
  GitIgnoreMatcher,
  POLAR_CHECKOUT_URL,
  POLAR_LICENSE_CONFIG,
  PolarLicenseClient,
  buildMarkdownReport,
  buildSarifReport,
  detectDangerousNegations,
  formatJsonReport,
  getProEntitlements,
  getTrialState,
  hardenWorkspace,
  mergeIgnoreContent,
  scanContentForSecrets,
  scanWorkspace,
} from '../dist/cli-core.mjs';
import { runGitHubAction } from '../bin/github-action.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(ROOT_DIR, 'bin', 'webin-ai-ignore-guard.mjs');

const LIVE_CHECKOUT_URL = 'https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.stack : String(err)}`);
  }
}

function makeTempDir(prefix = 'webin-aiguard-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeRel(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

// Synthetic secret fixtures assembled dynamically so static scanners don't flag test source
const FAKE_OPENAI = ['sk', 'proj', '9a8f7b6c5d4e3f2a1b0c9d8e7f6a5b4c'].join('-');
const FAKE_ANTHROPIC = ['sk', 'ant', 'api03', '9X8y7Z6w5V4u3T2s1R0q9P8o7N6m5L4k'].join('-');
const FAKE_STRIPE = ['sk', 'live', '51N9x8Y7z6W5v4U3t2S1r0Q9p'].join('_');
const FAKE_STRIPE_RK = ['rk', 'live', '51A2b3C4d5E6f7G8h9J0k1L2m'].join('_');
const FAKE_AWS_ID = 'AKIA' + '7M4N9P2Q8R5S3T6U';
const FAKE_GH_PAT = 'ghp_' + '9a8B7c6D5e4F3g2H1j0K9m8N7p6Q5r4S3t2U';
const FAKE_POLAR = 'polar_oat_' + '9K8m7N6p5Q4r3S2t1U0v9W8x7Y6z';
const FAKE_SLACK = 'xoxb-' + '918273645012-918273645012-AbCdEfGhIjKlMnOpQrStUvWx';
const FAKE_GOOGLE = 'AIza' + 'SyD9xK2mN4pQ6rS8tU0vW2yZ4aB6cD8eF0g';
const FAKE_DB_URL = 'postgresql://prod_admin:S3cur3Pr0d!9xK2@db.acme.internal:5432/payments';
const FAKE_PEM = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
const FAKE_SUPABASE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
  'eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaWF0IjoxNzAwMDAwMDAwfQ.' +
  '9X8y7Z6w5V4u3T2s1R0q9P8o7N6m5L4k3J2h';
const FAKE_SENDGRID = 'SG.' + '9kLmNpQrSt2vWxYz4a' + '.' + '7mN9pQ2rS4tU6vW8xY0zA2bC4dE6fG8h';
const FAKE_HF = 'hf_' + '9xK2mP7qR4tV8wZ1cF5hJ3nL6pQ0sU';
const FAKE_RESEND = 're_' + '8wZ1cF5hJ3nL6pQ0sU9xK2mP7qR4tV';
const FAKE_NPM = 'npm_' + '7qR4tV8wZ1cF5hJ3nL6pQ0sU9xK2mP5aB8cD';
const FAKE_CF = '9a8B7c6D5e4F3g2H1j0K9m8N7p6Q5r4S3t2U';
const FAKE_DOTENV_LIVE_VALUE = 'SUPER_SECRET_ONLY_IN_DOTENV_99441122';

async function main() {
  console.log('\nRunning Webin AI Ignore & Env Leak Guard verification suite...\n');

  await test('Constants embed exact live Polar $29 checkout URL and org/product/benefit IDs', () => {
    assert.equal(POLAR_CHECKOUT_URL, LIVE_CHECKOUT_URL);
    assert.equal(POLAR_LICENSE_CONFIG.organizationId, '60e19796-32b1-46f5-9ebe-adb01caa1f32');
    assert.equal(POLAR_LICENSE_CONFIG.productId, 'c2834549-308f-419a-9cb2-8ea330e4492c');
    assert.equal(POLAR_LICENSE_CONFIG.licenseBenefitId, '5d51fc7c-682d-4eb5-92f3-83e29b90b026');
    assert.equal(POLAR_LICENSE_CONFIG.keyPrefix, 'WEBIN_AIGUARD_');
  });

  await test('GitIgnoreMatcher accurately handles globs, directories, anchoring, globstars & negations', () => {
    const matcher = new GitIgnoreMatcher(
      [
        '# comment',
        '.env',
        '.env.*',
        '!.env.example',
        '*.pem',
        'dist/',
        '/root-only.key',
        '**/secrets/*.json',
      ].join('\n')
    );

    assert.equal(matcher.ignores('.env'), true);
    assert.equal(matcher.ignores('apps/api/.env'), true);
    assert.equal(matcher.ignores('.env.local'), true);
    assert.equal(matcher.ignores('.env.production'), true);
    assert.equal(matcher.ignores('.env.example'), false, 'Safe negation !.env.example must un-ignore template');
    assert.equal(matcher.ignores('certs/tls.pem'), true);
    assert.equal(matcher.ignores('dist', true), true);
    assert.equal(matcher.ignores('dist/bundle.js', false), true);
    assert.equal(matcher.ignores('dist', false), false, 'dirOnly dist/ should not match a plain file named dist');
    assert.equal(matcher.ignores('root-only.key'), true);
    assert.equal(matcher.ignores('sub/root-only.key'), false, 'Anchored /root-only.key only matches at root');
    assert.equal(matcher.ignores('a/b/secrets/prod.json'), true);
  });

  await test('AIG-004 detects dangerous negations while permitting safe template negations', () => {
    const ignoreText = [
      '.env',
      '.env.*',
      '!.env.example',
      '!.env.sample',
      '!.env.template',
      '!id_rsa.pub',
      '!.env',
      '!.env.production',
      '!*.pem',
      '!*.key',
      '!*secret*',
      '!.*',
    ].join('\n');

    const dangerous = detectDangerousNegations(ignoreText);
    const patterns = dangerous.map((d) => d.pattern);
    assert.deepEqual(patterns, ['!.env', '!.env.production', '!*.pem', '!*.key', '!*secret*', '!.*']);
  });

  await test('AIG-002 detects 10+ live secret types and has ZERO false positives on placeholders', () => {
    const sample = [
      `OPENAI_API_KEY=${FAKE_OPENAI}`,
      `ANTHROPIC_API_KEY=${FAKE_ANTHROPIC}`,
      `STRIPE_SECRET_KEY=${FAKE_STRIPE}`,
      `STRIPE_RESTRICTED=${FAKE_STRIPE_RK}`,
      `AWS_ACCESS_KEY_ID=${FAKE_AWS_ID}`,
      `GITHUB_TOKEN=${FAKE_GH_PAT}`,
      `POLAR_TOKEN=${FAKE_POLAR}`,
      `SLACK_BOT_TOKEN=${FAKE_SLACK}`,
      `GOOGLE_API_KEY=${FAKE_GOOGLE}`,
      `DATABASE_URL=${FAKE_DB_URL}`,
      `SUPABASE_SERVICE_ROLE_KEY=${FAKE_SUPABASE_JWT}`,
      FAKE_PEM,
      '# Safe placeholders below MUST NOT trigger:',
      'OPENAI_API_KEY=YOUR_OPENAI_API_KEY_HERE',
      'OPENAI_FALLBACK=sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
      'AWS_EXAMPLE=AKIAIOSFODNN7EXAMPLE',
      'STRIPE_KEY=${STRIPE_SECRET_KEY}',
      'GITHUB_PAT=<github-token>',
      'DATABASE_URL=postgres://postgres:password@localhost:5432/mydb',
      'MYSQL_URL=mysql://root:changeme@127.0.0.1:3306/dev',
    ].join('\n');

    const matches = scanContentForSecrets(sample, '/repo/.env.example');
    assert.equal(matches.length, 12, `Expected exactly 12 live secret matches, got ${matches.length}`);
    for (const m of matches) {
      assert.ok(!m.redactedPreview.includes(m.rawMatch), 'Redacted preview must never expose raw secret');
    }
  });

  await test('Full workspace scan detects AIG-001 through AIG-005 accurately and never leaks .env values', () => {
    const tmp = makeTempDir();
    try {
      // Sensitive files (AIG-001)
      writeRel(tmp, '.env', `STRIPE_SECRET_KEY=${FAKE_DOTENV_LIVE_VALUE}\nUNDOCUMENTED_REDIS_URL=redis://secret\n`);
      writeRel(tmp, '.env.production', 'PROD_KEY=hidden_prod_val\n');
      writeRel(tmp, 'certs/server.pem', 'dummy pem file');
      writeRel(tmp, 'config/gcp-service-account.json', '{}');
      writeRel(tmp, 'data/app.sqlite', 'sqlite-stub');
      writeRel(tmp, '.npmrc', '//registry.npmjs.org/:_authToken=stub');

      // .gitignore ignores .env only (still exposed to Cursor, Claude, Windsurf, Copilot, JetBrains AI!)
      writeRel(tmp, '.gitignore', '.env\n!.env.production\n');

      // Tracked config / template files with live secrets (AIG-002)
      writeRel(
        tmp,
        '.env.example',
        [
          `STRIPE_SECRET_KEY=${FAKE_STRIPE}`,
          'PUBLIC_APP_URL=https://example.com',
          'SESSION_SIGNING_SECRET=aB9xK2mP7qR4tV8wZ1cF5hJ3nL6pQ0sU',
        ].join('\n')
      );
      writeRel(tmp, 'docker-compose.yml', `services:\n  api:\n    environment:\n      - DATABASE_URL=${FAKE_DB_URL}\n`);
      writeRel(tmp, 'wrangler.toml', `name = "worker"\n[vars]\nPOLAR_TOKEN = "${FAKE_POLAR}"\n`);
      writeRel(tmp, '.github/workflows/ci.yml', `env:\n  GH_PAT: ${FAKE_GH_PAT}\n`);

      // Heavy AI indexing bloat (AIG-003)
      writeRel(tmp, 'dist/bundle.min.js', 'console.log(1);\n'.repeat(200));
      writeRel(tmp, 'analytics/events.csv', 'id,ts,payload\n'.repeat(200));

      const audit = scanWorkspace(tmp);
      const byRule = (id) => audit.findings.filter((f) => f.ruleId === id);

      assert.ok(byRule('AIG-001').length >= 6, 'Should detect all 6 unprotected secret files');
      const envExposure = audit.secretExposures.find((s) => s.relPath === '.env');
      assert.ok(envExposure, 'Should include .env exposure entry');
      assert.equal(envExposure.gitIgnored, true, '.env is ignored by .gitignore');
      assert.equal(envExposure.severity, 'high', '.env in .gitignore only should be HIGH');
      assert.ok(
        envExposure.exposedAiTools.some((t) => t.includes('Cursor')),
        'Should report Cursor exposure explicitly'
      );
      assert.ok(
        envExposure.exposedAiTools.some((t) => t.includes('Claude Code')),
        'Should report Claude Code exposure explicitly'
      );

      assert.equal(byRule('AIG-002').length, 4, 'Should detect 4 hardcoded live secrets across tracked files');
      assert.ok(byRule('AIG-003').length >= 2, 'Should detect dist/ and analytics/events.csv bloat');
      assert.ok(audit.totalBloatBytes > 3000, 'Should report non-zero bloat bytes');
      assert.equal(byRule('AIG-004').length, 1, 'Should detect !.env.production dangerous negation');
      assert.ok(
        byRule('AIG-005').some((f) => f.missingEnvKeys?.includes('UNDOCUMENTED_REDIS_URL')),
        'Should detect undocumented .env key'
      );
      assert.ok(
        byRule('AIG-005').some((f) => f.matchedPreview.includes('SESSION_SIGNING_SECRET')),
        'Should detect suspicious high-entropy value in .env.example'
      );

      // SECURITY INVARIANT: Neither .env values nor raw AIG-002 secrets may appear in ANY report!
      const jsonReport = formatJsonReport(audit);
      const sarifReport = buildSarifReport(audit);
      const mdReport = buildMarkdownReport(audit);

      for (const output of [jsonReport, sarifReport, mdReport]) {
        assert.ok(!output.includes(FAKE_DOTENV_LIVE_VALUE), 'Report MUST NEVER contain .env values');
        assert.ok(!output.includes(FAKE_STRIPE), 'Report MUST NEVER contain raw Stripe secret');
        assert.ok(!output.includes(FAKE_POLAR), 'Report MUST NEVER contain raw Polar token');
        assert.ok(!output.includes(FAKE_GH_PAT), 'Report MUST NEVER contain raw GitHub PAT');
        assert.ok(!output.includes('S3cur3Pr0d!9xK2'), 'Report MUST NEVER contain raw DB password');
      }

      // Validate SARIF 2.1.0 structure
      const sarif = JSON.parse(sarifReport);
      assert.equal(sarif.version, '2.1.0');
      assert.equal(sarif.runs[0].tool.driver.rules.length, 5);
      assert.equal(sarif.runs[0].results.length, audit.findings.length);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('Non-destructive hardening preserves custom user lines, is idempotent, and clears AIG-001/003', () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, '.env', 'API_KEY=secret\n');
      writeRel(tmp, 'dist/app.js', 'x'.repeat(2500));
      writeRel(tmp, '.cursorignore', '# My custom user rule\nmy-custom-folder/\n');

      const merged = mergeIgnoreContent({
        existingContent: '# My custom user rule\nmy-custom-folder/\n',
        patternsToEnsure: ['.env', 'dist/'],
      });
      assert.ok(merged.nextContent.includes('# My custom user rule'));
      assert.ok(merged.nextContent.includes('my-custom-folder/'));
      assert.deepEqual(merged.addedPatterns, ['.env', 'dist/']);

      const first = hardenWorkspace(tmp);
      assert.ok(first.changes.length >= 2, 'Should update .cursorignore and create .claudeignore');
      const cursorContent = fs.readFileSync(path.join(tmp, '.cursorignore'), 'utf8');
      assert.ok(cursorContent.includes('# My custom user rule\nmy-custom-folder/'), 'User lines preserved');

      // Re-running must be idempotent (0 new additions)
      const second = hardenWorkspace(tmp);
      assert.equal(second.changes.length, 0, 'Second harden run should make 0 redundant edits');

      // Post-harden scan should have 0 AIG-001 and 0 AIG-003 findings
      const after = scanWorkspace(tmp, { checkEnvDrift: false });
      assert.equal(after.findings.length, 0, `Expected 0 findings after harden, got ${after.findings.length}`);
      assert.equal(after.score, 100);
      assert.equal(after.grade, 'A');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('14-Day Zero-Card Auto Trial & Polar.sh License Client validate WEBIN_AIGUARD_ keys', async () => {
    let storedLicense;
    let storedTrialStart;
    let nowMs = 1_700_000_000_000;
    const calls = [];

    const client = new PolarLicenseClient({
      storage: {
        get: () => storedLicense,
        set: (s) => {
          storedLicense = s;
        },
      },
      trialStorage: {
        get: () => storedTrialStart,
        set: (t) => {
          storedTrialStart = t;
        },
      },
      now: () => nowMs,
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init?.body ?? '{}') });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'polar-key-001',
            key: 'WEBIN_AIGUARD_1111-2222-3333-4444',
            status: 'granted',
            customer: { email: 'buyer@acme.dev' },
            expires_at: null,
          }),
        };
      },
    });

    // 1. Auto trial starts on first install
    const started = await client.ensureAutoTrial();
    assert.equal(started.started, true);
    assert.equal(started.trial.daysRemaining, 14);
    assert.equal(started.trial.isProActive, true);

    const entDay1 = await client.getEntitlements();
    assert.equal(entDay1.tier, 'pro');
    assert.equal(entDay1.source, 'trial');
    assert.equal(entDay1.sarifAndMarkdownExport, true);
    assert.equal(entDay1.teamIgnorePolicySync, true);

    // 2. Expiring soon on day 12
    nowMs += 12 * DAY_MS;
    const trialDay12 = getTrialState(storedTrialStart, nowMs);
    assert.equal(trialDay12.status, 'expiring_soon');
    assert.equal(trialDay12.daysRemaining, 2);

    // 3. Expired on day 15 -> reverts cleanly to Free
    nowMs += 3 * DAY_MS;
    const entDay15 = await client.getEntitlements();
    assert.equal(entDay15.tier, 'free');
    assert.equal(entDay15.source, 'free');
    assert.equal(entDay15.sarifAndMarkdownExport, false);

    // 4. Activate Polar license key -> validates against Polar API with exact org ID
    const act = await client.activate('WEBIN_AIGUARD_1111-2222-3333-4444', 'VSCode-DevBox');
    assert.equal(act.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.polar.sh/v1/customer-portal/license-keys/validate');
    assert.equal(calls[0].body.organization_id, '60e19796-32b1-46f5-9ebe-adb01caa1f32');
    assert.equal(calls[0].body.key, 'WEBIN_AIGUARD_1111-2222-3333-4444');

    const entPaid = await client.getEntitlements();
    assert.equal(entPaid.tier, 'pro');
    assert.equal(entPaid.isPaid, true);
    assert.equal(entPaid.source, 'paid');

    // 5. Pure getProEntitlements sanity check
    assert.equal(getProEntitlements({ tier: 'free', status: 'inactive' }).tier, 'free');
  });

  await test('Zero-dep Node 20+ CLI handles --help, --json, --sarif, --fail-on, --fix & --sync-all', () => {
    const helpRes = spawnSync(process.execPath, [CLI_PATH, '--help'], { encoding: 'utf8' });
    assert.equal(helpRes.status, 0);
    assert.ok(helpRes.stdout.includes(LIVE_CHECKOUT_URL), 'CLI --help must include live Polar checkout URL');

    const tmp = makeTempDir();
    try {
      writeRel(tmp, '.env', 'APP_SECRET=private_val_only\nNEW_FEATURE_FLAG=1\n');
      writeRel(tmp, '.env.example', `OPENAI_API_KEY=${FAKE_OPENAI}\n`);
      writeRel(tmp, '.gitignore', '.env\n!.env\n');
      writeRel(tmp, 'dist/chunk.min.js', 'a'.repeat(3000));

      const sarifOut = path.join(tmp, 'out', 'report.sarif');

      // Audit with --fail-on high should exit 1 and write SARIF 2.1.0
      const dirtyRes = spawnSync(
        process.execPath,
        [CLI_PATH, tmp, '--json', '--sarif', sarifOut, '--fail-on', 'high'],
        { encoding: 'utf8' }
      );
      assert.equal(dirtyRes.status, 1, 'Dirty repo must exit 1 with --fail-on high');
      const parsedJson = JSON.parse(dirtyRes.stdout);
      assert.ok(parsedJson.counts.critical >= 1);
      assert.ok(fs.existsSync(sarifOut), 'SARIF file must be created');
      const sarifParsed = JSON.parse(fs.readFileSync(sarifOut, 'utf8'));
      assert.equal(sarifParsed.version, '2.1.0');
      assert.ok(!fs.readFileSync(sarifOut, 'utf8').includes(FAKE_OPENAI), 'SARIF must redact raw secrets');

      // Run --fix --sync-all -> hardens all 5 AI ignores, redacts template secret, comments out !.env, syncs .env.example
      const fixRes = spawnSync(
        process.execPath,
        [CLI_PATH, tmp, '--fix', '--sync-all', '--json', '--fail-on', 'high'],
        { encoding: 'utf8' }
      );
      assert.equal(fixRes.status, 0, `Expected exit 0 after --fix, stderr=${fixRes.stderr}`);
      const fixedJson = JSON.parse(fixRes.stdout);
      assert.equal(fixedJson.counts.critical, 0);
      assert.equal(fixedJson.counts.high, 0);
      assert.equal(fixedJson.score, 100);
      assert.equal(fixedJson.grade, 'A');

      for (const ig of ['.cursorignore', '.claudeignore', '.aiignore', '.copilotignore', '.windsurfignore']) {
        assert.ok(fs.existsSync(path.join(tmp, ig)), `Expected --sync-all to create ${ig}`);
      }

      // Verify .env.example has placeholder key names and NEVER copied private_val_only
      const tplAfter = fs.readFileSync(path.join(tmp, '.env.example'), 'utf8');
      assert.ok(tplAfter.includes('NEW_FEATURE_FLAG=YOUR_NEW_FEATURE_FLAG_HERE'));
      assert.ok(!tplAfter.includes('private_val_only'));
      assert.ok(!tplAfter.includes(FAKE_OPENAI));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('Zero-dep GitHub Action writes SARIF, outputs, step summary & posts PR comment', async () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, '.env', 'SECRET_X=val\n');
      writeRel(tmp, '.env.example', `STRIPE_KEY=${FAKE_STRIPE}\n`);

      const ghOut = path.join(tmp, 'gh_output.txt');
      const ghSummary = path.join(tmp, 'gh_summary.md');
      const ghEvent = path.join(tmp, 'event.json');
      const sarifFile = path.join(tmp, 'action.sarif');
      fs.writeFileSync(ghEvent, JSON.stringify({ pull_request: { number: 42 } }), 'utf8');

      const fetchCalls = [];
      const logs = [];
      const res = await runGitHubAction(
        {
          INPUT_PATH: tmp,
          'INPUT_FAIL-ON': 'high',
          'INPUT_SARIF-FILE': sarifFile,
          'INPUT_COMMENT-PR': 'true',
          'INPUT_GITHUB-TOKEN': 'ghs_mock_token',
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_EVENT_PATH: ghEvent,
          GITHUB_REPOSITORY: 'webin-studio/demo-repo',
          GITHUB_OUTPUT: ghOut,
          GITHUB_STEP_SUMMARY: ghSummary,
        },
        {
          log: (m) => logs.push(m),
          fetchImpl: async (url, init) => {
            fetchCalls.push({ url, method: init?.method });
            if (init?.method === 'GET') {
              return { ok: true, status: 200, json: async () => [] };
            }
            return { ok: true, status: 201, json: async () => ({ id: 9001 }) };
          },
        }
      );

      assert.equal(res.failed, true);
      assert.equal(res.prCommentResult.status, 'created');
      assert.ok(fs.existsSync(sarifFile));
      assert.ok(fs.readFileSync(ghOut, 'utf8').includes('grade='));
      assert.ok(fs.readFileSync(ghSummary, 'utf8').includes(LIVE_CHECKOUT_URL));
      assert.ok(logs.some((l) => l.startsWith('::error ')));
      assert.equal(fetchCalls.length, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('AIG-001 covers SSH keys, Firebase Admin SDK, kubeconfig, secrets.yaml, .pypirc & .netrc', () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, 'keys/id_rsa', 'stub');
      writeRel(tmp, 'keys/id_ed25519', 'stub');
      writeRel(tmp, 'keys/id_rsa.pub', 'public key ok');
      writeRel(tmp, 'config/app-firebase-adminsdk-991a.json', '{}');
      writeRel(tmp, 'deploy/secrets.yaml', 'secret: stub');
      writeRel(tmp, 'deploy/kubeconfig', 'apiVersion: v1');
      writeRel(tmp, '.pypirc', '[pypi]');
      writeRel(tmp, '.netrc', 'machine api');

      const audit = scanWorkspace(tmp);
      const exposedRels = audit.secretExposures.map((s) => s.relPath);
      assert.ok(exposedRels.includes('keys/id_rsa'));
      assert.ok(exposedRels.includes('keys/id_ed25519'));
      assert.ok(!exposedRels.includes('keys/id_rsa.pub'), 'Public .pub SSH keys must NOT be flagged');
      assert.ok(exposedRels.includes('config/app-firebase-adminsdk-991a.json'));
      assert.ok(exposedRels.includes('deploy/secrets.yaml'));
      assert.ok(exposedRels.includes('deploy/kubeconfig'));
      assert.ok(exposedRels.includes('.pypirc'));
      assert.ok(exposedRels.includes('.netrc'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('AIG-002 scans vercel.json, netlify.toml, appsettings.json & README.md with SendGrid/HF/Resend/npm/CF', () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, 'vercel.json', JSON.stringify({ env: { SENDGRID_KEY: FAKE_SENDGRID } }));
      writeRel(tmp, 'netlify.toml', `[build.environment]\nCLOUDFLARE_API_TOKEN = "${FAKE_CF}"\n`);
      writeRel(tmp, 'appsettings.json', JSON.stringify({ HfToken: FAKE_HF, Resend: FAKE_RESEND }));
      writeRel(tmp, 'README.md', `Run with token \`${FAKE_NPM}\`.\n`);

      const audit = scanWorkspace(tmp);
      const aig002 = audit.findings.filter((f) => f.ruleId === 'AIG-002');
      assert.equal(aig002.length, 5, `Expected 5 AIG-002 findings, got ${aig002.length}`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('AIG-003 detects .next/, coverage/, *.parquet, *.sql & *.log bloat with token estimates', () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, '.next/static/chunk.js', 'x'.repeat(2048));
      writeRel(tmp, 'coverage/lcov.info', 'y'.repeat(2048));
      writeRel(tmp, 'data/warehouse.parquet', 'z'.repeat(3000));
      writeRel(tmp, 'dumps/backup.sql', 'INSERT INTO t VALUES (1);\n'.repeat(120));
      writeRel(tmp, 'logs/server.log', 'INFO request ok\n'.repeat(120));

      const audit = scanWorkspace(tmp);
      const aig003 = audit.findings.filter((f) => f.ruleId === 'AIG-003');
      assert.equal(aig003.length, 5, `Expected 5 AIG-003 findings, got ${aig003.length}`);
      assert.ok(audit.totalEstimatedWastedTokens > 1500);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('PolarLicenseClient handles 7-day offline grace period and expires on day 8', async () => {
    let nowMs = 1_700_000_000_000;
    let stored = {
      tier: 'pro',
      licenseKey: 'WEBIN_AIGUARD_ABCD-1234-EFGH-5678',
      instanceId: 'polar-key-999',
      status: 'active',
      lastValidatedAt: nowMs,
      expiresAt: null,
    };

    const client = new PolarLicenseClient({
      storage: {
        get: () => stored,
        set: (s) => {
          stored = s;
        },
      },
      now: () => nowMs,
      fetchImpl: async () => {
        throw new Error('ENOTFOUND api.polar.sh');
      },
    });

    // Day 3 offline -> still Pro via offline grace
    nowMs += 3 * DAY_MS;
    const day3 = await client.validateStored();
    assert.equal(day3.ok, true);
    assert.equal(day3.state.status, 'grace_offline');
    assert.equal((await client.getEntitlements()).isPaid, true);

    // Day 8 offline -> grace expired -> reverts to Free
    nowMs += 5 * DAY_MS;
    const day8 = await client.validateStored();
    assert.equal(day8.ok, false);
    assert.equal(day8.state.tier, 'free');
    assert.equal(day8.state.status, 'expired');
  });

  await test('CLI --markdown outputs clean Markdown audit table containing live Polar Pro CTA', () => {
    const tmp = makeTempDir();
    try {
      writeRel(tmp, '.env', 'FOO=bar\n');
      const res = spawnSync(process.execPath, [CLI_PATH, tmp, '--markdown'], { encoding: 'utf8' });
      assert.equal(res.status, 0);
      assert.ok(res.stdout.includes('<!-- webin-ai-ignore-guard-audit -->'));
      assert.ok(res.stdout.includes('AIG-001'));
      assert.ok(res.stdout.includes(LIVE_CHECKOUT_URL));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
