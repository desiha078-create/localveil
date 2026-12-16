import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { FinancialNumericScaler } from '@localveil/core';
import { signLicense, type LicenseTier } from '@localveil/license';
import { parseDocx, parseXlsx } from '@localveil/parsers';

import {
  buildCliDocxFixture,
  buildCliGateBlockDocxFixture,
  buildCliPdfFixture,
  buildCliXlsxFixture,
} from './fixtures.js';

const CLI_PATH = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function makeWorkingDirectory(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function activateCliLicense(cwd: string, tier: LicenseTier = 'team'): void {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const publicKeyPem = publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  const licenseKey = signLicense(
    {
      licenseId: `cli-${tier}-license`,
      tier,
      holder: 'LocalVeil CLI Tests',
      seats: 1,
      issuedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: null,
      features: [],
    },
    privateKeyPem,
  );
  mkdirSync(join(cwd, '.localveil'), { recursive: true });
  writeFileSync(join(cwd, '.localveil', 'license.key'), `${licenseKey}\n`, 'utf8');
  writeFileSync(
    join(cwd, '.localveil', 'license-public.pem'),
    publicKeyPem,
    'utf8',
  );
}

interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[], cwd: string, input?: string): CliResult {
  const result = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    input,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
}

function runCliAsync(args: string[], cwd: string): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

