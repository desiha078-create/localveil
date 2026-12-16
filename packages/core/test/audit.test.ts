import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  GENESIS_HASH,
  HashChainAuditLogger,
  canonicalJson,
  computeAuditEntryHash,
  sha256Hex,
  type AuditLogEntry,
} from '../src/index.js';

function appendSampleEntries(
  logger: HashChainAuditLogger,
  count: number,
  caseIds: readonly string[] = [],
): AuditLogEntry[] {
  return Array.from({ length: count }, (_, index) =>
    logger.log({
      caseId: caseIds[index] ?? 'case-a',
      inputSha256: sha256Hex(`input-${index}`),
      outputSha256: sha256Hex(`output-${index}`),
      entityCounts:
        index % 2 === 0
          ? { ORG: index + 1 }
          : { PERSON: index + 1, SECRET: 1 },
      gatePassed: index !== 2,
      timestamp: `2026-02-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
    }),
  );
}

function readJsonLines(filePath: string): string[] {
  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
}

test('valid hash chain links and hashes every record deterministically', () => {
  const logger = new HashChainAuditLogger();
  const entries = appendSampleEntries(logger, 4);

  assert.equal(entries.length, 4);
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    assert.ok(entry);
    assert.equal(entry.sequence, index + 1);
    assert.equal(
      entry.prevHash,
      index === 0 ? GENESIS_HASH : entries[index - 1]?.entryHash,
    );
    assert.match(entry.entryHash, /^[0-9a-f]{64}$/);

    const { entryHash, ...unsigned } = entry;
    assert.equal(computeAuditEntryHash(unsigned), entryHash);
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'rawText'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'original'), false);
  }

  assert.deepEqual(logger.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  const serialized = JSON.stringify(logger.getEntries());
  assert.equal(serialized.includes('input-0'), false);
  assert.equal(serialized.includes('output-0'), false);
  assert.equal(serialized.includes('[ORG_A]'), false);

  // Canonical JSON sorts keys recursively, so property insertion order cannot
  // change an entry hash.
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: 3 } }),
    '{"a":{"c":3,"d":2},"b":1}',
  );

  // getEntries returns snapshots; mutating one must not alter the live chain.
  const snapshot = logger.getEntries();
  const first = snapshot[0];
  assert.ok(first);
  first.gatePassed = !first.gatePassed;
  assert.deepEqual(logger.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
});

test('JSONL mode reloads existing entries and appends to the same chain', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-audit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'audit.jsonl');

  const firstLogger = new HashChainAuditLogger(filePath);
  appendSampleEntries(firstLogger, 2);
  assert.equal(readJsonLines(filePath).length, 2);

  // Constructor accepts the path directly; file contents must rebuild state.
  const secondLogger = new HashChainAuditLogger(filePath);
  assert.deepEqual(secondLogger.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
  const loaded = secondLogger.getEntries();
  assert.equal(loaded.length, 2);

  const third = secondLogger.log({
    caseId: 'case-a',
    inputSha256: sha256Hex('third-input'),
    outputSha256: sha256Hex('third-output'),
    entityCounts: { ORG: 3 },
    gatePassed: true,
    timestamp: '2026-02-03T00:00:00.000Z',
  });

  assert.equal(third.sequence, 3);
  assert.equal(third.prevHash, loaded[1]?.entryHash);
  assert.deepEqual(secondLogger.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  const lines = readJsonLines(filePath);
  assert.equal(lines.length, 3);
  assert.equal((JSON.parse(lines[2] ?? '{}') as AuditLogEntry).entryHash, third.entryHash);

  const reopened = new HashChainAuditLogger(filePath);
  assert.equal(reopened.getEntries().length, 3);
  assert.deepEqual(reopened.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
});

test('tampering with any JSONL record is located at exactly that sequence', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-audit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'audit.jsonl');

  const logger = new HashChainAuditLogger(filePath);
  appendSampleEntries(logger, 4);
  assert.deepEqual(logger.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  const originalContent = readFileSync(filePath, 'utf8');
  const originalLines = readJsonLines(filePath);
  assert.equal(originalLines.length, 4);

  for (const targetIndex of [0, 2, 3]) {
    const lines = [...originalLines];
    const line = lines[targetIndex];
    assert.ok(line);
    const tampered = JSON.parse(line) as AuditLogEntry;
    tampered.gatePassed = !tampered.gatePassed;
    lines[targetIndex] = JSON.stringify(tampered);
    writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');

    const reopened = new HashChainAuditLogger(filePath);
    assert.deepEqual(
      reopened.verifyChain(),
      { intact: false, brokenAtSequence: targetIndex + 1 },
      `tampering with line ${targetIndex + 1} must break at sequence ${targetIndex + 1}`,
    );
    assert.equal(reopened.getEntries().length, 4);
    assert.match(
      reopened.exportComplianceReport('case-a'),
      new RegExp(`BROKEN at sequence ${targetIndex + 1}`),
    );
  }

  // Restoring the file restores the original, intact chain.
  writeFileSync(filePath, originalContent, 'utf8');
  assert.deepEqual(new HashChainAuditLogger(filePath).verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  // A syntactically corrupt line is reported at its sequence position and
  // prevents unsafe appends after the corrupt tail.
  const corruptLines = [
    originalLines[0] ?? '',
    originalLines[1] ?? '',
    '{not-valid-json',
    originalLines[3] ?? '',
  ];
  writeFileSync(filePath, `${corruptLines.join('\n')}\n`, 'utf8');
  const corrupt = new HashChainAuditLogger(filePath);
  assert.deepEqual(corrupt.verifyChain(), {
    intact: false,
    brokenAtSequence: 3,
  });
  assert.throws(
    () =>
      corrupt.log({
        caseId: 'case-a',
        inputSha256: sha256Hex('blocked-input'),
        outputSha256: sha256Hex('blocked-output'),
        entityCounts: {},
        gatePassed: true,
      }),
    /corrupt JSONL audit log/,
  );
});

test('rehashing a tampered record without fixing its successor is caught at the next link', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-audit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'audit.jsonl');

  const logger = new HashChainAuditLogger(filePath);
  appendSampleEntries(logger, 3);

  const lines = readJsonLines(filePath);
  const line = lines[1];
  assert.ok(line);
  const tampered = JSON.parse(line) as AuditLogEntry;
  tampered.gatePassed = !tampered.gatePassed;
  const { entryHash: _oldHash, ...unsigned } = tampered;
  tampered.entryHash = computeAuditEntryHash(unsigned);
  lines[1] = JSON.stringify(tampered);
  writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');

  assert.deepEqual(new HashChainAuditLogger(filePath).verifyChain(), {
    intact: false,
    brokenAtSequence: 3,
  });
});

test('exportComplianceReport returns a case-scoped Markdown summary without raw values', () => {
  const logger = new HashChainAuditLogger();
  const alphaInputHash = sha256Hex('alpha-input');
  const first = logger.log({
    caseId: 'case-a',
    inputSha256: alphaInputHash,
    outputSha256: sha256Hex('alpha-output'),
    entityCounts: { ORG: 2, PERSON: 1 },
    gatePassed: true,
    timestamp: '2026-03-01T00:00:00.000Z',
  });
  logger.log({
    caseId: 'case-a',
    inputSha256: sha256Hex('alpha-blocked-input'),
    outputSha256: sha256Hex(''),
    entityCounts: { SECRET: 1 },
    gatePassed: false,
    timestamp: '2026-03-01T00:01:00.000Z',
  });
  logger.log({
    caseId: 'case-b',
    inputSha256: sha256Hex('beta-input'),
    outputSha256: sha256Hex('beta-output'),
    entityCounts: { ORG: 9 },
    gatePassed: true,
    timestamp: '2026-03-01T00:02:00.000Z',
  });

  const report = logger.exportComplianceReport('case-a');

  assert.match(report, /^# LocalVeil Compliance Report\n/);
  assert.match(report, /\*\*Case ID:\*\* `case-a`/);
  assert.match(report, /\*\*Audit entries for this case:\*\* 2/);
  assert.match(report, /\*\*Gate results for this case:\*\* 1 passed, 1 blocked/);
  assert.match(report, /\*\*Global hash chain:\*\* INTACT/);
  assert.match(report, /\| ORG \| 2 \|/);
  assert.match(report, /\| PERSON \| 1 \|/);
  assert.match(report, /\| SECRET \| 1 \|/);
  assert.match(report, /\| 1 \| 2026-03-01T00:00:00\.000Z \| PASSED \|/);
  assert.match(report, /\| 2 \| 2026-03-01T00:01:00\.000Z \| BLOCKED \|/);
  assert.ok(report.includes(first.entryHash));
  assert.ok(report.includes(alphaInputHash));
  assert.equal(report.includes('alpha-input'), false);
  assert.equal(report.includes('case-b'), false);
  assert.equal(report.includes('beta-input'), false);

  const emptyReport = logger.exportComplianceReport('case-missing');
  assert.match(emptyReport, /_No audit entries recorded for this case\._/);
});
