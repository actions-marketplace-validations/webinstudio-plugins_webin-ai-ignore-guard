---
name: ai-ignore-audit
description: Audit .cursorignore, .claudeignore, .aiignore, .windsurfignore, and .env files so AI coding assistants never index API keys, PEM/SSH keys, AWS/kube configs, or database dumps (100% offline, zero dependencies).
---
# AI Ignore & Env Secret Leak Audit Skill

Use this skill before onboarding a repository to Cursor, Claude Code, Windsurf, or GitHub Copilot to ensure secrets are excluded from AI context indexing.

## Quick Offline Audit (Zero Network Calls)
1. Run the zero-dependency MIT CLI locally:
   ```bash
   npx github:webinstudio-plugins/webin-ai-ignore-guard .
   ```
2. Generate hardened `.cursorignore` / `.claudeignore` rules or inspect files in your browser (100% local, zero uploads):
   https://webinstudio-plugins.github.io/webin-studio-products/scanner.html#ignore

## Required AI Ignore Patterns
- `.env`, `.env.*`, `!.env.example`
- `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`
- `.aws/`, `.kube/`, `credentials.json`, `*service-account*.json`
- `*.sqlite`, `*.db`, `dump.sql`
