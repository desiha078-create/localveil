import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FinancialNumericScaler,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
} from '@localveil/core';

import {
  createFinancePack,
  financePack,
  redactFinanceText,
  rehydrateFinanceText,
  rehydrateFinanceTableValues,
  scaleFinanceTableValues,
  type FinanceTableRow,
} from '../src/index.js';

test('bank/corporate accounts, taxpayer IDs and supplier names are redacted and restored', () => {
  const caseId = 'case-finance-text';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const pack = createFinancePack({
    supplierNames: ['北京星河科技有限公司', '上海云帆贸易有限公司'],
  });
  const rawText = [
    '付款账户：6222 0202 0011 2233 445',
    '对公账号：12345678901234567890',
    '纳税人识别号：91350100M000100Y43',
    '供应商：北京星河科技有限公司，收款方上海云帆贸易有限公司。',
  ].join('\n');

  const { safeText, matches } = redactFinanceText(
    rawText,
    vault,
    caseId,
    pack,
  );

  assert.equal(
    safeText,
    [
      '付款账户：[ACCOUNT_1]',
      '对公账号：[ACCOUNT_2]',
      '纳税人识别号：[GOV_ID_1]',
      '供应商：[ORG_A]，收款方[ORG_B]。',
    ].join('\n'),
  );
  assert.ok(
    matches.some(
      (match) =>
        match.category === 'ACCOUNT' && match.placeholder === '[ACCOUNT_1]',
    ),
  );
  for (const sensitive of [
    '6222 0202 0011 2233 445',
    '12345678901234567890',
    '91350100M000100Y43',
    '北京星河科技有限公司',
    '上海云帆贸易有限公司',
  ]) {
    assert.equal(safeText.includes(sensitive), false);
  }
  assert.equal(gate.verifyOutbound(safeText, vault, pack).passed, true);
  assert.equal(rehydrateFinanceText(safeText, vault, caseId), rawText);

  // Default finance pack still catches Chinese organisation suffixes without
  // explicit supplier names.
  const defaultVault = new InMemoryVaultStore();
  const defaultResult = redactFinanceText(
    '供应商：北京星河科技有限公司提供云服务。',
    defaultVault,
    'case-finance-default',
    financePack,
  );
  assert.equal(defaultResult.safeText.includes('北京星河科技有限公司'), false);
  assert.ok(defaultResult.safeText.includes('[ORG_A]'));
  assert.equal(
    rehydrateFinanceText(
      defaultResult.safeText,
      defaultVault,
      'case-finance-default',
    ),
    '供应商：北京星河科技有限公司提供云服务。',
  );
});

