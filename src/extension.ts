import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  DAY_MS,
  POLAR_CHECKOUT_URL,
  POLAR_LICENSE_CONFIG,
  PRO_PRICING_LABEL,
  TOOL_NAME,
  TOOL_VERSION,
} from './constants';
import { renderDashboardHtml } from './dashboardHtml';
import { buildMarkdownReport, buildSarifReport } from './formatters';
import {
  appendMissingEnvKeys,
  hardenWorkspace,
  redactSecretsInFileContent,
} from './hardener';
import { PolarLicenseClient, resolveCheckoutUrl } from './license';
import {
  DEFAULT_ENFORCED_AI_IGNORES,
  formatBytes,
  isRelevantAuditFile,
  scanWorkspace,
} from './scanner';
import { AiIgnoreTreeProvider } from './treeProvider';
import {
  AiIgnoreFileName,
  AuditFinding,
  LicenseState,
  ProEntitlements,
  WorkspaceAuditResult,
} from './types';

const LICENSE_STORAGE_KEY = 'webinAiIgnoreGuard.licenseState.v1';
const TRIAL_STARTED_STORAGE_KEY = 'webinAiIgnoreGuard.trialStartedAt.v1';
const LAST_TRIAL_PROMPT_STORAGE_KEY = 'webinAiIgnoreGuard.lastTrialPromptAt.v1';

function toVsCodeSeverity(severity: AuditFinding['severity']): vscode.DiagnosticSeverity {
  switch (severity) {
    case 'critical':
      return vscode.DiagnosticSeverity.Error;
    case 'high':
    case 'medium':
      return vscode.DiagnosticSeverity.Warning;
    default:
      return vscode.DiagnosticSeverity.Information;
  }
}

class AiIgnoreQuickFixProvider implements vscode.CodeActionProvider {
  private readonly findingsByUri = new Map<string, AuditFinding[]>();

  setFindings(uriKey: string, items: AuditFinding[]): void {
    this.findingsByUri.set(uriKey, items);
  }

