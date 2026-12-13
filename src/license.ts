import {
  DAY_MS,
  OFFLINE_GRACE_PERIOD_MS,
  POLAR_CHECKOUT_URL,
  POLAR_LICENSE_CONFIG,
  PRODUCT_PORTAL_URL,
  PRO_PRICING_LABEL,
  TRIAL_DURATION_DAYS,
  TRIAL_DURATION_MS,
  TRIAL_EXPIRING_SOON_DAYS,
} from './constants';
import { AccessSource, LicenseState, ProEntitlements, TrialState } from './types';

export {
  DAY_MS,
  OFFLINE_GRACE_PERIOD_MS,
  POLAR_CHECKOUT_URL,
  POLAR_LICENSE_CONFIG,
  PRODUCT_PORTAL_URL,
  PRO_PRICING_LABEL,
  TRIAL_DURATION_DAYS,
  TRIAL_DURATION_MS,
  TRIAL_EXPIRING_SOON_DAYS,
};

export interface LicenseStorageAdapter {
  get(): Promise<LicenseState | undefined> | LicenseState | undefined;
  set(state: LicenseState): Promise<void> | void;
}

export interface TrialStorageAdapter {
  get(): Promise<number | undefined> | number | undefined;
  set(startedAtMs: number): Promise<void> | void;
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface LicenseOperationResult {
  ok: boolean;
  state: LicenseState;
  message: string;
}

export interface LicenseClientOptions {
  storage: LicenseStorageAdapter;
  trialStorage?: TrialStorageAdapter;
  fetchImpl?: FetchLike;
  now?: () => number;
  gracePeriodMs?: number;
  /** Enables deterministic local mock keys (WEBIN_AIGUARD_TEST_*) for offline unit tests */
  allowMockKeys?: boolean;
}

const DEFAULT_FREE_STATE: LicenseState = {
  tier: 'free',
  status: 'inactive',
};

export function resolveCheckoutUrl(configuredUrl?: string): string {
  const trimmed = configuredUrl?.trim();
  if (!trimmed) {
    return POLAR_CHECKOUT_URL;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // Fall back to default checkout URL if invalid
  }
  return POLAR_CHECKOUT_URL;
}

/**
 * Pure state machine for the zero-card 14-day automatic Pro trial.
 */
export function getTrialState(
  startedAtMs: number | undefined | null,
  nowMs: number = Date.now(),
  durationMs: number = TRIAL_DURATION_MS
): TrialState {
  if (typeof startedAtMs !== 'number' || !Number.isFinite(startedAtMs) || startedAtMs <= 0) {
    return {
      status: 'not_started',
      daysRemaining: 0,
      isProActive: false,
      isExpiringSoon: false,
    };
  }

  const expiresAtMs = startedAtMs + durationMs;
  const remainingMs = expiresAtMs - nowMs;

  if (remainingMs <= 0) {
    return {
      status: 'expired',
      startedAtMs,
      expiresAtMs,
      daysRemaining: 0,
      isProActive: false,
      isExpiringSoon: false,
    };
  }

  const clampedRemainingMs = Math.min(remainingMs, durationMs);
  const daysRemaining = Math.max(1, Math.ceil(clampedRemainingMs / DAY_MS));
  const isExpiringSoon = daysRemaining <= TRIAL_EXPIRING_SOON_DAYS;

  return {
    status: isExpiringSoon ? 'expiring_soon' : 'active',
    startedAtMs,
    expiresAtMs,
    daysRemaining,
    isProActive: true,
    isExpiringSoon,
  };
}

function defaultFetch(
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) {
  return globalThis.fetch(input, init) as Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
  }>;
}

/**
 * Computes effective feature entitlements.
 * Paid Polar license keys ALWAYS take precedence over trial state.
 */
export function getProEntitlements(
  state: LicenseState,
  trialStartedAtMs?: number | null,
  nowMs: number = Date.now()
): ProEntitlements {
  const isPaid =
    state.tier === 'pro' && (state.status === 'active' || state.status === 'grace_offline');
  const trial = getTrialState(trialStartedAtMs, nowMs);
  const isTrial = !isPaid && trial.isProActive;
  const isPro = isPaid || isTrial;
  const source: AccessSource = isPaid ? 'paid' : isTrial ? 'trial' : 'free';

  return {
    tier: isPro ? 'pro' : 'free',
    source,
    isPaid,
    isTrial,
    trial,
    sarifAndMarkdownExport: isPro,
    multiWorkspaceBulkHarden: isPro,
    teamIgnorePolicySync: isPro,
  };
}

