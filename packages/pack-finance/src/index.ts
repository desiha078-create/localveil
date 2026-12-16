import {
  redactText,
  rehydrateText,
  type EntityCategory,
  type PolicyPack,
  type PolicyRule,
  type RedactTextResult,
  type VaultStore,
} from '@localveil/core';

export * from './table.js';

export interface FinancePackOptions {
  /**
   * Optional explicit supplier or counterparty names. These receive high
   * priority so they win over the generic organisation suffix pattern.
   */
  supplierNames?: readonly string[];
}

interface RuleDefinition {
  id: string;
  category: EntityCategory;
  pattern: RegExp;
  description: string;
}

const BANK_ACCOUNT_PATTERN =
  /(?<!\d)(?:\d{12,32}|\d{4}(?:[ -]\d{4}){2,7}(?:[ -]\d{1,4})?)(?!\d)/g;

// Mainland enterprise taxpayer identifiers are 15, 18 or 20 characters from
// the Unified Social Credit Code alphabet and contain at least one letter.
// Purely numeric identifiers are already claimed by the account rule above.
const TAXPAYER_ID_PATTERN =
  /(?<![0-9A-Za-z])(?=[0-9A-HJ-NPQRTUWXY]*[A-HJ-NPQRTUWXY])[0-9A-HJ-NPQRTUWXY]{15,20}(?![0-9A-Za-z])/g;

const ORG_SUFFIX_SOURCE = [
  String.raw`合伙企业（有限合伙）`,
  String.raw`合伙企业\(有限合伙\)`,
  String.raw`股份有限公司`,
  String.raw`有限责任公司`,
  String.raw`有限公司`,
  String.raw`合伙企业`,
  String.raw`集团(?!股份有限公司|有限公司|有限责任公司|公司)`,
  String.raw`公司`,
].join('|');

const ORG_BOUNDARY_CHARS = String.raw`：:，,。；;、（）()【】\[\]{}"'“”‘’/\s|与及和由向对在从将被为经的了并或等是且`;
const ORG_FORBIDDEN_START = String.raw`(?!(?:标的公司|目标公司|项目公司|上市公司|关联公司|上述公司|一家公司|这家公司|本公司|该公司|贵公司|我公司|总公司|分公司|母公司|子公司|合同公司|协议公司|[本公司该各此其我贵甲乙丙丁双买卖供需子母总每某与及由向对在从将被为经的了并且或等是]))`;

function createOrgNamePattern(): RegExp {
  const source = String.raw`(?:^|(?<=[${ORG_BOUNDARY_CHARS}]))${ORG_FORBIDDEN_START}[\u4e00-\u9fff0-9·（）()]{2,40}?(?:${ORG_SUFFIX_SOURCE})`;
  return new RegExp(source, 'g');
}

function clonePattern(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSupplierNames(
  supplierNames: readonly string[] | undefined,
): string[] {
  if (supplierNames === undefined) {
    return [];
  }
  if (!Array.isArray(supplierNames)) {
    throw new TypeError('supplierNames must be an array of strings');
  }

  const unique = new Set<string>();
  for (const name of supplierNames) {
    if (typeof name !== 'string') {
      continue;
    }
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      unique.add(trimmed);
    }
  }
  return [...unique].sort(
    (left, right) => right.length - left.length || left.localeCompare(right),
  );
}

function defaultRuleDefinitions(): RuleDefinition[] {
  return [
    {
      id: 'finance-bank-or-corporate-account',
      category: 'ACCOUNT',
      pattern: clonePattern(BANK_ACCOUNT_PATTERN),
      description:
        'Bank card or corporate account number (12-32 digits, with optional 4-digit groups)',
    },
    {
      id: 'finance-taxpayer-id',
      category: 'GOV_ID',
      pattern: clonePattern(TAXPAYER_ID_PATTERN),
      description: 'Enterprise taxpayer identification number',
    },
    {
      id: 'finance-org-name',
      category: 'ORG',
      pattern: createOrgNamePattern(),
      description: 'Enterprise or supplier name with a Chinese legal-form suffix',
    },
  ];
}

function supplierRule(
  supplierNames: readonly string[] | undefined,
): PolicyRule | undefined {
  const names = normalizeSupplierNames(supplierNames);
  if (names.length === 0) {
    return undefined;
  }
  const alternation = names.map(escapeRegExp).join('|');
  return {
    id: 'finance-explicit-supplier',
    category: 'ORG',
    priority: 1_000,
    pattern: new RegExp(String.raw`(?:${alternation})`, 'g'),
    description: 'Explicitly named supplier or counterparty',
  };
}

/**
 * Creates a fresh finance policy pack. `supplierNames` adds exact, high-priority
 * supplier names on top of the generic legal-form suffix detection.
 */
export function createFinancePack(options: FinancePackOptions = {}): PolicyPack {
  const rules: PolicyRule[] = defaultRuleDefinitions();
  const explicitSuppliers = supplierRule(options.supplierNames);
  if (explicitSuppliers !== undefined) {
    rules.push(explicitSuppliers);
  }

  return {
    id: 'localveil.pack.finance',
    name: 'LocalVeil Finance Pack',
    kind: 'finance',
    description:
      'Bank and corporate accounts, taxpayer identifiers and enterprise/supplier names. Pair with the exported table helpers to scale and conserve financial amounts.',
    rules,
    forbiddenLeakPatterns: rules.map((rule) => clonePattern(rule.pattern)),
  };
}

export const financePack: PolicyPack = createFinancePack();
export const FINANCE_PACK = financePack;

/**
 * Convenience wrapper around core redaction using the finance pack (or a pack
 * created earlier with explicit supplier names).
 */
export function redactFinanceText(
  rawText: string,
  vault: VaultStore,
  caseId: string,
  pack: PolicyPack = financePack,
): RedactTextResult {
  return redactText(rawText, pack, vault, caseId);
}

/**
 * Restores complete placeholders produced by {@link redactFinanceText}.
 */
export function rehydrateFinanceText(
  text: string,
  vault: VaultStore,
  caseId: string,
): string {
  return rehydrateText(text, vault, caseId);
}
