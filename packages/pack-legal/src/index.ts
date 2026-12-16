import {
  redactText,
  rehydrateText,
  type EntityCategory,
  type PolicyPack,
  type PolicyRule,
  type RedactTextResult,
  type VaultStore,
} from '@localveil/core';

export interface LegalPackOptions {
  /**
   * Explicit full names of contracting parties (organisations and/or natural
   * persons). These are matched exactly and given higher priority than the
   * generic organisation suffix pattern, so a company listed here always gets
   * one stable placeholder even when it appears inside another phrase.
   */
  partyNames?: readonly string[];
}

interface RuleDefinition {
  id: string;
  category: EntityCategory;
  pattern: RegExp;
  description: string;
}

const RESIDENT_ID_PATTERN = /(?<!\d)[1-9]\d{16}[\dXx](?!\d)/g;
const CREDIT_CODE_PATTERN =
  /(?<![0-9A-Za-z])[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}(?![0-9A-Za-z])/gi;

const ORG_SUFFIX_SOURCE = [
  String.raw`合伙企业（有限合伙）`,
  String.raw`合伙企业\(有限合伙\)`,
  String.raw`股份有限公司`,
  String.raw`有限责任公司`,
  String.raw`有限公司`,
  String.raw`合伙企业`,
  String.raw`律师事务所`,
  String.raw`会计师事务所`,
  String.raw`研究院`,
  String.raw`研究所`,
  String.raw`基金会`,
  String.raw`社会团体`,
  String.raw`事业单位`,
  String.raw`集团(?!股份有限公司|有限公司|有限责任公司|公司)`,
  String.raw`银行(?!股份有限公司|有限公司|有限责任公司|公司)`,
  String.raw`公司`,
].join('|');

// Characters that can legally precede a Chinese organisation name in prose or
// table text. Function words are included so they are not swallowed as part of
// the name; the start filter below stops them from beginning a match.
const ORG_BOUNDARY_CHARS = String.raw`：:，,。；;、（）()【】\[\]{}"'“”‘’/\s|与及和由向对在从将被为经的了并或等是且`;
const ORG_FORBIDDEN_START = String.raw`(?!(?:标的公司|目标公司|项目公司|上市公司|关联公司|上述公司|一家公司|这家公司|本公司|该公司|贵公司|我公司|总公司|分公司|母公司|子公司|合同公司|协议公司|[本公司该各此其我贵甲乙丙丁双买卖供需子母总每某与及由向对在从将被为经的了并且或等是]))`;

const AMOUNT_UNIT_SOURCE =
  String.raw`(?:万元|亿元|元|美元|欧元|港元|港币|USD|CNY|RMB|EUR|HKD)`;
const AMOUNT_PREFIX_SOURCE =
  String.raw`(?:人民币|RMB|CNY|美元|USD|欧元|EUR|港币|港元|HKD|US\$|HK\$|￥|¥|\$|€)`;

const CURRENCY_AMOUNT_PATTERN = new RegExp(
  String.raw`${AMOUNT_PREFIX_SOURCE}\s*\d[\d,]*(?:\.\d+)?\s*${AMOUNT_UNIT_SOURCE}?`,
  'gi',
);
const UNIT_AMOUNT_PATTERN = new RegExp(
  String.raw`(?<![\d.,])\d[\d,]*(?:\.\d+)?\s*${AMOUNT_UNIT_SOURCE}`,
  'gi',
);
const CHINESE_UPPERCASE_AMOUNT_PATTERN = new RegExp(
  String.raw`(?:${AMOUNT_PREFIX_SOURCE})?\s*[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]{2,}[圆元角分整正]*`,
  'gi',
);

const ORGIFIER_HINT =
  /(?:公司|合伙企业|律师事务所|会计师事务所|研究院|研究所|基金会|社会团体|事业单位|集团|银行|\b(?:Ltd\.?|Limited|Inc\.?|LLC|Corp\.?|Corporation|GmbH)\b)/i;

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

