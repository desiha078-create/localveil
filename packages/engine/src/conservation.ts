import type {
  ConservationResult,
  FinanceScaleProfile,
  NumericScaler,
  ScaleContext,
} from '@localveil/core';
import type {
  ParsedXlsxCell,
  ParsedXlsxSheet,
  ParsedXlsxWorkbook,
} from '@localveil/parsers';

export interface FinanceColumnConservation {
  sheetName: string;
  column: number;
  columnLetter: string;
  check: ConservationResult;
}

export interface FinanceConservationReport {
  valid: boolean;
  columns: FinanceColumnConservation[];
  issues: string[];
}

const DEFAULT_TOTAL_LABELS = new Set([
  '合计',
  '总计',
  '总合计',
  'grand total',
  'total',
  'totals',
]);
const MINIMUM_TOLERANCE = 0.01;

function normalizeLabel(value: string): string {
  return value
    .trim()
    .replace(/[:：]\s*$/, '')
    .toLowerCase();
}

function columnNumberToLetters(column: number): string {
  let remaining = column;
  let letters = '';
  while (remaining > 0) {
    const remainder = (remaining - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return letters;
}

function sheetCellMap(sheet: ParsedXlsxSheet): Map<string, ParsedXlsxCell> {
  const map = new Map<string, ParsedXlsxCell>();
  for (const cell of sheet.cells) {
    const key = `${cell.row}:${cell.column}`;
    if (!map.has(key)) {
      map.set(key, cell);
    }
  }
  return map;
}

function numericValue(cell: ParsedXlsxCell | undefined): number | undefined {
  if (
    cell !== undefined &&
    cell.type === 'number' &&
    typeof cell.value === 'number' &&
    Number.isFinite(cell.value)
  ) {
    return cell.value;
  }
  return undefined;
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

function toleranceFor(context: ScaleContext, detailCount: number): number {
  const halfUnit = 0.5 * 10 ** -context.decimals;
  const factor = Math.abs(context.factor) > 1e-12 ? Math.abs(context.factor) : 1;
  return Math.max(
    MINIMUM_TOLERANCE,
    (halfUnit / factor + halfUnit) * (Math.max(0, detailCount) + 1) * 1.05,
  );
}

/**
 * Detects the last row containing a total-like label for each worksheet.
 */
export function detectTotalRowIndices(
  workbook: ParsedXlsxWorkbook,
): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  for (const sheet of workbook.sheets) {
    let detected: number | null = null;
    for (const cell of sheet.cells) {
      if (
        cell.type === 'text' &&
        typeof cell.value === 'string' &&
        DEFAULT_TOTAL_LABELS.has(normalizeLabel(cell.value))
      ) {
        detected = detected === null ? cell.row : Math.max(detected, cell.row);
      }
    }
    result[sheet.name] = detected;
  }
  return result;
}

/**
 * Checks conservation after XLSX restoration.
 *
 * `inputWorkbook` is the redacted/scaled workbook before restoration and
 * `outputWorkbook` is the restored workbook (which may include AI edits).
 * Expected raw values are obtained by applying the inverse scaler to the
 * redacted input; actual values come from the restored output. Each amount
 * column is passed through NumericScaler.verifyConservation.
 */
export function verifyXlsxFinanceConservation(
  inputWorkbook: ParsedXlsxWorkbook,
  outputWorkbook: ParsedXlsxWorkbook,
  profile: FinanceScaleProfile,
  scaler: NumericScaler,
): FinanceConservationReport {
  const issues: string[] = [];
  const columns: FinanceColumnConservation[] = [];
  let valid = true;

  const inputSheets = new Map(
    inputWorkbook.sheets.map((sheet) => [sheet.name, sheet] as const),
  );
  const outputSheets = new Map(
    outputWorkbook.sheets.map((sheet) => [sheet.name, sheet] as const),
  );

  for (const [sheetName, columnNumbers] of Object.entries(
    profile.resolvedColumnsBySheet,
  )) {
    if (columnNumbers.length === 0) {
      continue;
    }
    const inputSheet = inputSheets.get(sheetName);
    const outputSheet = outputSheets.get(sheetName);
    if (inputSheet === undefined || outputSheet === undefined) {
      issues.push(`Worksheet "${sheetName}" is missing from the restored workbook`);
      valid = false;
      continue;
    }

    const inputCells = sheetCellMap(inputSheet);
    const outputCells = sheetCellMap(outputSheet);
    const totalRow = profile.totalRowIndexBySheet[sheetName] ?? null;

    for (const column of columnNumbers) {
      const expectedItems: number[] = [];
      const actualItems: number[] = [];

      for (const cell of inputSheet.cells) {
        if (
          cell.column !== column ||
          cell.row < profile.dataStartRow ||
          cell.row === totalRow
        ) {
          continue;
        }
        const value = numericValue(cell);
        if (value !== undefined) {
          expectedItems.push(scaler.scaleBackward(value, profile.context));
        }
      }

      for (const cell of outputSheet.cells) {
        if (
          cell.column !== column ||
          cell.row < profile.dataStartRow ||
          cell.row === totalRow
        ) {
          continue;
        }
        const value = numericValue(cell);
        if (value !== undefined) {
          actualItems.push(value);
        }
      }

      let structureValid = true;
      let expectedTotal: number | undefined;
      let actualTotal: number | undefined;
      if (totalRow !== null) {
        const expectedTotalScaled = numericValue(
          inputCells.get(`${totalRow}:${column}`),
        );
        expectedTotal =
          expectedTotalScaled === undefined
            ? undefined
            : scaler.scaleBackward(expectedTotalScaled, profile.context);
        actualTotal = numericValue(outputCells.get(`${totalRow}:${column}`));

        if (expectedTotal !== undefined && actualTotal === undefined) {
          structureValid = false;
          issues.push(
            `Total cell ${sheetName}!${columnNumberToLetters(column)}${totalRow} is missing or non-numeric after restoration`,
          );
        } else if (expectedTotal === undefined && actualTotal !== undefined) {
          structureValid = false;
          issues.push(
            `Unexpected numeric total cell ${sheetName}!${columnNumberToLetters(column)}${totalRow}`,
          );
        }
      }

      const tolerance = toleranceFor(profile.context, expectedItems.length);
      let check = scaler.verifyConservation(
        expectedItems,
        expectedTotal ?? sum(expectedItems),
        actualItems,
        actualTotal ?? sum(actualItems),
        tolerance,
      );
      if (!structureValid) {
        check = { ...check, valid: false };
      }
      if (!check.itemCountMatches) {
        issues.push(
          `Detail row count changed in ${sheetName}!${columnNumberToLetters(column)}`,
        );
      }

      columns.push({
        sheetName,
        column,
        columnLetter: columnNumberToLetters(column),
        check,
      });
      valid = valid && check.valid;
    }
  }

  if (columns.length === 0) {
    issues.push('No finance amount columns were available for conservation verification');
    valid = false;
  }

  return { valid, columns, issues };
}
