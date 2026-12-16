import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  ENTITY_CATEGORIES,
  createPlaceholderRegex,
  type EntityCategory,
  type GateViolation,
  type InvariantGate,
} from '@localveil/core';

import { PolicyConfigError } from './errors.js';
import { isPackName, normalizeStringList, type PackName } from './packs.js';

export interface LocalVeilPolicy {
  lockedPack: PackName | null;
  customTerms: string[];
  blockedCategories: EntityCategory[];
  requireAudit: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePolicy(raw: unknown, source: string): LocalVeilPolicy {
  if (!isRecord(raw)) {
    throw new PolicyConfigError(`${source} must contain a JSON object`);
  }

  let lockedPack: PackName | null = null;
  if (raw.lockedPack !== undefined && raw.lockedPack !== null) {
    if (!isPackName(raw.lockedPack)) {
      throw new PolicyConfigError('lockedPack must be dev, legal, finance or null');
    }
    lockedPack = raw.lockedPack;
  }

  if (raw.customTerms !== undefined && !Array.isArray(raw.customTerms)) {
    throw new PolicyConfigError('customTerms must be an array of strings');
  }
  if (
    Array.isArray(raw.customTerms) &&
    !raw.customTerms.every((term) => typeof term === 'string')
  ) {
    throw new PolicyConfigError('customTerms must be an array of strings');
  }
  const customTerms = normalizeStringList(
    raw.customTerms as readonly string[] | undefined,
  );

  if (
    raw.blockedCategories !== undefined &&
    !Array.isArray(raw.blockedCategories)
  ) {
    throw new PolicyConfigError('blockedCategories must be an array of entity categories');
  }
  const blockedCategories: EntityCategory[] = [];
  const seenCategories = new Set<string>();
  if (Array.isArray(raw.blockedCategories)) {
    for (const category of raw.blockedCategories) {
      if (
        typeof category !== 'string' ||
        !(ENTITY_CATEGORIES as readonly string[]).includes(category)
      ) {
        throw new PolicyConfigError(
          `blockedCategories contains unknown category: ${String(category)}`,
        );
      }
      if (!seenCategories.has(category)) {
        seenCategories.add(category);
        blockedCategories.push(category as EntityCategory);
      }
    }
  }

  if (raw.requireAudit !== undefined && typeof raw.requireAudit !== 'boolean') {
    throw new PolicyConfigError('requireAudit must be a boolean');
  }

  return {
    lockedPack,
    customTerms,
    blockedCategories,
    requireAudit: raw.requireAudit === true,
  };
}

/**
 * Loads localveil.policy.json.
 *
 * Explicit/env paths must exist. The default <cwd>/localveil.policy.json is
 * optional and returns null when absent.
 */
export function loadLocalVeilPolicy(policyPathOption?: string): {
  policy: LocalVeilPolicy | null;
  path: string | null;
} {
  const envPath = process.env.LOCALVEIL_POLICY_PATH;
  let policyPath: string;
  let explicit = false;
  if (policyPathOption !== undefined && policyPathOption.trim().length > 0) {
    policyPath = resolve(policyPathOption);
    explicit = true;
  } else if (envPath !== undefined && envPath.trim().length > 0) {
    policyPath = resolve(envPath);
    explicit = true;
  } else {
    policyPath = resolve(process.cwd(), 'localveil.policy.json');
  }

  if (!existsSync(policyPath)) {
    if (explicit) {
      throw new PolicyConfigError(`policy file not found: ${policyPath}`);
    }
    return { policy: null, path: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(policyPath, 'utf8')) as unknown;
  } catch (error) {
    throw new PolicyConfigError(
      `${policyPath} is not valid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return {
    policy: parsePolicy(parsed, policyPath),
    path: policyPath,
  };
}

function categoryFromPlaceholder(token: string): EntityCategory | undefined {
  const match = /^\[([A-Z_]+)_/.exec(token);
  const category = match?.[1];
  if (category !== undefined) {
    if ((ENTITY_CATEGORIES as readonly string[]).includes(category)) {
      return category as EntityCategory;
    }
  }
  return undefined;
}

/**
 * Wraps the core zero-leak gate with the team policy's blockedCategories
 * red line. Detection is based on complete placeholders in the redacted
 * outbound text, so it also works inside executeSafePipeline before any
 * dispatch callback can run.
 */
export function withPolicyGate(
  baseGate: InvariantGate,
  policy: LocalVeilPolicy | null,
): InvariantGate {
  const blocked = new Set<EntityCategory>(policy?.blockedCategories ?? []);
  if (blocked.size === 0) {
    return baseGate;
  }

  return {
    verifyOutbound(outboundText, vault, pack) {
      const baseVerdict = baseGate.verifyOutbound(outboundText, vault, pack);
      const counts = new Map<EntityCategory, number>();
      for (const match of outboundText.matchAll(createPlaceholderRegex())) {
        const category = categoryFromPlaceholder(match[0]);
        if (category !== undefined && blocked.has(category)) {
          counts.set(category, (counts.get(category) ?? 0) + 1);
        }
      }

      const policyViolations: GateViolation[] = [];
      for (const [category, count] of counts) {
        policyViolations.push({
          code: 'POLICY_BLOCKED_CATEGORY',
          message: `Category ${category} is blocked by localveil.policy.json (${count} placeholder${count === 1 ? '' : 's'} detected).`,
          snippet: `[POLICY_BLOCKED:${category}]`,
          category,
        });
      }

      const violations = [...baseVerdict.violations, ...policyViolations];
      return {
        passed: baseVerdict.passed && policyViolations.length === 0,
        violations,
      };
    },
  };
}