async function startCliMockModel(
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

test('CLI redact/rehydrate persists a .txt case across processes and audit verify reports intact', (t) => {
  assert.match(readFileSync(CLI_PATH, 'utf8'), /^#!\/usr\/bin\/env node\r?\n/);
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const caseId = 'cli-text-case';
  const rawText =
    [
      '2026-12-16T07:12:03Z ERROR payment-worker failed',
      '  email=alice@example.com',
      '  apiKey=sk-live-cli-1234567890',
      '  upstream=http://10.24.0.15:8080/charge',
    ].join('\n') + '\n';
  writeFileSync(join(cwd, 'server.txt'), rawText, 'utf8');

  const redact = runCli(
    [
      'redact',
      'server.txt',
      '--pack',
      'dev',
      '--case',
      caseId,
      '--out',
      'redacted.txt',
    ],
    cwd,
  );
  assert.equal(redact.status, 0, redact.stderr);
  assert.match(redact.stdout, /gate: PASS/);
  assert.match(redact.stdout, /output: .*redacted\.txt/);
  const safeText = readFileSync(join(cwd, 'redacted.txt'), 'utf8');
  for (const sensitive of [
    'alice@example.com',
    'sk-live-cli-1234567890',
    '10.24.0.15',
  ]) {
    assert.equal(safeText.includes(sensitive), false);
  }
  assert.ok(safeText.includes('[NET_ADDR_1]'));
  assert.ok(safeText.includes('[SECRET_1]'));
  assert.ok(existsSync(join(cwd, '.localveil', 'vaults', `${caseId}.enc.json`)));

  const rehydrate = runCli(
    [
      'rehydrate',
      'redacted.txt',
      '--pack',
      'dev',
      '--case',
      caseId,
      '--out',
      'restored.txt',
    ],
    cwd,
  );
  assert.equal(rehydrate.status, 0, rehydrate.stderr);
  assert.match(rehydrate.stdout, /checks: PASS/);
  assert.equal(readFileSync(join(cwd, 'restored.txt'), 'utf8'), rawText);
  assert.deepEqual(readFileSync(join(cwd, 'restored.txt')), Buffer.from(rawText, 'utf8'));

  const verify = runCli(['audit', 'verify'], cwd);
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(verify.stdout, /audit: INTACT \(2 entries\)/);

  const report = runCli(['audit', 'report', '--case', caseId], cwd);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /^# LocalVeil Compliance Report/);
  assert.match(report.stdout, /\*\*Case ID:\*\* `cli-text-case`/);
  assert.match(report.stdout, /\*\*Audit entries for this case:\*\* 2/);

  const reportJson = runCli(
    ['audit', 'report', '--case', caseId, '--format', 'json'],
    cwd,
  );
  assert.equal(reportJson.status, 0, reportJson.stderr);
  const structured = JSON.parse(reportJson.stdout) as {
    scope: string;
    totals: { totalChecks: number; blockedChecks: number; highRiskBlocks: number };
    chain: { intact: boolean };
    timeRange: { from: string | null; to: string | null };
    caseSummaries: Array<{ caseId: string }>;
  };
  assert.equal(structured.scope, 'case');
  assert.equal(structured.totals.totalChecks, 2);
  assert.equal(structured.totals.blockedChecks, 0);
  assert.equal(structured.totals.highRiskBlocks, 0);
  assert.equal(structured.chain.intact, true);
  assert.ok(structured.timeRange.from);
  assert.equal(structured.caseSummaries[0]?.caseId, caseId);
  assert.equal(reportJson.stdout.includes(rawText), false);
});

test('CLI redact extracts PDF text, gates it, and writes a .txt output', (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const rawText =
    'PDF contract contact alice@example.com key sk-live-cli-pdf-1234567890';
  writeFileSync(join(cwd, 'contract.pdf'), buildCliPdfFixture(rawText));

  const result = runCli(
    [
      'redact',
      'contract.pdf',
      '--pack',
      'dev',
      '--case',
      'cli-pdf-redact-case',
    ],
    cwd,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /gate: PASS/);
  assert.match(result.stdout, /output: .*contract\.redacted\.txt/);
  const outputPath = join(cwd, 'contract.redacted.txt');
  assert.equal(existsSync(outputPath), true);
  const safeText = readFileSync(outputPath, 'utf8');
  assert.equal(safeText.includes('alice@example.com'), false);
  assert.equal(safeText.includes('sk-live-cli-pdf-1234567890'), false);
  assert.ok(safeText.includes('[NET_ADDR_1]'));
  assert.ok(safeText.includes('[SECRET_1]'));
  assert.equal(existsSync(join(cwd, 'contract.redacted.pdf')), false);
});

test('CLI ask extracts PDF text, sends only gated content, and restores the answer', async (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const mock = await startCliMockModel(t, 'PDF review: [NET_ADDR_1]');
  writeFileSync(
    join(cwd, 'contract.pdf'),
    buildCliPdfFixture('PDF contact alice@example.com'),
  );

  const result = await runCliAsync(
    [
      'ask',
      'contract.pdf',
      '--pack',
      'dev',
      '--case',
      'cli-pdf-ask-case',
      '--prompt',
      '请审查 PDF 风险',
      '--endpoint',
      mock.endpoint,
      '--model',
      'qwen2.5',
    ],
    cwd,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'PDF review: alice@example.com');
  assert.equal(result.stderr, '');
  assert.equal(mock.capture.count, 1);
  const body = mock.capture.bodies[0];
  assert.ok(body);
  assert.equal(body.includes('alice@example.com'), false);
  assert.ok(body.includes('[NET_ADDR_1]'));
  assert.ok(body.includes('PDF contact'));
});

test('CLI redact/rehydrate restores a DOCX contract without losing text', async (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const caseId = 'cli-docx-case';
  const original = await buildCliDocxFixture();
  const inputPath = join(cwd, 'contract.docx');
  writeFileSync(inputPath, original);
  const originalParsed = await parseDocx(original);
  assert.ok(originalParsed.text.includes('北京星河科技有限公司'));
  assert.ok(originalParsed.text.includes('张伟'));

  const redact = runCli(
    [
      'redact',
      'contract.docx',
      '--pack',
      'legal',
      '--case',
      caseId,
      '--party',
      '北京星河科技有限公司,张伟',
      '--out',
      'contract.redacted.docx',
    ],
    cwd,
  );
  assert.equal(redact.status, 0, redact.stderr);
  assert.match(redact.stdout, /gate: PASS/);
  const redactedParsed = await parseDocx(
    readFileSync(join(cwd, 'contract.redacted.docx')),
  );
  assert.equal(redactedParsed.text.includes('北京星河科技有限公司'), false);
  assert.equal(redactedParsed.text.includes('张伟'), false);
  assert.ok(redactedParsed.text.includes('[ORG_A]'));
  assert.ok(redactedParsed.text.includes('[PERSON_A]'));

  const rehydrate = runCli(
    [
      'rehydrate',
      'contract.redacted.docx',
      '--pack',
      'legal',
      '--case',
      caseId,
      '--out',
      'contract.restored.docx',
    ],
    cwd,
  );
  assert.equal(rehydrate.status, 0, rehydrate.stderr);
  assert.match(rehydrate.stdout, /checks: PASS/);
  const restoredParsed = await parseDocx(
    readFileSync(join(cwd, 'contract.restored.docx')),
  );
  assert.equal(restoredParsed.text, originalParsed.text);
  assert.deepEqual(restoredParsed.textNodes, originalParsed.textNodes);
});

test('CLI redact/rehydrate scales and restores a finance XLSX with conservation verification', async (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const caseId = 'cli-xlsx-case';
  const original = await buildCliXlsxFixture();
  const inputPath = join(cwd, 'ledger.xlsx');
  writeFileSync(inputPath, original);
  const originalParsed = await parseXlsx(original);

  const redact = runCli(
    [
      'redact',
      'ledger.xlsx',
      '--pack',
      'finance',
      '--case',
      caseId,
      '--amount-cols',
      '金额',
      '--out',
      'ledger.redacted.xlsx',
    ],
    cwd,
  );
  assert.equal(redact.status, 0, redact.stderr);
  assert.match(redact.stdout, /gate: PASS/);
  assert.match(redact.stdout, /finance: scaled amount columns recorded/);
  const redactedParsed = await parseXlsx(
    readFileSync(join(cwd, 'ledger.redacted.xlsx')),
  );
  const redactedCells = new Map(
    redactedParsed.cells.map((cell) => [`${cell.sheetName}!${cell.address}`, cell]),
  );
  assert.equal(redactedCells.get('费用明细!A2')?.value, '[ORG_A]');
  assert.equal(redactedCells.get('费用明细!A3')?.value, '[ORG_B]');
  assert.equal(redactedCells.get('费用明细!A4')?.value, '合计');
  assert.equal(redactedCells.get('费用明细!B2')?.type, 'number');
  assert.notEqual(redactedCells.get('费用明细!B2')?.value, 1000);

  const rehydrate = runCli(
    [
      'rehydrate',
      'ledger.redacted.xlsx',
      '--pack',
      'finance',
      '--case',
      caseId,
      '--out',
      'ledger.restored.xlsx',
    ],
    cwd,
  );
  assert.equal(rehydrate.status, 0, rehydrate.stderr);
  assert.match(rehydrate.stdout, /checks: PASS/);
  assert.match(rehydrate.stdout, /conservation: PASS \(1 column\)/);

  const restoredParsed = await parseXlsx(
    readFileSync(join(cwd, 'ledger.restored.xlsx')),
  );
  const restoredCells = new Map(
    restoredParsed.cells.map((cell) => [`${cell.sheetName}!${cell.address}`, cell]),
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

  const conservation = new FinancialNumericScaler().verifyConservation(
    [1000, 2000],
    3000,
    [b2, b3],
    b4,
    0.1,
  );
  assert.equal(conservation.valid, true);

  const originalCells = new Map(
    originalParsed.cells.map((cell) => [`${cell.sheetName}!${cell.address}`, cell]),
  );
  assert.equal(originalCells.get('费用明细!B2')?.value, 1000);
});

test('CLI audit verify exits non-zero with the exact broken sequence after tampering', (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  writeFileSync(join(cwd, 'note.txt'), 'contact alice@example.com\n', 'utf8');
  const redact = runCli(
    [
      'redact',
      'note.txt',
      '--pack',
      'dev',
      '--case',
      'cli-tamper-case',
      '--out',
      'note.redacted.txt',
    ],
    cwd,
  );
  assert.equal(redact.status, 0, redact.stderr);
  const logPath = join(cwd, '.localveil', 'audit.jsonl');
  assert.ok(existsSync(logPath));
  const intact = runCli(['audit', 'verify'], cwd);
  assert.equal(intact.status, 0, intact.stderr);
  assert.match(intact.stdout, /audit: INTACT \(1 entries\)/);

  const lines = readFileSync(logPath, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(lines.length, 1);
  const tampered = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
  tampered.gatePassed = !tampered.gatePassed;
  lines[0] = JSON.stringify(tampered);
  writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

  const broken = runCli(['audit', 'verify'], cwd);
  assert.notEqual(broken.status, 0);
  assert.match(broken.stdout, /audit: BROKEN at sequence 1/);
});

test('CLI pipe redacts stdin and preserves the text without any extra stdout noise', (t) => {
  const cwd = makeWorkingDirectory(t);
  const input =
    'deploy failed for alice@example.com using sk-live-pipe-1234567890 on 10.1.2.3\n';
  const piped = runCli(['pipe', '--pack', 'dev'], cwd, input);
  assert.equal(piped.status, 0, piped.stderr);
  assert.equal(piped.stderr, '');
  assert.equal(piped.stdout.endsWith('\n'), true);
  assert.equal(piped.stdout.split('\n').length, input.split('\n').length);
  assert.equal(piped.stdout.includes('alice@example.com'), false);
  assert.equal(piped.stdout.includes('sk-live-pipe-1234567890'), false);
  assert.equal(piped.stdout.includes('10.1.2.3'), false);
  assert.ok(piped.stdout.includes('[NET_ADDR_1]'));
  assert.ok(piped.stdout.includes('[SECRET_1]'));
});

test('CLI gate block exits non-zero, writes no output file, and prints only masked summaries', async (t) => {
  const cwd = makeWorkingDirectory(t);
  activateCliLicense(cwd);
  const input = await buildCliGateBlockDocxFixture();
  writeFileSync(join(cwd, 'split.docx'), input);

  const result = runCli(
    [
      'redact',
      'split.docx',
      '--pack',
      'dev',
      '--case',
      'cli-blocked-case',
      '--out',
      'blocked.redacted.docx',
    ],
    cwd,
  );

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /gate: BLOCKED/);
  assert.match(result.stderr, /FORBIDDEN_LEAK_PATTERN/);
  assert.match(result.stderr, /snippet=.*\*/);
  assert.equal(result.stderr.includes('11010519491231002X'), false);
  assert.equal(existsSync(join(cwd, 'blocked.redacted.docx')), false);

  const auditPath = join(cwd, '.localveil', 'audit.jsonl');
  const auditText = readFileSync(auditPath, 'utf8');
  assert.equal(auditText.includes('11010519491231002X'), false);
  const entries = readFileSync(auditPath, 'utf8')
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line) as { gatePassed: boolean });
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.gatePassed, false);

  const verify = runCli(['audit', 'verify'], cwd);
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(verify.stdout, /audit: INTACT \(1 entries\)/);
});

