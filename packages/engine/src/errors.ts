import type {
  LicenseFailureReason,
  LicenseFeature,
  LicenseTier,
} from '@localveil/license';

export class LicenseRequiredError extends Error {
  readonly feature: LicenseFeature;
  readonly tier: LicenseTier;
  readonly operation: string | undefined;

  constructor(feature: LicenseFeature, tier: LicenseTier, operation?: string) {
    super(
      `LocalVeil feature "${feature}" is not included in the current "${tier}" license` +
        (operation === undefined ? '' : ` (required for ${operation})`) +
        '. Activate a higher-tier license to continue.',
    );
    this.name = 'LicenseRequiredError';
    this.feature = feature;
    this.tier = tier;
    this.operation = operation;
  }
}

export class InvalidLicenseError extends Error {
  readonly reason: LicenseFailureReason;

  constructor(reason: LicenseFailureReason, message: string) {
    super(`Invalid LocalVeil license: ${message}`);
    this.name = 'InvalidLicenseError';
    this.reason = reason;
  }
}

export class PolicyConfigError extends Error {
  constructor(message: string) {
    super(`Invalid localveil.policy.json: ${message}`);
    this.name = 'PolicyConfigError';
  }
}
