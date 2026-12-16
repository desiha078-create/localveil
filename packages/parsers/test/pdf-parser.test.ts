import assert from 'node:assert/strict';
import test from 'node:test';

import { extractPdfText } from '../src/index.js';

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Builds a tiny, valid single-page PDF with one content stream. Offsets are
 * computed dynamically so the xref table is correct; no external fixture or
 * network download is involved.
 */
function buildMinimalPdf(text: string): Buffer {
  const stream = [
    'BT',
    '/F1 12 Tf',
    '72 720 Td',
    `(${escapePdfText(text)}) Tj`,
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test('extractPdfText extracts readable text from a dynamically built PDF', async () => {
  const text = 'LocalVeil PDF extraction test alice@example.com';
  const pdf = buildMinimalPdf(text);
  assert.ok(pdf.subarray(0, 5).toString('ascii') === '%PDF-');

  const extracted = await extractPdfText(pdf);
  assert.ok(
    extracted.includes('LocalVeil PDF extraction test alice@example.com'),
    `unexpected extracted PDF text: ${JSON.stringify(extracted)}`,
  );
});