test('CLI ask sends only gate-approved redacted text and prints the restored model answer', async (t) => {
  const cwd = makeWorkingDirectory(t);
  const modelReply =
    '审查完成：[NET_ADDR_1] / [SECRET_1] / [NET_ADDR_2]';
  const mock = await startCliMockModel(t, modelReply);
  const rawText =
    '客户 alice@example.com 的密钥是 sk-live-ask-1234567890，来源 10.2.3.4。\n';
  writeFileSync(join(cwd, 'ask.txt'), rawText, 'utf8');

  const result = await runCliAsync(
    [
      'ask',
      'ask.txt',
      '--pack',
      'dev',
      '--case',
      'cli-ask-case',
      '--prompt',
      '请审查风险',
      '--endpoint',
      mock.endpoint,
      '--model',
      'qwen2.5',
    ],
    cwd,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout.trim(),
    '审查完成：alice@example.com / sk-live-ask-1234567890 / 10.2.3.4',
  );
  assert.equal(result.stderr, '');
  assert.equal(mock.capture.count, 1);
  const body = mock.capture.bodies[0];
  assert.ok(body);
  for (const sensitive of [
    'alice@example.com',
    'sk-live-ask-1234567890',
    '10.2.3.4',
  ]) {
    assert.equal(body.includes(sensitive), false);
  }
  assert.ok(body.includes('[NET_ADDR_1]'));
  assert.ok(body.includes('[SECRET_1]'));
  assert.ok(body.includes('[NET_ADDR_2]'));
});

