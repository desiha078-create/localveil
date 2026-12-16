import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { signLicense, type LicenseTier } from '@localveil/license';
import { parseXlsx } from '@localveil/parsers';

import { startWorkbenchServer } from '../src/index.js';
import { buildWebXlsxFixture } from './xlsx-fixture.js';

function makeDataDirectory(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-web-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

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
      licenseId: `web-${tier}-license`,
      tier,
      holder: 'LocalVeil Web Tests',
      seats: 1,
      issuedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: null,
      features: [],
    },
    privateKeyPem,
  );
  return { licenseKey, licensePublicKeyPem: publicKeyPem };
}

async function postJson(
  url: string,
  body: unknown,
): Promise<{ response: Response; data: any }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { response, data: await response.json() };
}

async function startMockModel(
  t: TestContext,
  responseContent: string,
): Promise<{
  endpoint: string;
  capture: { count: number; bodies: string[] };
}> {
  const capture = { count: 0, bodies: [] as string[] };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      capture.count += 1;
      capture.bodies.push(Buffer.concat(chunks).toString('utf8'));
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
      });
      response.end(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: responseContent },
              finish_reason: 'stop',
            },
          ],
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string');
  return {
    endpoint: `http://127.0.0.1:${(address as AddressInfo).port}/v1`,
    capture,
  };
}

