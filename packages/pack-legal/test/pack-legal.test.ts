import assert from 'node:assert/strict';
import test from 'node:test';

import {
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
} from '@localveil/core';

import {
  createLegalPack,
  legalPack,
  redactLegalText,
  rehydrateLegalText,
} from '../src/index.js';

test('contract party names stay on the same placeholder even when generic rules start earlier', () => {
  const caseId = 'case-legal-contract';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const companyA = '北京星河科技有限公司';
  const companyB = '上海云帆贸易有限公司';
  const targetCompany = '深圳前海示例科技有限公司';
  const person = '张伟';
  const pack = createLegalPack({
    partyNames: [companyA, companyB, targetCompany, person],
  });
  const rawContract = [
    `甲方：${companyA}`,
    `乙方：${companyB}`,
    `标的公司：${targetCompany}`,
    `法定代表人：${person}（身份证号：110101199003071234）`,
    '统一社会信用代码：91350100M000100Y43',
    `关于${companyA}与${companyB}的付款安排如下：`,
    `${companyA}向${companyB}支付合同价款人民币壹佰万元整（￥1,000,000.00），另付违约金人民币50,000元。`,
    `${companyB}确认：由${companyA}承担质量保证责任。`,
  ].join('\n');

  const { safeText, matches } = redactLegalText(
    rawContract,
    vault,
    caseId,
    pack,
  );

  assert.ok(safeText.includes(`甲方：[ORG_A]`));
  assert.ok(safeText.includes(`乙方：[ORG_B]`));
  assert.ok(safeText.includes('标的公司：[ORG_C]'));
  // "关于" is not swallowed by the generic organisation suffix rule: the
  // explicit company rule has higher priority and claims the exact name.
  assert.ok(safeText.includes('关于[ORG_A]与[ORG_B]的付款安排如下：'));
  assert.ok(safeText.includes(`法定代表人：[PERSON_A]`));
  assert.ok(safeText.includes('[AMOUNT_1]'));
  assert.ok(safeText.includes('[AMOUNT_2]'));
  assert.ok(safeText.includes('[AMOUNT_3]'));

  const companyAMatches = matches.filter(
    (match) => match.original === companyA,
  );
  const companyBMatches = matches.filter(
    (match) => match.original === companyB,
  );
  assert.equal(companyAMatches.length, 4);
  assert.equal(companyBMatches.length, 4);
  assert.deepEqual(
    new Set(companyAMatches.map((match) => match.placeholder)),
    new Set(['[ORG_A]']),
  );
  assert.deepEqual(
    new Set(companyBMatches.map((match) => match.placeholder)),
    new Set(['[ORG_B]']),
  );
  assert.equal(
    matches.find((match) => match.original === targetCompany)?.placeholder,
    '[ORG_C]',
  );
  assert.equal(
    matches.find((match) => match.original === person)?.placeholder,
    '[PERSON_A]',
  );

  for (const original of [
    companyA,
    companyB,
    targetCompany,
    person,
    '110101199003071234',
    '91350100M000100Y43',
    '人民币壹佰万元整',
    '￥1,000,000.00',
    '人民币50,000元',
  ]) {
    assert.equal(
      safeText.includes(original),
      false,
      `${original} should not remain in safeText`,
    );
  }
  // Role labels are not organisations and must remain readable.
  assert.ok(safeText.includes('标的公司：[ORG_C]'));

  assert.equal(gate.verifyOutbound(safeText, vault, pack).passed, true);
  assert.equal(rehydrateLegalText(safeText, vault, caseId), rawContract);
});

test('raw resident IDs and Unified Social Credit Codes are blocked by the gate', () => {
  const gate = new ZeroLeakInvariantGate();
  const vault = new InMemoryVaultStore();
  const idNumber = '110101199003071234';
  const creditCode = '91350100M000100Y43';
  const rawOutbound = `身份证号：${idNumber}；统一社会信用代码：${creditCode}。`;

  const verdict = gate.verifyOutbound(rawOutbound, vault, legalPack);

  assert.equal(verdict.passed, false);
  const patternViolations = verdict.violations.filter(
    (violation) => violation.code === 'FORBIDDEN_LEAK_PATTERN',
  );
  assert.ok(patternViolations.length >= 2);
  assert.ok(
    patternViolations.some((violation) => violation.snippet.includes('*')),
  );
  assert.equal(JSON.stringify(verdict).includes(idNumber), false);
  assert.equal(JSON.stringify(verdict).includes(creditCode), false);
});

test('generic suffix rules cover companies, partnerships and research institutes without partyNames', () => {
  const caseId = 'case-legal-generic';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const rawText = [
    '北京星河科技有限公司与上海云帆贸易有限公司、深圳前海创业投资合伙企业（有限合伙）签订协议。',
    '北京智谷人工智能研究院与上海云帆贸易有限公司共同履行。',
    '北京星河科技有限公司再次确认。',
  ].join('\n');

  const { safeText, matches } = redactLegalText(
    rawText,
    vault,
    caseId,
    legalPack,
  );

  const placeholderFor = (original: string): string | undefined =>
    matches.find((match) => match.original === original)?.placeholder;

  assert.equal(placeholderFor('北京星河科技有限公司'), '[ORG_A]');
  assert.equal(placeholderFor('上海云帆贸易有限公司'), '[ORG_B]');
  assert.equal(
    placeholderFor('深圳前海创业投资合伙企业（有限合伙）'),
    '[ORG_C]',
  );
  assert.equal(placeholderFor('北京智谷人工智能研究院'), '[ORG_D]');
  assert.equal(
    matches.filter((match) => match.original === '上海云帆贸易有限公司').length,
    2,
  );
  assert.equal(safeText.includes('与上海云帆贸易有限公司'), false);
  assert.equal(safeText.includes('与[ORG_B]'), true);
  assert.equal(safeText.includes('、深圳前海创业投资合伙企业（有限合伙）'), false);
  assert.equal(gate.verifyOutbound(safeText, vault, legalPack).passed, true);
  assert.equal(rehydrateLegalText(safeText, vault, caseId), rawText);
});

test('common contract amount expressions are redacted and restored exactly', () => {
  const caseId = 'case-legal-amounts';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const rawText = [
    '合同总价100万元；预付款 RMB 1,234.56；尾款 USD 5,000.00；',
    '保证金￥80,000元；违约金人民币50,000元；',
    '大写：人民币壹佰万元整；另计 €2,000。',
  ].join('\n');

  const { safeText } = redactLegalText(rawText, vault, caseId, legalPack);

  assert.equal(
    safeText,
    [
      '合同总价[AMOUNT_1]；预付款 [AMOUNT_2]；尾款 [AMOUNT_3]；',
      '保证金[AMOUNT_4]；违约金[AMOUNT_5]；',
      '大写：[AMOUNT_6]；另计 [AMOUNT_7]。',
    ].join('\n'),
  );
  assert.equal(gate.verifyOutbound(safeText, vault, legalPack).passed, true);
  assert.equal(rehydrateLegalText(safeText, vault, caseId), rawText);
});