  clear(): void {
    this.findingsByUri.clear();
  }

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range
  ): vscode.CodeAction[] {
    const items = this.findingsByUri.get(document.uri.toString()) ?? [];
    if (items.length === 0) {
      return [];
    }

    const actions: vscode.CodeAction[] = [];
    let hasAig002 = false;
    let addedHardenAction = false;

    for (const item of items) {
      if (!item.quickFix) {
        continue;
      }
      const itemRange = new vscode.Range(
        item.span.line,
        item.span.character,
        item.span.endLine,
        item.span.endCharacter
      );
      if (!itemRange.intersection(range) && item.span.line !== range.start.line) {
        continue;
      }

      if (item.quickFix.kind === 'replace_span' && item.quickFix.replacement !== undefined) {
        if (item.ruleId === 'AIG-002') {
          hasAig002 = true;
        }
        const action = new vscode.CodeAction(item.quickFix.title, vscode.CodeActionKind.QuickFix);
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, itemRange, item.quickFix.replacement);
        action.edit = edit;
        action.isPreferred = true;
        actions.push(action);
      } else if (item.quickFix.kind === 'harden_ignores' && !addedHardenAction) {
        addedHardenAction = true;
        const action = new vscode.CodeAction(item.quickFix.title, vscode.CodeActionKind.QuickFix);
        action.command = {
          command: 'webinAiIgnoreGuard.hardenIgnores',
          title: item.quickFix.title,
        };
        action.isPreferred = true;
        actions.push(action);
      } else if (
        item.quickFix.kind === 'sync_env_example' &&
        item.quickFix.targetFile &&
        item.quickFix.missingKeys &&
        item.quickFix.missingKeys.length > 0
      ) {
        const action = new vscode.CodeAction(item.quickFix.title, vscode.CodeActionKind.QuickFix);
        action.command = {
          command: 'webinAiIgnoreGuard._internalSyncEnvExample',
          title: item.quickFix.title,
          arguments: [item.quickFix.targetFile, item.quickFix.missingKeys],
        };
        actions.push(action);
      }
    }

    const aig002InFile = items.filter((i) => i.ruleId === 'AIG-002');
    if (hasAig002 && aig002InFile.length > 1) {
      const redactAll = new vscode.CodeAction(
        `Webin AI Ignore Guard: Redact all ${aig002InFile.length} leaked secrets in file`,
        vscode.CodeActionKind.QuickFix
      );
      redactAll.command = {
        command: 'webinAiIgnoreGuard.redactSecret',
        title: 'Redact all leaked secrets in file',
      };
      actions.push(redactAll);
    }

    return actions;
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const diagnosticCollection = vscode.languages.createDiagnosticCollection('webin-ai-ignore-guard');
  const quickFixProvider = new AiIgnoreQuickFixProvider();
  const treeProvider = new AiIgnoreTreeProvider();
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  statusBarItem.command = 'webinAiIgnoreGuard.openDashboard';

  const licenseClient = new PolarLicenseClient({
    storage: {
      get: () => context.globalState.get<LicenseState>(LICENSE_STORAGE_KEY),
      set: async (state) => {
        await context.globalState.update(LICENSE_STORAGE_KEY, state);
      },
    },
    trialStorage: {
      get: () => context.globalState.get<number>(TRIAL_STARTED_STORAGE_KEY),
      set: async (startedAtMs) => {
        await context.globalState.update(TRIAL_STARTED_STORAGE_KEY, startedAtMs);
      },
    },
  });

  // Start zero-card 14-day automatic Pro trial on first activation
  await licenseClient.ensureAutoTrial();

  // Re-validate stored Polar license asynchronously without blocking activation
  void licenseClient.validateStored().then(() => runAudit());

  let latestAudits: WorkspaceAuditResult[] = [];
  let editDebounceTimer: ReturnType<typeof setTimeout> | undefined;

  function getConfiguredCheckoutUrl(): string {
    const configured = vscode.workspace
      .getConfiguration('webinAiIgnoreGuard')
      .get<string>('checkoutUrl', POLAR_CHECKOUT_URL);
    return resolveCheckoutUrl(configured);
  }

  async function openPolarCheckout(): Promise<void> {
    await vscode.env.openExternal(vscode.Uri.parse(getConfiguredCheckoutUrl()));
  }

  async function promptUpgradeNotification(message: string): Promise<void> {
    const choice = await vscode.window.showInformationMessage(
      message,
      'Unlock Lifetime Pro ($29)',
      'Enter License Key'
    );
    if (choice === 'Unlock Lifetime Pro ($29)') {
      await openPolarCheckout();
    } else if (choice === 'Enter License Key') {
      await promptActivateLicenseKey();
    }
  }

  async function promptActivateLicenseKey(): Promise<void> {
    const key = await vscode.window.showInputBox({
      prompt: `Enter your ${TOOL_NAME} Lifetime Pro License Key (from your Polar.sh receipt)`,
      placeHolder: `${POLAR_LICENSE_CONFIG.keyPrefix}XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`,
      ignoreFocusOut: true,
    });
    if (!key) {
      return;
    }
    const instanceName = `VSCode-${os.hostname()}`;
    const result = await licenseClient.activate(key, instanceName);
    if (result.ok) {
      vscode.window.showInformationMessage(result.message);
      await runAudit();
    } else {
      vscode.window.showErrorMessage(result.message);
    }
  }

  async function maybeNotifyTrialOnProAction(
    ent: ProEntitlements,
    options: { forceWhenExpired: boolean; expiredMessage: string }
  ): Promise<void> {
    if (ent.isPaid) {
      return;
    }

    const nowMs = Date.now();
    const lastPromptAt = context.globalState.get<number>(LAST_TRIAL_PROMPT_STORAGE_KEY) ?? 0;
    const withinCooldown = nowMs - lastPromptAt < DAY_MS;

    if (ent.isTrial && ent.trial.isExpiringSoon) {
      if (withinCooldown) {
        return;
      }
      await context.globalState.update(LAST_TRIAL_PROMPT_STORAGE_KEY, nowMs);
      const dayText = ent.trial.daysRemaining === 1 ? '1 day' : `${ent.trial.daysRemaining} days`;
      await promptUpgradeNotification(
        `Your Webin AI Ignore Guard Pro trial ends in ${dayText}. Lock in ${PRO_PRICING_LABEL}.`
      );
      return;
    }

    if (!ent.isTrial && ent.trial.status === 'expired') {
      if (!options.forceWhenExpired && withinCooldown) {
        return;
      }
      await context.globalState.update(LAST_TRIAL_PROMPT_STORAGE_KEY, nowMs);
      await promptUpgradeNotification(options.expiredMessage);
    }
  }

  async function runAudit(): Promise<WorkspaceAuditResult[]> {
    const cfg = vscode.workspace.getConfiguration('webinAiIgnoreGuard');
    const enforcedIgnoreFiles = cfg.get<AiIgnoreFileName[]>(
      'enforcedIgnoreFiles',
      [...DEFAULT_ENFORCED_AI_IGNORES]
    );
    const noiseMinBytes = cfg.get<number>('noiseMinBytes', 1024);
    const checkEnvDrift = cfg.get<boolean>('checkEnvDrift', true);

    const [licenseState, entitlements] = await Promise.all([
      licenseClient.getState(),
      licenseClient.getEntitlements(),
    ]);

    const fileOverrides = new Map<string, string>();
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === 'file' && isRelevantAuditFile(doc.uri.fsPath)) {
        fileOverrides.set(doc.uri.fsPath, doc.getText());
      }
    }

    const folders = vscode.workspace.workspaceFolders ?? [];
    const audits: WorkspaceAuditResult[] = [];

    for (const folder of folders) {
      try {
        const result = scanWorkspace(folder.uri.fsPath, {
          enforcedIgnoreFiles,
          noiseMinBytes,
          checkEnvDrift,
          fileOverrides,
        });
        audits.push(result);
      } catch {
        // Skip unreadable workspace folder
      }
    }

    latestAudits = audits;
    diagnosticCollection.clear();
    quickFixProvider.clear();

    const byFile = new Map<string, AuditFinding[]>();
    for (const audit of audits) {
      for (const f of audit.findings) {
        // Attach directory bloat findings to .cursorignore (if exists) or skip non-file diagnostic URI
        let diagFilePath = f.filePath;
        if (f.relPath.endsWith('/')) {
          const cursorIgnore = path.join(audit.workspaceRoot, '.cursorignore');
          const gitIgnore = path.join(audit.workspaceRoot, '.gitignore');
          if (fs.existsSync(cursorIgnore)) {
            diagFilePath = cursorIgnore;
          } else if (fs.existsSync(gitIgnore)) {
            diagFilePath = gitIgnore;
          } else {
            continue;
          }
        }
        const list = byFile.get(diagFilePath) ?? [];
        list.push(f);
        byFile.set(diagFilePath, list);
      }
    }

    for (const [filePath, findings] of byFile.entries()) {
      const uri = vscode.Uri.file(filePath);
      quickFixProvider.setFindings(uri.toString(), findings);

      const vsDiags = findings.map((f) => {
        const range = new vscode.Range(
          f.span.line,
          f.span.character,
          f.span.endLine,
          f.span.endCharacter
        );
        const diag = new vscode.Diagnostic(range, f.message, toVsCodeSeverity(f.severity));
        diag.code = f.ruleId;
        diag.source = 'Webin AI Ignore Guard';
        return diag;
      });
      diagnosticCollection.set(uri, vsDiags);
    }

    treeProvider.update(audits, licenseState, entitlements);

    if (audits.length > 0) {
      const criticalHigh = audits.reduce((acc, a) => acc + a.counts.critical + a.counts.high, 0);
      const totalFindings = audits.reduce((acc, a) => acc + a.counts.total, 0);
      const totalBloat = audits.reduce((acc, a) => acc + a.totalBloatBytes, 0);
      const minScore = Math.min(...audits.map((a) => a.score));
      const planLabel = entitlements.isPaid
        ? 'Lifetime Pro'
        : entitlements.isTrial
          ? `Pro Trial (${entitlements.trial.daysRemaining}d left)`
          : 'Free';

      if (criticalHigh > 0) {
        statusBarItem.text = `$(shield) AI Leak Risk: ${criticalHigh}`;
        statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      } else if (totalFindings > 0) {
        statusBarItem.text = `$(shield) AI Ignore Guard: ${totalFindings} advisory`;
        statusBarItem.backgroundColor = undefined;
      } else {
        statusBarItem.text = '$(shield) AI Ignore Guard: Clean';
        statusBarItem.backgroundColor = undefined;
      }

      statusBarItem.tooltip =
        `${TOOL_NAME} (${planLabel})\n` +
        `Score: ${minScore}/100 · Critical/High Risks: ${criticalHigh} · Total Findings: ${totalFindings}\n` +
        `AI Indexing Bloat: ${formatBytes(totalBloat)}\n` +
        `Click to open Leak & Ignore Audit Dashboard`;
      statusBarItem.show();
    } else {
      statusBarItem.hide();
    }

    return audits;
  }

  function scheduleAudit(delayMs = 250): void {
    if (editDebounceTimer) {
      clearTimeout(editDebounceTimer);
    }
    editDebounceTimer = setTimeout(() => {
      editDebounceTimer = undefined;
      void runAudit();
    }, delayMs);
  }

  // Watch for creation/deletion of .env, ignore files, keys, and templates
  const watcher = vscode.workspace.createFileSystemWatcher(
    '**/{.env,.env.*,.cursorignore,.claudeignore,.aiignore,.copilotignore,.windsurfignore,.gitignore,*.pem,*.key,credentials.json,secrets.yaml,secrets.yml,kubeconfig}'
  );

  context.subscriptions.push(
    diagnosticCollection,
    statusBarItem,
    watcher,
    {
      dispose: () => {
        if (editDebounceTimer) {
          clearTimeout(editDebounceTimer);
        }
      },
    },
    watcher.onDidCreate(() => scheduleAudit(300)),
    watcher.onDidDelete(() => scheduleAudit(300)),
    watcher.onDidChange(() => scheduleAudit(300)),
    vscode.window.registerTreeDataProvider('webinAiIgnoreGuardView', treeProvider),
    vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, quickFixProvider, {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void runAudit();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('webinAiIgnoreGuard')) {
        void runAudit();
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.uri.scheme === 'file' && isRelevantAuditFile(doc.uri.fsPath)) {
        void runAudit();
      }
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.scheme === 'file' && isRelevantAuditFile(event.document.uri.fsPath)) {
        scheduleAudit(250);
      }
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.auditWorkspace', async () => {
      const audits = await runAudit();
      const totalFindings = audits.reduce((acc, a) => acc + a.counts.total, 0);
      const critHigh = audits.reduce((acc, a) => acc + a.counts.critical + a.counts.high, 0);
      vscode.window.showInformationMessage(
        `${TOOL_NAME} audited ${audits.length} folder(s): ${totalFindings} finding(s) (${critHigh} critical/high leak risk).`
      );
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.hardenIgnores', async () => {
      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length === 0) {
        vscode.window.showWarningMessage('Open a workspace folder before hardening AI ignore files.');
        return;
      }

      const ent = await licenseClient.getEntitlements();
      const targetFolders =
        folders.length > 1 && !ent.multiWorkspaceBulkHarden ? [folders[0]] : [...folders];

      let filesModified = 0;
      let totalPatternsAdded = 0;

      for (const folder of targetFolders) {
        const res = hardenWorkspace(folder.uri.fsPath, {
          hardenGitignoreSecrets: true,
        });
        filesModified += res.changes.length;
        for (const ch of res.changes) {
          totalPatternsAdded += ch.addedPatterns.length;
        }
      }

      await runAudit();

      if (filesModified > 0) {
        vscode.window.showInformationMessage(
          `Hardened ${filesModified} ignore file(s) (+${totalPatternsAdded} secret/noise rule(s) merged cleanly without wiping existing lines).`
        );
      } else {
        vscode.window.showInformationMessage(
          '.cursorignore & .claudeignore already contain all recommended secret and noise rules.'
        );
      }

      if (folders.length > 1 && !ent.multiWorkspaceBulkHarden) {
        await maybeNotifyTrialOnProAction(ent, {
          forceWhenExpired: true,
          expiredMessage: `Hardened "${folders[0].name}". Bulk-hardening all ${folders.length} workspace folders requires Lifetime Pro — ${PRO_PRICING_LABEL}.`,
        });
      }
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.syncTeamPolicy', async () => {
      const ent = await licenseClient.getEntitlements();
      if (!ent.teamIgnorePolicySync) {
        await maybeNotifyTrialOnProAction(ent, {
          forceWhenExpired: true,
          expiredMessage: `Syncing a unified 5-IDE team ignore policy (.cursorignore, .claudeignore, .aiignore, .copilotignore, .windsurfignore) requires Lifetime Pro — ${PRO_PRICING_LABEL}.`,
        });
        if (ent.trial.status === 'not_started') {
          await promptUpgradeNotification(
            `Syncing a unified 5-IDE team ignore policy requires Lifetime Pro — ${PRO_PRICING_LABEL}.`
          );
        }
        return;
      }

      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length === 0) {
        vscode.window.showWarningMessage('Open a workspace folder before syncing team AI ignore policy.');
        return;
      }

      let totalFiles = 0;
      for (const folder of folders) {
        const res = hardenWorkspace(folder.uri.fsPath, {
          syncAllFiveAiIgnores: true,
          hardenGitignoreSecrets: true,
        });
        totalFiles += res.changes.length;
      }

      await runAudit();
      vscode.window.showInformationMessage(
        `Team AI Ignore Policy synced across ${folders.length} workspace folder(s) (${totalFiles} ignore file(s) created/updated).`
      );
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.redactSecret', async () => {
      const editor = vscode.window.activeTextEditor;
      if (editor && editor.document.uri.scheme === 'file') {
        const text = editor.document.getText();
        const { nextContent, redactedCount } = redactSecretsInFileContent(
          text,
          editor.document.uri.fsPath
        );
        if (redactedCount > 0) {
          const fullRange = new vscode.Range(
            editor.document.positionAt(0),
            editor.document.positionAt(text.length)
          );
          const edit = new vscode.WorkspaceEdit();
          edit.replace(editor.document.uri, fullRange, nextContent);
          await vscode.workspace.applyEdit(edit);
          await runAudit();
          vscode.window.showInformationMessage(
            `Redacted ${redactedCount} leaked secret(s) in ${path.basename(editor.document.uri.fsPath)} to safe placeholders.`
          );
          return;
        }
      }

      // Otherwise check all AIG-002 findings across workspace
      const audits = latestAudits.length > 0 ? latestAudits : await runAudit();
      const secretFiles = new Map<string, number>();
      for (const a of audits) {
        for (const f of a.findings) {
          if (f.ruleId === 'AIG-002') {
            secretFiles.set(f.filePath, (secretFiles.get(f.filePath) ?? 0) + 1);
          }
        }
      }

      if (secretFiles.size === 0) {
        vscode.window.showInformationMessage('No hardcoded live secrets (AIG-002) detected to redact.');
        return;
      }

      let totalRedacted = 0;
      for (const filePath of secretFiles.keys()) {
        if (!fs.existsSync(filePath)) continue;
        const content = fs.readFileSync(filePath, 'utf8');
        const { nextContent, redactedCount } = redactSecretsInFileContent(content, filePath);
        if (redactedCount > 0) {
          fs.writeFileSync(filePath, nextContent, 'utf8');
          totalRedacted += redactedCount;
        }
      }

      await runAudit();
      vscode.window.showInformationMessage(
        `Redacted ${totalRedacted} leaked secret(s) across ${secretFiles.size} file(s). Remember to rotate exposed credentials.`
      );
    }),
    vscode.commands.registerCommand(
      'webinAiIgnoreGuard._internalSyncEnvExample',
      async (targetFile: string, missingKeys: string[]) => {
        if (!targetFile || !Array.isArray(missingKeys) || missingKeys.length === 0) {
          return;
        }
        const added = appendMissingEnvKeys(targetFile, missingKeys);
        await runAudit();
        if (added.length > 0) {
          vscode.window.showInformationMessage(
            `Appended ${added.length} placeholder key(s) to ${path.basename(targetFile)} (zero .env values read or copied).`
          );
        }
      }
    ),
    vscode.commands.registerCommand('webinAiIgnoreGuard.openDashboard', async () => {
      const audits = latestAudits.length > 0 ? latestAudits : await runAudit();
      const ent = await licenseClient.getEntitlements();
      const checkoutUrl = getConfiguredCheckoutUrl();

      const panel = vscode.window.createWebviewPanel(
        'webinAiIgnoreGuardDashboard',
        'AI Ignore Guard: Leak & Ignore Dashboard',
        vscode.ViewColumn.Beside,
        { enableScripts: false }
      );
      panel.webview.html = renderDashboardHtml(audits, ent, checkoutUrl);

      void maybeNotifyTrialOnProAction(ent, {
        forceWhenExpired: false,
        expiredMessage: `Your 14-day Pro trial has ended. Unlock SARIF 2.1.0 / Markdown CI exports & 5-IDE team ignore sync for ${PRO_PRICING_LABEL}.`,
      });
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.exportReport', async () => {
      const ent = await licenseClient.getEntitlements();
      if (!ent.sarifAndMarkdownExport) {
        await maybeNotifyTrialOnProAction(ent, {
          forceWhenExpired: true,
          expiredMessage: `Exporting SARIF 2.1.0 / Markdown audit reports requires Lifetime Pro — ${PRO_PRICING_LABEL}.`,
        });
        if (ent.trial.status === 'not_started') {
          await promptUpgradeNotification(
            `Exporting SARIF 2.1.0 / Markdown audit reports requires Lifetime Pro — ${PRO_PRICING_LABEL}.`
          );
        }
        return;
      }

      const audits = latestAudits.length > 0 ? latestAudits : await runAudit();
      if (audits.length === 0) {
        vscode.window.showWarningMessage('Open a workspace folder before exporting an audit report.');
        return;
      }

      const choice = await vscode.window.showQuickPick(
        [
          {
            label: '$(file-code) SARIF 2.1.0 JSON (.sarif)',
            description: 'GitHub Code Scanning, CI gates & SOC 2 security pipelines',
            id: 'sarif',
          },
          {
            label: '$(markdown) Markdown Audit Report (.md)',
            description: 'PR review comment / team security audit summary',
            id: 'markdown',
          },
        ],
        {
          title: 'Webin AI Ignore Guard — Export Audit Report',
          placeHolder: 'Choose export format (all detected secrets strictly redacted)',
        }
      );

      if (!choice) {
        return;
      }

      const primary = audits[0];
      if (choice.id === 'sarif') {
        const sarifJson = buildSarifReport(primary, { toolVersion: TOOL_VERSION });
        const doc = await vscode.workspace.openTextDocument({
          content: sarifJson,
          language: 'json',
        });
        await vscode.window.showTextDocument(doc);
      } else {
        const md = buildMarkdownReport(primary);
        const doc = await vscode.workspace.openTextDocument({
          content: md,
          language: 'markdown',
        });
        await vscode.window.showTextDocument(doc);
      }

      if (ent.isTrial && ent.trial.isExpiringSoon) {
        void maybeNotifyTrialOnProAction(ent, {
          forceWhenExpired: false,
          expiredMessage: `Your 14-day Pro trial has ended. Unlock Lifetime Pro for ${PRO_PRICING_LABEL}.`,
        });
      }
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.activateLicense', async () => {
      const [state, ent] = await Promise.all([
        licenseClient.getState(),
        licenseClient.getEntitlements(),
      ]);

      const statusSummary = ent.isPaid
        ? `Lifetime Pro Active (${state.customerEmail ?? state.variantName ?? 'Polar.sh'})`
        : ent.isTrial
          ? `14-Day Free Pro Trial (${ent.trial.daysRemaining}d remaining · zero card required)`
          : 'Free Plan (14-day trial expired)';

      const pickItems: Array<{ label: string; description: string; id: string }> = [
        {
          label: '$(key) Activate Polar.sh License Key',
          description: `Enter your ${POLAR_LICENSE_CONFIG.keyPrefix}... lifetime Pro key`,
          id: 'activate',
        },
        {
          label: '$(rocket) Unlock Lifetime Pro ($29 one-time)',
          description: 'Buy via Polar.sh (3 machine activations, no subscription)',
          id: 'upgrade',
        },
        {
          label: '$(sync) Re-validate Stored License / Check Status',
          description: statusSummary,
          id: 'status',
        },
      ];

      if (ent.isPaid) {
        pickItems.push({
          label: '$(trash) Deactivate License on This Device',
          description: 'Remove local Polar.sh license state',
          id: 'deactivate',
        });
      }

      const selected = await vscode.window.showQuickPick(pickItems, {
        title: `Webin AI Ignore Guard License — ${statusSummary}`,
        placeHolder: 'Choose a license action',
      });

      if (!selected) {
        return;
      }

      if (selected.id === 'activate') {
        await promptActivateLicenseKey();
      } else if (selected.id === 'upgrade') {
        await openPolarCheckout();
      } else if (selected.id === 'status') {
        if (state.licenseKey) {
          const res = await licenseClient.validateStored();
          vscode.window.showInformationMessage(res.message);
          await runAudit();
        } else {
          vscode.window.showInformationMessage(`Current plan: ${statusSummary}`);
        }
      } else if (selected.id === 'deactivate') {
        const res = await licenseClient.deactivate();
        vscode.window.showInformationMessage(res.message);
        await runAudit();
      }
    }),
    vscode.commands.registerCommand('webinAiIgnoreGuard.upgradeToPro', async () => {
      await openPolarCheckout();
    })
  );

  await runAudit();
}

export function deactivate(): void {
  // Disposables cleaned up via context.subscriptions
}
