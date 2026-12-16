import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  LICENSE_FEATURES,
  signLicense,
  type LicenseTier,
} from '@localveil/license';

import {
  LicenseRequiredError,
  LocalVeilEngine,
} from '../src/index.js';

function issueTestLicense(tier: LicenseTier): {
  licenseKey: string;
  licensePublicKeyPem: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const publicKeyPem = publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  const licenseKey = signLicense(
    {
      licenseId: `engine-${tier}-license`,
      tier,
      holder: 'LocalVeil Tests',
      seats: 1,
      issuedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: null,
      features: [],
    },
    privateKeyPem,
  );
  return { licenseKey, licensePublicKeyPem: publicKeyPem };
}

test('no license runs community in memory and blocks persistent and office features', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'localveil-community-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));

  const engine = new LocalVeilEngine({ dataDir });
  assert.equal(engine.tier, 'community');
  assert.equal(engine.license, null);
  assert.equal(engine.hasFeature(LICENSE_FEATURES.TEXT_REDACT), true);
  assert.equal(engine.hasFeature(LICENSE_FEATURES.PERSISTENT_VAULT), false);

  const result = await engine.redactDocument({
    fileName: 'community.log',
    input: Buffer.from(
      'contact alice@example.com with sk-live-community-1234567890',
      'utf8',
    ),
    pack: 'dev',
    caseId: 'community-case',
  });
  assert.equal(result.gatePassed, true);
  assert.ok(result.buffer);
  assert.equal(engine.getAuditEntries().length, 1);
  assert.equal(existsSync(join(dataDir, 'audit.jsonl')), false);
  assert.equal(existsSync(join(dataDir, 'vaults')), false);
  assert.equal(existsSync(join(dataDir, 'master.key')), false);

  await assert.rejects(
    engine.redactDocument({
      fileName: 'contract.docx',
      input: Buffer.from('not parsed because licensing fails first'),
      pack: 'legal',
      caseId: 'community-office',
    }),
    (error: unknown) => {
      assert.ok(error instanceof LicenseRequiredError);
      assert.equal(error.feature, LICENSE_FEATURES.DOCX);
      assert.equal(error.tier, 'community');
      return true;
    },
  );

  assert.throws(
    () => engine.exportAuditReport('community-case', 'json'),
    (error: unknown) => {
      assert.ok(error instanceof LicenseRequiredError);
      assert.equal(error.feature, LICENSE_FEATURES.AUDIT_REPORT);
      assert.equal(error.tier, 'community');
      return true;
    },
  );
});

