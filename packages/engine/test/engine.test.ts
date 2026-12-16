import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { LocalVeilEngine } from '../src/index.js';
import { buildPolicyPack, normalizeStringList } from '../src/index.js';

test('pack selection normalizes personalized terms and preserves the industry kind', () => {
  assert.deepEqual(normalizeStringList(' 公司A, 张三，公司A\n公司B '), [
    '公司A',
    '张三',
    '公司B',
  ]);
  assert.deepEqual(normalizeStringList(['公司A,张三', '公司A']), ['公司A', '张三']);

  assert.equal(buildPolicyPack('dev').kind, 'dev');
  assert.equal(buildPolicyPack('legal').kind, 'legal');
  assert.equal(buildPolicyPack('finance').kind, 'finance');
  assert.throws(
    () => buildPolicyPack('unknown' as 'dev'),
    /Unknown pack/,
  );
});

test('engine persists a case across instances for redact then rehydrate', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'localveil-engine-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const caseId = 'engine-persist-case';
  const rawText =
    'contact alice@example.com with key sk-live-engine-1234567890';

  const first = new LocalVeilEngine({ dataDir });
  const redacted = await first.redactDocument({
    fileName: 'app.log',
    input: Buffer.from(rawText, 'utf8'),
    pack: 'dev',
    caseId,
  });
  assert.equal(redacted.gatePassed, true);
  assert.ok(redacted.buffer);
  const safeText = redacted.buffer.toString('utf8');
  assert.equal(safeText.includes('alice@example.com'), false);
  assert.equal(safeText.includes('sk-live-engine-1234567890'), false);
  assert.ok(safeText.includes('[NET_ADDR_1]'));
  assert.ok(safeText.includes('[SECRET_1]'));

  // A separate engine instance simulates a later CLI process or a page refresh.
  const second = new LocalVeilEngine({ dataDir });
  assert.deepEqual(second.getAuditEntries().map((entry) => entry.sequence), [1]);
  const aiReply = `${safeText}\nAI review: approved`;
  const restored = await second.rehydrateDocument({
    fileName: 'ai-reply.txt',
    input: Buffer.from(aiReply, 'utf8'),
    pack: 'dev',
    caseId,
  });
  assert.equal(restored.checksPassed, true);
  assert.ok(restored.buffer);
  assert.equal(
    restored.buffer.toString('utf8'),
    `${rawText}\nAI review: approved`,
  );
  assert.deepEqual(restored.entityCounts, { NET_ADDR: 1, SECRET: 1 });
  assert.deepEqual(restored.unresolvedPlaceholders, []);
  assert.equal(restored.auditEntry.gatePassed, true);

  const third = new LocalVeilEngine({ dataDir });
  assert.deepEqual(third.verifyAuditChain(), {
    intact: true,
    brokenAtSequence: null,
  });
  assert.equal(third.getAuditEntries().length, 2);
  assert.match(third.exportAuditReport(caseId), /Audit entries for this case:\*\* 2/);
});