test('workbench binds only to 127.0.0.1 and serves the offline single-page UI', async (t) => {
  const dataDir = makeDataDirectory(t);
  const server = await startWorkbenchServer({ port: 0, dataDir });
  t.after(() => server.close());

  assert.equal(server.host, '127.0.0.1');
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const address = server.server.address();
  assert.ok(address !== null && typeof address !== 'string');
  assert.equal(address.address, '127.0.0.1');
  assert.ok(server.port > 0);

  const pageResponse = await fetch(`${server.url}/`);
  assert.equal(pageResponse.status, 200);
  assert.match(
    pageResponse.headers.get('content-type') ?? '',
    /^text\/html/,
  );
  const html = await pageResponse.text();
  for (const marker of [
    'LocalVeil',
    '研发',
    '律所',
    '财务',
    '脱敏区',
    '还原区',
    'AI 问询',
    '审计面板',
    '校验哈希链完整性',
    'askBtn',
    'type="file"',
    'redactDownload',
    'restoreDownload',
    'accept=".log,.txt,.sql,.md,.docx,.xlsx,.pdf"',
    'PDF 支持提取文本脱敏与 AI 审阅，还原后导出文本/Markdown 报告',
    'id="auditDataDir"',
    'id="licenseDataDir"',
  ]) {
    assert.ok(html.includes(marker), `workbench HTML missing ${marker}`);
  }
  // The page must remain fully self-contained/offline. The only literal URL
  // allowed is the loopback model endpoint shown as a default form value.
  for (const match of html.matchAll(/https?:\/\/[^\s"'<>]+/g)) {
    assert.match(match[0], /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/);
  }
  assert.equal(/<script[^>]+\bsrc=/i.test(html), false);
  assert.equal(/<link[^>]+\bhref=/i.test(html), false);
  assert.equal(/<img[^>]+\bsrc=/i.test(html), false);

  const healthResponse = await fetch(`${server.url}/api/health`);
  assert.equal(healthResponse.status, 200);
  const health = await healthResponse.json();
  assert.deepEqual(health, {
    ok: true,
    service: 'localveil-web',
    host: '127.0.0.1',
    dataDir,
  });

  const licenseResponse = await fetch(`${server.url}/api/license`);
  assert.equal(licenseResponse.status, 200);
  assert.deepEqual(await licenseResponse.json(), {
    tier: 'community',
    license: null,
    dataDir,
  });
});

test('redact, rehydrate and audit HTTP APIs persist a case and detect an audit-chain break', async (t) => {
  const dataDir = makeDataDirectory(t);
  const license = issueTestLicense('team');
  const server = await startWorkbenchServer({
    port: 0,
    dataDir,
    licenseKey: license.licenseKey,
    licensePublicKeyPem: license.licensePublicKeyPem,
  });
  t.after(() => server.close());
  const caseId = 'web-text-case';
  const rawText =
    [
      '2026-12-16T08:00:00Z ERROR gateway timeout for alice@example.net',
      'credential sk-live-web-1234567890 target 10.20.30.40',
    ].join('\n') + '\n';

  const redactedCall = await postJson(`${server.url}/api/redact`, {
    fileName: 'web-upload.log',
    contentBase64: Buffer.from(rawText, 'utf8').toString('base64'),
    pack: 'dev',
    caseId,
  });
  assert.equal(redactedCall.response.status, 200);
  const redacted = redactedCall.data;
  assert.equal(redacted.gatePassed, true);
  assert.equal(redacted.status, 'passed');
  assert.equal(redacted.kind, 'text');
  assert.deepEqual(redacted.violations, []);
  assert.equal(redacted.outputFileName, 'web-upload.redacted.log');
  assert.equal(redacted.redactionCount, 3);
  assert.ok(typeof redacted.outputBase64 === 'string');
  const redactedText = Buffer.from(redacted.outputBase64, 'base64').toString('utf8');
  assert.equal(redacted.preview, redactedText);
  assert.equal(redactedText, redacted.preview);
  for (const sensitive of [
    'alice@example.net',
    'sk-live-web-1234567890',
    '10.20.30.40',
  ]) {
    assert.equal(redactedText.includes(sensitive), false);
  }
  assert.ok(redactedText.includes('[NET_ADDR_1]'));
  assert.ok(redactedText.includes('[NET_ADDR_2]'));
  assert.ok(redactedText.includes('[SECRET_1]'));
  assert.equal(redacted.auditEntry.sequence, 1);
  assert.equal(redacted.auditEntry.gatePassed, true);

  const aiReply = `${redactedText}AI review: approved\n`;
  const restoredCall = await postJson(`${server.url}/api/rehydrate`, {
    fileName: 'ai-reply.txt',
    text: aiReply,
    pack: 'dev',
    caseId,
  });
  assert.equal(restoredCall.response.status, 200);
  const restored = restoredCall.data;
  assert.equal(restored.checksPassed, true);
  assert.equal(restored.status, 'restored');
  assert.equal(restored.outputFileName, 'ai-reply.restored.txt');
  assert.deepEqual(restored.unresolvedPlaceholders, []);
  assert.deepEqual(restored.entityCounts, {
    NET_ADDR: 2,
    SECRET: 1,
  });
  assert.ok(typeof restored.outputBase64 === 'string');
  assert.equal(
    Buffer.from(restored.outputBase64, 'base64').toString('utf8'),
    `${rawText}AI review: approved\n`,
  );
  assert.equal(restored.auditEntry.sequence, 2);
  assert.equal(restored.auditEntry.gatePassed, true);

  const auditResponse = await fetch(`${server.url}/api/audit`);
  assert.equal(auditResponse.status, 200);
  const audit = (await auditResponse.json()) as any;
  assert.equal(audit.entries.length, 2);
  assert.equal(audit.entryCount, 2);
  assert.deepEqual(audit.verification, {
    intact: true,
    brokenAtSequence: null,
  });

  const verifyResponse = await fetch(`${server.url}/api/audit/verify`);
  assert.equal(verifyResponse.status, 200);
  assert.deepEqual(await verifyResponse.json(), {
    intact: true,
    brokenAtSequence: null,
    entryCount: 2,
  });

  const reportResponse = await fetch(
    `${server.url}/api/audit/report?case=${caseId}&format=json`,
  );
  assert.equal(reportResponse.status, 200);
  const report = (await reportResponse.json()) as any;
  assert.equal(report.scope, 'case');
  assert.equal(report.totals.totalChecks, 2);
  assert.equal(report.totals.highRiskBlocks, 0);
  assert.equal(report.chain.intact, true);
  assert.equal(report.timeRange.from !== null, true);
  assert.equal(JSON.stringify(report).includes(rawText), false);

  // Tamper with the second audit record on disk. The next API request must
  // reload the JSONL and report the exact broken sequence.
  const logPath = join(dataDir, 'audit.jsonl');
  const lines = readFileSync(logPath, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(lines.length, 2);
  const secondEntry = JSON.parse(lines[1] ?? '{}') as Record<string, unknown>;
  secondEntry.gatePassed = !secondEntry.gatePassed;
  lines[1] = JSON.stringify(secondEntry);
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const brokenVerifyResponse = await fetch(`${server.url}/api/audit/verify`);
  assert.equal(brokenVerifyResponse.status, 200);
  const brokenVerify = (await brokenVerifyResponse.json()) as any;
  assert.equal(brokenVerify.intact, false);
  assert.equal(brokenVerify.brokenAtSequence, 2);
  assert.equal(brokenVerify.entryCount, 2);

  const brokenAuditResponse = await fetch(`${server.url}/api/audit`);
  const brokenAudit = (await brokenAuditResponse.json()) as any;
  assert.equal(brokenAudit.entries.length, 2);
  assert.equal(brokenAudit.verification.intact, false);
  assert.equal(brokenAudit.verification.brokenAtSequence, 2);
});

test('finance XLSX API scales and restores amounts across separate requests', async (t) => {
  const dataDir = makeDataDirectory(t);
  const license = issueTestLicense('team');
  const server = await startWorkbenchServer({
    port: 0,
    dataDir,
    licenseKey: license.licenseKey,
    licensePublicKeyPem: license.licensePublicKeyPem,
  });
  t.after(() => server.close());
  const caseId = 'web-xlsx-case';
  const original = await buildWebXlsxFixture();

  const redactedCall = await postJson(`${server.url}/api/redact`, {
    fileName: 'ledger.xlsx',
    contentBase64: original.toString('base64'),
    pack: 'finance',
    caseId,
    amountColumns: ['金额'],
  });
  assert.equal(redactedCall.response.status, 200);
  const redacted = redactedCall.data;
  assert.equal(redacted.gatePassed, true);
  assert.equal(redacted.kind, 'xlsx');
  assert.ok(redacted.financeProfile !== null);
  assert.ok(typeof redacted.outputBase64 === 'string');

  const redactedBuffer = Buffer.from(redacted.outputBase64, 'base64');
  const redactedWorkbook = await parseXlsx(redactedBuffer);
  const redactedCells = new Map(
    redactedWorkbook.cells.map((cell) => [`${cell.sheetName}!${cell.address}`, cell]),
  );
  assert.equal(redactedCells.get('费用明细!A2')?.value, '[ORG_A]');
  assert.equal(redactedCells.get('费用明细!A3')?.value, '[ORG_B]');
  assert.equal(redactedCells.get('费用明细!A4')?.value, '合计');
  assert.equal(redactedCells.get('费用明细!B2')?.type, 'number');
  assert.notEqual(redactedCells.get('费用明细!B2')?.value, 1000);

  const restoredCall = await postJson(`${server.url}/api/rehydrate`, {
    fileName: 'ledger.redacted.xlsx',
    contentBase64: redactedBuffer.toString('base64'),
    pack: 'finance',
    caseId,
  });
  assert.equal(restoredCall.response.status, 200);
  const restored = restoredCall.data;
  assert.equal(restored.checksPassed, true);
  assert.equal(restored.status, 'restored');
  assert.equal(restored.conservation.valid, true);
  assert.equal(restored.conservation.columns.length, 1);
  assert.equal(restored.conservation.columns[0].sheetName, '费用明细');
  assert.equal(restored.conservation.columns[0].columnLetter, 'B');
  assert.ok(typeof restored.outputBase64 === 'string');

  const restoredBuffer = Buffer.from(restored.outputBase64, 'base64');
  const restoredWorkbook = await parseXlsx(restoredBuffer);
  const restoredCells = new Map(
    restoredWorkbook.cells.map((cell) => [`${cell.sheetName}!${cell.address}`, cell]),
  );
  assert.equal(restoredCells.get('费用明细!A2')?.value, '北京星河科技有限公司');
  assert.equal(restoredCells.get('费用明细!A3')?.value, '上海云帆贸易有限公司');
  assert.equal(restoredCells.get('费用明细!A4')?.value, '合计');
  const b2 = Number(restoredCells.get('费用明细!B2')?.value);
  const b3 = Number(restoredCells.get('费用明细!B3')?.value);
  const b4 = Number(restoredCells.get('费用明细!B4')?.value);
  assert.ok(Math.abs(b2 - 1000) <= 0.05);
  assert.ok(Math.abs(b3 - 2000) <= 0.05);
  assert.ok(Math.abs(b4 - 3000) <= 0.05);

  const auditResponse = await fetch(`${server.url}/api/audit`);
  const audit = (await auditResponse.json()) as any;
  assert.equal(audit.entries.length, 2);
  assert.equal(audit.verification.intact, true);
});

test('POST /api/ask gates before the model call and returns a rehydrated answer', async (t) => {
  const dataDir = makeDataDirectory(t);
  const server = await startWorkbenchServer({ port: 0, dataDir });
  t.after(() => server.close());
  const mock = await startMockModel(
    t,
    '审查完成：[NET_ADDR_1] / [SECRET_1] / [NET_ADDR_2]',
  );
  const rawText =
    '客户 alice@example.com 的密钥是 sk-live-web-ask-1234567890，来源 10.2.3.4。\n';

  const asked = await postJson(`${server.url}/api/ask`, {
    fileName: 'ask.txt',
    text: rawText,
    pack: 'dev',
    caseId: 'web-ask-case',
    prompt: '请审查风险',
    endpoint: mock.endpoint,
    model: 'qwen2.5',
  });
  assert.equal(asked.response.status, 200);
  const data = asked.data;
  assert.equal(data.status, 'answered');
  assert.equal(data.gatePassed, true);
  assert.equal(data.pack, 'dev');
  assert.equal(data.kind, 'text');
  assert.equal(
    data.answer,
    '审查完成：alice@example.com / sk-live-web-ask-1234567890 / 10.2.3.4',
  );
  assert.equal(data.httpStatus, 200);
  assert.equal(data.auditEntry.gatePassed, true);
  assert.equal(mock.capture.count, 1);
  const requestBody = mock.capture.bodies[0];
  assert.ok(requestBody);
  for (const sensitive of [
    'alice@example.com',
    'sk-live-web-ask-1234567890',
    '10.2.3.4',
  ]) {
    assert.equal(requestBody.includes(sensitive), false);
  }
  assert.ok(requestBody.includes('[NET_ADDR_1]'));
  assert.ok(requestBody.includes('[SECRET_1]'));
  assert.ok(requestBody.includes('[NET_ADDR_2]'));
});
