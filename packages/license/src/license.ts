import {
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';

import {
  isLicenseTier,
  type LicenseTier,
} from './entitlements.js';
import {
  OFFICIAL_LICENSE_PUBLIC_KEY_PEM,
} from './official-public-key.js';

export interface LicensePayload {
  licenseId: string;
  tier: LicenseTier;
  holder: string;
  seats: number;
  issuedAt: string;
  expiresAt: string | null;
  features: string[];
}

export type LicenseFailureReason =
  | 'malformed'
  | 'signature'
  | 'payload'
  | 'expired'
  | 'not-yet-valid';

export interface LicenseVerificationSuccess {
  valid: true;
  payload: LicensePayload;
}

export interface LicenseVerificationFailure {
  valid: false;
  reason: LicenseFailureReason;
  message: string;
  /** Present only when the signature was valid and the payload decoded. */
  payload?: LicensePayload;
}

export type LicenseVerificationResult =
  | LicenseVerificationSuccess
  | LicenseVerificationFailure;

export interface VerifyLicenseOptions {
  /** Override "now" for deterministic expiry checks and tests. */
  now?: Date | string | number;
}

export const LICENSE_KEY_PREFIX = 'LV1';

/**
 * Default production trust anchor. The matching private key lives outside the
 * repository and is used only by the local issuance script.
 */
export const DEFAULT_LICENSE_PUBLIC_KEY_PEM = OFFICIAL_LICENSE_PUBLIC_KEY_PEM;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

function assertEd25519PublicKey(key: KeyObject): void {
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('License public key must be an Ed25519 key');
  }
}

function assertEd25519PrivateKey(key: KeyObject): void {
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('License private key must be an Ed25519 key');
  }
}

function parseDate(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new TypeError(`${field} must be a valid date-time string`);
  }
  return parsed;
}

/**
 * Validates and normalizes a payload before it is signed or after a signature
 * has been verified. The property order here is also the canonical order used
 * for the signed JSON.
 */
function normalizePayload(payload: LicensePayload): LicensePayload {
  if (typeof payload !== 'object' || payload === null) {
    throw new TypeError('License payload must be an object');
  }
  if (typeof payload.licenseId !== 'string' || payload.licenseId.trim().length === 0) {
    throw new TypeError('licenseId must be a non-empty string');
  }
  if (!isLicenseTier(payload.tier)) {
    throw new TypeError('tier must be community, pro or team');
  }
  if (typeof payload.holder !== 'string' || payload.holder.trim().length === 0) {
    throw new TypeError('holder must be a non-empty string');
  }
  if (!Number.isInteger(payload.seats) || payload.seats < 1) {
    throw new TypeError('seats must be a positive integer');
  }
  if (typeof payload.issuedAt !== 'string') {
    throw new TypeError('issuedAt must be an ISO date-time string');
  }
  const issuedAtMs = parseDate(payload.issuedAt, 'issuedAt');
  if (
    payload.expiresAt !== null &&
    typeof payload.expiresAt !== 'string'
  ) {
    throw new TypeError('expiresAt must be an ISO date-time string or null');
  }
  if (payload.expiresAt !== null) {
    const expiresAtMs = parseDate(payload.expiresAt, 'expiresAt');
    if (expiresAtMs <= issuedAtMs) {
      throw new TypeError('expiresAt must be later than issuedAt');
    }
  }
  if (
    !Array.isArray(payload.features) ||
    !payload.features.every((feature) => typeof feature === 'string')
  ) {
    throw new TypeError('features must be an array of strings');
  }

  return {
    licenseId: payload.licenseId.trim(),
    tier: payload.tier,
    holder: payload.holder.trim(),
    seats: payload.seats,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    features: [...payload.features],
  };
}

/**
 * Signs a payload with an Ed25519 private key in PEM format and returns a
 * compact `LV1.<base64urlPayload>.<base64urlSignature>` license key.
 */
