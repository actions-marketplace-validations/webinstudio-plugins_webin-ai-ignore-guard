/**
 * Webin AI Ignore & Env Leak Guard — Core Product & Live Polar.sh Constants
 */

export const POLAR_CHECKOUT_URL =
  "https://buy.polar.sh/polar_cl_0g9MlWAQZ5mzpJSMwdy9Q5JqF067i3Ljxpiqy2CxeBy";

export const TOOL_NAME = "Webin AI Ignore & Env Leak Guard";
export const TOOL_SHORT_NAME = "AI Ignore Guard";
export const TOOL_VERSION = "1.0.0";
export const EXTENSION_ID = "webin-studio.webin-ai-ignore-guard";

export const PRODUCT_PORTAL_URL =
  "https://webinstudio-plugins.github.io/webin-studio-products/#ai-ignore-guard";

export const VSCODE_MARKETPLACE_URL =
  "https://marketplace.visualstudio.com/items?itemName=webin-studio.webin-ai-ignore-guard";

export const PRO_PRICING_LABEL = "$29 one-time (Lifetime Pro — 3 machine activations, no subscription)";

export const POLAR_LICENSE_CONFIG = {
  organizationId: "60e19796-32b1-46f5-9ebe-adb01caa1f32",
  productId: "c2834549-308f-419a-9cb2-8ea330e4492c",
  licenseBenefitId: "5d51fc7c-682d-4eb5-92f3-83e29b90b026",
  keyPrefix: "WEBIN_AIGUARD_",
  validateEndpoint: "https://api.polar.sh/v1/customer-portal/license-keys/validate",
  checkoutUrl: POLAR_CHECKOUT_URL,
  productPortalUrl: PRODUCT_PORTAL_URL,
} as const;

export const LINKS = {
  polarPro: POLAR_CHECKOUT_URL,
  productPortal: PRODUCT_PORTAL_URL,
  vscodeMarketplace: VSCODE_MARKETPLACE_URL,
  githubRepo: "https://github.com/webinstudio-plugins/webin-studio-products",
} as const;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const OFFLINE_GRACE_PERIOD_MS = 7 * DAY_MS;
export const TRIAL_DURATION_DAYS = 14;
export const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * DAY_MS;
export const TRIAL_EXPIRING_SOON_DAYS = 3;

export const MANAGED_BLOCK_START = "# >>> Webin AI Ignore Guard (Managed Rules — Safe to Re-Run) >>>";
export const MANAGED_BLOCK_END = "# <<< Webin AI Ignore Guard <<<";
