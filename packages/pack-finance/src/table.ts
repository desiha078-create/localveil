import type {
  ConservationResult,
  NumericScaler,
  ScaleContext,
} from '@localveil/core';

export type FinanceCell = string | number | boolean | null | undefined;
export type FinanceTableRow = Record<string, FinanceCell>;

export interface FinanceTableScaleOptions {
  /**
   * Numeric columns to scale. When omitted, every column containing at least
   * one finite number is treated as an amount column.
   */
  amountColumns?: readonly string[];
  /**
   * Row index holding the grand total. Use null when there is no total row.
   * When omitted, the last row whose string cell matches a total label
   * (`合计`, `总计`, `total`, ...) is used.
   */
  totalRowIndex?: number | null;
  totalRowLabels?: readonly string[];
  /**
   * Tolerance passed to NumericScaler.verifyConservation. The default is
   * large enough to absorb cent rounding for core-generated scale factors.
   */
  tolerance?: number;
}

/**
 * Scaled rows ready to send to an external model. The raw baseline is kept in
 * a private WeakMap keyed by this object so sensitive original amounts do not
 * travel with the payload.
 */
export interface ScaledFinanceTable {
  rows: FinanceTableRow[];
  amountColumns: string[];
  totalRowIndex: number | null;
  tolerance: number;
}

/**
 * Optional explicit raw baseline for callers that had to clone/serialize the
 * scaled table and therefore lost the in-process WeakMap entry.
 */
export interface FinanceTableRehydrationBaseline {
  rawRows: readonly FinanceTableRow[];
  amountColumns: readonly string[];
  totalRowIndex: number | null;
  tolerance?: number;
}

export interface FinanceTableRehydrationResult {
  rows: FinanceTableRow[];
  conservation: Record<string, ConservationResult>;
  valid: boolean;
  tolerance: number;
  amountColumns: string[];
  totalRowIndex: number | null;
}

interface BaselineMemory {
  rawRows: FinanceTableRow[];
  amountColumns: string[];
  totalRowIndex: number | null;
  tolerance: number;
}

const baselines = new WeakMap<ScaledFinanceTable, BaselineMemory>();
const DEFAULT_TOTAL_ROW_LABELS = ['合计', '总计', '总合计', 'grand total', 'total', 'totals'];
const MINIMUM_TOLERANCE = 0.01;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function cloneRow(row: FinanceTableRow): FinanceTableRow {
  return { ...row };
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

function normalizeLabel(value: string): string {
  return value
    .trim()
    .replace(/[:：]\s*$/, '')
    .toLowerCase();
}

function matchesTotalLabel(
  row: FinanceTableRow,
  labels: ReadonlySet<string>,
): boolean {
  for (const value of Object.values(row)) {
    if (typeof value === 'string' && labels.has(normalizeLabel(value))) {
      return true;
    }
  }
  return false;
}

function detectNumericColumns(rows: readonly FinanceTableRow[]): string[] {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const [column, value] of Object.entries(row)) {
      if (isFiniteNumber(value) && !seen.has(column)) {
        seen.add(column);
        columns.push(column);
      }
    }
  }
  return columns;
}

function resolveAmountColumns(
  rows: readonly FinanceTableRow[],
  requested: readonly string[] | undefined,
): string[] {
  const columns = requested === undefined ? detectNumericColumns(rows) : [...new Set(requested)];
  if (columns.length === 0) {
    throw new Error('No numeric amount columns were found in the finance table');
  }
  for (const column of columns) {
    if (typeof column !== 'string' || column.length === 0) {
      throw new TypeError('Amount column names must be non-empty strings');
    }
    const hasNumericValue = rows.some((row) => isFiniteNumber(row[column]));
    if (!hasNumericValue) {
      throw new Error(`Amount column "${column}" has no numeric values`);
    }
  }
  return columns;
}

function resolveTotalRowIndex(
  rows: readonly FinanceTableRow[],
  options: FinanceTableScaleOptions,
): number | null {
  if (options.totalRowIndex !== undefined) {
    const index = options.totalRowIndex;
    if (index === null) {
      return null;
    }
    if (!Number.isInteger(index) || index < 0 || index >= rows.length) {
      throw new RangeError('totalRowIndex must point to an existing row or be null');
    }
    return index;
  }

  const labels = options.totalRowLabels ?? DEFAULT_TOTAL_ROW_LABELS;
  const normalizedLabels = new Set(labels.map(normalizeLabel));
  let detected: number | null = null;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row !== undefined && matchesTotalLabel(row, normalizedLabels)) {
      detected = index;
    }
  }
  return detected;
}

function resolveTolerance(
  options: FinanceTableScaleOptions,
  rowCount: number,
  totalRowIndex: number | null,
  context: ScaleContext,
): number {
  if (options.tolerance !== undefined) {
    if (!Number.isFinite(options.tolerance) || options.tolerance < 0) {
      throw new RangeError('tolerance must be a finite non-negative number');
    }
    return options.tolerance;
  }

  const detailRowCount = Math.max(0, rowCount - (totalRowIndex === null ? 0 : 1));
  // Each scaling direction rounds to at most half a unit in the last decimal.
  // Account for both roundings and for the total row when deriving a default.
  const halfUnit = 0.5 * 10 ** -context.decimals;
  const factor = Math.abs(context.factor) > 1e-12 ? Math.abs(context.factor) : 1;
  const perCellError = halfUnit / factor + halfUnit;
  return Math.max(
    MINIMUM_TOLERANCE,
    perCellError * (detailRowCount + 1) * 1.05,
  );
}

