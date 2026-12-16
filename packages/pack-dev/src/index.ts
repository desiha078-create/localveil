import {
  redactText,
  rehydrateText,
  type EntityCategory,
  type PolicyPack,
  type PolicyRule,
  type RedactTextResult,
  type VaultStore,
} from '@localveil/core';

interface RuleDefinition {
  id: string;
  category: EntityCategory;
  pattern: RegExp;
  description: string;
}

/**
 * Default development-pack patterns. Every rule is also mirrored into
 * `forbiddenLeakPatterns` so the outbound gate still blocks a value if one of
 * these rules is removed or misses because text was split.
 */
const DEFAULT_RULE_DEFINITIONS: readonly RuleDefinition[] = [
  {
    id: 'dev-openai-style-key',
    category: 'SECRET',
    pattern: /\bsk-[A-Za-z0-9_-]{4,}(?![\w-])/g,
    description: 'OpenAI/Stripe-style sk- API secret',
  },
  {
    id: 'dev-github-token',
    category: 'SECRET',
    pattern:
      /\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{16,})(?![\w-])/g,
    description: 'GitHub classic or fine-grained access token',
  },
  {
    id: 'dev-aws-access-key',
    category: 'SECRET',
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    description: 'AWS access key ID',
  },
  {
    id: 'dev-bearer-jwt',
    category: 'SECRET',
    pattern:
      /\bBearer\s+[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![A-Za-z0-9_-])/gi,
    description: 'Authorization Bearer JWT',
  },
  {
    id: 'dev-raw-jwt',
    category: 'SECRET',
    pattern:
      /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?![A-Za-z0-9_-])/g,
    description: 'Bare JSON Web Token',
  },
  {
    id: 'dev-database-dsn',
    category: 'SECRET',
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s"'<>`]+/gi,
    description: 'Database connection string, including embedded credentials',
  },
  {
    id: 'dev-ipv4',
    category: 'NET_ADDR',
    pattern:
      /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]?\d)(?![\d.])/g,
    description: 'Private or public IPv4 address',
  },
  {
    id: 'dev-email',
    category: 'NET_ADDR',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    description: 'Email address',
  },
  {
    id: 'dev-mainland-mobile',
    category: 'PERSON',
    pattern: /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d(?:[-\s]?\d{4}){2}(?!\d)/g,
    description: 'Mainland China mobile phone number',
  },
];

function clonePattern(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTerms(customTerms: readonly string[]): {
  domains: string[];
  serviceNames: string[];
} {
  const domains = new Set<string>();
  const serviceNames = new Set<string>();

  for (const rawTerm of customTerms) {
    if (typeof rawTerm !== 'string') {
      continue;
    }
    let term = rawTerm.trim();
    if (term.length === 0) {
      continue;
    }
    if (term.startsWith('*.')) {
      term = term.slice(2);
    }
    if (term.length === 0) {
      continue;
    }

    if (term.includes('.')) {
      domains.add(term.toLowerCase());
    } else {
      serviceNames.add(term);
    }
  }

  const byLengthDescending = (left: string, right: string): number =>
    right.length - left.length || left.localeCompare(right);

  return {
    domains: [...domains].sort(byLengthDescending),
    serviceNames: [...serviceNames].sort(byLengthDescending),
  };
}

function customTermRules(customTerms: readonly string[]): PolicyRule[] {
  const { domains, serviceNames } = normalizeTerms(customTerms);
  const rules: PolicyRule[] = [];

  if (domains.length > 0) {
    const alternation = domains.map(escapeRegExp).join('|');
    rules.push({
      id: 'dev-custom-private-domain',
      category: 'NET_ADDR',
      priority: 10,
      pattern: new RegExp(
        String.raw`(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]+\.)*(?:${alternation})(?![A-Za-z0-9.-])`,
        'gi',
      ),
      description: 'Custom private domain or any of its subdomains',
    });
  }

  if (serviceNames.length > 0) {
    const alternation = serviceNames.map(escapeRegExp).join('|');
    rules.push({
      id: 'dev-custom-internal-service',
      category: 'ORG',
      priority: 10,
      pattern: new RegExp(
        String.raw`(?<![A-Za-z0-9_-])(?:${alternation})(?![A-Za-z0-9_-])`,
        'gi',
      ),
      description: 'Custom internal service or project name',
    });
  }

  return rules;
}

/**
 * Creates a fresh development policy pack. `customTerms` accepts extra
 * sensitive identifiers such as internal service names (`billing-api`) or
 * private domains (`*.corp.internal`, `payments.corp.internal`); these are
 * treated as an additional deny-list. Domain-like terms match their
 * subdomains as a whole, while other terms match on identifier boundaries.
 */
export function createDevPack(customTerms: readonly string[] = []): PolicyPack {
  if (!Array.isArray(customTerms)) {
    throw new TypeError('customTerms must be an array of strings');
  }

  const rules: PolicyRule[] = DEFAULT_RULE_DEFINITIONS.map((definition) => ({
    id: definition.id,
    category: definition.category,
    pattern: clonePattern(definition.pattern),
    description: definition.description,
  }));
  rules.push(...customTermRules(customTerms));

  const forbiddenLeakPatterns: RegExp[] = [
    ...DEFAULT_RULE_DEFINITIONS.map((definition) => clonePattern(definition.pattern)),
    ...rules
      .filter((rule) => rule.id.startsWith('dev-custom-'))
      .map((rule) => clonePattern(rule.pattern)),
  ];

  return {
    id: 'localveil.pack.dev',
    name: 'LocalVeil Development Pack',
    kind: 'dev',
    description:
      'API credentials, JWTs, database DSNs, IP addresses, email and mobile contact data, plus optional internal service names and private domains.',
    rules,
    forbiddenLeakPatterns,
  };
}

export const devPack: PolicyPack = createDevPack();
export const DEV_PACK = devPack;

/**
 * Convenience wrapper around core redaction using the development pack (or a
 * caller-supplied customized dev pack).
 */
export function redactDevText(
  rawText: string,
  vault: VaultStore,
  caseId: string,
  pack: PolicyPack = devPack,
): RedactTextResult {
  return redactText(rawText, pack, vault, caseId);
}

/**
 * Restores any complete vault placeholders produced by {@link redactDevText}.
 */
export function rehydrateDevText(
  text: string,
  vault: VaultStore,
  caseId: string,
): string {
  return rehydrateText(text, vault, caseId);
}
