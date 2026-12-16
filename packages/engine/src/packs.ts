import type { PolicyPack } from '@localveil/core';
import { createDevPack } from '@localveil/pack-dev';
import { createFinancePack } from '@localveil/pack-finance';
import { createLegalPack } from '@localveil/pack-legal';

export type PackName = 'dev' | 'legal' | 'finance';

export const PACK_NAMES: readonly PackName[] = Object.freeze([
  'dev',
  'legal',
  'finance',
]);

export function isPackName(value: unknown): value is PackName {
  return value === 'dev' || value === 'legal' || value === 'finance';
}

/**
 * Accepts a CLI comma-separated string, a JSON/API array, or a mix of both,
 * trims entries and removes duplicates while preserving first-seen order.
 */
export function normalizeStringList(
  input: string | readonly string[] | null | undefined,
): string[] {
  if (input === null || input === undefined) {
    return [];
  }
  const values = typeof input === 'string' ? [input] : Array.isArray(input) ? input : [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') {
      continue;
    }
    for (const piece of value.split(/[,，\n]/)) {
      const trimmed = piece.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }
  return result;
}

/**
 * Builds the selected industry pack. The personalized term list maps to the
 * natural concept for each industry: internal terms for dev, party names for
 * legal, and supplier names for finance.
 */
export function buildPolicyPack(
  packName: PackName,
  terms?: string | readonly string[] | null,
): PolicyPack {
  if (!isPackName(packName)) {
    throw new TypeError(`Unknown pack: ${String(packName)}`);
  }
  const normalizedTerms = normalizeStringList(terms);

  switch (packName) {
    case 'dev':
      return createDevPack(normalizedTerms);
    case 'legal':
      return createLegalPack({ partyNames: normalizedTerms });
    case 'finance':
      return createFinancePack({ supplierNames: normalizedTerms });
  }
}
