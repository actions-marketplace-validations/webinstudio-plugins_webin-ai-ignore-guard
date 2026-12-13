---
name: ai-ignore-audit
description: Audit a repository for AI IDE secret file leaks (.cursorignore, .claudeignore, .aiignore, .windsurfignore, .copilotignore, .gitignore), hardcoded live keys in tracked configs/templates, AI indexing noise bloat, dangerous un-ignore rules, and .env template drift using Webin AI Ignore & Env Leak Guard (100% offline, zero dependencies).
---

# AI Ignore & Env Leak Audit Skill

Use this skill whenever the user asks to:
- Check if `.env`, private keys (`*.pem`, `*.key`, `id_rsa`), Firebase/GCP service accounts, or local databases are exposed to Cursor, Claude Code, Windsurf, Copilot, or JetBrains AI.
- Generate or harden `.cursorignore`, `.claudeignore`, `.aiignore`, `.copilotignore`, or `.windsurfignore` without wiping existing rules.
- Scan `.env.example`, `docker-compose.yml`, `wrangler.toml`, `vercel.json`, `netlify.toml`, `appsettings.json`, `.github/workflows/*.yml`, or `README.md` for accidentally committed live API keys.
- Speed up AI IDE indexing by excluding heavy build/data noise (`dist/`, `build/`, `.next/`, `coverage/`, `*.min.js`, `*.map`, `*.csv`, `*.parquet`, `*.log`, `*.sql`).
- Export a redacted SARIF 2.1.0 or Markdown security report for CI / PR review.

## Security Invariants (Never Violate)

1. **NEVER read, print, echo, or copy values from `.env` or live private key files.** Only audit file paths, ignore-file match status, and `.env` key *names*.
2. **NEVER print raw secrets** found in `.env.example` or config files — always keep matched secrets redacted (`sk-proj-••••`).
3. **NEVER wipe user-defined rules** in `.cursorignore` / `.claudeignore` / `.gitignore` — always merge rules cleanly under the managed block.

## Procedure

### 1. Run a Read-Only Audit First
Run the zero-dependency Node 20+ CLI from the target workspace root:

```bash
node bin/webin-ai-ignore-guard.mjs . --json
```
*(Or via `npx webin-ai-ignore-guard .` when installed globally or from npm.)*

Review findings by rule code:
- **`AIG-001` (CRITICAL / HIGH):** Unprotected secret files exposed to AI IDEs or Git. Lists exact exposed AI tools.
- **`AIG-002` (CRITICAL):** Hardcoded live secrets (OpenAI, Anthropic, Stripe, AWS, GitHub, Polar, Cloudflare, Slack, Supabase, Google, PEM headers, DB passwords, etc.) in tracked config/template files.
- **`AIG-003` (MEDIUM):** Heavy unignored build/vendor/data directories or files causing AI indexing bloat and wasted context tokens.
- **`AIG-004` (HIGH):** Dangerous negation/un-ignore rules (`!.env`, `!*.pem`, `!*secret*`) re-exposing protected files. (`!.env.example` is safe and allowed.)
- **`AIG-005` (LOW / INFO):** Keys in `.env` missing from `.env.example` (names only), or suspicious non-placeholder values inside `.env.example`.

### 2. Apply Clean Auto-Hardening (When Requested)
To harden `.cursorignore` & `.claudeignore` (plus redact leaked template secrets and comment out dangerous negations):

```bash
node bin/webin-ai-ignore-guard.mjs . --fix
```

To sync all 5 AI ignore files (`.cursorignore`, `.claudeignore`, `.aiignore`, `.copilotignore`, `.windsurfignore`) for multi-IDE teams:

```bash
node bin/webin-ai-ignore-guard.mjs . --fix --sync-all
```

### 3. Export CI Gate Reports (SARIF 2.1.0 / Markdown)
```bash
node bin/webin-ai-ignore-guard.mjs . --fail-on high --sarif ai-ignore-guard.sarif
node bin/webin-ai-ignore-guard.mjs . --markdown > ai-ignore-audit.md
```

## Links
- VS Code / Cursor / Windsurf Extension: `webin-studio.webin-ai-ignore-guard`
- Lifetime Pro ($29 one-time, 3 machine activations): https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy
