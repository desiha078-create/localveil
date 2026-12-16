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
  FinancialNumericScaler,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  type PolicyPack,
  type ScaleContext,
} from '@localveil/core';

import {
  parseXlsx,
  redactXlsx,
  rehydrateXlsx,
  type ParsedXlsxCell,
  type ParsedXlsxWorkbook,
  type XlsxAmountOptions,
} from '../src/index.js';
import { XLSX_PARTS, buildXlsxFixture } from './office-fixtures.js';

function createXlsxPack(): PolicyPack {
  return {
    id: 'parser-xlsx-test',
    name: 'Parser XLSX Test Pack',
    kind: 'finance',
    rules: [
      {
        id: 'orgs',
        category: 'ORG',
        pattern: /北京星河科技有限公司|上海云帆贸易有限公司/g,
      },
      {
        id: 'secret',
        category: 'SECRET',
        pattern: /sk-live-[A-Za-z0-9]+/g,
      },
    ],
    forbiddenLeakPatterns: [/sk-live-[A-Za-z0-9]+/g],
  };
}

function requireCell(
  workbook: ParsedXlsxWorkbook,
  sheetName: string,
  address: string,
): ParsedXlsxCell {
  const cell = workbook.cells.find(
    (candidate) =>
      candidate.sheetName === sheetName && candidate.address === address,
  );
  assert.ok(cell, `missing cell ${sheetName}!${address}`);
  return cell;
}