test('CLI serve starts the web workbench on 127.0.0.1 and stays available', async (t) => {
  const cwd = makeWorkingDirectory(t);
  const child = spawn(
    process.execPath,
    [CLI_PATH, 'serve', '--port', '0'],
    {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  t.after(() => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
    }
  });

  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `Timed out waiting for veil serve. stdout=${stdout} stderr=${stderr}`,
          ),
        );
      }, 15000);

      const onData = (chunk: string): void => {
        stdout += chunk;
        const match = /LocalVeil workbench: (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
        if (match?.[1] !== undefined) {
          clearTimeout(timer);
          child.stdout.off('data', onData);
          child.off('exit', onExit);
          resolve(match[1]);
        }
      };
      const onExit = (code: number | null): void => {
        clearTimeout(timer);
        reject(
          new Error(
            `veil serve exited early with code ${String(code)}. stdout=${stdout} stderr=${stderr}`,
          ),
        );
      };
      child.once('exit', onExit);
      child.stdout.on('data', onData);
    });

    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const healthResponse = await fetch(`${url}/api/health`);
    assert.equal(healthResponse.status, 200);
    const health = (await healthResponse.json()) as {
      ok: boolean;
      host: string;
    };
    assert.equal(health.ok, true);
    assert.equal(health.host, '127.0.0.1');

    const pageResponse = await fetch(`${url}/`);
    assert.equal(pageResponse.status, 200);
    assert.match(await pageResponse.text(), /LocalVeil/);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
      });
      child.kill('SIGTERM');
      await exited;
    }
  }
});
