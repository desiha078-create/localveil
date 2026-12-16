import JSZip from 'jszip';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SPREADSHEET_NS =
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE_REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL_NS =
  'http://schemas.openxmlformats.org/package/2006/relationships';
const CONTENT_TYPES_NS =
  'http://schemas.openxmlformats.org/package/2006/content-types';

const CONTENT_TYPES_RELS = `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>`;

const OFFICE_DOCUMENT_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';

async function buildDocxFromXml(documentXml: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="${CONTENT_TYPES_NS}">
  ${CONTENT_TYPES_RELS}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${OFFICE_DOCUMENT_REL}" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file('word/document.xml', documentXml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildCliDocxFixture(): Promise<Buffer> {
  return buildDocxFromXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>北京星河科技有限公司</w:t></w:r></w:p>
    <w:p><w:r><w:t>联系人：张伟，付款期限 30 日。</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`);
}

/**
 * A deliberately split email across two runs. The parser preserves run
 * formatting and does not merge text nodes for redaction, but the joined
 * outbound text is still caught by the gate's forbidden pattern.
 */
export async function buildCliSplitEmailDocxFixture(): Promise<Buffer> {
  return buildDocxFromXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p>
      <w:r><w:t xml:space="preserve">contact alice@example.</w:t></w:r>
      <w:r><w:t>com now</w:t></w:r>
    </w:p>
    <w:sectPr/>
  </w:body>
</w:document>`);
}

export async function buildCliXlsxFixture(): Promise<Buffer> {
  const sharedStrings = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="${SPREADSHEET_NS}" count="5" uniqueCount="5">
  <si><t>供应商</t></si>
  <si><t>金额</t></si>
  <si><t>北京星河科技有限公司</t></si>
  <si><t>上海云帆贸易有限公司</t></si>
  <si><t>合计</t></si>
</sst>`;

  const sheet1 = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="${SPREADSHEET_NS}">
  <dimension ref="A1:B4"/>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>2</v></c>
      <c r="B2"><v>1000</v></c>
    </row>
    <row r="3">
      <c r="A3" t="s"><v>3</v></c>
      <c r="B3"><v>2000</v></c>
    </row>
    <row r="4">
      <c r="A4" t="s"><v>4</v></c>
      <c r="B4"><v>3000</v></c>
    </row>
  </sheetData>
</worksheet>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="${CONTENT_TYPES_NS}">
  ${CONTENT_TYPES_RELS}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${OFFICE_DOCUMENT_REL}" Target="xl/workbook.xml"/>
</Relationships>`,
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="${SPREADSHEET_NS}" xmlns:r="${OFFICE_REL_NS}">
  <sheets><sheet name="费用明细" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${OFFICE_REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="${OFFICE_REL_NS}/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`,
  );
  zip.file('xl/sharedStrings.xml', sharedStrings);
  zip.file('xl/worksheets/sheet1.xml', sheet1);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
