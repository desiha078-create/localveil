import { posix as posixPath } from 'node:path';

import JSZip from 'jszip';

import {
  createPlaceholderRegex,
  redactText,
  rehydrateText,
  type NumericScaler,
  type PolicyPack,
  type RedactionMatch,
  type ScaleContext,
  type VaultStore,
} from '@localveil/core';

import {
  decodeXmlText,
  findXmlTextElements,
  rewriteFirstXmlTextElement,
  rewriteXmlTextElements,
} from './xml.js';

const WORKBOOK_PATH = 'xl/workbook.xml';
const WORKBOOK_RELS_PATH = 'xl/_rels/workbook.xml.rels';
const SHARED_STRINGS_PATH = 'xl/sharedStrings.xml';

export type XlsxCellType = 'text' | 'number' | 'boolean' | 'error' | 'empty';

export interface ParsedXlsxCell {
  sheetName: string;
  sheetPath: string;
  address: string;
  row: number;
  column: number;
  columnLetter: string;
  type: XlsxCellType;
  value: string | number | boolean | null;
  styleIndex?: number;
}

export interface ParsedXlsxSheet {
  name: string;
  path: string;
  cells: ParsedXlsxCell[];
}

export interface ParsedXlsxWorkbook {
  sheets: ParsedXlsxSheet[];
  cells: ParsedXlsxCell[];
}

export interface XlsxAmountOptions {
  /**
   * Columns to scale. A number is a 1-based column index, an uppercase
   * 1-3-letter string (`D`, `AB`) is an Excel column letter, and any other
   * string is looked up in the header row (case-insensitively).
   * Required unless `resolvedColumnsBySheet` is supplied.
   */
  columns?: readonly (string | number)[];
  /**
   * Pre-resolved 1-based columns per worksheet. When present this bypasses
   * header lookup and takes precedence over `columns`, which lets persisted
   * scaling profiles restore workbooks even if their header text was redacted.
   */
  resolvedColumnsBySheet?: Readonly<Record<string, readonly number[]>>;
  scaler: NumericScaler;
  context: ScaleContext;
  sheetNames?: readonly string[];
  /** Header row used for label lookup. Set 0 for a headerless sheet. Default 1. */
  headerRow?: number;
  /** First data row to scale. Default headerRow + 1, or 1 when headerRow is 0. */
  dataStartRow?: number;
}

export interface XlsxRedactionResult {
  buffer: Buffer;
  /** Flattened text and numeric cell values after redaction/scaling, for the gate. */
  safeText: string;
  redactions: RedactionMatch[];
  scaledCellCount: number;
  amountColumnsBySheet: Record<string, number[]>;
  workbook: ParsedXlsxWorkbook;
}

export interface XlsxRehydrationResult {
  buffer: Buffer;
  workbook: ParsedXlsxWorkbook;
  rehydratedTextNodes: number;
  unscaledCellCount: number;
  unresolvedPlaceholders: string[];
}

interface SheetInfo {
  name: string;
  path: string;
}

interface WorkbookPackage {
  zip: JSZip;
  sheets: SheetInfo[];
  sheetXml: Map<string, string>;
  sharedXml: string | undefined;
  sharedStrings: string[];
}

interface RawCell {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
  inner: string;
  attrs: Record<string, string>;
  type: string;
  row: number;
  column: number;
  columnLetter: string;
  address: string;
  selfClosing: boolean;
}

interface AmountConfig {
  sheetColumns: Map<string, number[]>;
  dataStartRow: number;
}

interface AmountPass {
  columns: ReadonlySet<number>;
  dataStartRow: number;
  scaler: NumericScaler;
  context: ScaleContext;
  direction: 'forward' | 'backward';
}

interface SheetTransformResult {
  xml: string;
  scaledCellCount: number;
  changedStringCells: number;
  changedTextElements: number;
}

function parseXmlAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1];
    if (name === undefined) {
      continue;
    }
    attributes[name] = decodeXmlText(match[2] ?? match[3] ?? '');
  }
  return attributes;
}

