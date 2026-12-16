import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';

import {
  DEFAULT_LICENSE_PUBLIC_KEY_PEM,
  OFFICIAL_LICENSE_PUBLIC_KEY_PEM,
  verifyLicense,
} from '../src/index.js';

// Signed by the official issuer private key for a non-paid community tier
// fixture. The private key itself is stored outside the repository and is
// never committed or shipped.
const OFFICIAL_PUBLIC_KEY_FIXTURE =
  'LV1.eyJsaWNlbnNlSWQiOiJvZmZpY2lhbC1wdWJsaWMta2V5LXRlc3QtZml4dHVyZSIsInRpZXIiOiJjb21tdW5pdHkiLCJob2xkZXIiOiJMb2NhbFZlaWwgUHVibGljIFRlc3QgRml4dHVyZSIsInNlYXRzIjoxLCJpc3N1ZWRBdCI6IjIwMjAtMDEtMDFUMDA6MDA6MDAuMDAwWiIsImV4cGlyZXNBdCI6bnVsbCwiZmVhdHVyZXMiOltdfQ.bXCH3os5QSE2ur16pSbR_NkFc-JV-vGeIRHhDx-09XoeqqYMy4DvUqogHwXmvgalINgNPvEukBakX_lBvm7GBw';

test('the official public key is the default trust anchor and verifies official licenses', () => {
  assert.equal(DEFAULT_LICENSE_PUBLIC_KEY_PEM, OFFICIAL_LICENSE_PUBLIC_KEY_PEM);
  assert.match(OFFICIAL_LICENSE_PUBLIC_KEY_PEM, /^-----BEGIN PUBLIC KEY-----/);
  assert.equal(OFFICIAL_LICENSE_PUBLIC_KEY_PEM.includes('PRIVATE KEY'), false);

  const verified = verifyLicense(OFFICIAL_PUBLIC_KEY_FIXTURE);
  assert.equal(verified.valid, true);
  if (verified.valid) {
    assert.equal(verified.payload.tier, 'community');
    assert.equal(verified.payload.licenseId, 'official-public-key-test-fixture');
    assert.equal(verified.payload.holder, 'LocalVeil Public Test Fixture');
    assert.equal(verified.payload.expiresAt, null);
  }

  const { publicKey } = generateKeyPairSync('ed25519');
  const unrelatedPublicKey = publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  const withWrongTrustAnchor = verifyLicense(
    OFFICIAL_PUBLIC_KEY_FIXTURE,
    unrelatedPublicKey,
  );
  assert.equal(withWrongTrustAnchor.valid, false);
  if (!withWrongTrustAnchor.valid) {
    assert.equal(withWrongTrustAnchor.reason, 'signature');
  }
});
