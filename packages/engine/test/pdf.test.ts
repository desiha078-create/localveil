import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { signLicense, type LicenseTier } from '@localveil/license';

import { LocalVeilEngine, suggestOutputFileName } from '../src/index.js';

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
      licenseId: 'engine-pdf-test-license',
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

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildMinimalPdf(text: string): Buffer {
  const stream = [
    'BT',
    '/F1 12 Tf',
    '72 720 Td',
    `(${escapePdfText(text)}) Tj`,
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test('engine extracts PDF text, redacts/gates it, then rehydrates a text review back to the original values', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'localveil-engine-pdf-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const license = issueTestLicense('team');
  const engine = new LocalVeilEngine({
    dataDir,
    licenseKey: license.licenseKey,
    licensePublicKeyPem: license.licensePublicKeyPem,
  });
  const caseId = 'engine-pdf-case';
  const rawText =
    'contact alice@example.com with key sk-live-pdf-1234567890';

  const redacted = await engine.redactDocument({
    fileName: 'contract.pdf',
    input: buildMinimalPdf(rawText),
    pack: 'dev',
    caseId,
  });
  assert.equal(redacted.kind, 'pdf');
  assert.equal(redacted.gatePassed, true);
  assert.equal(redacted.mimeType, 'text/plain; charset=utf-8');
  assert.ok(redacted.buffer);
  assert.equal(suggestOutputFileName('contract.pdf', 'redacted'), 'contract.redacted.txt');
  const safeText = redacted.buffer.toString('utf8');
  assert.equal(redacted.safeText, safeText);
  assert.equal(safeText.includes('alice@example.com'), false);
  assert.equal(safeText.includes('sk-live-pdf-1234567890'), false);
  assert.ok(safeText.includes('[NET_ADDR_1]'));
  assert.ok(safeText.includes('[SECRET_1]'));

  // PDF extraction is read-only. AI review output can be saved as text or as a
  // new PDF; either route can keep placeholders until local rehydration.
  const aiReview = await engine.rehydrateDocument({
    fileName: 'ai-review.pdf',
    input: buildMinimalPdf(`AI review: ${safeText}`),
    pack: 'dev',
    caseId,
  });
  assert.equal(aiReview.checksPassed, true);
  assert.equal(aiReview.kind, 'pdf');
  assert.equal(aiReview.mimeType, 'text/plain; charset=utf-8');
  assert.ok(aiReview.buffer);
  assert.equal(aiReview.buffer.toString('utf8').includes('AI review:'), true);
  assert.equal(aiReview.buffer.toString('utf8').includes(rawText), true);
  assert.deepEqual(aiReview.entityCounts, { NET_ADDR: 1, SECRET: 1 });
});