test('a multi-row finance table keeps gross margin and restores with valid conservation', () => {
  const scaler = new FinancialNumericScaler();
  const context = scaler.createContext(2);
  const rows: FinanceTableRow[] = [
    {
      item: 'Q1',
      supplier: '北京星河科技有限公司',
      revenue: 125_000,
      cost: 75_000,
      profit: 50_000,
    },
    {
      item: 'Q2',
      supplier: '上海云帆贸易有限公司',
      revenue: 150_000,
      cost: 90_000,
      profit: 60_000,
    },
    { item: '合计', revenue: 275_000, cost: 165_000, profit: 110_000 },
  ];

  const scaled = scaleFinanceTableValues(rows, scaler, context);

  // With three numeric columns and an auto-detected "合计" row, all three are
  // scaled and the total row is included.
  assert.deepEqual(scaled.amountColumns, ['revenue', 'cost', 'profit']);
  assert.equal(scaled.totalRowIndex, 2);
  assert.equal(
    scaled.rows[2]?.revenue,
    scaler.scaleForward(275_000, context),
  );
  assert.equal(rows[0]?.revenue, 125_000, 'input rows must not be mutated');

  const grossMargin = (row: FinanceTableRow | undefined): number => {
    assert.ok(row);
    const revenue = row.revenue;
    const profit = row.profit;
    assert.equal(typeof revenue, 'number');
    assert.equal(typeof profit, 'number');
    return (profit as number) / (revenue as number);
  };

  for (const index of [0, 1, 2]) {
    const rawMargin = grossMargin(rows[index]);
    const scaledMargin = grossMargin(scaled.rows[index]);
    assert.ok(
      Math.abs(scaledMargin - rawMargin) < 1e-6,
      `margin at row ${index} changed from ${rawMargin} to ${scaledMargin}`,
    );
  }

  const rehydrated = rehydrateFinanceTableValues(scaled, scaler, context);

  assert.equal(rehydrated.valid, true);
  assert.equal(rehydrated.tolerance, scaled.tolerance);
  for (const column of ['revenue', 'cost', 'profit']) {
    const check = rehydrated.conservation[column];
    assert.ok(check, `missing conservation check for ${column}`);
    assert.equal(check.valid, true, `${column} conservation failed`);
    assert.equal(check.itemCountMatches, true);
  }

  for (const column of ['revenue', 'cost', 'profit'] as const) {
    for (let index = 0; index < rows.length; index += 1) {
      const rawValue = rows[index]?.[column];
      const restoredValue = rehydrated.rows[index]?.[column];
      assert.equal(typeof rawValue, 'number');
      assert.equal(typeof restoredValue, 'number');
      assert.ok(
        Math.abs((rawValue as number) - (restoredValue as number)) <= 0.05,
        `${column}[${index}] should be restored within rounding tolerance`,
      );
    }
  }

  // An inconsistent AI-like edit after scaling must make conservation fail.
  const firstScaled = scaled.rows[0];
  assert.ok(firstScaled);
  assert.equal(typeof firstScaled.revenue, 'number');
  firstScaled.revenue = (firstScaled.revenue as number) + 100;
  const tampered = rehydrateFinanceTableValues(scaled, scaler, context);
  assert.equal(tampered.valid, false);
  assert.equal(tampered.conservation.revenue?.valid, false);
});

test('amountColumns limits scaling to selected columns and total rows can be disabled', () => {
  const scaler = new FinancialNumericScaler();
  const context = scaler.createContext(2);
  const rows: FinanceTableRow[] = [
    { item: 'A', quantity: 10, unitPrice: 100, amount: 1_000 },
    { item: '合计', quantity: 10, unitPrice: 100, amount: 1_000 },
  ];

  const scaled = scaleFinanceTableValues(rows, scaler, context, {
    amountColumns: ['amount'],
    totalRowIndex: 1,
  });

  assert.deepEqual(scaled.amountColumns, ['amount']);
  assert.equal(scaled.rows[0]?.quantity, 10);
  assert.equal(scaled.rows[0]?.unitPrice, 100);
  assert.equal(scaled.rows[0]?.amount, scaler.scaleForward(1_000, context));
  assert.equal(scaled.rows[1]?.quantity, 10);
  assert.equal(scaled.rows[1]?.unitPrice, 100);
  assert.equal(scaled.rows[1]?.amount, scaler.scaleForward(1_000, context));

  const rehydrated = rehydrateFinanceTableValues(scaled, scaler, context);
  assert.equal(rehydrated.valid, true);
  assert.deepEqual(Object.keys(rehydrated.conservation), ['amount']);
  assert.equal(rehydrated.rows[0]?.quantity, 10);
  assert.equal(rehydrated.rows[0]?.unitPrice, 100);
  assert.ok(Math.abs((rehydrated.rows[0]?.amount as number) - 1_000) <= 0.05);

  const withoutTotal = scaleFinanceTableValues(
    [
      { item: 'A', amount: 100 },
      { item: 'B', amount: 200 },
    ],
    scaler,
    context,
    { amountColumns: ['amount'], totalRowIndex: null },
  );
  assert.equal(withoutTotal.totalRowIndex, null);
  const noTotalRehydrated = rehydrateFinanceTableValues(
    withoutTotal,
    scaler,
    context,
  );
  assert.equal(noTotalRehydrated.valid, true);
});
