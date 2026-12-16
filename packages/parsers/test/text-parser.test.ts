import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HashChainAuditLogger,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  executeSafePipeline,
  type PolicyPack,
} from '@localveil/core';

import {
  detectTextFormat,
  parseText,
  rebuildText,
} from '../src/index.js';

test('plain text parser preserves LF/CRLF structure, formats, BOM and byte-identical rebuilds', () => {
  const source =
    ['-- migrate users', 'SELECT * FROM users;', '', '# heading', 'plain line'].join(
      '\r\n',
    ) + '\r\n';
  const original = Buffer.from(source, 'utf8');

  const document = parseText(original, { fileName: 'migration.SQL' });

  assert.equal(document.kind, 'text');
  assert.equal(document.format, 'sql');
  assert.equal(document.text, source);
  assert.equal(document.hadBom, false);
  assert.deepEqual(document.lineEndings, { crlf: 5, lf: 0, cr: 0 });
  assert.equal(Buffer.compare(rebuildText(document), original), 0);
  assert.equal(Buffer.compare(rebuildText(document, document.text), original), 0);

  const lfOnly = 'line1\n\nline3\n';
  assert.deepEqual(parseText(lfOnly).lineEndings, {
    crlf: 0,
    lf: 3,
    cr: 0,
  });
  assert.equal(parseText(lfOnly).text, lfOnly);

  assert.equal(parseText('x', { fileName: 'worker.LOG' }).format, 'log');
  assert.equal(parseText('x', { fileName: 'notes.txt' }).format, 'txt');
  assert.equal(parseText('x', { fileName: 'readme.md' }).format, 'md');
  assert.equal(parseText('x', { fileName: 'unknown.bin' }).format, 'txt');
  assert.equal(detectTextFormat('docs/guide.md'), 'md');
  assert.equal(detectTextFormat(undefined), 'txt');
  assert.equal(parseText('# title', { format: 'md' }).format, 'md');
  assert.throws(
    () => parseText('x', { format: 'exe' as 'txt' }),
    /Unsupported text format/,
  );

  const bomBuffer = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('第一行\r\nsecond line\n', 'utf8'),
  ]);
  const withBom = parseText(bomBuffer, { fileName: 'notes.txt' });
  assert.equal(withBom.hadBom, true);
  assert.equal(withBom.text, '第一行\r\nsecond line\n');
  assert.deepEqual(withBom.lineEndings, { crlf: 1, lf: 1, cr: 0 });
  assert.equal(Buffer.compare(rebuildText(withBom), bomBuffer), 0);
});

test('plain-text redaction flow preserves SQL line endings and restores every original', async () => {
  const rawText =
    [
      '-- owner: 张伟',
      "UPDATE vendors SET contact='alice@acme.example' WHERE name='北京星河科技有限公司';",
      '-- end',
    ].join('\r\n') + '\r\n';
  const pack: PolicyPack = {
    id: 'parser-text-test',
    name: 'Parser Text Test Pack',
    kind: 'dev',
    rules: [
      {
        id: 'email',
        category: 'NET_ADDR',
        pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
      },
      {
        id: 'org',
        category: 'ORG',
        pattern: /北京星河科技有限公司/g,
      },
      {
        id: 'person',
        category: 'PERSON',
        pattern: /张伟/g,
      },
    ],
    forbiddenLeakPatterns: [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  };
  const parsed = parseText(rawText, { fileName: 'seed.sql' });
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  let observedSafeText = '';

  const result = await executeSafePipeline({
    caseId: 'case-text-pipeline',
    rawText: parsed.text,
    pack,
    vault,
    gate,
    audit,
    dispatch: async (safeText) => {
      observedSafeText = safeText;
      return `${safeText}-- AI reviewed & approved\r\n`;
    },
  });

  assert.equal(result.gateVerdict.passed, true);
  assert.equal(result.gateVerdict.violations.length, 0);
  assert.ok(observedSafeText.includes('[PERSON_A]'));
  assert.ok(observedSafeText.includes('[ORG_A]'));
  assert.ok(observedSafeText.includes('[NET_ADDR_1]'));
  for (const sensitive of [
    '张伟',
    '北京星河科技有限公司',
    'alice@acme.example',
  ]) {
    assert.equal(observedSafeText.includes(sensitive), false);
  }

  const output = rebuildText(parsed, result.rehydratedText);
  const reparsed = parseText(output, { fileName: 'seed.sql' });
  assert.equal(
    reparsed.text,
    `${rawText}-- AI reviewed & approved\r\n`,
  );
  assert.deepEqual(reparsed.lineEndings, { crlf: 4, lf: 0, cr: 0 });
  assert.equal(reparsed.format, 'sql');
  assert.ok(reparsed.text.startsWith('-- owner: 张伟\r\n'));
  assert.ok(
    reparsed.text.includes(
      "WHERE name='北京星河科技有限公司';",
    ),
  );
  assert.deepEqual(audit.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
});
