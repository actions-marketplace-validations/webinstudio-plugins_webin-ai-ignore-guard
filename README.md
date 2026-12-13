# Webin AI Ignore & Env Leak Guard

[![Install on VS Code Marketplace](https://img.shields.io/badge/VS_Code_Marketplace-Install_Free_(14--Day_Pro_Trial)-007ACC?style=for-the-badge&logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=webin-studio.webin-ai-ignore-guard)

> **Try Instantly in Your Browser (100% Local, Zero Uploads):** [Webin AI Config Security & `.cursorignore` Scanner](https://webinstudio-plugins.github.io/webin-studio-products/scanner.html#ignore) — paste your `.gitignore` / `.cursorignore` / `.env` sample to detect leaks and generate hardened ignore files with zero network calls.
>
> **Complete 3-in-1 AI Security Suite ($49 Lifetime — Save $38 / 44% Off):** Unlock Pro across **MCP Guard + AgentRules Guard + AI Ignore Guard** with a single checkout: [Get the 3-in-1 Lifetime Bundle on Polar.sh](https://buy.polar.sh/polar_cl_wFPg8AlTCi75rNNyMqmluSwyBOwpLeiTmMN6o0oCPlp)


**100% offline, zero-telemetry AI IDE privacy & secret leak guard for VS Code, Cursor, Windsurf, Claude Code & GitHub Copilot.**

Stop AI coding agents from silently indexing `.env`, private keys, cloud service accounts, and local databases — and catch hardcoded live API keys in `.env.example`, `docker-compose.yml`, `wrangler.toml`, and GitHub Actions before they ever leave your laptop.

> **14-Day Free Pro Trial (Zero Credit Card Required)** starts automatically on first install. Real-time scanning, diagnostics, status bar shield, inline QuickFixes, and single-workspace `.cursorignore`/`.claudeignore` hardening are **free forever**. Unlock Lifetime Pro (SARIF 2.1.0 / Markdown CI exports, multi-workspace bulk hardening & 5-IDE team policy sync) for **$29 one-time** (3 machine activations, no subscription):
>
> **[Unlock Lifetime Pro ($29 one-time via Polar.sh)](https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy)**

---

## Why This Matters

Listing `.env` in `.gitignore` **does not stop AI coding agents** from reading or indexing local secrets. Cursor, Claude Code, Windsurf, Copilot, and JetBrains AI each look at their own ignore files (`.cursorignore`, `.claudeignore`, `.windsurfignore`, `.copilotignore`, `.aiignore`). One missing rule — or one careless `!.env.*` negation — can expose production keys directly into LLM prompts.

---

## Security & Hygiene Rules (`AIG-001` – `AIG-005`)

| Rule | Severity | What It Catches |
| :--- | :--- | :--- |
| **`AIG-001`** | `CRITICAL` / `HIGH` | **Unprotected Secret Files Exposed to AI IDEs** — Scans for `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa`, `id_ed25519`, `*service-account*.json`, `*firebase-adminsdk*.json`, `credentials.json`, `secrets.yaml`, `kubeconfig`, `*.sqlite`, `*.db`, `.npmrc`, `.pypirc`, `.netrc`. Parses `.cursorignore`, `.claudeignore`, `.aiignore`, `.copilotignore`, `.windsurfignore`, and `.gitignore` with full gitignore glob matching to report **exactly which AI tools** can currently read each secret file. |
| **`AIG-002`** | `CRITICAL` | **Hardcoded Live Secrets in Tracked Config / Template Files** — Scans `.env.example`, `.env.sample`, `.env.template`, `docker-compose.yml`, `wrangler.toml`, `vercel.json`, `netlify.toml`, `appsettings.json`, `.github/workflows/*.yml`, and `README.md` against **29 live secret patterns** (OpenAI `sk-proj-`/`sk-`, Anthropic `sk-ant-`, Stripe `sk_live_`/`rk_live_`/`whsec_`, AWS `AKIA`, GitHub `ghp_`/`github_pat_`, Polar `polar_oat_`, Cloudflare, Slack `xox*-`, Supabase JWT/PAT, Google `AIza`, PEM private keys, DB URLs with real passwords, Discord, SendGrid, Twilio, HuggingFace, Replicate, Resend, Linear, npm, PyPI, Doppler, Vercel). Zero false positives on placeholders (`YOUR_KEY_HERE`, `changeme`, `${VAR}`, `<token>`). |
| **`AIG-003`** | `MEDIUM` | **AI Indexing Noise & Token/Speed Bloat** — Flags heavy unignored build/data directories & files (`dist/`, `build/`, `.next/`, `out/`, `coverage/`, `vendor/`, `target/`, `*.min.js`, `*.map`, `*.csv`, `*.parquet`, `*.log`, `*.sql`) missing from `.cursorignore`/`.claudeignore` with disk MB & estimated wasted token noise. |
| **`AIG-004`** | `HIGH` | **Dangerous Negation / Un-Ignore Rules** — Flags `!.env`, `!.env.*`, `!*.pem`, `!*.key`, `!*secret*`, `!.*` inside ignore files that accidentally re-expose secrets (while safely permitting `!.env.example`, `!.env.sample`, `!.env.template`). |
| **`AIG-005`** | `LOW` / `INFO` | **`.env` vs `.env.example` Drift** — Compares key *names* in `.env` against `.env.example` (**never reads, logs, or exposes `.env` values!**) and warns about undocumented keys or suspicious high-entropy values inside `.env.example`. |

---

## Key Features

- **Live Status Bar Shield:** Displays `$(shield) AI Leak Risk: N` (highlighted warning background) when critical/high leaks exist, and `$(shield) AI Ignore Guard: Clean` when protected.
- **1-Click Non-Destructive Hardening:** `Webin AI Ignore Guard: Generate / Harden .cursorignore & .claudeignore` cleanly merges missing secret & noise rules under a managed block without wiping or reordering your existing rules.
- **Inline QuickFixes (`Cmd/Ctrl + .`):**
  - Redact leaked secrets in `.env.example` / configs directly to safe placeholders (`YOUR_OPENAI_API_KEY_HERE`, `${{ secrets.KEY }}`, etc.)
  - Comment out dangerous un-ignore lines (`!.env`, `!*.pem`)
  - Append missing `.env` key names as placeholders into `.env.example`
- **Activity Bar Audit Tree & Dark-Mode Dashboard:** Full AI IDE coverage matrix, security score (0–100 / Grade A–F), and click-to-jump diagnostics.
- **100% Local & Zero Telemetry:** Zero runtime npm dependencies, zero analytics, zero file uploads. The only optional network request is Polar.sh license key validation when activating a Pro key.

---

## Free vs Lifetime Pro ($29 One-Time)

| Feature | Free (Forever) | Lifetime Pro ($29 Once / 14-Day Free Trial) |
| :--- | :---: | :---: |
| Real-time `AIG-001` – `AIG-005` diagnostics & Status Bar Shield | ✅ | ✅ |
| 1-click `.cursorignore` & `.claudeignore` hardening (single workspace) | ✅ | ✅ |
| Inline QuickFix secret redaction & `.env.example` key sync | ✅ | ✅ |
| Built-in Zero-Dep Node 20+ CLI (`webin-ai-ignore-guard`) | ✅ | ✅ |
| **SARIF 2.1.0 & Markdown Audit Report Export** (GitHub Code Scanning / SOC 2) | 14-day trial | ✅ Forever |
| **Multi-Workspace Bulk Hardening** (monorepos / multi-root workspaces) | 14-day trial | ✅ Forever |
| **5-IDE Team AI Ignore Policy Sync** (`.cursorignore` + `.claudeignore` + `.aiignore` + `.copilotignore` + `.windsurfignore`) | 14-day trial | ✅ Forever |

👉 **[Unlock Lifetime Pro ($29 one-time · 3 machine activations)](https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy)**

---

## Built-In Zero-Dependency Node 20+ CLI

No `npm install` or external runtime dependencies required:

```bash
# Audit current workspace
node bin/webin-ai-ignore-guard.mjs .

# Auto-harden .cursorignore & .claudeignore, redact leaked template secrets & fix unsafe un-ignores
node bin/webin-ai-ignore-guard.mjs . --fix

# Sync all 5 AI ignore files (.cursorignore, .claudeignore, .aiignore, .copilotignore, .windsurfignore)
node bin/webin-ai-ignore-guard.mjs . --fix --sync-all

# CI Gate with SARIF 2.1.0 export
node bin/webin-ai-ignore-guard.mjs . --fail-on high --sarif ai-ignore-guard.sarif

# JSON or Markdown PR report
node bin/webin-ai-ignore-guard.mjs . --json
node bin/webin-ai-ignore-guard.mjs . --markdown > audit-report.md
```

---

## Reusable GitHub Action (`action.yml`)

```yaml
name: AI Ignore & Env Leak Audit
on: [push, pull_request]

permissions:
  contents: read
  security-events: write
  pull-requests: write

jobs:
  ai-ignore-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./ # or webin-studio/webin-ai-ignore-guard@v1
        with:
          fail-on: high
          sarif-file: ai-ignore-guard.sarif
          comment-pr: 'true'
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: ai-ignore-guard.sarif
```

---

## Built by Webin Studio

- Product Portal: https://webinstudio-plugins.github.io/webin-studio-products/#ai-ignore-guard
- Lifetime Pro Checkout ($29 one-time): https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy
- Support: `support@webinstudio.co.kr`
- License: MIT