export function signLicense(
  payload: LicensePayload,
  privateKeyPem: string,
): string {
  if (typeof privateKeyPem !== 'string' || privateKeyPem.trim().length === 0) {
    throw new TypeError('privateKeyPem must be a non-empty PEM string');
  }
  const normalized = normalizePayload(payload);
  const privateKey = createPrivateKey(privateKeyPem);
  assertEd25519PrivateKey(privateKey);

  const encodedPayload = Buffer.from(JSON.stringify(normalized), 'utf8').toString(
    'base64url',
  );
  const signature = sign(
    null,
    Buffer.from(encodedPayload, 'ascii'),
    privateKey,
  ).toString('base64url');
  return `${LICENSE_KEY_PREFIX}.${encodedPayload}.${signature}`;
}

function resolveNow(now: VerifyLicenseOptions['now']): number {
  if (now === undefined) {
    return Date.now();
  }
  if (now instanceof Date) {
    const time = now.getTime();
    if (!Number.isFinite(time)) {
      throw new TypeError('now must be a valid date');
    }
    return time;
  }
  if (typeof now === 'number') {
    if (!Number.isFinite(now)) {
      throw new TypeError('now must be a valid date');
    }
    return now;
  }
  const time = Date.parse(now);
  if (!Number.isFinite(time)) {
    throw new TypeError('now must be a valid date');
  }
  return time;
}

/**
 * Verifies the Ed25519 signature, payload schema and validity window of a
 * license key. The public key is a trust anchor and must come from a trusted
 * local configuration; omitting it uses the fixed official trust anchor.
 */
export function verifyLicense(
  licenseKey: string,
  publicKeyPem: string = DEFAULT_LICENSE_PUBLIC_KEY_PEM,
  options: VerifyLicenseOptions = {},
): LicenseVerificationResult {
  if (typeof publicKeyPem !== 'string' || publicKeyPem.trim().length === 0) {
    throw new TypeError('publicKeyPem must be a non-empty PEM string');
  }
  const publicKey = createPublicKey(publicKeyPem);
  assertEd25519PublicKey(publicKey);

  const nowMs = resolveNow(options.now);
  if (typeof licenseKey !== 'string') {
    return { valid: false, reason: 'malformed', message: 'License key must be a string' };
  }
  const parts = licenseKey.trim().split('.');
  if (
    parts.length !== 3 ||
    parts[0] !== LICENSE_KEY_PREFIX ||
    parts[1] === undefined ||
    parts[2] === undefined ||
    !BASE64URL.test(parts[1]) ||
    !BASE64URL.test(parts[2])
  ) {
    return {
      valid: false,
      reason: 'malformed',
      message: 'License key must have the form LV1.<payload>.<signature>',
    };
  }

  const encodedPayload = parts[1];
  const signature = Buffer.from(parts[2], 'base64url');
  if (signature.length !== 64) {
    return {
      valid: false,
      reason: 'malformed',
      message: 'License signature must be 64 bytes',
    };
  }

  const signatureValid = verify(
    null,
    Buffer.from(encodedPayload, 'ascii'),
    publicKey,
    signature,
  );
  if (!signatureValid) {
    return {
      valid: false,
      reason: 'signature',
      message: 'License signature verification failed',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as unknown;
  } catch {
    return {
      valid: false,
      reason: 'malformed',
      message: 'License payload is not valid JSON',
    };
  }

  let payload: LicensePayload;
  try {
    payload = normalizePayload(parsed as LicensePayload);
  } catch (error) {
    return {
      valid: false,
      reason: 'payload',
      message: error instanceof Error ? error.message : 'Invalid license payload',
    };
  }

  const issuedAtMs = Date.parse(payload.issuedAt);
  if (nowMs < issuedAtMs) {
    return {
      valid: false,
      reason: 'not-yet-valid',
      message: 'License is not valid yet',
      payload,
    };
  }
  if (
    payload.expiresAt !== null &&
    nowMs >= Date.parse(payload.expiresAt)
  ) {
    return {
      valid: false,
      reason: 'expired',
      message: 'License has expired',
      payload,
    };
  }

  return { valid: true, payload };
}
