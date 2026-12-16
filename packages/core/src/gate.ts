import { findGlobalMatches } from './regex.js';
import {
  ENTITY_CATEGORIES,
  type EntityCategory,
  type PolicyPack,
} from './types.js';
import { isPlaceholder, type VaultStore } from './vault.js';

export type GateViolationCode =
  | 'RESIDUAL_ORIGINAL'
  | 'FORBIDDEN_LEAK_PATTERN'
  | 'MALFORMED_PLACEHOLDER'
  | 'POLICY_BLOCKED_CATEGORY';

export interface GateViolation {
  code: GateViolationCode;
  message: string;
  /**
   * Always a masked excerpt. No violation may carry a complete sensitive value.
   */
  snippet: string;
  category?: EntityCategory;
  offset?: number;
}

export interface GateVerdict {
  passed: boolean;
  violations: GateViolation[];
}

export interface InvariantGate {
  verifyOutbound(
    outboundText: string,
    vault: VaultStore,
    pack: PolicyPack,
  ): GateVerdict;
}

/**
 * High-risk fallbacks that are always active, even if a policy pack forgets to
 * configure them. They are intentionally broad: blocking a suspicious token is
 * safer than leaking it.
 */
export const HIGH_RISK_LEAK_PATTERNS: readonly RegExp[] = Object.freeze([
  // OpenAI / Stripe-style `sk-` keys.
  /\bsk-[A-Za-z0-9_-]{4,}\b/g,
  // GitHub classic and fine-grained personal access tokens.
  /\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{16,})\b/g,
  // AWS access key IDs.
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  // PEM private key headers.
  /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/g,
  // 18-character mainland China resident identity numbers.
  /(?<!\d)[1-9]\d{16}[\dXx](?!\d)/g,
]);

export const DEFAULT_FORBIDDEN_LEAK_PATTERNS = HIGH_RISK_LEAK_PATTERNS;

const OPEN_PLACEHOLDER_CANDIDATE = new RegExp(
  String.raw`\[(?:${ENTITY_CATEGORIES.join('|')})(?![A-Za-z0-9])[^\]\s]*\]?`,
  'gi',
);
const MISSING_OPEN_PLACEHOLDER_CANDIDATE = new RegExp(
  String.raw`(?<![A-Za-z0-9_\[])(?:${ENTITY_CATEGORIES.join('|')})_[A-Za-z0-9]+\]`,
  'gi',
);

/**
 * Masks the interior of a sensitive value while keeping short, non-unique
 * hints at its ends. The result is never the original value.
 */
export function maskSensitiveValue(value: string): string {
  const chars = Array.from(value);
  if (chars.length === 0) {
    return '';
  }
  if (chars.length === 1) {
    return '*';
  }

  const edgeLength = Math.min(2, Math.floor(chars.length / 4));
  const maskedLength = Math.max(1, chars.length - edgeLength * 2);
  const head = edgeLength > 0 ? chars.slice(0, edgeLength).join('') : '';
  const tail = edgeLength > 0 ? chars.slice(chars.length - edgeLength).join('') : '';
  return `${head}${'*'.repeat(maskedLength)}${tail}`;
}

function forbiddenMatches(
  outboundText: string,
  pack: PolicyPack,
): Array<{ value: string; index: number }> {
  const patterns = [
    ...HIGH_RISK_LEAK_PATTERNS,
    ...(pack.forbiddenLeakPatterns ?? []),
  ];
  const seen = new Set<string>();
  const matches: Array<{ value: string; index: number }> = [];

  for (const pattern of patterns) {
    for (const match of findGlobalMatches(outboundText, pattern)) {
      const key = `${match.index}:${match.value}`;
      if (!seen.has(key)) {
        seen.add(key);
        matches.push(match);
      }
    }
  }

  return matches;
}

function malformedPlaceholders(
  outboundText: string,
): Array<{ value: string; index: number }> {
  const seen = new Set<string>();
  const malformed: Array<{ value: string; index: number }> = [];

  const consider = (value: string, index: number): void => {
    if (isPlaceholder(value)) {
      return;
    }
    const key = `${index}:${value}`;
    if (!seen.has(key)) {
      seen.add(key);
      malformed.push({ value, index });
    }
  };

  for (const match of findGlobalMatches(outboundText, OPEN_PLACEHOLDER_CANDIDATE)) {
    consider(match.value, match.index);
  }
  for (const match of findGlobalMatches(outboundText, MISSING_OPEN_PLACEHOLDER_CANDIDATE)) {
    // A closing bracket with no matching opening bracket can never be restored.
    const key = `${match.index}:${match.value}`;
    if (!seen.has(key)) {
      seen.add(key);
      malformed.push(match);
    }
  }

  return malformed;
}

/**
 * Last line of defence before text leaves the local machine. Three checks run
 * unconditionally: vault originals, high-risk leak patterns and placeholder
 * integrity.
 */
export class ZeroLeakInvariantGate implements InvariantGate {
  verifyOutbound(
    outboundText: string,
    vault: VaultStore,
    pack: PolicyPack,
  ): GateVerdict {
    if (typeof outboundText !== 'string') {
      throw new TypeError('outboundText must be a string');
    }

    const violations: GateViolation[] = [];

    // 1. No decrypted vault original may survive in the outbound payload.
    const seenOriginals = new Set<string>();
    for (const original of vault.listSensitiveOriginals()) {
      if (original.length === 0 || seenOriginals.has(original)) {
        continue;
      }
      const offset = outboundText.indexOf(original);
      if (offset === -1) {
        continue;
      }
      seenOriginals.add(original);
      violations.push({
        code: 'RESIDUAL_ORIGINAL',
        message: `A vault-protected original remains in the outbound text at offset ${offset}.`,
        snippet: maskSensitiveValue(original),
        offset,
      });
    }

    // 2. Built-in fallbacks plus pack-configured leak patterns must have zero hits.
    for (const match of forbiddenMatches(outboundText, pack)) {
      violations.push({
        code: 'FORBIDDEN_LEAK_PATTERN',
        message: `A forbidden high-risk pattern matched at offset ${match.index}.`,
        snippet: maskSensitiveValue(match.value),
        offset: match.index,
      });
    }

    // 3. Placeholder-looking text must be complete enough to resolve later.
    for (const match of malformedPlaceholders(outboundText)) {
      violations.push({
        code: 'MALFORMED_PLACEHOLDER',
        message: `A placeholder at offset ${match.index} is malformed and may be impossible to restore.`,
        snippet: maskSensitiveValue(match.value),
        offset: match.index,
      });
    }

    return {
      passed: violations.length === 0,
      violations,
    };
  }
}