export class PolarLicenseClient {
  private readonly storage: LicenseStorageAdapter;
  private readonly trialStorage?: TrialStorageAdapter;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly gracePeriodMs: number;
  private readonly allowMockKeys: boolean;

  constructor(options: LicenseClientOptions) {
    this.storage = options.storage;
    this.trialStorage = options.trialStorage;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.now = options.now ?? (() => Date.now());
    this.gracePeriodMs = options.gracePeriodMs ?? OFFLINE_GRACE_PERIOD_MS;
    this.allowMockKeys = options.allowMockKeys ?? false;
  }

  async getState(): Promise<LicenseState> {
    const saved = await this.storage.get();
    return saved ?? { ...DEFAULT_FREE_STATE };
  }

  async getTrialStartedAt(): Promise<number | undefined> {
    if (!this.trialStorage) {
      return undefined;
    }
    return this.trialStorage.get();
  }

  async getTrialState(): Promise<TrialState> {
    const startedAt = await this.getTrialStartedAt();
    return getTrialState(startedAt, this.now());
  }

  /**
   * Starts the zero-card 14-day Pro trial once and never resets an existing timestamp.
   */
  async ensureAutoTrial(): Promise<{ started: boolean; trial: TrialState }> {
    if (!this.trialStorage) {
      return { started: false, trial: getTrialState(undefined, this.now()) };
    }
    const existing = await this.trialStorage.get();
    if (typeof existing === 'number' && Number.isFinite(existing) && existing > 0) {
      return { started: false, trial: getTrialState(existing, this.now()) };
    }
    const startedAt = this.now();
    await this.trialStorage.set(startedAt);
    return { started: true, trial: getTrialState(startedAt, startedAt) };
  }

  async getEntitlements(): Promise<ProEntitlements> {
    const [state, startedAt] = await Promise.all([this.getState(), this.getTrialStartedAt()]);
    return getProEntitlements(state, startedAt, this.now());
  }