function normalizePartyNames(partyNames: readonly string[] | undefined): string[] {
  if (partyNames === undefined) {
    return [];
  }
  if (!Array.isArray(partyNames)) {
    throw new TypeError('partyNames must be an array of strings');
  }

  const unique = new Set<string>();
  for (const name of partyNames) {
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

function looksLikeOrganisation(name: string): boolean {
  return ORGIFIER_HINT.test(name);
}

function createPartyRule(
  id: string,
  category: EntityCategory,
  names: readonly string[],
  description: string,
): PolicyRule | undefined {
  if (names.length === 0) {
    return undefined;
  }
  const alternation = [...names]
    .sort((left, right) => right.length - left.length || left.localeCompare(right))
    .map(escapeRegExp)
    .join('|');
  return {
    id,
    category,
    priority: 1_000,
    pattern: new RegExp(String.raw`(?:${alternation})`, 'g'),
    description,
  };
}

function createPartyRules(
  partyNames: readonly string[] | undefined,
): PolicyRule[] {
  const names = normalizePartyNames(partyNames);
  const organisationNames = names.filter(looksLikeOrganisation);
  const personNames = names.filter((name) => !looksLikeOrganisation(name));

  const rules: PolicyRule[] = [];
  const organisationRule = createPartyRule(
    'legal-explicit-party-org',
    'ORG',
    organisationNames,
    'Explicitly named organisation party',
  );
  if (organisationRule !== undefined) {
    rules.push(organisationRule);
  }
  const personRule = createPartyRule(
    'legal-explicit-party-person',
    'PERSON',
    personNames,
    'Explicitly named natural-person party',
  );
  if (personRule !== undefined) {
    rules.push(personRule);
  }
  return rules;
}

function defaultRuleDefinitions(): RuleDefinition[] {
  return [
    {
      id: 'legal-resident-id',
      category: 'GOV_ID',
      pattern: clonePattern(RESIDENT_ID_PATTERN),
      description: 'Mainland China 18-character resident identity number',
    },
    {
      id: 'legal-uscc',
      category: 'GOV_ID',
      pattern: clonePattern(CREDIT_CODE_PATTERN),
      description: '18-character Unified Social Credit Code',
    },
    {
      id: 'legal-org-name',
      category: 'ORG',
      pattern: createOrgNamePattern(),
      description:
        'Chinese enterprise or institution name ending in a legal-form suffix',
    },
    {
      id: 'legal-amount-currency-prefixed',
      category: 'AMOUNT',
      pattern: clonePattern(CURRENCY_AMOUNT_PATTERN),
      description: 'Contract amount with a currency prefix',
    },
    {
      id: 'legal-amount-unit-suffixed',
      category: 'AMOUNT',
      pattern: clonePattern(UNIT_AMOUNT_PATTERN),
      description: 'Contract amount with a currency or yuan unit suffix',
    },
    {
      id: 'legal-amount-chinese-uppercase',
      category: 'AMOUNT',
      pattern: clonePattern(CHINESE_UPPERCASE_AMOUNT_PATTERN),
      description: 'Contract amount written in Chinese uppercase numerals',
    },
  ];
}

/**
 * Creates a fresh legal policy pack. Explicit party names are matched exactly
 * with high priority; all other organisation names are found by their Chinese
 * legal-form suffix.
 */
export function createLegalPack(options: LegalPackOptions = {}): PolicyPack {
  const rules: PolicyRule[] = defaultRuleDefinitions();
  const partyRules = createPartyRules(options.partyNames);
  rules.push(...partyRules);

  return {
    id: 'localveil.pack.legal',
    name: 'LocalVeil Legal Pack',
    kind: 'legal',
    description:
      'Resident IDs, Unified Social Credit Codes, Chinese organisation names, contract amounts and explicitly listed party names.',
    rules,
    forbiddenLeakPatterns: rules.map((rule) => clonePattern(rule.pattern)),
  };
}

export const legalPack: PolicyPack = createLegalPack();
export const LEGAL_PACK = legalPack;

/**
 * Convenience wrapper around core redaction using the legal pack (or a pack
 * created earlier with explicit party names).
 */
export function redactLegalText(
  rawText: string,
  vault: VaultStore,
  caseId: string,
  pack: PolicyPack = legalPack,
): RedactTextResult {
  return redactText(rawText, pack, vault, caseId);
}

/**
 * Restores complete placeholders produced by {@link redactLegalText}.
 */
export function rehydrateLegalText(
  text: string,
  vault: VaultStore,
  caseId: string,
): string {
  return rehydrateText(text, vault, caseId);
}
