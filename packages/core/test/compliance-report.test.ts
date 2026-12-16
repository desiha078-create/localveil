import assert from 'node:assert/strict';
import test from 'node:test';

import { HashChainAuditLogger } from '../src/index.js';

test('structured compliance reports contain totals, time range and case summaries without raw data', () => {
  const logger = new HashChainAuditLogger();
  logger.log({
    caseId: 'case-a',
    inputSha256: 'a'.repeat(64),
    outputSha256: 'b'.repeat(64),
    entityCounts: { NET_ADDR: 1 },
    gatePassed: true,
    timestamp: '2026-01-01T00:00:00.000Z',
  });
  logger.log({
    caseId: 'case-a',
    inputSha256: 'c'.repeat(64),
    outputSha256: 'd'.repeat(64),
    entityCounts: { SECRET: 1 },
    gatePassed: false,
    timestamp: '2026-01-02T00:00:00.000Z',
  });
  logger.log({
    caseId: 'case-b',
    inputSha256: 'e'.repeat(64),
    outputSha256: 'f'.repeat(64),
    entityCounts: { ORG: 2 },
    gatePassed: true,
    timestamp: '2026-01-03T00:00:00.000Z',
  });

  const report = logger.buildComplianceReport('case-a');
  assert.equal(report.version, 1);
  assert.equal(report.scope, 'case');
  assert.equal(report.caseId, 'case-a');
  assert.deepEqual(report.chain, {
    intact: true,
    brokenAtSequence: null,
    entryCount: 3,
  });
  assert.equal(report.totals.totalChecks, 3);
  assert.equal(report.totals.passedChecks, 2);
  assert.equal(report.totals.blockedChecks, 1);
  assert.equal(report.totals.highRiskBlocks, 1);
  assert.equal(report.totals.entityCounts.NET_ADDR, 1);
  assert.equal(report.totals.entityCounts.SECRET, 1);
  assert.equal(report.totals.entityCounts.ORG, 2);
  assert.deepEqual(report.timeRange, {
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-01-03T00:00:00.000Z',
  });
  assert.equal(report.caseSummaries.length, 2);
  const caseA = report.caseSummaries.find((summary) => summary.caseId === 'case-a');
  assert.equal(caseA?.auditEntries, 2);
  assert.equal(caseA?.passed, 1);
  assert.equal(caseA?.blocked, 1);
  assert.equal(report.entries.length, 2);
  assert.ok(report.entries.every((entry) => entry.caseId === 'case-a'));

  const json = logger.exportComplianceJson('case-a');
  const parsed = JSON.parse(json) as typeof report;
  assert.deepEqual(parsed.totals, report.totals);
  assert.equal(parsed.chain.intact, true);
  assert.equal(json.includes('RAW_SECRET_MARKER'), false);

  const caseMarkdown = logger.exportComplianceReport('case-a');
  assert.match(caseMarkdown, /Total checks \(all cases\):\*\* 3/);
  assert.match(caseMarkdown, /High-risk blocks \(all cases\):\*\* 1/);
  assert.match(caseMarkdown, /Audit time range \(UTC\):\*\* 2026-01-01/);
  assert.match(caseMarkdown, /Case summary/);
  assert.match(caseMarkdown, /Global hash chain:\*\* INTACT/);
  assert.equal(caseMarkdown.includes('case-b'), false);

  const chainMarkdown = logger.exportComplianceReport();
  assert.match(chainMarkdown, /Scope:\*\* all cases/);
  assert.match(chainMarkdown, /Total checks:\*\* 3/);
  assert.match(chainMarkdown, /High-risk blocks:\*\* 1/);
  assert.match(chainMarkdown, /Case summaries/);
  assert.ok(chainMarkdown.includes('case-a'));
  assert.ok(chainMarkdown.includes('case-b'));
  assert.equal(chainMarkdown.includes('RAW_SECRET_MARKER'), false);

  const chainReport = logger.buildComplianceReport();
  assert.equal(chainReport.scope, 'chain');
  assert.equal(chainReport.caseId, null);
  assert.equal(chainReport.entries.length, 3);
});
