import * as path from 'node:path';
import * as vscode from 'vscode';
import { PRO_PRICING_LABEL } from './constants';
import { getProEntitlements } from './license';
import { formatBytes } from './scanner';
import {
  AuditFinding,
  LicenseState,
  ProEntitlements,
  WorkspaceAuditResult,
} from './types';

export class IgnoreGuardTreeItem extends vscode.TreeItem {
  public readonly children: IgnoreGuardTreeItem[];

  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    options?: {
      description?: string;
      tooltip?: string;
      iconId?: string;
      command?: vscode.Command;
      children?: IgnoreGuardTreeItem[];
    }
  ) {
    super(label, collapsibleState);
    this.description = options?.description;
    this.tooltip = options?.tooltip ?? label;
    if (options?.iconId) {
      this.iconPath = new vscode.ThemeIcon(options.iconId);
    }
    if (options?.command) {
      this.command = options.command;
    }
    this.children = options?.children ?? [];
  }
}

export class AiIgnoreTreeProvider implements vscode.TreeDataProvider<IgnoreGuardTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    IgnoreGuardTreeItem | undefined | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private audits: WorkspaceAuditResult[] = [];
  private licenseState: LicenseState = { tier: 'free', status: 'inactive' };
  private entitlements: ProEntitlements = getProEntitlements(this.licenseState);

  update(
    audits: WorkspaceAuditResult[],
    licenseState: LicenseState,
    entitlements?: ProEntitlements
  ): void {
    this.audits = audits;
    this.licenseState = licenseState;
    this.entitlements = entitlements ?? getProEntitlements(licenseState);
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: IgnoreGuardTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: IgnoreGuardTreeItem): IgnoreGuardTreeItem[] {
    if (element) {
      return element.children;
    }

    const ent = this.entitlements;
    const items: IgnoreGuardTreeItem[] = [];

    // 1. Plan / Trial / License node
    if (ent.isPaid) {
      const statusLabel =
        this.licenseState.status === 'grace_offline'
          ? 'Lifetime Pro (Offline Grace)'
          : 'Lifetime Pro Active';
      items.push(
        new IgnoreGuardTreeItem(statusLabel, vscode.TreeItemCollapsibleState.None, {
          description: this.licenseState.variantName ?? 'All features unlocked',
          iconId: 'verified-filled',
          tooltip: `Licensed to ${this.licenseState.customerEmail ?? 'Webin Studio Pro User'}`,
          command: {
            command: 'webinAiIgnoreGuard.openDashboard',
            title: 'Open Audit Dashboard',
          },
        })
      );
    } else if (ent.isTrial) {
      const days = ent.trial.daysRemaining;
      const dayLabel = days === 1 ? '1d left' : `${days}d left`;
      items.push(
        new IgnoreGuardTreeItem(`Pro Trial (${dayLabel})`, vscode.TreeItemCollapsibleState.None, {
          description: 'Unlock Lifetime Pro ($29)',
          iconId: ent.trial.isExpiringSoon ? 'warning' : 'star-full',
          tooltip: `14-Day Free Pro Trial active (zero card required). Click to unlock ${PRO_PRICING_LABEL} via Polar.sh.`,
          command: {
            command: 'webinAiIgnoreGuard.upgradeToPro',
            title: 'Unlock Lifetime Pro ($29)',
          },
        })
      );
    } else {
      items.push(
        new IgnoreGuardTreeItem(
          'Free Plan — Unlock Lifetime Pro',
          vscode.TreeItemCollapsibleState.None,
          {
            description: '$29 one-time (no subscription)',
            iconId: 'key',
            tooltip: `Unlock Lifetime Pro — ${PRO_PRICING_LABEL} via Polar.sh, or enter your license key.`,
            command: {
              command: 'webinAiIgnoreGuard.activateLicense',
              title: 'Activate Pro License',
            },
          }
        )
      );
    }

    if (this.audits.length === 0) {
      items.push(
        new IgnoreGuardTreeItem('No workspace folder open', vscode.TreeItemCollapsibleState.None, {
          description: 'Open a folder to audit',
          iconId: 'info',
          command: {
            command: 'webinAiIgnoreGuard.auditWorkspace',
            title: 'Audit Workspace Now',
          },
        })
      );
      return items;
    }

    // 2. Quick Actions node
    items.push(
      new IgnoreGuardTreeItem(
        'Generate / Harden .cursorignore & .claudeignore',
        vscode.TreeItemCollapsibleState.None,
        {
          description: '1-click fix',
          iconId: 'shield',
          tooltip: 'Cleanly merge missing secret & AI noise ignore rules without wiping existing lines.',
          command: {
            command: 'webinAiIgnoreGuard.hardenIgnores',
            title: 'Generate / Harden .cursorignore & .claudeignore',
          },
        }
      )
    );

    const allFindings = this.audits.flatMap((a) => a.findings);
    const totalCritHigh = this.audits.reduce((acc, a) => acc + a.counts.critical + a.counts.high, 0);
    const totalBloatBytes = this.audits.reduce((acc, a) => acc + a.totalBloatBytes, 0);
    const totalTokens = this.audits.reduce((acc, a) => acc + a.totalEstimatedWastedTokens, 0);
    const minScore = Math.min(...this.audits.map((a) => a.score));
    const grade =
      minScore >= 90 ? 'A' : minScore >= 75 ? 'B' : minScore >= 60 ? 'C' : minScore >= 40 ? 'D' : 'F';

    // 3. Audit Overview
    const overviewChildren: IgnoreGuardTreeItem[] = [
      new IgnoreGuardTreeItem('Security Score', vscode.TreeItemCollapsibleState.None, {
        description: `${minScore}/100 (Grade ${grade})`,
        iconId: minScore >= 90 ? 'pass' : minScore >= 60 ? 'warning' : 'error',
        command: {
          command: 'webinAiIgnoreGuard.openDashboard',
          title: 'Open Audit Dashboard',
        },
      }),
      new IgnoreGuardTreeItem('Critical / High Leaks', vscode.TreeItemCollapsibleState.None, {
        description:
          totalCritHigh > 0 ? `${totalCritHigh} leak risk(s)` : '0 leaks (Protected)',
        iconId: totalCritHigh > 0 ? 'error' : 'pass',
      }),
      new IgnoreGuardTreeItem('AI Indexing Bloat', vscode.TreeItemCollapsibleState.None, {
        description:
          totalBloatBytes > 0
            ? `${formatBytes(totalBloatBytes)} (~${totalTokens.toLocaleString()} tok)`
            : '0 B (Clean)',
        iconId: totalBloatBytes > 0 ? 'dashboard' : 'pass',
      }),
    ];

    items.push(
      new IgnoreGuardTreeItem('Workspace Privacy Summary', vscode.TreeItemCollapsibleState.Expanded, {
        description: `${allFindings.length} finding(s)`,
        iconId: 'pulse',
        children: overviewChildren,
      })
    );

    // 4. AI IDE Ignore Coverage (primary workspace)
    const primary = this.audits[0];
    const ignoreChildren = primary.ignoreFiles.map((ig) => {
      const desc = ig.exists
        ? `${ig.ruleCount} rule(s)${ig.dangerousNegationCount > 0 ? ` · ${ig.dangerousNegationCount} unsafe !` : ''}`
        : 'Missing';
      return new IgnoreGuardTreeItem(ig.fileName, vscode.TreeItemCollapsibleState.None, {
        description: desc,
        tooltip: `${ig.toolName} (${ig.filePath})`,
        iconId: ig.dangerousNegationCount > 0 ? 'error' : ig.exists ? 'pass' : 'warning',
        command: ig.exists
          ? {
              command: 'vscode.open',
              title: `Open ${ig.fileName}`,
              arguments: [vscode.Uri.file(ig.filePath)],
            }
          : {
              command: 'webinAiIgnoreGuard.hardenIgnores',
              title: 'Generate AI Ignore Files',
            },
      });
    });

    items.push(
      new IgnoreGuardTreeItem('AI IDE Ignore Files', vscode.TreeItemCollapsibleState.Expanded, {
        description: `${primary.ignoreFiles.filter((i) => i.exists).length}/${primary.ignoreFiles.length} present`,
        iconId: 'files',
        children: ignoreChildren,
      })
    );

    // 5. Findings grouped by Rule
    const findingsByRule = new Map<string, AuditFinding[]>();
    for (const f of allFindings) {
      const list = findingsByRule.get(f.ruleId) ?? [];
      list.push(f);
      findingsByRule.set(f.ruleId, list);
    }

    if (allFindings.length === 0) {
      items.push(
        new IgnoreGuardTreeItem('All Checks Clean', vscode.TreeItemCollapsibleState.None, {
          description: 'AIG-001..AIG-005 passed',
          iconId: 'pass',
        })
      );
    } else {
      const ruleGroups: IgnoreGuardTreeItem[] = [];
      for (const [ruleId, list] of findingsByRule.entries()) {
        const children = list.slice(0, 30).map((f) => {
          const iconId =
            f.severity === 'critical'
              ? 'error'
              : f.severity === 'high' || f.severity === 'medium'
                ? 'warning'
                : 'info';
          const isDir = f.relPath.endsWith('/');
          return new IgnoreGuardTreeItem(
            `${path.basename(f.filePath)}${isDir ? '/' : ''}`,
            vscode.TreeItemCollapsibleState.None,
            {
              description: f.span.line > 0 ? `L${f.span.line + 1} · ${f.matchedPreview}` : f.matchedPreview,
              tooltip: `${f.message}\n\nFix: ${f.remediation}`,
              iconId,
              command: !isDir
                ? {
                    command: 'vscode.open',
                    title: 'Jump to finding',
                    arguments: [
                      vscode.Uri.file(f.filePath),
                      {
                        selection: new vscode.Range(
                          f.span.line,
                          f.span.character,
                          f.span.endLine,
                          f.span.endCharacter
                        ),
                      },
                    ],
                  }
                : {
                    command: 'webinAiIgnoreGuard.hardenIgnores',
                    title: 'Harden AI Ignore Files',
                  },
            }
          );
        });

        ruleGroups.push(
          new IgnoreGuardTreeItem(ruleId, vscode.TreeItemCollapsibleState.Expanded, {
            description: `${list.length} finding(s)`,
            iconId: list.some((i) => i.severity === 'critical')
              ? 'error'
              : list.some((i) => i.severity === 'high' || i.severity === 'medium')
                ? 'warning'
                : 'info',
            children,
          })
        );
      }

      items.push(
        new IgnoreGuardTreeItem('Audit Findings', vscode.TreeItemCollapsibleState.Expanded, {
          description: `${allFindings.length}`,
          iconId: 'warning',
          children: ruleGroups,
        })
      );
    }

    return items;
  }
}
