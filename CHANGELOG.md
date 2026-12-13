# Changelog

All notable changes to **Webin AI Ignore & Env Leak Guard** are documented in this file.

## [1.0.0] - 2026-12-13

### Added
- **5 Core Privacy & Secret Leak Rules (`AIG-001` – `AIG-005`):**
  - `AIG-001`: Unprotected secret files (`.env*`, `*.pem`, `*.key`, `id_rsa`, `id_ed25519`, `*service-account*.json`, `*firebase-adminsdk*.json`, `credentials.json`, `secrets.yaml`, `kubeconfig`, `*.sqlite`, `*.db`, `.npmrc`, `.pypirc`, `.netrc`) with full gitignore glob parsing across `.cursorignore`, `.claudeignore`, `.aiignore`, `.copilotignore`, `.windsurfignore`, and `.gitignore`.
  - `AIG-002`: 29 live secret detectors across tracked templates, Docker Compose, Wrangler, Vercel, Netlify, appsettings, GitHub Actions, and README files with strict placeholder exclusion.
  - `AIG-003`: AI indexing noise & token/speed bloat detection (`dist/`, `build/`, `.next/`, `out/`, `coverage/`, `vendor/`, `target/`, `*.min.js`, `*.map`, `*.csv`, `*.parquet`, `*.log`, `*.sql`).
  - `AIG-004`: Dangerous un-ignore negation rule detector (`!.env`, `!*.pem`, `!*secret*`, etc., safely permitting `!.env.example`).
  - `AIG-005`: Key-name-only `.env` vs `.env.example` drift & suspicious template value audit (never reads or exposes `.env` values).
- **VS Code / Cursor / Windsurf Extension UI:**
  - Live Status Bar Shield (`AI Leak Risk: N` / `AI Ignore Guard: Clean`).
  - Non-destructive 1-click `.cursorignore` & `.claudeignore` generator/hardener.
  - Inline CodeActionProvider QuickFixes for secret redaction, unsafe negation commenting, and `.env.example` key syncing.
  - Activity Bar Audit TreeView & Dark-Mode Audit Dashboard Webview.
  - 14-day zero-card automatic Pro trial + Polar.sh Lifetime Pro (`WEBIN_AIGUARD_`) validation with 7-day offline grace.
  - SARIF 2.1.0 & Markdown audit report exporters.
- **Zero-Dependency Node 20+ CLI & Reusable GitHub Action:**
  - `bin/webin-ai-ignore-guard.mjs` (`--fix`, `--sync-all`, `--sarif`, `--json`, `--markdown`, `--fail-on`).
  - `action.yml` + `bin/github-action.mjs` with native annotations, step summary, SARIF output, and PR comment upsert.
  - `skills/ai-ignore-audit/SKILL.md` for AI coding agents.