  async activate(rawKey: string, instanceName: string): Promise<LicenseOperationResult> {
    const licenseKey = rawKey.trim();
    if (!licenseKey || licenseKey.length < 10) {
      return {
        ok: false,
        state: await this.getState(),
        message: `Please enter a valid Polar.sh license key (e.g. ${POLAR_LICENSE_CONFIG.keyPrefix}...).`,
      };
    }

    if (
      this.allowMockKeys &&
      (licenseKey.startsWith('WEBIN_AIGUARD_TEST_') || licenseKey.startsWith('WEBIN-PRO-TEST-'))
    ) {
      const mockState: LicenseState = {
        tier: 'pro',
        licenseKey,
        instanceId: `mock-inst-${licenseKey.slice(-6)}`,
        instanceName,
        customerEmail: 'tester@webinstudio.co.kr',
        variantName: 'Lifetime Pro ($29 one-time)',
        status: 'active',
        lastValidatedAt: this.now(),
        expiresAt: null,
      };
      await this.storage.set(mockState);
      return {
        ok: true,
        state: mockState,
        message: 'Webin AI Ignore Guard Lifetime Pro activated (test mock mode).',
      };
    }

    try {
      const res = await this.fetchImpl(POLAR_LICENSE_CONFIG.validateEndpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          key: licenseKey,
          organization_id: POLAR_LICENSE_CONFIG.organizationId,
        }),
      });
      const payload = (await res.json()) as Record<string, unknown>;
      const status = typeof payload.status === 'string' ? payload.status : '';
      if (!res.ok || status !== 'granted') {
        const detail =
          typeof payload.detail === 'string' && payload.detail
            ? payload.detail
            : `Polar license validation failed (HTTP ${res.status}).`;
        return {
          ok: false,
          state: await this.getState(),
          message: detail,
        };
      }
      const customer = (payload.customer ?? {}) as Record<string, unknown>;
      const nextState: LicenseState = {
        tier: 'pro',
        licenseKey: typeof payload.key === 'string' ? payload.key : licenseKey,
        instanceId: typeof payload.id === 'string' ? payload.id : `polar-${licenseKey.slice(-8)}`,
        instanceName,
        customerEmail: typeof customer.email === 'string' ? customer.email : undefined,
        variantName: 'Lifetime Pro (Polar)',
        status: 'active',
        lastValidatedAt: this.now(),
        expiresAt: typeof payload.expires_at === 'string' ? payload.expires_at : null,
      };
      await this.storage.set(nextState);
      return {
        ok: true,
        state: nextState,
        message: 'Webin AI Ignore Guard Lifetime Pro activated via Polar.sh.',
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        state: await this.getState(),
        message: `Could not reach Polar License API: ${reason}`,
      };
    }
  }

  async validateStored(): Promise<LicenseOperationResult> {
    const current = await this.getState();
    if (!current.licenseKey || !current.instanceId) {
      return {
        ok: false,
        state: { ...DEFAULT_FREE_STATE },
        message: 'No active license key stored.',
      };
    }

    if (
      this.allowMockKeys &&
      (current.licenseKey.startsWith('WEBIN_AIGUARD_TEST_') ||
        current.licenseKey.startsWith('WEBIN-PRO-TEST-'))
    ) {
      const refreshed: LicenseState = {
        ...current,
        tier: 'pro',
        status: 'active',
        lastValidatedAt: this.now(),
      };
      await this.storage.set(refreshed);
      return { ok: true, state: refreshed, message: 'Lifetime Pro license valid (test mock mode).' };
    }

    try {
      const res = await this.fetchImpl(POLAR_LICENSE_CONFIG.validateEndpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          key: current.licenseKey,
          organization_id: POLAR_LICENSE_CONFIG.organizationId,
        }),
      });
      const payload = (await res.json()) as Record<string, unknown>;
      const status = typeof payload.status === 'string' ? payload.status : '';
      if (res.ok && status === 'granted') {
        const refreshed: LicenseState = {
          ...current,
          tier: 'pro',
          status: 'active',
          lastValidatedAt: this.now(),
          expiresAt: typeof payload.expires_at === 'string' ? payload.expires_at : current.expiresAt,
        };
        await this.storage.set(refreshed);
        return { ok: true, state: refreshed, message: 'Lifetime Pro license validated via Polar.sh.' };
      }

      const downgraded: LicenseState = {
        ...current,
        tier: 'free',
        status: status === 'revoked' || status === 'disabled' ? 'disabled' : 'expired',
        lastValidatedAt: this.now(),
      };
      await this.storage.set(downgraded);
      return {
        ok: false,
        state: downgraded,
        message: `Polar license is no longer active (${downgraded.status}).`,
      };
    } catch {
      const elapsed = this.now() - (current.lastValidatedAt ?? 0);
      if (
        current.tier === 'pro' &&
        current.lastValidatedAt !== undefined &&
        elapsed >= 0 &&
        elapsed <= this.gracePeriodMs
      ) {
        const graceState: LicenseState = {
          ...current,
          tier: 'pro',
          status: 'grace_offline',
        };
        await this.storage.set(graceState);
        const daysLeft = Math.max(1, Math.ceil((this.gracePeriodMs - elapsed) / DAY_MS));
        return {
          ok: true,
          state: graceState,
          message: `Offline grace mode active (${daysLeft}d remaining).`,
        };
      }

      const expiredGrace: LicenseState = {
        ...current,
        tier: 'free',
        status: 'expired',
      };
      await this.storage.set(expiredGrace);
      return {
        ok: false,
        state: expiredGrace,
        message: 'Offline grace period expired. Connect to the internet to re-validate your Pro license.',
      };
    }
  }

  async deactivate(): Promise<LicenseOperationResult> {
    await this.storage.set({ ...DEFAULT_FREE_STATE });
    return {
      ok: true,
      state: { ...DEFAULT_FREE_STATE },
      message: 'Pro license deactivated on this device.',
    };
  }
}
