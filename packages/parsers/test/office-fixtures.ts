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
const OFFICE_DOCUMENT_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
const STYLES_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
const WORKSHEET_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
const SHARED_STRINGS_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings';

export const DOCX_DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p>
      <w:pPr><w:spacing w:after="120"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:b/></w:rPr><w:t>A&amp;B 科技有限公司</w:t></w:r>
      <w:r><w:t xml:space="preserve"> 与 </w:t></w:r>
      <w:r><w:rPr><w:i/><w:color w:val="1F4E79"/></w:rPr><w:t>上海云帆贸易有限公司</w:t></w:r>
      <w:r><w:t xml:space="preserve"> 于 2026 年签订合同，金额人民币壹佰万元整。</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>联系人：张伟，电话 +86 138 0013 8000，邮箱 alice@acme.example</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr>
      <w:tr>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>标的公司</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>深圳前海示例科技有限公司</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>付款期限</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>30 日</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t>备注：本文件含格式与表格。</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

const DOCX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${CONTENT_TYPES_NS}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const DOCX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${OFFICE_DOCUMENT_REL}" Target="word/document.xml"/>
</Relationships>`;

const DOCX_DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rIdStyles" Type="${STYLES_REL}" Target="styles.xml"/>
</Relationships>`;

const DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${WORD_NS}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
  <w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style>
</w:styles>`;

export const DOCX_UNCHANGED_PARTS = [
  '[Content_Types].xml',
  '_rels/.rels',
  'word/_rels/document.xml.rels',
  'word/styles.xml',
] as const;

export async function buildDocxFixture(): Promise<{
  buffer: Buffer;
  documentXml: string;
}> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', DOCX_CONTENT_TYPES);
  zip.file('_rels/.rels', DOCX_ROOT_RELS);
  zip.file('word/_rels/document.xml.rels', DOCX_DOCUMENT_RELS);
  zip.file('word/styles.xml', DOCX_STYLES);
  zip.file('word/document.xml', DOCX_DOCUMENT_XML);
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
  return { buffer, documentXml: DOCX_DOCUMENT_XML };
}

const XLSX_SHARED_STRINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="${SPREADSHEET_NS}" count="6" uniqueCount="6">
  <si><t>供应商</t></si>
  <si><t>金额（元）</t></si>
  <si><t>北京星河科技有限公司</t></si>
  <si><t>上海云帆贸易有限公司</t></si>
  <si><t>合计</t></si>
  <si><t>备注</t></si>
</sst>`;

const XLSX_SHEET1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${SPREADSHEET_NS}">
  <dimension ref="A1:D4"/>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>
    <col min="1" max="1" width="28" customWidth="1"/>
    <col min="2" max="2" width="16" customWidth="1"/>
    <col min="4" max="4" width="20" customWidth="1"/>
  </cols>
  <sheetData>
    <row r="1" spans="1:4">
      <c r="A1" s="1" t="s"><v>0</v></c>
      <c r="B1" s="1" t="s"><v>1</v></c>
      <c r="C1" s="1" t="inlineStr"><is><t>币种</t></is></c>
      <c r="D1" s="1" t="s"><v>5</v></c>
    </row>
    <row r="2" spans="1:4">
      <c r="A2" t="s"><v>2</v></c>
      <c r="B2" s="2"><v>1000</v></c>
      <c r="C2" t="inlineStr"><is><t>CNY</t></is></c>
      <c r="D2" t="inlineStr"><is><t>首付款</t></is></c>
    </row>
    <row r="3" spans="1:4">
      <c r="A3" t="s"><v>3</v></c>
      <c r="B3" s="2"><v>2000</v></c>
      <c r="C3" t="inlineStr"><is><t>CNY</t></is></c>
      <c r="D3" t="inlineStr"><is><t>尾款</t></is></c>
    </row>
    <row r="4" spans="1:4">
      <c r="A4" t="s"><v>4</v></c>
      <c r="B4" s="2"><v>3000</v></c>
      <c r="C4" t="inlineStr"><is><t>CNY</t></is></c>
      <c r="D4" t="inlineStr"><is><t>合计行</t></is></c>
    </row>
  </sheetData>
  <mergeCells count="1"><mergeCell ref="A6:D6"/></mergeCells>
  <pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`;

const XLSX_SHEET2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${SPREADSHEET_NS}">
  <dimension ref="A1"/>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>内部说明：请核对 sk-live-abcdef1234567890 与 上海云帆贸易有限公司 的回款。</t></is></c>
    </row>
  </sheetData>
</worksheet>`;

const XLSX_WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${SPREADSHEET_NS}" xmlns:r="${OFFICE_REL_NS}">
  <sheets>
    <sheet name="费用明细" sheetId="1" r:id="rId1"/>
    <sheet name="备注" sheetId="2" r:id="rId2"/>
  </sheets>
  <calcPr calcId="191029"/>
</workbook>`;

const XLSX_WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${WORKSHEET_REL}" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="${WORKSHEET_REL}" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="${SHARED_STRINGS_REL}" Target="sharedStrings.xml"/>
  <Relationship Id="rId4" Type="${STYLES_REL}" Target="styles.xml"/>
</Relationships>`;

const XLSX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${SPREADSHEET_NS}">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const XLSX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${CONTENT_TYPES_NS}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const XLSX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="${OFFICE_DOCUMENT_REL}" Target="xl/workbook.xml"/>
</Relationships>`;

export const XLSX_PARTS: Readonly<Record<string, string>> = Object.freeze({
  '[Content_Types].xml': XLSX_CONTENT_TYPES,
  '_rels/.rels': XLSX_ROOT_RELS,
  'xl/workbook.xml': XLSX_WORKBOOK,
  'xl/_rels/workbook.xml.rels': XLSX_WORKBOOK_RELS,
  'xl/styles.xml': XLSX_STYLES,
  'xl/sharedStrings.xml': XLSX_SHARED_STRINGS,
  'xl/worksheets/sheet1.xml': XLSX_SHEET1,
  'xl/worksheets/sheet2.xml': XLSX_SHEET2,
});

export async function buildXlsxFixture(): Promise<{
  buffer: Buffer;
  parts: Readonly<Record<string, string>>;
}> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(XLSX_PARTS)) {
    zip.file(path, content);
  }
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
  return { buffer, parts: XLSX_PARTS };
}