/**
 * Scales every numeric cell in the selected amount columns by one shared
 * ScaleContext. Text and non-amount numeric cells are left untouched.
 */
export function scaleFinanceTableValues(
  rows: readonly FinanceTableRow[],
  scaler: NumericScaler,
  context: ScaleContext,
  options: FinanceTableScaleOptions = {},
): ScaledFinanceTable {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('rows must contain at least one finance-table row');
  }

  const amountColumns = resolveAmountColumns(rows, options.amountColumns);
  const totalRowIndex = resolveTotalRowIndex(rows, options);
  const tolerance = resolveTolerance(options, rows.length, totalRowIndex, context);
  const rawRows = rows.map(cloneRow);
  const scaledRows = rows.map((row) => {
    const copy = cloneRow(row);
    for (const column of amountColumns) {
      const value = copy[column];
      if (isFiniteNumber(value)) {
        copy[column] = scaler.scaleForward(value, context);
      }
    }
    return copy;
  });

  const scaledTable: ScaledFinanceTable = {
    rows: scaledRows,
    amountColumns: [...amountColumns],
    totalRowIndex,
    tolerance,
  };

  baselines.set(scaledTable, {
    rawRows,
    amountColumns: [...amountColumns],
    totalRowIndex,
    tolerance,
  });

  return scaledTable;
}

/**
 * Restores amount cells with the inverse scaler and verifies every amount
 * column through NumericScaler.verifyConservation. For a table with an
 * explicit total row, that row is compared with the sum of all detail rows;
 * without one, the raw total is the sum of the raw detail values.
 */
export function rehydrateFinanceTableValues(
  scaledTable: ScaledFinanceTable,
  scaler: NumericScaler,
  context: ScaleContext,
  baseline?: FinanceTableRehydrationBaseline,
): FinanceTableRehydrationResult {
  if (scaledTable === null || typeof scaledTable !== 'object' || !Array.isArray(scaledTable.rows)) {
    throw new TypeError('scaledTable must be the result of scaleFinanceTableValues');
  }

  const memory = baseline === undefined ? baselines.get(scaledTable) : undefined;
  const rawRows = baseline === undefined ? memory?.rawRows : baseline.rawRows;
  if (rawRows === undefined) {
    throw new Error(
      'Raw finance-table baseline is unavailable; pass the original rows as the fourth argument',
    );
  }

  const amountColumns = [
    ...(baseline === undefined ? (memory?.amountColumns ?? scaledTable.amountColumns) : baseline.amountColumns),
  ];
  const totalRowIndex =
    baseline === undefined ? (memory?.totalRowIndex ?? scaledTable.totalRowIndex) : baseline.totalRowIndex;
  const tolerance =
    baseline?.tolerance ??
    memory?.tolerance ??
    scaledTable.tolerance;

  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError('tolerance must be a finite non-negative number');
  }
  if (amountColumns.length === 0) {
    throw new Error('At least one amount column is required for rehydration');
  }

  const rehydratedRows: FinanceTableRow[] = scaledTable.rows.map((row) => {
    const copy = cloneRow(row);
    for (const column of amountColumns) {
      const value = copy[column];
      if (isFiniteNumber(value)) {
        copy[column] = scaler.scaleBackward(value, context);
      }
    }
    return copy;
  });

  let structureValid = scaledTable.rows.length === rawRows.length;
  if (
    totalRowIndex !== null &&
    (totalRowIndex < 0 ||
      totalRowIndex >= rawRows.length ||
      totalRowIndex >= rehydratedRows.length)
  ) {
    structureValid = false;
  }

  const rawChecks: Record<string, ConservationResult> = {};
  for (const column of amountColumns) {
    const rawItems: number[] = [];
    const restoredItems: number[] = [];

    for (let index = 0; index < rawRows.length; index += 1) {
      if (index === totalRowIndex) {
        continue;
      }
      const rawValue = rawRows[index]?.[column];
      if (!isFiniteNumber(rawValue)) {
        continue;
      }
      rawItems.push(rawValue);

      const restoredValue = rehydratedRows[index]?.[column];
      if (isFiniteNumber(restoredValue)) {
        restoredItems.push(restoredValue);
      } else {
        structureValid = false;
      }
    }

    let rawTotalValue: number | undefined;
    let restoredTotalValue: number | undefined;
    if (totalRowIndex !== null) {
      const rawTotalCell = rawRows[totalRowIndex]?.[column];
      const restoredTotalCell = rehydratedRows[totalRowIndex]?.[column];
      if (isFiniteNumber(rawTotalCell)) {
        rawTotalValue = rawTotalCell;
      } else {
        structureValid = false;
      }
      if (isFiniteNumber(restoredTotalCell)) {
        restoredTotalValue = restoredTotalCell;
      } else {
        structureValid = false;
      }
    }

    rawChecks[column] = scaler.verifyConservation(
      rawItems,
      rawTotalValue ?? sum(rawItems),
      restoredItems,
      restoredTotalValue ?? sum(restoredItems),
      tolerance,
    );
  }

  const conservation: Record<string, ConservationResult> = {};
  let valid = structureValid;
  for (const column of amountColumns) {
    const check = rawChecks[column];
    if (check === undefined) {
      continue;
    }
    const effectiveCheck = structureValid ? check : { ...check, valid: false };
    conservation[column] = effectiveCheck;
    valid = valid && effectiveCheck.valid;
  }

  return {
    rows: rehydratedRows,
    conservation,
    valid,
    tolerance,
    amountColumns,
    totalRowIndex,
  };
}
