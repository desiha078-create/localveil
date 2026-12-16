import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  DEFAULT_LICENSE_PUBLIC_KEY_PEM,
  getEntitledFeatures,
  verifyLicense,
  type LicenseFeature,
  type LicensePayload,
  type LicenseTier,
  type LicenseVerificationResult,
} from '@localveil/license';

import { InvalidLicenseError } from './errors.js';

export interface ResolvedLicense {
  tier: LicenseTier;
  payload: LicensePayload | null;
  features: readonly LicenseFeature[];
}

export interface ResolveLicenseOptions {
  dataDir: string;
  licenseKey?: string;
  licensePublicKeyPem?: string;
}

function definedEnv(name: string): string | undefined {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }
  return value;
}

function readTextFileIfExists(path: string): string | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  return readFileSync(path, 'utf8');
}

function normalizePem(value: string): string {
  return `${value.replace(/\\n/g, '\n').trim()}\n`;
}

/**
 * Resolves the license activation source and verifies it offline.
 *
 * Key precedence: explicit option, LOCALVEIL_LICENSE_KEY,
 * LOCALVEIL_LICENSE_KEY_FILE, <dataDir>/license.key.
 *
 * Public-key precedence: explicit option, LOCALVEIL_LICENSE_PUBLIC_KEY,
 * LOCALVEIL_LICENSE_PUBLIC_KEY_FILE, <dataDir>/license-public.pem, embedded
 * default trust anchor.
 *
 * No key means the community tier. A key that is present but invalid or expired
 * fails closed with InvalidLicenseError.
 */
export function resolveLicense(options: ResolveLicenseOptions): ResolvedLicense {
  const dataDir = resolve(options.dataDir);

  let licenseKey: string | undefined;
  if (typeof options.licenseKey === 'string' && options.licenseKey.trim().length > 0) {
    licenseKey = options.licenseKey.trim();
  }
  if (licenseKey === undefined) {
    const envKey = definedEnv('LOCALVEIL_LICENSE_KEY');
    if (envKey !== undefined) {
      licenseKey = envKey.trim();
    }
  }
  if (licenseKey === undefined) {
    const keyFilePath = definedEnv('LOCALVEIL_LICENSE_KEY_FILE');
    if (keyFilePath !== undefined) {
      licenseKey = readFileSync(resolve(keyFilePath), 'utf8').trim();
    }
  }
  if (licenseKey === undefined) {
    const fileKey = readTextFileIfExists(join(dataDir, 'license.key'));
    if (fileKey !== undefined) {
      licenseKey = fileKey.trim();
    }
  }

  if (licenseKey === undefined || licenseKey.length === 0) {
    return {
      tier: 'community',
      payload: null,
      features: getEntitledFeatures('community'),
    };
  }

  let publicKeyPem: string | undefined;
  if (
    typeof options.licensePublicKeyPem === 'string' &&
    options.licensePublicKeyPem.trim().length > 0
  ) {
    publicKeyPem = options.licensePublicKeyPem;
  }
  if (publicKeyPem === undefined) {
    const envKey = definedEnv('LOCALVEIL_LICENSE_PUBLIC_KEY');
    if (envKey !== undefined) {
      publicKeyPem = envKey;
    }
  }
  if (publicKeyPem === undefined) {
    const envKeyFile = definedEnv('LOCALVEIL_LICENSE_PUBLIC_KEY_FILE');
    if (envKeyFile !== undefined) {
      publicKeyPem = readFileSync(resolve(envKeyFile), 'utf8');
    }
  }
  if (publicKeyPem === undefined) {
    publicKeyPem = readTextFileIfExists(join(dataDir, 'license-public.pem'));
  }
  if (publicKeyPem === undefined) {
    publicKeyPem = DEFAULT_LICENSE_PUBLIC_KEY_PEM;
  }

  let verification: LicenseVerificationResult;
  try {
    verification = verifyLicense(licenseKey, normalizePem(publicKeyPem));
  } catch (error) {
    throw new InvalidLicenseError(
      'payload',
      `public key or license configuration is invalid: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  if (!verification.valid) {
    throw new InvalidLicenseError(verification.reason, verification.message);
  }

  return {
    tier: verification.payload.tier,
    payload: verification.payload,
    features: getEntitledFeatures(verification.payload.tier),
  };
}
