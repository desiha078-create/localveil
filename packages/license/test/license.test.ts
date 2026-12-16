import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';

import {
  LICENSE_FEATURES,
  checkFeatureEntitlement,
  getEntitledFeatures,
  signLicense,
  verifyLicense,
  type LicensePayload,
} from '../src/index.js';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

function basePayload(overrides: Partial<LicensePayload> = {}): LicensePayload {
  return {
    licenseId: 'lic-2026-0001',
    tier: 'pro',
    holder: '星河示例科技有限公司',
    seats: 5,
    issuedAt: '2026-01-01T00:00:00.000Z',
    expiresAt: null,
    features: ['docx', 'xlsx'],
    ...overrides,
  };
}

test('Ed25519 sign/verify accepts an untampered license and returns its payload', () => {
  const payload = basePayload();
  const key = signLicense(payload, privateKeyPem);
  assert.match(key, /^LV1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

  const verified = verifyLicense(key, publicKeyPem, {
    now: new Date('2026-06-01T00:00:00.000Z'),
  });
  assert.equal(verified.valid, true);
  if (verified.valid) {
    assert.deepEqual(verified.payload, payload);
  }

  // A license without expiresAt remains valid arbitrarily far in the future.
  const farFuture = verifyLicense(key, publicKeyPem, {
    now: new Date('2099-01-01T00:00:00.000Z'),
  });
  assert.equal(farFuture.valid, true);
});

test('changing community to team or modifying any signature character fails verification', () => {
  const key = signLicense(basePayload({ tier: 'community' }), privateKeyPem);
  const [prefix, payloadPart, signaturePart] = key.split('.');
  assert.ok(prefix);
  assert.ok(payloadPart);
  assert.ok(signaturePart);

  const decoded = JSON.parse(
    Buffer.from(payloadPart, 'base64url').toString('utf8'),
  ) as LicensePayload;
  decoded.tier = 'team';
  const tamperedPayload = Buffer.from(JSON.stringify(decoded), 'utf8').toString(
    'base64url',
  );
  const tampered = `${prefix}.${tamperedPayload}.${signaturePart}`;
  const result = verifyLicense(tampered, publicKeyPem);
  assert.equal(result.valid, false);
  if (!result.valid) {
    assert.equal(result.reason, 'signature');
  }

  const lastCharacter = signaturePart.at(-1);
  assert.ok(lastCharacter !== undefined);
  const replacement = lastCharacter === 'A' ? 'B' : 'A';
  const alteredSignature = `${signaturePart.slice(0, -1)}${replacement}`;
  const signatureResult = verifyLicense(
    `${prefix}.${payloadPart}.${alteredSignature}`,
    publicKeyPem,
  );
  assert.equal(signatureResult.valid, false);
  if (!signatureResult.valid) {
    assert.equal(signatureResult.reason, 'signature');
  }

  assert.equal(verifyLicense('LV1.not-a-license', publicKeyPem).valid, false);
  assert.equal(verifyLicense('', publicKeyPem).valid, false);
  const malformed = verifyLicense('LV1.abc', publicKeyPem);
  assert.equal(malformed.valid, false);
  if (!malformed.valid) {
    assert.equal(malformed.reason, 'malformed');
  }
});

test('expiry and not-yet-valid boundaries are enforced with an injectable clock', () => {
  const key = signLicense(
    basePayload({
      issuedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-02-01T00:00:00.000Z',
    }),
    privateKeyPem,
  );

  const beforeIssue = verifyLicense(key, publicKeyPem, {
    now: '2025-12-31T23:59:59.000Z',
  });
  assert.equal(beforeIssue.valid, false);
  if (!beforeIssue.valid) {
    assert.equal(beforeIssue.reason, 'not-yet-valid');
  }

  const beforeExpiry = verifyLicense(key, publicKeyPem, {
    now: '2026-01-15T00:00:00.000Z',
  });
  assert.equal(beforeExpiry.valid, true);

  const atExpiry = verifyLicense(key, publicKeyPem, {
    now: '2026-02-01T00:00:00.000Z',
  });
  assert.equal(atExpiry.valid, false);
  if (!atExpiry.valid) {
    assert.equal(atExpiry.reason, 'expired');
    assert.equal(atExpiry.payload?.tier, 'pro');
  }

  assert.throws(
    () =>
      signLicense(
        basePayload({
          issuedAt: '2026-02-01T00:00:00.000Z',
          expiresAt: '2026-01-01T00:00:00.000Z',
        }),
        privateKeyPem,
      ),
    /later than issuedAt/,
  );
  assert.throws(
    () => signLicense(basePayload({ seats: 0 }), privateKeyPem),
    /positive integer/,
  );
  assert.throws(
    () =>
      signLicense(
        basePayload(),
        publicKeyPem,
      ),
    /private key|Failed|error|Invalid/i,
  );
});

test('tier feature matrix enforces the community, pro and team boundaries', () => {
  const community = new Set(getEntitledFeatures('community'));
  assert.deepEqual(
    [...community],
    [
      LICENSE_FEATURES.TEXT_REDACT,
      LICENSE_FEATURES.GATE,
      LICENSE_FEATURES.MEMORY_SESSION,
    ],
  );
  assert.equal(
    checkFeatureEntitlement('community', LICENSE_FEATURES.TEXT_REDACT),
    true,
  );
  assert.equal(
    checkFeatureEntitlement('community', LICENSE_FEATURES.GATE),
    true,
  );
  assert.equal(
    checkFeatureEntitlement('community', LICENSE_FEATURES.MEMORY_SESSION),
    true,
  );
  for (const feature of [
    LICENSE_FEATURES.PERSISTENT_VAULT,
    LICENSE_FEATURES.DOCX,
    LICENSE_FEATURES.XLSX,
    LICENSE_FEATURES.FINANCE_SCALING,
    LICENSE_FEATURES.POLICY_LOCK,
    LICENSE_FEATURES.AUDIT_REPORT,
  ]) {
    assert.equal(checkFeatureEntitlement('community', feature), false);
  }

  for (const feature of [
    LICENSE_FEATURES.TEXT_REDACT,
    LICENSE_FEATURES.GATE,
    LICENSE_FEATURES.MEMORY_SESSION,
    LICENSE_FEATURES.PERSISTENT_VAULT,
    LICENSE_FEATURES.DOCX,
    LICENSE_FEATURES.XLSX,
    LICENSE_FEATURES.FINANCE_SCALING,
  ]) {
    assert.equal(checkFeatureEntitlement('pro', feature), true);
  }
  assert.equal(
    checkFeatureEntitlement('pro', LICENSE_FEATURES.POLICY_LOCK),
    false,
  );
  assert.equal(
    checkFeatureEntitlement('pro', LICENSE_FEATURES.AUDIT_REPORT),
    false,
  );

  for (const feature of Object.values(LICENSE_FEATURES)) {
    assert.equal(checkFeatureEntitlement('team', feature), true);
  }

  assert.equal(checkFeatureEntitlement('team', 'unknown-feature'), false);
  assert.equal(
    checkFeatureEntitlement('enterprise' as 'team', LICENSE_FEATURES.TEXT_REDACT),
    false,
  );
});