function columnNumberToLetters(column: number): string {
  if (!Number.isInteger(column) || column < 1) {
    throw new RangeError(`Invalid worksheet column: ${column}`);
  }
  let remaining = column;
  let letters = '';
  while (remaining > 0) {
    const remainder = (remaining - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return letters;
}

function columnLettersToNumber(letters: string): number {
  if (!/^[A-Za-z]+$/.test(letters)) {
    throw new RangeError(`Invalid worksheet column letters: ${letters}`);
  }
  let column = 0;
  for (const character of letters.toUpperCase()) {
    column = column * 26 + (character.charCodeAt(0) - 64);
  }
  return column;
}

function parseCellReference(
  reference: string,
): { column: number; row: number } | undefined {
  const match = /^([A-Za-z]+)([1-9]\d*)$/.exec(reference.trim());
  if (match === null) {
    return undefined;
  }
  const letters = match[1];
  const rowText = match[2];
  if (letters === undefined || rowText === undefined) {
    return undefined;
  }
  return {
    column: columnLettersToNumber(letters),
    row: Number.parseInt(rowText, 10),
  };
}

function scanSheetCells(xml: string): RawCell[] {
  const cells: RawCell[] = [];
  const rowPattern = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let previousRow = 0;

  for (const rowMatch of xml.matchAll(rowPattern)) {
    if (rowMatch.index === undefined) {
      continue;
    }
    const rowAttributes = parseXmlAttributes(rowMatch[1] ?? '');
    const parsedRow = Number.parseInt(rowAttributes.r ?? '', 10);
    const rowNumber =
      Number.isInteger(parsedRow) && parsedRow > 0 ? parsedRow : previousRow + 1;
    previousRow = rowNumber;

    const rowContent = rowMatch[2] ?? '';
    const rowOpenEnd = rowMatch[0].indexOf('>') + 1;
    const rowContentStart = rowMatch.index + rowOpenEnd;
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let previousColumn = 0;

    for (const cellMatch of rowContent.matchAll(cellPattern)) {
      if (cellMatch.index === undefined) {
        continue;
      }
      const attributes = parseXmlAttributes(cellMatch[1] ?? '');
      const selfClosing = cellMatch[2] === undefined;
      const inner = cellMatch[2] ?? '';
      const parsedReference =
        attributes.r === undefined ? undefined : parseCellReference(attributes.r);
      const column = parsedReference?.column ?? previousColumn + 1;
      const row = parsedReference?.row ?? rowNumber;
      previousColumn = column;

      const start = rowContentStart + cellMatch.index;
      const openTagLength = cellMatch[0].indexOf('>') + 1;
      const innerStart = start + openTagLength;
      const innerEnd = innerStart + inner.length;
      const columnLetter = columnNumberToLetters(column);

      cells.push({
        start,
        end: start + cellMatch[0].length,
        innerStart,
        innerEnd,
        inner,
        attrs: attributes,
        type: attributes.t ?? 'n',
        row,
        column,
        columnLetter,
        address: `${columnLetter}${row}`,
        selfClosing,
      });
    }
  }

  return cells;
}

function elementText(xml: string, tagName: string): string | undefined {
  return findXmlTextElements(xml, tagName)[0]?.text;
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (xml === undefined) {
    return [];
  }
  const strings: string[] = [];
  const pattern = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
  for (const match of xml.matchAll(pattern)) {
    const inner = match[1];
    if (inner === undefined) {
      strings.push('');
      continue;
    }
    strings.push(
      findXmlTextElements(inner, 't')
        .map((element) => element.text)
        .join(''),
    );
  }
  return strings;
}

function makeParsedCell(
  raw: RawCell,
  sheetName: string,
  sheetPath: string,
  sharedStrings: readonly string[],
): ParsedXlsxCell {
  let type: XlsxCellType = 'empty';
  let value: string | number | boolean | null = null;
  const cachedValue = elementText(raw.inner, 'v');

  if (raw.type === 'inlineStr') {
    type = 'text';
    value = findXmlTextElements(raw.inner, 't')
      .map((element) => element.text)
      .join('');
  } else if (raw.type === 's') {
    const trimmed = cachedValue?.trim() ?? '';
    if (trimmed.length === 0) {
      type = 'empty';
    } else if (!/^\d+$/.test(trimmed)) {
      throw new Error(`Invalid shared string index at ${sheetName}!${raw.address}`);
    } else {
      const index = Number.parseInt(trimmed, 10);
      const shared = sharedStrings[index];
      if (shared === undefined) {
        throw new Error(
          `Shared string index ${index} at ${sheetName}!${raw.address} is out of range`,
        );
      }
      type = 'text';
      value = shared;
    }
  } else if (raw.type === 'str' || raw.type === 'd') {
    type = cachedValue === undefined ? 'empty' : 'text';
    value = cachedValue ?? null;
  } else if (raw.type === 'b') {
    if (cachedValue !== undefined) {
      type = 'boolean';
      value = cachedValue.trim() === '1' || cachedValue.trim().toLowerCase() === 'true';
    }
  } else if (raw.type === 'e') {
    type = 'error';
    value = cachedValue ?? '';
  } else if (raw.type === 'n') {
    const trimmed = cachedValue?.trim() ?? '';
    if (trimmed.length > 0) {
      const numericValue = Number(trimmed);
      if (!Number.isFinite(numericValue)) {
        throw new Error(`Invalid numeric cell value at ${sheetName}!${raw.address}`);
      }
      type = 'number';
      value = numericValue;
    }
  } else if (cachedValue !== undefined) {
    // Unknown typed cell: preserve a readable text representation.
    type = 'text';
    value = cachedValue;
  }

  const cell: ParsedXlsxCell = {
    sheetName,
    sheetPath,
    address: raw.address,
    row: raw.row,
    column: raw.column,
    columnLetter: raw.columnLetter,
    type,
    value,
  };

  const styleText = raw.attrs.s;
  if (styleText !== undefined) {
    const styleIndex = Number.parseInt(styleText, 10);
    if (Number.isInteger(styleIndex) && styleIndex >= 0) {
      cell.styleIndex = styleIndex;
    }
  }
  return cell;
}

function parseWorkbookFromPackage(pkg: WorkbookPackage): ParsedXlsxWorkbook {
  const sheets: ParsedXlsxSheet[] = [];
  const cells: ParsedXlsxCell[] = [];

  for (const sheet of pkg.sheets) {
    const xml = pkg.sheetXml.get(sheet.name);
    if (xml === undefined) {
      throw new Error(`Missing worksheet XML for ${sheet.name}`);
    }
    const sheetCells = scanSheetCells(xml).map((raw) =>
      makeParsedCell(raw, sheet.name, sheet.path, pkg.sharedStrings),
    );
    sheets.push({ name: sheet.name, path: sheet.path, cells: sheetCells });
    cells.push(...sheetCells);
  }

  return { sheets, cells };
}

function resolvePartTarget(target: string): string {
  const normalizedTarget = target.replace(/\\/g, '/').split('#')[0] ?? target;
  if (normalizedTarget.startsWith('/')) {
    return posixPath.normalize(normalizedTarget.slice(1));
  }
  return posixPath.normalize(posixPath.join('xl', normalizedTarget));
}

async function loadWorkbookPackage(input: Uint8Array): Promise<WorkbookPackage> {
  const zip = await JSZip.loadAsync(input);

  const readText = async (
    path: string,
    required: boolean,
  ): Promise<string | undefined> => {
    const file = zip.file(path);
    if (file === null) {
      if (required) {
        throw new Error(`Invalid .xlsx package: missing ${path}`);
      }
      return undefined;
    }
    return file.async('string');
  };

  const workbookXml = await readText(WORKBOOK_PATH, true);
  const relationshipsXml = await readText(WORKBOOK_RELS_PATH, true);
  if (workbookXml === undefined || relationshipsXml === undefined) {
    throw new Error('Invalid .xlsx package: workbook metadata is incomplete');
  }

  const relationships = new Map<string, string>();
  const relationshipPattern = /<Relationship\b([^>]*?)\/?>/g;
  for (const match of relationshipsXml.matchAll(relationshipPattern)) {
    const attributes = parseXmlAttributes(match[1] ?? '');
    if (
      attributes.Id !== undefined &&
      attributes.Target !== undefined &&
      attributes.TargetMode?.toLowerCase() !== 'external'
    ) {
      relationships.set(attributes.Id, attributes.Target);
    }
  }

  const sheets: SheetInfo[] = [];
  const sheetPattern = /<sheet\b([^>]*?)\/?>/g;
  for (const match of workbookXml.matchAll(sheetPattern)) {
    const attributes = parseXmlAttributes(match[1] ?? '');
    const name = attributes.name;
    const relationshipId = attributes['r:id'] ?? attributes.id;
    if (name === undefined || relationshipId === undefined) {
      throw new Error('Invalid workbook.xml: a <sheet> is missing name or r:id');
    }
    const target = relationships.get(relationshipId);
    if (target === undefined) {
      throw new Error(
        `Invalid workbook.xml: no relationship target for sheet "${name}"`,
      );
    }
    sheets.push({ name, path: resolvePartTarget(target) });
  }

  if (sheets.length === 0) {
    throw new Error('Invalid .xlsx package: workbook contains no sheets');
  }

  const sheetXml = new Map<string, string>();
  for (const sheet of sheets) {
    const xml = await readText(sheet.path, true);
    if (xml === undefined) {
      throw new Error(`Invalid .xlsx package: missing worksheet ${sheet.path}`);
    }
    sheetXml.set(sheet.name, xml);
  }

  const sharedXml = await readText(SHARED_STRINGS_PATH, false);
  return {
    zip,
    sheets,
    sheetXml,
    sharedXml,
    sharedStrings: parseSharedStrings(sharedXml),
  };
}

/**
 * Parses workbook metadata, shared strings and every worksheet cell. Text,
 * numeric, boolean and error cells are distinguished by their OOXML type.
 */
export async function parseXlsx(input: Uint8Array): Promise<ParsedXlsxWorkbook> {
  const pkg = await loadWorkbookPackage(input);
  return parseWorkbookFromPackage(pkg);
}

/**
 * Flattens non-empty cell values into tab/newline-separated text for the
 * outbound gate. Sheet blocks are separated by a blank line.
 */
export function flattenXlsxText(workbook: ParsedXlsxWorkbook): string {
  const blocks: string[] = [];

  for (const sheet of workbook.sheets) {
    const rows = new Map<number, Map<number, string>>();
    for (const cell of sheet.cells) {
      if (cell.type === 'empty' || cell.value === null) {
        continue;
      }
      const text = String(cell.value);
      if (text.length === 0) {
        continue;
      }
      let row = rows.get(cell.row);
      if (row === undefined) {
        row = new Map<number, string>();
        rows.set(cell.row, row);
      }
      row.set(cell.column, text);
    }

    const rowLines: string[] = [];
    for (const rowNumber of [...rows.keys()].sort((left, right) => left - right)) {
      const row = rows.get(rowNumber);
      if (row === undefined) {
        continue;
      }
      rowLines.push(
        [...row.keys()]
          .sort((left, right) => left - right)
          .map((column) => row.get(column) ?? '')
          .join('\t'),
      );
    }
    if (rowLines.length > 0) {
      blocks.push(rowLines.join('\n'));
    }
  }

  return blocks.join('\n\n');
}

function resolveAmountConfig(
  workbook: ParsedXlsxWorkbook,
  options: XlsxAmountOptions,
): AmountConfig {
  const headerRow = options.headerRow ?? 1;
  if (!Number.isInteger(headerRow) || headerRow < 0) {
    throw new RangeError('headerRow must be a non-negative integer');
  }
  const dataStartRow =
    options.dataStartRow ?? (headerRow > 0 ? headerRow + 1 : 1);
  if (!Number.isInteger(dataStartRow) || dataStartRow < 1) {
    throw new RangeError('dataStartRow must be a positive integer');
  }
  if (headerRow > 0 && dataStartRow <= headerRow) {
    throw new RangeError('dataStartRow must be after the header row');
  }

  if (options.resolvedColumnsBySheet !== undefined) {
    if (typeof options.resolvedColumnsBySheet !== 'object' || options.resolvedColumnsBySheet === null) {
      throw new TypeError('resolvedColumnsBySheet must be an object keyed by worksheet name');
    }
    const resolved = options.resolvedColumnsBySheet;
    if (options.sheetNames !== undefined && !Array.isArray(options.sheetNames)) {
      throw new TypeError('sheetNames must be an array of worksheet names');
    }
    const targetSheetNames =
      options.sheetNames === undefined
        ? Object.keys(resolved)
        : [...new Set(options.sheetNames)];
    if (targetSheetNames.length === 0) {
      throw new Error('At least one target worksheet is required');
    }
    const sheetColumns = new Map<string, number[]>();
    for (const sheetName of targetSheetNames) {
      if (!workbook.sheets.some((sheet) => sheet.name === sheetName)) {
        throw new Error(`Unknown worksheet: ${sheetName}`);
      }
      const columns = resolved[sheetName] ?? [];
      if (
        !Array.isArray(columns) ||
        !columns.every(
          (column) =>
            typeof column === 'number' &&
            Number.isInteger(column) &&
            column >= 1,
        )
      ) {
        throw new RangeError('Resolved worksheet columns must be positive integers');
      }
      sheetColumns.set(
        sheetName,
        [...new Set(columns)].sort((left, right) => left - right),
      );
    }
    return { sheetColumns, dataStartRow };
  }

  if (!Array.isArray(options.columns) || options.columns.length === 0) {
    throw new TypeError('amount options require at least one column selector');
  }

  if (options.sheetNames !== undefined && !Array.isArray(options.sheetNames)) {
    throw new TypeError('sheetNames must be an array of worksheet names');
  }
  const targetSheetNames =
    options.sheetNames === undefined
      ? workbook.sheets.map((sheet) => sheet.name)
      : [...new Set(options.sheetNames)];
  if (targetSheetNames.length === 0) {
    throw new Error('At least one target worksheet is required');
  }
  for (const sheetName of targetSheetNames) {
    if (!workbook.sheets.some((sheet) => sheet.name === sheetName)) {
      throw new Error(`Unknown worksheet: ${sheetName}`);
    }
  }

  const headerSelectors = new Set<string>();
  const resolvedHeaderSelectors = new Set<string>();
  const sheetColumns = new Map<string, number[]>();

  for (const sheetName of targetSheetNames) {
    const sheet = workbook.sheets.find((candidate) => candidate.name === sheetName);
    if (sheet === undefined) {
      continue;
    }

    const headers = new Map<string, number>();
    if (headerRow > 0) {
      for (const cell of sheet.cells) {
        if (
          cell.row !== headerRow ||
          cell.type !== 'text' ||
          typeof cell.value !== 'string'
        ) {
          continue;
        }
        const label = cell.value.trim().toLowerCase();
        if (label.length > 0 && !headers.has(label)) {
          headers.set(label, cell.column);
        }
      }
    }

    const columns = new Set<number>();
    for (const selector of options.columns) {
      if (typeof selector === 'number') {
        if (!Number.isInteger(selector) || selector < 1) {
          throw new RangeError('Numeric column selectors must be positive integers');
        }
        columns.add(selector);
        continue;
      }
      if (typeof selector !== 'string') {
        throw new TypeError('Column selectors must be header names, column letters or numbers');
      }
      const trimmed = selector.trim();
      if (trimmed.length === 0) {
        throw new TypeError('Column selector strings must be non-empty');
      }
      if (/^[A-Z]{1,3}$/.test(trimmed)) {
        columns.add(columnLettersToNumber(trimmed));
        continue;
      }

      const key = trimmed.toLowerCase();
      headerSelectors.add(key);
      const column = headers.get(key);
      if (column !== undefined) {
        columns.add(column);
        resolvedHeaderSelectors.add(key);
      }
    }
    sheetColumns.set(
      sheetName,
      [...columns].sort((left, right) => left - right),
    );
  }

  for (const selector of headerSelectors) {
    if (!resolvedHeaderSelectors.has(selector)) {
      throw new Error(
        `Amount column header "${selector}" was not found in any target worksheet`,
      );
    }
  }

  return { sheetColumns, dataStartRow };
}

function transformSheetXml(
  xml: string,
  amountPass: AmountPass | undefined,
  stringCellTransform: (text: string) => string,
  inlineTextTransform: (text: string) => string,
): SheetTransformResult {
  const rawCells = scanSheetCells(xml);
  const replacements: Array<{ start: number; end: number; text: string }> = [];
  let scaledCellCount = 0;
  let changedStringCells = 0;

  for (const cell of rawCells) {
    if (cell.selfClosing) {
      continue;
    }

    let nextInner: string | undefined;
    if (cell.type === 'str') {
      const oldText = elementText(cell.inner, 'v');
      if (oldText !== undefined) {
        const newText = stringCellTransform(oldText);
        if (newText !== oldText) {
          const rewritten = rewriteFirstXmlTextElement(cell.inner, 'v', newText);
          if (rewritten !== cell.inner) {
            nextInner = rewritten;
            changedStringCells += 1;
          }
        }
      }
    } else if (
      cell.type === 'n' &&
      amountPass !== undefined &&
      cell.row >= amountPass.dataStartRow &&
      amountPass.columns.has(cell.column) &&
      !/<f\b/.test(cell.inner)
    ) {
      const oldText = elementText(cell.inner, 'v');
      if (oldText !== undefined && oldText.trim().length > 0) {
        const oldValue = Number(oldText.trim());
        if (Number.isFinite(oldValue)) {
          const newValue =
            amountPass.direction === 'forward'
              ? amountPass.scaler.scaleForward(oldValue, amountPass.context)
              : amountPass.scaler.scaleBackward(oldValue, amountPass.context);
          if (newValue !== oldValue) {
            const rewritten = rewriteFirstXmlTextElement(
              cell.inner,
              'v',
              String(newValue),
            );
            if (rewritten !== cell.inner) {
              nextInner = rewritten;
              scaledCellCount += 1;
            }
          }
        }
      }
    }

    if (nextInner !== undefined) {
      replacements.push({
        start: cell.innerStart,
        end: cell.innerEnd,
        text: nextInner,
      });
    }
  }

  let rewrittenXml = xml;
  for (let index = replacements.length - 1; index >= 0; index -= 1) {
    const replacement = replacements[index];
    if (replacement === undefined) {
      continue;
    }
    rewrittenXml =
      rewrittenXml.slice(0, replacement.start) +
      replacement.text +
      rewrittenXml.slice(replacement.end);
  }

  const inline = rewriteXmlTextElements(
    rewrittenXml,
    't',
    inlineTextTransform,
  );

  return {
    xml: inline.xml,
    scaledCellCount,
    changedStringCells,
    changedTextElements: inline.changed,
  };
}

async function generateXlsx(zip: JSZip): Promise<Buffer> {
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

function amountColumnsRecord(
  amountConfig: AmountConfig | undefined,
): Record<string, number[]> {
  const record: Record<string, number[]> = {};
  if (amountConfig === undefined) {
    return record;
  }
  for (const [sheetName, columns] of amountConfig.sheetColumns) {
    record[sheetName] = [...columns];
  }
  return record;
}

function buildAmountPass(
  amountOptions: XlsxAmountOptions | undefined,
  amountConfig: AmountConfig | undefined,
  sheetName: string,
  direction: 'forward' | 'backward',
): AmountPass | undefined {
  if (amountOptions === undefined || amountConfig === undefined) {
    return undefined;
  }
  const columns = amountConfig.sheetColumns.get(sheetName) ?? [];
  if (columns.length === 0) {
    return undefined;
  }
  return {
    columns: new Set(columns),
    dataStartRow: amountConfig.dataStartRow,
    scaler: amountOptions.scaler,
    context: amountOptions.context,
    direction,
  };
}

/**
 * Redacts text cells through the vault and, when `amountOptions` is supplied,
 * scales numeric cells in the selected amount columns. Shared strings are
 * edited in place so their indexes, counts and all cell styles remain valid.
 */
export async function redactXlsx(
  input: Uint8Array,
  pack: PolicyPack,
  vault: VaultStore,
  caseId: string,
  amountOptions?: XlsxAmountOptions,
): Promise<XlsxRedactionResult> {
  const pkg = await loadWorkbookPackage(input);
  const initialWorkbook = parseWorkbookFromPackage(pkg);
  const amountConfig =
    amountOptions === undefined
      ? undefined
      : resolveAmountConfig(initialWorkbook, amountOptions);

  const redactions: RedactionMatch[] = [];
  const redactNode = (text: string): string => {
    const result = redactText(text, pack, vault, caseId);
    redactions.push(...result.matches);
    return result.safeText;
  };

  let changed = false;
  let scaledCellCount = 0;

  if (pkg.sharedXml !== undefined) {
    const shared = rewriteXmlTextElements(pkg.sharedXml, 't', redactNode);
    if (shared.changed > 0) {
      pkg.sharedXml = shared.xml;
      pkg.zip.file(SHARED_STRINGS_PATH, shared.xml);
      changed = true;
    }
  }

  for (const sheet of pkg.sheets) {
    const original = pkg.sheetXml.get(sheet.name);
    if (original === undefined) {
      continue;
    }
    const amountPass = buildAmountPass(
      amountOptions,
      amountConfig,
      sheet.name,
      'forward',
    );
    const transformed = transformSheetXml(
      original,
      amountPass,
      redactNode,
      redactNode,
    );
    scaledCellCount += transformed.scaledCellCount;
    if (transformed.xml !== original) {
      pkg.sheetXml.set(sheet.name, transformed.xml);
      pkg.zip.file(sheet.path, transformed.xml);
      changed = true;
    }
  }

  const buffer = changed ? await generateXlsx(pkg.zip) : Buffer.from(input);
  const workbook = changed ? await parseXlsx(buffer) : initialWorkbook;

  return {
    buffer,
    safeText: flattenXlsxText(workbook),
    redactions,
    scaledCellCount,
    amountColumnsBySheet: amountColumnsRecord(amountConfig),
    workbook,
  };
}

/**
 * Restores text placeholders and, when the same amount options are supplied,
 * scales those numeric cells back with the inverse factor. Untouched XML such
 * as styles, column widths, merged cells and worksheet metadata is preserved.
 */
export async function rehydrateXlsx(
  input: Uint8Array,
  vault: VaultStore,
  caseId: string,
  amountOptions?: XlsxAmountOptions,
): Promise<XlsxRehydrationResult> {
  const pkg = await loadWorkbookPackage(input);
  const initialWorkbook = parseWorkbookFromPackage(pkg);
  const amountConfig =
    amountOptions === undefined
      ? undefined
      : resolveAmountConfig(initialWorkbook, amountOptions);

  const restoreNode = (text: string): string =>
    rehydrateText(text, vault, caseId);

  let changed = false;
  let rehydratedTextNodes = 0;
  let unscaledCellCount = 0;

  if (pkg.sharedXml !== undefined) {
    const shared = rewriteXmlTextElements(pkg.sharedXml, 't', restoreNode);
    if (shared.changed > 0) {
      pkg.sharedXml = shared.xml;
      pkg.zip.file(SHARED_STRINGS_PATH, shared.xml);
      changed = true;
      rehydratedTextNodes += shared.changed;
    }
  }

  for (const sheet of pkg.sheets) {
    const original = pkg.sheetXml.get(sheet.name);
    if (original === undefined) {
      continue;
    }
    const amountPass = buildAmountPass(
      amountOptions,
      amountConfig,
      sheet.name,
      'backward',
    );
    const transformed = transformSheetXml(
      original,
      amountPass,
      restoreNode,
      restoreNode,
    );
    unscaledCellCount += transformed.scaledCellCount;
    rehydratedTextNodes += transformed.changedStringCells + transformed.changedTextElements;
    if (transformed.xml !== original) {
      pkg.sheetXml.set(sheet.name, transformed.xml);
      pkg.zip.file(sheet.path, transformed.xml);
      changed = true;
    }
  }

  const buffer = changed ? await generateXlsx(pkg.zip) : Buffer.from(input);
  const workbook = changed ? await parseXlsx(buffer) : initialWorkbook;
  const unresolved = new Set<string>();
  for (const match of flattenXlsxText(workbook).matchAll(createPlaceholderRegex())) {
    unresolved.add(match[0]);
  }

  return {
    buffer,
    workbook,
    rehydratedTextNodes,
    unscaledCellCount,
    unresolvedPlaceholders: [...unresolved],
  };
}
