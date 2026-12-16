import {
  sha256Hex,
  type AuditLogEntry,
  type AuditLogger,
} from './audit.js';
import type { GateVerdict, InvariantGate } from './gate.js';
import { findGlobalMatches } from './regex.js';
import type {
  EntityCounts,
  PolicyPack,
  RedactionMatch,
} from './types.js';
import {
  createPlaceholderRegex,
  type VaultStore,
} from './vault.js';

export interface SafePipelineParams {
  caseId: string;
  rawText: string;
  pack: PolicyPack;
  vault: VaultStore;
  gate: InvariantGate;
  audit: AuditLogger;
  /**
   * External boundary. Invoked exactly once with redacted text and only after
   * the outbound gate has passed.
   */
  dispatch: (safeText: string) => string | Promise<string>;
}

export interface SafePipelineResult {
  caseId: string;
  /** Text after policy-pack redaction; this is exactly what dispatch received. */
  safeText: string;
  /** The simulated or real model response, still containing placeholders. */
  dispatchedText: string;
  /** Model response with every resolvable placeholder restored for the local user. */
  rehydratedText: string;
  redactions: RedactionMatch[];
  entityCounts: EntityCounts;
  gateVerdict: GateVerdict;
  auditEntry: AuditLogEntry;
}

export interface RedactTextResult {
  safeText: string;
  matches: RedactionMatch[];
}

/**
 * Thrown when the outbound gate rejects a payload. The failed verdict is
 * recorded in the audit chain before this error leaves the pipeline.
 */
export class GateBlockedError extends Error {
  readonly caseId: string;
  readonly verdict: GateVerdict;
  readonly auditEntry: AuditLogEntry;

  constructor(caseId: string, verdict: GateVerdict, auditEntry: AuditLogEntry) {
    super(
      `Outbound gate blocked the payload with ${verdict.violations.length} violation(s); dispatch was not invoked.`,
    );
    this.name = 'GateBlockedError';
    this.caseId = caseId;
    this.verdict = verdict;
    this.auditEntry = auditEntry;
  }
}

/**
 * Applies every policy rule to the raw text and replaces winners with vault
 * placeholders. Overlapping candidates are resolved by rule priority first
 * (higher wins), then earliest start, longest match and finally declaration
 * order.
 */
export function redactText(
  rawText: string,
  pack: PolicyPack,
  vault: VaultStore,
  caseId: string,
): RedactTextResult {
  if (typeof rawText !== 'string') {
    throw new TypeError('rawText must be a string');
  }

  interface Candidate {
    start: number;
    end: number;
    original: string;
    category: RedactionMatch['category'];
    ruleIndex: number;
    priority: number;
  }

  const candidates: Candidate[] = [];
  for (let ruleIndex = 0; ruleIndex < pack.rules.length; ruleIndex += 1) {
    const rule = pack.rules[ruleIndex];
    if (rule === undefined) {
      continue;
    }
    for (const match of findGlobalMatches(rawText, rule.pattern)) {
      candidates.push({
        start: match.index,
        end: match.index + match.value.length,
        original: match.value,
        category: rule.category,
        ruleIndex,
        priority: rule.priority ?? 0,
      });
    }
  }

  candidates.sort(
    (left, right) =>
      right.priority - left.priority ||
      left.start - right.start ||
      right.end - right.start - (left.end - left.start) ||
      left.ruleIndex - right.ruleIndex,
  );

  const selected: Candidate[] = [];
  for (const candidate of candidates) {
    const overlaps = selected.some(
      (winner) => candidate.start < winner.end && winner.start < candidate.end,
    );
    if (overlaps) {
      continue;
    }
    selected.push(candidate);
  }
  selected.sort(
    (left, right) =>
      left.start - right.start ||
      right.end - right.start - (left.end - left.start) ||
      left.ruleIndex - right.ruleIndex,
  );

  const matches: RedactionMatch[] = [];
  const pieces: string[] = [];
  let position = 0;

  for (const candidate of selected) {
    pieces.push(rawText.slice(position, candidate.start));
    const placeholder = vault.getOrCreatePlaceholder(
      caseId,
      candidate.category,
      candidate.original,
    );
    pieces.push(placeholder);
    matches.push({
      category: candidate.category,
      original: candidate.original,
      start: candidate.start,
      end: candidate.end,
      placeholder,
    });
    position = candidate.end;
  }
  pieces.push(rawText.slice(position));

  return { safeText: pieces.join(''), matches };
}

/**
 * Counts redaction occurrences per category. This is safe to store in audit
 * logs because it contains no values.
 */
export function countEntityMatches(matches: readonly RedactionMatch[]): EntityCounts {
  const counts: EntityCounts = {};
  for (const match of matches) {
    counts[match.category] = (counts[match.category] ?? 0) + 1;
  }
  return counts;
}

/**
 * Replaces complete placeholders with their case-scoped originals. Unknown or
 * malformed tokens are left untouched rather than guessed at.
 */
export function rehydrateText(
  text: string,
  vault: VaultStore,
  caseId: string,
): string {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }

  const placeholderPattern = createPlaceholderRegex();
  return text.replace(
    placeholderPattern,
    (token) => vault.resolveToken(caseId, token) ?? token,
  );
}

/**
 * Full week-1 flow: redact -> gate -> dispatch -> rehydrate -> audit.
 *
 * If the gate fails, the failure is audited and a GateBlockedError is thrown
 * before dispatch can be called. A successful run records exactly one audit
 * entry after the final text is reconstructed.
 */
export async function executeSafePipeline(
  params: SafePipelineParams,
): Promise<SafePipelineResult> {
  const { caseId, rawText, pack, vault, gate, audit, dispatch } = params;

  if (typeof caseId !== 'string' || caseId.length === 0) {
    throw new TypeError('caseId must be a non-empty string');
  }
  if (typeof rawText !== 'string') {
    throw new TypeError('rawText must be a string');
  }
  if (typeof dispatch !== 'function') {
    throw new TypeError('dispatch must be a function');
  }

  const { safeText, matches } = redactText(rawText, pack, vault, caseId);
  const entityCounts = countEntityMatches(matches);
  const inputSha256 = sha256Hex(rawText);

  const gateVerdict = gate.verifyOutbound(safeText, vault, pack);
  if (!gateVerdict.passed) {
    const failedEntry = await audit.log({
      caseId,
      inputSha256,
      // No outbound payload was produced, so the output hash is SHA-256("").
      outputSha256: sha256Hex(''),
      entityCounts,
      gatePassed: false,
    });
    throw new GateBlockedError(caseId, gateVerdict, failedEntry);
  }

  const dispatchedText = await dispatch(safeText);
  if (typeof dispatchedText !== 'string') {
    throw new TypeError('dispatch must return a string');
  }

  const rehydratedText = rehydrateText(dispatchedText, vault, caseId);
  const auditEntry = await audit.log({
    caseId,
    inputSha256,
    outputSha256: sha256Hex(rehydratedText),
    entityCounts,
    gatePassed: true,
  });

  return {
    caseId,
    safeText,
    dispatchedText,
    rehydratedText,
    redactions: matches,
    entityCounts,
    gateVerdict,
    auditEntry,
  };
}
