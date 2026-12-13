export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type RuleId = 'AIG-001' | 'AIG-002' | 'AIG-003' | 'AIG-004' | 'AIG-005';

export type IgnoreFileName =
  | '.cursorignore'
  | '.claudeignore'
  | '.aiignore'
  | '.copilotignore'
  | '.windsurfignore'
  | '.gitignore';

export type AiIgnoreFileName = Exclude<IgnoreFileName, '.gitignore'>;

export interface AiToolSpec {
  ignoreFile: IgnoreFileName;
  toolName: string;
  isAiTool: boolean;
}

export interface TextSpan {
  /** 0-based start line */
  line: number;
  /** 0-based start character */
  character: number;
  /** 0-based end line */
  endLine: number;
  /** 0-based end character */
  endCharacter: number;
}

export interface FindingQuickFix {
  kind: 'replace_span' | 'harden_ignores' | 'sync_env_example';
  title: string;
  replacement?: string;
  targetFile?: string;
  missingKeys?: string[];
}

export interface AuditFinding {
  ruleId: RuleId;
  severity: Severity;
  category: 'secret-exposure' | 'hardcoded-secret' | 'indexing-bloat' | 'dangerous-negation' | 'env-drift';
  filePath: string;
  relPath: string;
  span: TextSpan;
  message: string;
  remediation: string;
  matchedPreview: string;
  /** For AIG-001: exact AI tools that currently can index/read this file */
  exposedTo?: string[];
  /** For AIG-001: tools that already ignore this file */
  protectedBy?: string[];
  /** For AIG-002: secret pattern name */
  secretType?: string;
  /** For AIG-003: bytes & estimated wasted tokens */
  bloatBytes?: number;
  estimatedWastedTokens?: number;
  /** For AIG-003: suggested ignore pattern */
  suggestedPattern?: string;
  /** For AIG-005: undocumented key names (NEVER values!) */
  missingEnvKeys?: string[];
  quickFix?: FindingQuickFix;
}

export interface RuleDefinition {
  code: RuleId;
  name: string;
  title: string;
  shortDescription: string;
  defaultSeverity: Severity;
  category: AuditFinding['category'];
  helpUri: string;
}

export interface IgnoreFileAudit {
  fileName: IgnoreFileName;
  toolName: string;
  isAiTool: boolean;
  exists: boolean;
  filePath: string;
  ruleCount: number;
  dangerousNegationCount: number;
}

export interface SecretFileExposure {
  filePath: string;
  relPath: string;
  category: string;
  gitIgnored: boolean;
  exposedAiTools: string[];
  protectedAiTools: string[];
  enforcedGaps: AiIgnoreFileName[];
  severity: 'critical' | 'high' | 'clean';
}

export interface NoiseBloatEntry {
  relPath: string;
  filePath: string;
  isDirectory: boolean;
  bytes: number;
  bytesCapped: boolean;
  estimatedTokens: number;
  suggestedPattern: string;
  missingFrom: AiIgnoreFileName[];
}

export interface EnvDriftInfo {
  envFile?: string;
  templateFile?: string;
  envKeyCount: number;
  templateKeyCount: number;
  /** Only key names, NEVER values */
  missingFromTemplate: string[];
  suspiciousTemplateKeys: string[];
}

export interface AuditOptions {
  enforcedIgnoreFiles?: AiIgnoreFileName[];
  noiseMinBytes?: number;
  checkEnvDrift?: boolean;
  /** Optional in-memory buffer overrides keyed by normalized absolute path (for live VS Code editing) */
  fileOverrides?: Map<string, string>;
}

export interface AuditCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  total: number;
}

export interface WorkspaceAuditResult {
  workspaceRoot: string;
  scannedAt: string;
  toolVersion: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  counts: AuditCounts;
  ignoreFiles: IgnoreFileAudit[];
  secretExposures: SecretFileExposure[];
  noiseBloat: NoiseBloatEntry[];
  totalBloatBytes: number;
  totalEstimatedWastedTokens: number;
  envDrift: EnvDriftInfo;
  scannedTemplateFiles: string[];
  findings: AuditFinding[];
}

export interface HardenFileChange {
  filePath: string;
  relPath: string;
  created: boolean;
  addedPatterns: string[];
  totalPatterns: number;
}

export interface HardenResult {
  workspaceRoot: string;
  changes: HardenFileChange[];
  redactedSecrets: Array<{
    filePath: string;
    relPath: string;
    count: number;
  }>;
  commentedNegations: Array<{
    filePath: string;
    relPath: string;
    count: number;
  }>;
  syncedEnvExampleKeys: string[];
}

export type LicenseTier = 'free' | 'pro';
export type LicenseStatus = 'inactive' | 'active' | 'grace_offline' | 'expired' | 'disabled';
export type TrialStatus = 'not_started' | 'active' | 'expiring_soon' | 'expired';
export type AccessSource = 'paid' | 'trial' | 'free';

export interface LicenseState {
  tier: LicenseTier;
  licenseKey?: string;
  instanceId?: string;
  instanceName?: string;
  customerEmail?: string;
  variantName?: string;
  status: LicenseStatus;
  lastValidatedAt?: number;
  expiresAt?: string | null;
}

export interface TrialState {
  status: TrialStatus;
  startedAtMs?: number;
  expiresAtMs?: number;
  daysRemaining: number;
  isProActive: boolean;
  isExpiringSoon: boolean;
}

export interface ProEntitlements {
  tier: LicenseTier;
  source: AccessSource;
  isPaid: boolean;
  isTrial: boolean;
  trial: TrialState;
  sarifAndMarkdownExport: boolean;
  multiWorkspaceBulkHarden: boolean;
  teamIgnorePolicySync: boolean;
}
