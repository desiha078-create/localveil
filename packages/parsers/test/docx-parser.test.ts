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

test('DOCX redacts a company name and identity number split across 2–3 runs and restores them losslessly', async () => {
  const wordNamespace =
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${wordNamespace}">
  <w:body>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>北京星辰</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>科技</w:t></w:r><w:r><w:t>有限公司</w:t></w:r></w:p>
    <w:p><w:r><w:t>身份证号：110105</w:t></w:r><w:r><w:rPr><w:color w:val="1F4E79"/></w:rPr><w:t>194912</w:t></w:r><w:r><w:t>31002X</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const relationships = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', relationships);
  zip.file('word/document.xml', documentXml);
  const input = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });

  const pack: PolicyPack = {
    id: 'parser-docx-cross-run-pack',
    name: 'Parser DOCX Cross-Run Pack',
    kind: 'legal',
    rules: [
      {
        id: 'cross-run-org',
        category: 'ORG',
        pattern: /北京星辰科技有限公司/g,
      },
      {
        id: 'cross-run-id',
        category: 'GOV_ID',
        pattern: /11010519491231002X/g,
      },
    ],
    forbiddenLeakPatterns: [
      /北京星辰科技有限公司/g,
      /11010519491231002X/g,
    ],
  };
  const caseId = 'case-docx-cross-run';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();

  const original = await parseDocx(input);
  assert.equal(
    original.text,
    '北京星辰科技有限公司\n身份证号：11010519491231002X\n',
  );

  const redacted = await redactDocx(input, pack, vault, caseId);
  assert.equal(redacted.matches.length, 2);
  assert.equal(redacted.matches[0]?.nodeIndex, 0);
  assert.equal(redacted.matches[0]?.paragraphIndex, 0);
  assert.equal(redacted.matches[1]?.nodeIndex, 3);
  assert.equal(redacted.matches[1]?.paragraphIndex, 1);
  assert.equal(
    redacted.safeText,
    '[ORG_A]\n身份证号：[GOV_ID_1]\n',
  );
  assert.equal(redacted.safeText.includes('北京星辰科技有限公司'), false);
  assert.equal(redacted.safeText.includes('11010519491231002X'), false);
  const redactedParsed = await parseDocx(redacted.buffer);
  assert.deepEqual(
    redactedParsed.textNodes.map((node) => node.text),
    ['[ORG_A]', '', '', '身份证号：[GOV_ID_1]', '', ''],
  );
  assert.equal(
    gate.verifyOutbound(redacted.safeText, vault, pack).passed,
    true,
  );

  const redactedZip = await JSZip.loadAsync(redacted.buffer);
  const redactedXml = await redactedZip.file('word/document.xml')?.async('string');
  assert.ok(redactedXml);
  assert.ok(redactedXml.includes('<w:rPr><w:b/></w:rPr><w:t>[ORG_A]</w:t>'));
  assert.ok(redactedXml.includes('<w:rPr><w:i/></w:rPr><w:t></w:t>'));
  assert.ok(
    redactedXml.includes(
      '<w:rPr><w:color w:val="1F4E79"/></w:rPr><w:t></w:t>',
    ),
  );
  assert.equal(redactedXml.includes('北京星辰'), false);
  assert.equal(redactedXml.includes('11010519491231002X'), false);

  const restored = await rehydrateDocx(redacted.buffer, vault, caseId);
  assert.deepEqual(restored.unresolvedPlaceholders, []);
  assert.equal(restored.text, original.text);
  assert.equal(restored.parsed.textNodes[0]?.text, '北京星辰科技有限公司');
  assert.equal(restored.parsed.textNodes[1]?.text, '');
  assert.equal(restored.parsed.textNodes[2]?.text, '');
  assert.equal(
    restored.parsed.textNodes[3]?.text,
    '身份证号：11010519491231002X',
  );
});
