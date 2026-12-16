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

import JSZip from 'jszip';

import {
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  rehydrateText,
  type PolicyPack,
} from '@localveil/core';

import {
  DOCX_REVIEW_HEADING,
  appendDocxReviewComments,
  applyDocxTextEdits,
  parseDocx,
  redactDocx,
  rehydrateDocx,
} from '../src/index.js';
import {
  DOCX_DOCUMENT_XML,
  DOCX_UNCHANGED_PARTS,
  buildDocxFixture,
} from './office-fixtures.js';

function createDocxPack(): PolicyPack {
  return {
    id: 'parser-docx-test',
    name: 'Parser DOCX Test Pack',
    kind: 'legal',
    rules: [
      {
        id: 'orgs',
        category: 'ORG',
        pattern:
          /A&B 科技有限公司|上海云帆贸易有限公司|深圳前海示例科技有限公司/g,
      },
      {
        id: 'person',
        category: 'PERSON',
        pattern: /张伟/g,
      },
      {
        id: 'phone',
        category: 'PERSON',
        pattern: /\+86 138 0013 8000/g,
      },
      {
        id: 'email',
        category: 'NET_ADDR',
        pattern: /alice@acme\.example/g,
      },
      {
        id: 'amount',
        category: 'AMOUNT',
        pattern: /人民币壹佰万元整/g,
      },
    ],
    forbiddenLeakPatterns: [
      /alice@acme\.example/g,
      /\+86 138 0013 8000/g,
    ],
  };
}

