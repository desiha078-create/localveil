import { randomInt } from 'node:crypto';

/**
 * Parameters used to obfuscate and restore a financial value.
 * `factor` is never 1.0; `decimals` is the rounding precision of both
 * directions of scaling.
 */
export interface ScaleContext {
  readonly factor: number;
  readonly decimals: number;
}

/**
 * Result of checking that scaled-then-restored line items still sum to the
 * restored total, and that the raw input was internally consistent.
 */
export interface ConservationResult {
  readonly valid: boolean;
  readonly tolerance: number;
  readonly itemCountMatches: boolean;
  readonly rawItemsSum: number;
  readonly rawTotal: number;
  readonly rawError: number;
  readonly rehydratedItemsSum: number;
  readonly rehydratedTotal: number;
  readonly rehydratedError: number;
}

export interface NumericScaler {
  createContext(decimals?: number): ScaleContext;
  scaleForward(rawValue: number, context: ScaleContext): number;
  scaleBackward(scaledValue: number, context: ScaleContext): number;
  verifyConservation(
    rawItems: readonly number[],
    rawTotal: number,
    rehydratedItems: readonly number[],
    rehydratedTotal: number,
    tolerance?: number,
  ): ConservationResult;
}

const MAX_DECIMALS = 10;
const GENERATION_SCALE = 1_000_000;
const COMPARISON_SLACK = 1e-9;

function assertFiniteNumber(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function assertDecimals(decimals: number): void {
  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_DECIMALS
  ) {
    throw new RangeError(`decimals must be an integer between 0 and ${MAX_DECIMALS}`);
  }
}

function assertContext(context: ScaleContext): void {
  assertFiniteNumber(context.factor, 'context.factor');
  if (context.factor <= 0) {
    throw new RangeError('context.factor must be greater than zero');
  }
  assertDecimals(context.decimals);
}

function assertSeries(values: readonly number[], name: string): void {
  if (!Array.isArray(values)) {
    throw new TypeError(`${name} must be an array of finite numbers`);
  }
  for (const value of values) {
    assertFiniteNumber(value, name);
  }
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

/**
 * Rounds half away from zero while compensating for the binary representation
 * error that makes values such as 1.005 appear just below the midpoint.
 */
function roundToDecimals(value: number, decimals: number): number {
  const power = 10 ** decimals;
  const shifted = value * power;
  const corrective = Math.sign(shifted) * Number.EPSILON * Math.max(1, Math.abs(shifted));
  const rounded = Math.sign(shifted + corrective) * Math.round(Math.abs(shifted + corrective));
  const result = rounded / power;
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Financial scaler that keeps amounts numerically useful to the model while
 * ensuring they cannot be treated as the real ledger values.
 */
export class FinancialNumericScaler implements NumericScaler {
  /**
   * Picks a uniformly random factor from [0.37, 0.89] or [1.13, 2.83].
   * Both ranges exclude 1.0 by construction.
   */
  createContext(decimals = 2): ScaleContext {
    assertDecimals(decimals);

    const chooseDiscount = randomInt(0, 2) === 0;
    const millionths = chooseDiscount
      ? randomInt(370_000, 890_001)
      : randomInt(1_130_000, 2_830_001);
    const factor = millionths / GENERATION_SCALE;

    // Defensive only: the sampled ranges cannot produce 1.0.
    if (factor === 1) {
      throw new Error('Scaler generated an invalid factor of 1.0');
    }

    return Object.freeze({ factor, decimals });
  }

  scaleForward(rawValue: number, context: ScaleContext): number {
    assertContext(context);
    assertFiniteNumber(rawValue, 'rawValue');
    return roundToDecimals(rawValue * context.factor, context.decimals);
  }

  scaleBackward(scaledValue: number, context: ScaleContext): number {
    assertContext(context);
    assertFiniteNumber(scaledValue, 'scaledValue');
    return roundToDecimals(scaledValue / context.factor, context.decimals);
  }

  verifyConservation(
    rawItems: readonly number[],
    rawTotal: number,
    rehydratedItems: readonly number[],
    rehydratedTotal: number,
    tolerance = 0.01,
  ): ConservationResult {
    assertSeries(rawItems, 'rawItems');
    assertSeries(rehydratedItems, 'rehydratedItems');
    assertFiniteNumber(rawTotal, 'rawTotal');
    assertFiniteNumber(rehydratedTotal, 'rehydratedTotal');
    assertFiniteNumber(tolerance, 'tolerance');
    if (tolerance < 0) {
      throw new RangeError('tolerance must be non-negative');
    }

    const rawItemsSum = sum(rawItems);
    const rawError = Math.abs(rawItemsSum - rawTotal);
    const rehydratedItemsSum = sum(rehydratedItems);
    const rehydratedError = Math.abs(rehydratedItemsSum - rehydratedTotal);
    const itemCountMatches = rawItems.length === rehydratedItems.length;
    const allowedError = tolerance + COMPARISON_SLACK;

    return {
      valid:
        itemCountMatches &&
        rawError <= allowedError &&
        rehydratedError <= allowedError,
      tolerance,
      itemCountMatches,
      rawItemsSum,
      rawTotal,
      rawError,
      rehydratedItemsSum,
      rehydratedTotal,
      rehydratedError,
    };
  }
}
