import { strict as assert } from 'node:assert';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

interface DesktopServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

interface DesktopServerBundle {
  startDesktopServer(options: {
    dataDir: string;
    port?: number;
  }): Promise<DesktopServer>;
}

const bundlePath = resolve(__dirname, '..', 'dist', 'server.cjs');

function makeDataDirectory(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-desktop-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function activateTeamLicense(dataDir: string): void {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const payload = {
    licenseId: 'desktop-bundle-test-license',
    tier: 'team',
    holder: 'LocalVeil Desktop Tests',
    seats: 1,
    issuedAt: new Date(Date.now() - 60_000).toISOString(),
    expiresAt: null,
    features: [],
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = sign(
    null,
    Buffer.from(encodedPayload, 'ascii'),
    privateKey,
  ).toString('base64url');
  writeFileSync(
    join(dataDir, 'license.key'),
    `LV1.${encodedPayload}.${signature}\n`,
    'utf8',
  );
  writeFileSync(
    join(dataDir, 'license-public.pem'),
    publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    'utf8',
  );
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

test('the standalone CJS server bundle serves health and persists into the supplied dataDir', async (t) => {
  assert.equal(existsSync(bundlePath), true, 'desktop server bundle must be built first');
  const dataDir = makeDataDirectory(t);
  activateTeamLicense(dataDir);
  const caseId = 'desktop-bundle-case';
  const rawText =
    'contact desktop.user@example.com with sk-live-desktop-1234567890\n';
  const repoRoot = resolve(__dirname, '..', '..', '..');
  const repoVault = join(
    repoRoot,
    '.localveil',
    'vaults',
    `${caseId}.enc.json`,
  );
  assert.equal(
    existsSync(repoVault),
    false,
    'desktop test case must not have pre-existing state in the repository root',
  );

  const bundle = require(bundlePath) as DesktopServerBundle;
  assert.equal(typeof bundle.startDesktopServer, 'function');
  const server = await bundle.startDesktopServer({ dataDir, port: 0 });
  try {
    assert.ok(Number.isInteger(server.port) && server.port > 0);
    assert.equal(server.url, `http://127.0.0.1:${server.port}`);

    const healthResponse = await fetch(`${server.url}/api/health`);
    assert.equal(healthResponse.status, 200);
    const health = (await healthResponse.json()) as {
      ok: boolean;
      host: string;
      dataDir: string;
    };
    assert.equal(health.ok, true);
    assert.equal(health.host, '127.0.0.1');
    assert.equal(health.dataDir, dataDir);

    const redactResponse = await fetch(`${server.url}/api/redact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'desktop.log',
        text: rawText,
        pack: 'dev',
        caseId,
      }),
    });
    assert.equal(redactResponse.status, 200);
    const redacted = (await redactResponse.json()) as {
      gatePassed: boolean;
      auditEntry: { caseId: string; gatePassed: boolean };
    };
    assert.equal(redacted.gatePassed, true);
    assert.equal(redacted.auditEntry.caseId, caseId);
    assert.equal(redacted.auditEntry.gatePassed, true);

    const vaultPath = join(dataDir, 'vaults', `${caseId}.enc.json`);
    const auditPath = join(dataDir, 'audit.jsonl');
    assert.equal(existsSync(vaultPath), true);
    assert.equal(existsSync(auditPath), true);
    assert.equal(existsSync(join(dataDir, 'master.key')), true);
    assert.equal(existsSync(repoVault), false);

    const vaultText = readFileSync(vaultPath, 'utf8');
    assert.equal(vaultText.includes('desktop.user@example.com'), false);
    assert.equal(vaultText.includes('sk-live-desktop-1234567890'), false);
    const auditEntries = readFileSync(auditPath, 'utf8')
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as { caseId: string; gatePassed: boolean });
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0]?.caseId, caseId);
    assert.equal(auditEntries[0]?.gatePassed, true);
  } finally {
    await server.close();
  }
});

test('the bundled server extracts and redacts PDF text without a worker script path', async (t) => {
  const dataDir = makeDataDirectory(t);
  activateTeamLicense(dataDir);
  const bundle = require(bundlePath) as DesktopServerBundle;
  const server = await bundle.startDesktopServer({ dataDir, port: 0 });
  try {
    const pdf = buildMinimalPdf(
      'contact alice@example.com with key sk-live-bundled-pdf-1234567890',
    );
    const response = await fetch(`${server.url}/api/redact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'bundled.pdf',
        contentBase64: pdf.toString('base64'),
        pack: 'dev',
        caseId: 'desktop-pdf-bundle-case',
      }),
    });
    assert.equal(response.status, 200);
    const redacted = (await response.json()) as {
      kind: string;
      gatePassed: boolean;
      outputFileName: string;
      mimeType: string;
      outputBase64: string | null;
    };
    assert.equal(redacted.kind, 'pdf');
    assert.equal(redacted.gatePassed, true);
    assert.equal(redacted.outputFileName, 'bundled.redacted.txt');
    assert.equal(redacted.mimeType, 'text/plain; charset=utf-8');
    assert.ok(redacted.outputBase64);
    const text = Buffer.from(redacted.outputBase64, 'base64').toString('utf8');
    assert.equal(text.includes('alice@example.com'), false);
    assert.equal(text.includes('sk-live-bundled-pdf-1234567890'), false);
    assert.ok(text.includes('[NET_ADDR_1]'));
    assert.ok(text.includes('[SECRET_1]'));
  } finally {
    await server.close();
  }
});
