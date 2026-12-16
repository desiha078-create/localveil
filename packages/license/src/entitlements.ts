export type LicenseTier = 'community' | 'pro' | 'team';

export const LICENSE_TIERS: readonly LicenseTier[] = Object.freeze([
  'community',
  'pro',
  'team',
]);

export const LICENSE_FEATURES = Object.freeze({
  TEXT_REDACT: 'text-redact',
  GATE: 'gate-verify',
  MEMORY_SESSION: 'memory-session',
  PERSISTENT_VAULT: 'persistent-vault',
  DOCX: 'docx',
  XLSX: 'xlsx',
  FINANCE_SCALING: 'finance-scaling',
  POLICY_LOCK: 'policy-lock',
  AUDIT_REPORT: 'audit-report',
} as const);

export type LicenseFeature =
  (typeof LICENSE_FEATURES)[keyof typeof LICENSE_FEATURES];

const COMMUNITY_FEATURES: readonly LicenseFeature[] = Object.freeze([
  LICENSE_FEATURES.TEXT_REDACT,
  LICENSE_FEATURES.GATE,
  LICENSE_FEATURES.MEMORY_SESSION,
]);

const PRO_FEATURES: readonly LicenseFeature[] = Object.freeze([
  ...COMMUNITY_FEATURES,
  LICENSE_FEATURES.PERSISTENT_VAULT,
  LICENSE_FEATURES.DOCX,
  LICENSE_FEATURES.XLSX,
  LICENSE_FEATURES.FINANCE_SCALING,
]);

const TEAM_FEATURES: readonly LicenseFeature[] = Object.freeze([
  ...PRO_FEATURES,
  LICENSE_FEATURES.POLICY_LOCK,
  LICENSE_FEATURES.AUDIT_REPORT,
]);

export const TIER_FEATURES: Readonly<
  Record<LicenseTier, readonly LicenseFeature[]>
> = Object.freeze({
  community: COMMUNITY_FEATURES,
  pro: PRO_FEATURES,
  team: TEAM_FEATURES,
});

export function isLicenseTier(value: unknown): value is LicenseTier {
  return value === 'community' || value === 'pro' || value === 'team';
}

export function getEntitledFeatures(
  tier: LicenseTier,
): readonly LicenseFeature[] {
  if (!isLicenseTier(tier)) {
    return [];
  }
  return TIER_FEATURES[tier];
}

/**
 * Tier-based feature matrix. Unknown tiers and unknown feature names return
 * false so callers fail closed.
 */
export function checkFeatureEntitlement(
  tier: LicenseTier,
  feature: string,
): boolean {
  if (!isLicenseTier(tier)) {
    return false;
  }
  return (TIER_FEATURES[tier] as readonly string[]).includes(feature);
}