test('localveil.policy.json locks the pack, merges custom terms, blocks categories and requires audit', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'localveil-policy-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const policyPath = join(dataDir, 'localveil.policy.json');
  writeFileSync(
    policyPath,
    JSON.stringify({
      lockedPack: 'finance',
      customTerms: ['星河秘密项目'],
      blockedCategories: ['ORG'],
      requireAudit: true,
    }),
    'utf8',
  );
  const teamLicense = issueTestLicense('team');
  const caseId = 'policy-lock-case';
  const rawText =
    '供应商：北京星河科技有限公司；项目：星河秘密项目。';

  const engine = new LocalVeilEngine({
    dataDir,
    policyPath,
    licenseKey: teamLicense.licenseKey,
    licensePublicKeyPem: teamLicense.licensePublicKeyPem,
  });
  assert.equal(engine.tier, 'team');
  assert.equal(engine.policy?.lockedPack, 'finance');
  assert.deepEqual(engine.policy?.customTerms, ['星河秘密项目']);
  assert.deepEqual(engine.policy?.blockedCategories, ['ORG']);
  assert.equal(engine.policy?.requireAudit, true);

  // The requested pack is dev, but the locked policy forces finance.
  const result = await engine.redactDocument({
    fileName: 'policy.txt',
    input: Buffer.from(rawText, 'utf8'),
    pack: 'dev',
    caseId,
  });
  assert.equal(result.pack, 'finance');
  assert.ok((result.entityCounts.ORG ?? 0) >= 2);
  assert.equal(result.gatePassed, false);
  assert.equal(result.buffer, null);
  assert.ok(
    result.gateVerdict.violations.some(
      (violation) => violation.code === 'POLICY_BLOCKED_CATEGORY',
    ),
  );
  assert.equal(result.auditEntry.gatePassed, false);
  assert.equal(existsSync(join(dataDir, 'audit.jsonl')), true);
  assert.equal(engine.getAuditEntries().length, 1);
  assert.ok(engine.policyPath?.endsWith('localveil.policy.json'));

  const reportJson = engine.exportAuditReport(caseId, 'json');
  const report = JSON.parse(reportJson) as {
    totals: { totalChecks: number; blockedChecks: number; highRiskBlocks: number };
    chain: { intact: boolean };
    timeRange: { from: string | null; to: string | null };
    caseSummaries: Array<{ caseId: string; blocked: number }>;
  };
  assert.equal(report.totals.totalChecks, 1);
  assert.equal(report.totals.blockedChecks, 1);
  assert.equal(report.totals.highRiskBlocks, 1);
  assert.equal(report.chain.intact, true);
  assert.ok(report.timeRange.from);
  assert.equal(report.caseSummaries[0]?.caseId, caseId);
  assert.equal(report.caseSummaries[0]?.blocked, 1);
  assert.equal(reportJson.includes(rawText), false);
  assert.equal(reportJson.includes('北京星河科技有限公司'), false);
  assert.equal(reportJson.includes('星河秘密项目'), false);
  const markdown = engine.exportAuditReport(caseId);
  assert.match(markdown, /Total checks \(all cases\):\*\* 1/);
  assert.match(markdown, /High-risk blocks \(all cases\):\*\* 1/);
  assert.match(markdown, /Global hash chain:\*\* INTACT/);
  assert.match(markdown, /Case summary/);
  assert.equal(markdown.includes('北京星河科技有限公司'), false);
  assert.equal(markdown.includes('星河秘密项目'), false);

  // A pro license cannot enforce an admin policy file; the lock fails closed.
  const proLicense = issueTestLicense('pro');
  assert.throws(
    () =>
      new LocalVeilEngine({
        dataDir,
        policyPath,
        licenseKey: proLicense.licenseKey,
        licensePublicKeyPem: proLicense.licensePublicKeyPem,
      }),
    (error: unknown) => {
      assert.ok(error instanceof LicenseRequiredError);
      assert.equal(error.feature, LICENSE_FEATURES.POLICY_LOCK);
      assert.equal(error.tier, 'pro');
      return true;
    },
  );
});

test('engine can activate a license from environment variables', (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'localveil-env-license-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const license = issueTestLicense('pro');
  const previousKey = process.env.LOCALVEIL_LICENSE_KEY;
  const previousPublicKey = process.env.LOCALVEIL_LICENSE_PUBLIC_KEY;
  process.env.LOCALVEIL_LICENSE_KEY = license.licenseKey;
  // Prove the PEM loader accepts escaped newlines commonly used in CI env vars.
  process.env.LOCALVEIL_LICENSE_PUBLIC_KEY = license.licensePublicKeyPem.replace(
    /\n/g,
    '\\n',
  );
  t.after(() => {
    if (previousKey === undefined) {
      delete process.env.LOCALVEIL_LICENSE_KEY;
    } else {
      process.env.LOCALVEIL_LICENSE_KEY = previousKey;
    }
    if (previousPublicKey === undefined) {
      delete process.env.LOCALVEIL_LICENSE_PUBLIC_KEY;
    } else {
      process.env.LOCALVEIL_LICENSE_PUBLIC_KEY = previousPublicKey;
    }
  });

  const engine = new LocalVeilEngine({ dataDir });
  assert.equal(engine.tier, 'pro');
  assert.equal(engine.hasFeature(LICENSE_FEATURES.PERSISTENT_VAULT), true);
  assert.equal(engine.hasFeature(LICENSE_FEATURES.FINANCE_SCALING), true);
  assert.equal(engine.hasFeature(LICENSE_FEATURES.AUDIT_REPORT), false);
});