test('DOCX parse → redact → gate → AI edit/comment → restore → reparse preserves original formatting', async (t) => {
  const caseId = 'case-parser-docx';
  const pack = createDocxPack();
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const fixture = await buildDocxFixture();

  // 1. Parse: every <w:t> node is decoded, including XML entities.
  const parsed = await parseDocx(fixture.buffer);
  assert.equal(parsed.kind, 'docx');
  assert.equal(parsed.textNodes.length, 10);
  assert.equal(parsed.textNodes[0]?.text, 'A&B 科技有限公司');
  assert.ok(
    parsed.text.startsWith(
      'A&B 科技有限公司 与 上海云帆贸易有限公司 于 2026 年签订合同，金额人民币壹佰万元整。\n',
    ),
  );
  assert.ok(parsed.text.endsWith('备注：本文件含格式与表格。\n'));

  // 2. Redact and gate.
  const redacted = await redactDocx(fixture.buffer, pack, vault, caseId);
  assert.equal(redacted.matches.length, 7);
  for (const placeholder of [
    '[ORG_A]',
    '[ORG_B]',
    '[ORG_C]',
    '[PERSON_A]',
    '[PERSON_B]',
    '[NET_ADDR_1]',
    '[AMOUNT_1]',
  ]) {
    assert.ok(
      redacted.safeText.includes(placeholder),
      `missing ${placeholder} in redacted DOCX text`,
    );
  }
  for (const sensitive of [
    'A&B 科技有限公司',
    '上海云帆贸易有限公司',
    '深圳前海示例科技有限公司',
    '张伟',
    '+86 138 0013 8000',
    'alice@acme.example',
    '人民币壹佰万元整',
  ]) {
    assert.equal(
      redacted.safeText.includes(sensitive),
      false,
      `${sensitive} must not remain in the outbound DOCX text`,
    );
  }
  const verdict = gate.verifyOutbound(redacted.safeText, vault, pack);
  assert.equal(verdict.passed, true);
  assert.deepEqual(verdict.violations, []);

  // 3. Simulate an AI body edit and review comments. Placeholders stay intact
  // until the local rehydration step.
  const aiEdited = await applyDocxTextEdits(redacted.buffer, [
    { find: '30 日', replace: '45 日' },
  ]);
  const restored = await rehydrateDocx(aiEdited, vault, caseId);
  assert.deepEqual(restored.unresolvedPlaceholders, []);

  const aiComment = '建议 [ORG_A] 与 [ORG_B] 在 45 日内完成盖章。';
  const rehydratedComment = rehydrateText(aiComment, vault, caseId);
  assert.equal(
    rehydratedComment,
    '建议 A&B 科技有限公司 与 上海云帆贸易有限公司 在 45 日内完成盖章。',
  );

  const finalBuffer = await appendDocxReviewComments(restored.buffer, [
    { author: 'LocalVeil AI', text: rehydratedComment },
    '请归档。',
  ]);

  // 4. Write the final document to a new file, read it back, and reparse it.
  const directory = mkdtempSync(join(tmpdir(), 'localveil-docx-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputPath = join(directory, 'reviewed.docx');
  writeFileSync(outputPath, finalBuffer);
  const fromDisk = readFileSync(outputPath);
  assert.equal(Buffer.compare(fromDisk, finalBuffer), 0);

  const reparsed = await parseDocx(fromDisk);
  const editedOriginalText = parsed.text.replace('30 日', '45 日');
  assert.equal(
    reparsed.text,
    `${editedOriginalText}\n${DOCX_REVIEW_HEADING}\n` +
      `1. [LocalVeil AI] ${rehydratedComment}\n` +
      '2. 请归档。\n',
  );
  assert.ok(reparsed.text.includes('A&B 科技有限公司'));
  assert.ok(reparsed.text.includes('深圳前海示例科技有限公司'));

  // 5. Verify that every original byte of the body outside the intended text
  // edit and appended appendix is still intact, and unchanged package parts
  // remained byte-for-byte equal.
  const originalZip = await JSZip.loadAsync(fixture.buffer);
  const finalZip = await JSZip.loadAsync(fromDisk);
  for (const part of DOCX_UNCHANGED_PARTS) {
    const originalPart = originalZip.file(part);
    const finalPart = finalZip.file(part);
    assert.ok(originalPart, `fixture missing ${part}`);
    assert.ok(finalPart, `result missing ${part}`);
    assert.equal(await finalPart.async('string'), await originalPart.async('string'));
  }

  const finalDocumentXml = await finalZip.file('word/document.xml')?.async('string');
  assert.ok(finalDocumentXml);
  const expectedBase = DOCX_DOCUMENT_XML.replace(
    '<w:t>30 日</w:t>',
    '<w:t>45 日</w:t>',
  );
  const sectionIndex = expectedBase.lastIndexOf('<w:sectPr');
  assert.notEqual(sectionIndex, -1);
  const prefix = expectedBase.slice(0, sectionIndex);
  const suffix = expectedBase.slice(sectionIndex);

  assert.ok(finalDocumentXml.startsWith(prefix));
  assert.ok(finalDocumentXml.endsWith(suffix));
  const appendix = finalDocumentXml.slice(
    prefix.length,
    finalDocumentXml.length - suffix.length,
  );
  assert.ok(appendix.includes('<w:br w:type="page"/>'));
  assert.ok(appendix.includes(DOCX_REVIEW_HEADING));
  assert.ok(appendix.includes('LocalVeil AI'));
  assert.ok(appendix.includes('A&amp;B 科技有限公司'));
  assert.ok(appendix.includes('上海云帆贸易有限公司'));

  // Formatting evidence: fonts, emphasis, colour, underline, paragraph
  // spacing/alignment, table style and section geometry are untouched.
  for (const formatting of [
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>',
    '<w:b/>',
    '<w:i/>',
    '<w:color w:val="1F4E79"/>',
    '<w:u w:val="single"/>',
    '<w:spacing w:after="120"/>',
    '<w:jc w:val="center"/>',
    '<w:tbl>',
    '<w:tblStyle w:val="TableGrid"/>',
    '<w:pgSz w:w="11906" w:h="16838"/>',
  ]) {
    assert.ok(
      finalDocumentXml.includes(formatting),
      `formatting marker was lost: ${formatting}`,
    );
  }
});