async function simulateAiInlineEdit(
  buffer: Buffer,
  findXml: string,
  replaceXml: string,
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file('xl/worksheets/sheet1.xml');
  assert.ok(file);
  const xml = await file.async('string');
  assert.ok(xml.includes(findXml), 'fixture cell XML was not found');
  zip.file('xl/worksheets/sheet1.xml', xml.replace(findXml, replaceXml));
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

test('XLSX parse → redact/scale → gate → AI edit → restore → reparse preserves workbook structure', async (t) => {
  const caseId = 'case-parser-xlsx';
  const fixture = await buildXlsxFixture();
  const pack = createXlsxPack();
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const scaler = new FinancialNumericScaler();
  // A deterministic factor keeps this structural round-trip assertion exact.
  const context: ScaleContext = { factor: 1.25, decimals: 2 };
  const amountOptions: XlsxAmountOptions = {
    columns: ['金额（元）'],
    scaler,
    context,
  };

  // 1. Parse: text and numeric cells come from different OOXML representations.
  const originalWorkbook = await parseXlsx(fixture.buffer);
  assert.deepEqual(
    originalWorkbook.sheets.map((sheet) => sheet.name),
    ['费用明细', '备注'],
  );
  assert.equal(
    requireCell(originalWorkbook, '费用明细', 'A2').type,
    'text',
  );
  assert.equal(
    requireCell(originalWorkbook, '费用明细', 'A2').value,
    '北京星河科技有限公司',
  );
  const originalB2 = requireCell(originalWorkbook, '费用明细', 'B2');
  assert.equal(originalB2.type, 'number');
  assert.equal(originalB2.value, 1000);
  assert.equal(originalB2.styleIndex, 2);
  assert.equal(requireCell(originalWorkbook, '费用明细', 'C2').value, 'CNY');
  assert.equal(requireCell(originalWorkbook, '费用明细', 'D2').value, '首付款');
  assert.equal(requireCell(originalWorkbook, '费用明细', 'A1').styleIndex, 1);
  assert.ok(
    String(requireCell(originalWorkbook, '备注', 'A1').value).includes(
      'sk-live-abcdef1234567890',
    ),
  );

  // 2. Redact text cells and scale the B column selected by its header.
  const redacted = await redactXlsx(
    fixture.buffer,
    pack,
    vault,
    caseId,
    amountOptions,
  );
  assert.equal(redacted.scaledCellCount, 3);
  assert.deepEqual(redacted.amountColumnsBySheet, {
    费用明细: [2],
    备注: [],
  });
  assert.equal(redacted.redactions.length, 4);
  assert.equal(
    requireCell(redacted.workbook, '费用明细', 'A2').value,
    '[ORG_A]',
  );
  assert.equal(
    requireCell(redacted.workbook, '费用明细', 'A3').value,
    '[ORG_B]',
  );
  assert.equal(requireCell(redacted.workbook, '费用明细', 'A4').value, '合计');
  assert.equal(requireCell(redacted.workbook, '费用明细', 'B2').value, 1250);
  assert.equal(requireCell(redacted.workbook, '费用明细', 'B3').value, 2500);
  assert.equal(requireCell(redacted.workbook, '费用明细', 'B4').value, 3750);
  assert.equal(requireCell(redacted.workbook, '费用明细', 'C2').value, 'CNY');
  assert.equal(requireCell(redacted.workbook, '费用明细', 'D2').value, '首付款');
  assert.equal(
    requireCell(redacted.workbook, '备注', 'A1').value,
    '内部说明：请核对 [SECRET_1] 与 [ORG_B] 的回款。',
  );
  for (const sensitive of [
    '北京星河科技有限公司',
    '上海云帆贸易有限公司',
    'sk-live-abcdef1234567890',
  ]) {
    assert.equal(
      redacted.safeText.includes(sensitive),
      false,
      `${sensitive} must not remain in the outbound XLSX text`,
    );
  }

  // 3. Gate the flattened post-redaction cell contents.
  const verdict = gate.verifyOutbound(redacted.safeText, vault, pack);
  assert.equal(verdict.passed, true);
  assert.deepEqual(verdict.violations, []);

  // 4. Simulate an AI edit to one non-sensitive inline-string cell. The
  // placeholders and scaled amounts must survive this external edit.
  const aiEdited = await simulateAiInlineEdit(
    redacted.buffer,
    '<is><t>首付款</t></is>',
    '<is><t>首付款（AI核对）</t></is>',
  );
  const restored = await rehydrateXlsx(
    aiEdited,
    vault,
    caseId,
    amountOptions,
  );
  assert.deepEqual(restored.unresolvedPlaceholders, []);
  assert.equal(restored.unscaledCellCount, 3);

  // 5. Write the final workbook to a new file and reparse it from disk.
  const directory = mkdtempSync(join(tmpdir(), 'localveil-xlsx-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputPath = join(directory, 'reviewed.xlsx');
  writeFileSync(outputPath, restored.buffer);
  const fromDisk = readFileSync(outputPath);
  assert.equal(Buffer.compare(fromDisk, restored.buffer), 0);
  const reparsed = await parseXlsx(fromDisk);
  assert.deepEqual(reparsed, restored.workbook);

  assert.equal(
    requireCell(reparsed, '费用明细', 'A2').value,
    '北京星河科技有限公司',
  );
  assert.equal(
    requireCell(reparsed, '费用明细', 'A3').value,
    '上海云帆贸易有限公司',
  );
  assert.equal(requireCell(reparsed, '费用明细', 'A4').value, '合计');
  assert.equal(requireCell(reparsed, '费用明细', 'B2').value, 1000);
  assert.equal(requireCell(reparsed, '费用明细', 'B3').value, 2000);
  assert.equal(requireCell(reparsed, '费用明细', 'B4').value, 3000);
  assert.equal(requireCell(reparsed, '费用明细', 'B2').styleIndex, 2);
  assert.equal(requireCell(reparsed, '费用明细', 'A1').styleIndex, 1);
  assert.equal(requireCell(reparsed, '费用明细', 'C2').value, 'CNY');
  assert.equal(
    requireCell(reparsed, '费用明细', 'D2').value,
    '首付款（AI核对）',
  );
  assert.equal(
    requireCell(reparsed, '备注', 'A1').value,
    '内部说明：请核对 sk-live-abcdef1234567890 与 上海云帆贸易有限公司 的回款。',
  );

  const conservation = scaler.verifyConservation(
    [1000, 2000],
    3000,
    [
      Number(requireCell(reparsed, '费用明细', 'B2').value),
      Number(requireCell(reparsed, '费用明细', 'B3').value),
    ],
    Number(requireCell(reparsed, '费用明细', 'B4').value),
    0.01,
  );
  assert.equal(conservation.valid, true);

  // 6. Every package part is byte-identical to its expected XML, except the
  // deliberately AI-edited D2 cell. This proves styles, column widths, merged
  // cells, workbook relationships and unchanged cells were not disturbed.
  const originalZip = await JSZip.loadAsync(fixture.buffer);
  const finalZip = await JSZip.loadAsync(fromDisk);
  assert.deepEqual(
    Object.keys(finalZip.files).sort(),
    Object.keys(originalZip.files).sort(),
  );

  const editedD2 = '<is><t>首付款（AI核对）</t></is>';
  for (const [path, originalContent] of Object.entries(XLSX_PARTS)) {
    const finalFile = finalZip.file(path);
    assert.ok(finalFile, `result missing ${path}`);
    const expected =
      path === 'xl/worksheets/sheet1.xml'
        ? originalContent.replace('<is><t>首付款</t></is>', editedD2)
        : originalContent;
    assert.equal(
      await finalFile.async('string'),
      expected,
      `unexpected XML change in ${path}`,
    );
  }

  const finalSheet1 = await finalZip
    .file('xl/worksheets/sheet1.xml')
    ?.async('string');
  assert.ok(finalSheet1);
  for (const structuralXml of [
    '<cols>',
    '<mergeCells count="1"><mergeCell ref="A6:D6"/></mergeCells>',
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>',
    '<c r="B2" s="2"><v>1000</v></c>',
    '<c r="D2" t="inlineStr"><is><t>首付款（AI核对）</t></is></c>',
  ]) {
    assert.ok(
      finalSheet1.includes(structuralXml),
      `worksheet structure marker was lost: ${structuralXml}`,
    );
  }
});
