import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';

import {
  FinancialNumericScaler,
  type ScaleContext,
} from '../src/index.js';

test('createContext never produces 1.0 and stays inside the configured ranges', () => {
  const scaler = new FinancialNumericScaler();
  const factors = new Set<number>();

  for (let sample = 0; sample < 300; sample += 1) {
    const context = scaler.createContext();
    assert.notEqual(context.factor, 1);
    assert.equal(context.decimals, 2);
    assert.ok(
      (context.factor >= 0.37 && context.factor <= 0.89) ||
        (context.factor >= 1.13 && context.factor <= 2.83),
      `factor ${context.factor} must be inside [0.37, 0.89] or [1.13, 2.83]`,
    );
    factors.add(context.factor);
  }

  assert.ok(factors.size > 1, 'factors should be random, not a constant');
  assert.equal(scaler.createContext(4).decimals, 4);
  assert.throws(() => scaler.createContext(11), /between 0 and 10/);
  assert.throws(() => scaler.createContext(1.5), /integer/);
});

test('scaleForward and scaleBackward round floating-point noise deterministically', () => {
  const scaler = new FinancialNumericScaler();
  const multiply = { factor: 1.13, decimals: 2 };
  const identity = { factor: 1, decimals: 2 };

  assert.equal(scaler.scaleForward(100, multiply), 113);
  assert.equal(scaler.scaleBackward(113, multiply), 100);
  assert.equal(scaler.scaleForward(0.1 + 0.2, identity), 0.3);
  assert.equal(scaler.scaleForward(1.005, identity), 1.01);
  assert.equal(scaler.scaleForward(-1.005, identity), -1.01);
  assert.equal(scaler.scaleBackward(-1.005, identity), -1.01);
  assert.equal(scaler.scaleForward(12.345, { factor: 1, decimals: 2 }), 12.35);
  assert.equal(scaler.scaleForward(12.344, { factor: 1, decimals: 2 }), 12.34);
  assert.equal(scaler.scaleBackward(0, multiply), 0);
});

test('50 randomized financial groups conserve items and total after scaling round trips', () => {
  const scaler = new FinancialNumericScaler();
  const tolerance = 0.5;

  for (let group = 0; group < 50; group += 1) {
    const context = scaler.createContext();
    const itemCount = 3 + randomInt(0, 8);
    const rawCents = Array.from({ length: itemCount }, () =>
      randomInt(1, 1_000_000),
    );
    const rawItems = rawCents.map((cents) => cents / 100);
    const rawTotal =
      rawCents.reduce((total, cents) => total + cents, 0) / 100;

    // Simulate the external model receiving only scaled numbers.
    const scaledItems = rawItems.map((value) =>
      scaler.scaleForward(value, context),
    );
    const scaledTotal = scaler.scaleForward(rawTotal, context);

    // Simulate the model returning scaled numbers, which are then restored.
    const rehydratedItems = scaledItems.map((value) =>
      scaler.scaleBackward(value, context),
    );
    const rehydratedTotal = scaler.scaleBackward(scaledTotal, context);

    const conserved = scaler.verifyConservation(
      rawItems,
      rawTotal,
      rehydratedItems,
      rehydratedTotal,
      tolerance,
    );
    assert.equal(
      conserved.valid,
      true,
      `group ${group} (factor ${context.factor}) failed: ${JSON.stringify(conserved)}`,
    );
    assert.equal(conserved.itemCountMatches, true);
    assert.ok(conserved.rawError <= tolerance);
    assert.ok(conserved.rehydratedError <= tolerance);

    // A deliberately biased line item must be rejected.
    const biasedItems = [...rehydratedItems];
    biasedItems[0] = (biasedItems[0] ?? 0) + 10;
    assert.equal(
      scaler.verifyConservation(
        rawItems,
        rawTotal,
        biasedItems,
        rehydratedTotal,
        tolerance,
      ).valid,
      false,
      `group ${group}: a +10 item bias must fail conservation`,
    );

    // A deliberately biased total must also be rejected.
    assert.equal(
      scaler.verifyConservation(
        rawItems,
        rawTotal,
        rehydratedItems,
        rehydratedTotal + 10,
        tolerance,
      ).valid,
      false,
      `group ${group}: a +10 total bias must fail conservation`,
    );
  }
});

test('verifyConservation rejects inconsistent raw inputs and item-count mismatches', () => {
  const scaler = new FinancialNumericScaler();
  const context: ScaleContext = { factor: 0.5, decimals: 2 };

  const rawItems = [10, 20, 30];
  const rawTotal = 60;
  const restoredItems = rawItems.map((value) =>
    scaler.scaleBackward(scaler.scaleForward(value, context), context),
  );
  const restoredTotal = scaler.scaleBackward(
    scaler.scaleForward(rawTotal, context),
    context,
  );

  assert.equal(
    scaler.verifyConservation(
      rawItems,
      rawTotal,
      restoredItems,
      restoredTotal,
      0.01,
    ).valid,
    true,
  );

  const badRaw = scaler.verifyConservation(
    rawItems,
    rawTotal + 5,
    restoredItems,
    restoredTotal,
    0.01,
  );
  assert.equal(badRaw.valid, false);
  assert.equal(badRaw.rawError, 5);

  const wrongCount = scaler.verifyConservation(
    rawItems,
    rawTotal,
    restoredItems.slice(0, 2),
    restoredTotal,
    0.01,
  );
  assert.equal(wrongCount.valid, false);
  assert.equal(wrongCount.itemCountMatches, false);

  assert.throws(
    () => scaler.scaleForward(Number.NaN, context),
    /finite number/,
  );
  assert.throws(
    () => scaler.scaleForward(10, { factor: 0, decimals: 2 }),
    /greater than zero/,
  );
  assert.throws(
    () => scaler.verifyConservation(rawItems, rawTotal, restoredItems, restoredTotal, -1),
    /non-negative/,
  );
});
