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
    };
    assert.equal(health.ok, true);
    assert.equal(health.host, '127.0.0.1');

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
