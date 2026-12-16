import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  ENTITY_CATEGORIES,
  type EntityCategory,
  type EntityCounts,
} from './types.js';

export const GENESIS_HASH = 'GENESIS';

/**
 * The only shape persisted to the audit log. It deliberately has no field for
 * raw input, raw output, placeholders or originals.
 */
export interface AuditLogEntry {
  sequence: number;
  timestamp: string;
  caseId: string;
  inputSha256: string;
  outputSha256: string;
  entityCounts: EntityCounts;
  gatePassed: boolean;
  prevHash: string;
  entryHash: string;
}

export type UnsignedAuditLogEntry = Omit<AuditLogEntry, 'entryHash'>;

export interface AuditLogInput {
  caseId: string;
  inputSha256: string;
  outputSha256: string;
  entityCounts: EntityCounts;
  gatePassed: boolean;
  /**
   * Optional injection point; defaults to the logger clock.
   */
  timestamp?: string;
}

export interface ComplianceCaseSummary {
  caseId: string;
  auditEntries: number;
  passed: number;
  blocked: number;
  entityCounts: EntityCounts;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
}

export interface ComplianceReportTotals {
  totalChecks: number;
  passedChecks: number;
  blockedChecks: number;
  /** Audit entries where the outbound gate blocked a high-risk payload. */
  highRiskBlocks: number;
  entityCounts: EntityCounts;
}

export interface ComplianceTimeRange {
  from: string | null;
  to: string | null;
}

/**
 * Structured compliance report. It contains audit metadata, hashes and entity
 * counts only; raw inputs, outputs, placeholders and originals never enter it.
 */
export interface ComplianceReport {
  version: 1;
  generatedAt: string;
  scope: 'case' | 'chain';
  caseId: string | null;
  chain: {
    intact: boolean;
    brokenAtSequence: number | null;
    entryCount: number;
  };
  totals: ComplianceReportTotals;
  timeRange: ComplianceTimeRange;
  caseSummaries: ComplianceCaseSummary[];
  entries: AuditLogEntry[];
}

export interface HashChainAuditLoggerOptions {
  filePath?: string;
  now?: () => Date;
}

export interface ChainVerificationResult {
  intact: boolean;
  brokenAtSequence: number | null;
}

export type Awaitable<T> = T | Promise<T>;

/**
 * Pipeline-facing audit boundary. Implementations may complete synchronously
 * (the built-in logger does) or asynchronously.
 */
export interface AuditLogger {
  log(input: AuditLogInput): Awaitable<AuditLogEntry>;
  verifyChain(): Awaitable<ChainVerificationResult>;
  exportComplianceReport(caseId?: string | null): Awaitable<string>;
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalize(item)));
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const child = record[key];
      if (child !== undefined) {
        normalized[key] = canonicalize(child);
      }
    }
    return normalized;
  }

  return value;
}

/**
 * Deterministic JSON with recursively sorted object keys. Used so an entry hash
 * does not depend on property insertion order.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value)) ?? 'null';
}

/**
 * SHA-256 over every field except `entryHash`.
 */
export function computeAuditEntryHash(entry: UnsignedAuditLogEntry): string {
  return sha256Hex(canonicalJson(entry));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEntityCounts(value: unknown): value is EntityCounts {
  if (!isRecord(value)) {
    return false;
  }
  for (const [key, count] of Object.entries(value)) {
    if (
      !(ENTITY_CATEGORIES as readonly string[]).includes(key) ||
      typeof count !== 'number' ||
      !Number.isInteger(count) ||
      count < 0
    ) {
      return false;
    }
  }
  return true;
}

function isAuditLogEntry(value: unknown): value is AuditLogEntry {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.sequence === 'number' &&
    Number.isInteger(value.sequence) &&
    value.sequence > 0 &&
    typeof value.timestamp === 'string' &&
    typeof value.caseId === 'string' &&
    typeof value.inputSha256 === 'string' &&
    typeof value.outputSha256 === 'string' &&
    isEntityCounts(value.entityCounts) &&
    typeof value.gatePassed === 'boolean' &&
    typeof value.prevHash === 'string' &&
    typeof value.entryHash === 'string'
  );
}

function cloneEntry(entry: AuditLogEntry): AuditLogEntry {
  return {
    ...entry,
    entityCounts: { ...entry.entityCounts },
  };
}

function emptyEntityCounts(): EntityCounts {
  const counts: EntityCounts = {};
  for (const category of ENTITY_CATEGORIES) {
    counts[category] = 0;
  }
  return counts;
}

function aggregateEntityCounts(entries: readonly AuditLogEntry[]): EntityCounts {
  const totals = emptyEntityCounts();
  for (const entry of entries) {
    for (const category of ENTITY_CATEGORIES) {
      const count = entry.entityCounts[category];
      if (count !== undefined) {
        totals[category] = (totals[category] ?? 0) + count;
      }
    }
  }
  return totals;
}

function calculateTimeRange(entries: readonly AuditLogEntry[]): ComplianceTimeRange {
  if (entries.length === 0) {
    return { from: null, to: null };
  }
  let earliest: AuditLogEntry | undefined;
  let latest: AuditLogEntry | undefined;
  let earliestMs = Number.POSITIVE_INFINITY;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    const timestampMs = Date.parse(entry.timestamp);
    if (!Number.isFinite(timestampMs)) {
      continue;
    }
    if (timestampMs < earliestMs) {
      earliestMs = timestampMs;
      earliest = entry;
    }
    if (timestampMs > latestMs) {
      latestMs = timestampMs;
      latest = entry;
    }
  }
  return {
    from: earliest?.timestamp ?? entries[0]?.timestamp ?? null,
    to: latest?.timestamp ?? entries[entries.length - 1]?.timestamp ?? null,
  };
}

function summarizeCases(entries: readonly AuditLogEntry[]): ComplianceCaseSummary[] {
  const grouped = new Map<string, AuditLogEntry[]>();
  for (const entry of entries) {
    const group = grouped.get(entry.caseId);
    if (group === undefined) {
      grouped.set(entry.caseId, [entry]);
    } else {
      group.push(entry);
    }
  }

  const summaries: ComplianceCaseSummary[] = [];
  for (const [caseId, caseEntries] of grouped) {
    let passed = 0;
    let blocked = 0;
    for (const entry of caseEntries) {
      if (entry.gatePassed) {
        passed += 1;
      } else {
        blocked += 1;
      }
    }
    const timeRange = calculateTimeRange(caseEntries);
    summaries.push({
      caseId,
      auditEntries: caseEntries.length,
      passed,
      blocked,
      entityCounts: aggregateEntityCounts(caseEntries),
      firstTimestamp: timeRange.from,
      lastTimestamp: timeRange.to,
    });
  }
  return summaries;
}

function formatTimeRange(range: ComplianceTimeRange): string {
  if (range.from === null && range.to === null) {
    return 'n/a';
  }
  if (range.from === null || range.to === null || range.from === range.to) {
    return range.from ?? range.to ?? 'n/a';
  }
  return `${range.from} → ${range.to}`;
}

function inlineCode(value: string): string {
  return value.replace(/`/g, "'").replace(/\r?\n/g, ' ');
}

/**
 * Append-only, tamper-evident audit logger with an in-memory or JSONL backend.
 * Each entry's SHA-256 includes the previous entry hash, forming a hash chain
 * anchored at `GENESIS`.
 *
 * File mode performs synchronous reads/appends. It is designed for a local
 * single-writer process; multi-writer coordination is out of scope for week 1.
 */
export class HashChainAuditLogger implements AuditLogger {
  private readonly filePath: string | undefined;
  private readonly now: () => Date;
  private readonly entries: AuditLogEntry[] = [];
  private corruptAtSequence: number | null = null;

  constructor(options: string | HashChainAuditLoggerOptions = {}) {
    const normalized = typeof options === 'string' ? { filePath: options } : options;
    if (normalized.filePath !== undefined && normalized.filePath.length === 0) {
      throw new TypeError('filePath must be a non-empty string when provided');
    }

    this.filePath =
      normalized.filePath === undefined ? undefined : resolve(normalized.filePath);
    this.now = normalized.now ?? (() => new Date());

    if (this.filePath !== undefined) {
      this.loadFromDisk(this.filePath);
    }
  }

  log(input: AuditLogInput): AuditLogEntry {
    if (this.corruptAtSequence !== null) {
      throw new Error(
        `Refusing to append to a corrupt JSONL audit log (parse failure near sequence ${this.corruptAtSequence})`,
      );
    }

    const caseId = this.requireString(input.caseId, 'caseId');
    const inputSha256 = this.requireString(input.inputSha256, 'inputSha256');
    const outputSha256 = this.requireString(input.outputSha256, 'outputSha256');
    if (typeof input.gatePassed !== 'boolean') {
      throw new TypeError('gatePassed must be a boolean');
    }

    const timestamp = input.timestamp ?? this.now().toISOString();
    if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
      throw new TypeError('timestamp must be a valid date-time string');
    }
    const entityCounts = this.normalizeCounts(input.entityCounts);

    const sequence = this.entries.length + 1;
    const previous = this.entries[this.entries.length - 1];
    const prevHash = previous === undefined ? GENESIS_HASH : previous.entryHash;
    const unsigned: UnsignedAuditLogEntry = {
      sequence,
      timestamp,
      caseId,
      inputSha256,
      outputSha256,
      entityCounts,
      gatePassed: input.gatePassed,
      prevHash,
    };
    const entry: AuditLogEntry = {
      ...unsigned,
      entryHash: computeAuditEntryHash(unsigned),
    };

    if (this.filePath !== undefined) {
      mkdirSync(dirname(this.filePath), { recursive: true });
      // Append first: a failed write must not advance the in-memory chain.
      appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
    }

    this.entries.push(entry);
    return cloneEntry(entry);
  }

  /**
   * Returns snapshots. Callers cannot mutate the chain through this array.
   */
  getEntries(): AuditLogEntry[] {
    return this.entries.map(cloneEntry);
  }

  /**
   * Walks the chain in order and reports the first sequence that fails a
   * sequence-number check, a previous-hash link check, or its own hash check.
   */
  verifyChain(): ChainVerificationResult {
    let previousHash: string = GENESIS_HASH;

    for (let index = 0; index < this.entries.length; index += 1) {
      const entry = this.entries[index];
      if (entry === undefined) {
        continue;
      }

      const expectedSequence = index + 1;
      if (entry.sequence !== expectedSequence || entry.prevHash !== previousHash) {
        return { intact: false, brokenAtSequence: expectedSequence };
      }

      const { entryHash, ...unsigned } = entry;
      if (computeAuditEntryHash(unsigned) !== entryHash) {
        return { intact: false, brokenAtSequence: expectedSequence };
      }

      previousHash = entry.entryHash;
    }

    if (this.corruptAtSequence !== null) {
      return { intact: false, brokenAtSequence: this.corruptAtSequence };
    }

    return { intact: true, brokenAtSequence: null };
  }

  /**
   * Structured compliance report for a single case or the whole chain.
   * It contains only audit metadata, hashes, timestamps and entity counts.
   */
  buildComplianceReport(caseId?: string | null): ComplianceReport {
    const normalizedCaseId =
      caseId === undefined || caseId === null
        ? null
        : this.requireString(caseId, 'caseId');
    const allEntries = this.getEntries();
    const scopedEntries =
      normalizedCaseId === null
        ? allEntries
        : allEntries.filter((entry) => entry.caseId === normalizedCaseId);
    const chain = this.verifyChain();

    let passedChecks = 0;
    let blockedChecks = 0;
    for (const entry of allEntries) {
      if (entry.gatePassed) {
        passedChecks += 1;
      } else {
        blockedChecks += 1;
      }
    }

    return {
      version: 1,
      generatedAt: this.now().toISOString(),
      scope: normalizedCaseId === null ? 'chain' : 'case',
      caseId: normalizedCaseId,
      chain: {
        intact: chain.intact,
        brokenAtSequence: chain.brokenAtSequence,
        entryCount: allEntries.length,
      },
      totals: {
        totalChecks: allEntries.length,
        passedChecks,
        blockedChecks,
        highRiskBlocks: blockedChecks,
        entityCounts: aggregateEntityCounts(allEntries),
      },
      timeRange: calculateTimeRange(allEntries),
      caseSummaries: summarizeCases(allEntries),
      entries: scopedEntries,
    };
  }

  /**
   * Structured JSON compliance export for a case, or for the whole chain when
   * caseId is omitted/null.
   */
  exportComplianceJson(caseId?: string | null): string {
    return JSON.stringify(this.buildComplianceReport(caseId), null, 2);
  }

  /** Alias for exportComplianceJson for callers naming the format explicitly. */
  exportComplianceReportJson(caseId?: string | null): string {
    return this.exportComplianceJson(caseId);
  }

  /**
   * Readable Markdown compliance export. A caseId produces a case-scoped
   * report that never lists other case IDs; omitting caseId produces the
   * chain-wide report with all case summaries.
   */
  exportComplianceReport(caseId?: string | null): string {
    const report = this.buildComplianceReport(caseId);
    return report.scope === 'case'
      ? this.renderCaseComplianceMarkdown(report)
      : this.renderChainComplianceMarkdown(report);
  }

  private renderCaseComplianceMarkdown(report: ComplianceReport): string {
    const caseId = report.caseId ?? 'unknown';
    const caseEntries = report.entries;
    const caseSummary = report.caseSummaries.find(
      (summary) => summary.caseId === caseId,
    );
    const passed = caseSummary?.passed ?? 0;
    const blocked = caseSummary?.blocked ?? 0;
    const entityCounts = caseSummary?.entityCounts ?? emptyEntityCounts();
    const chainStatus = report.chain.intact
      ? 'INTACT'
      : `BROKEN at sequence ${report.chain.brokenAtSequence ?? 'unknown'}`;

    const lines: string[] = [
      '# LocalVeil Compliance Report',
      '',
      `- **Case ID:** \`${inlineCode(caseId)}\``,
      `- **Generated at (UTC):** ${report.generatedAt}`,
      `- **Audit entries for this case:** ${caseEntries.length}`,
      `- **Gate results for this case:** ${passed} passed, ${blocked} blocked`,
      `- **Total checks (all cases):** ${report.totals.totalChecks}`,
      `- **High-risk blocks (all cases):** ${report.totals.highRiskBlocks}`,
      `- **Global hash chain:** ${chainStatus}`,
      `- **Audit time range (UTC):** ${formatTimeRange(report.timeRange)}`,
      '- **Chain scope:** all cases appended to this audit logger',
      '',
      '## Case summary',
      '',
    ];

    if (caseSummary === undefined) {
      lines.push('_No audit entries recorded for this case._');
    } else {
      lines.push(
        '| Case | Entries | Passed | Blocked | First entry (UTC) | Last entry (UTC) |',
        '| --- | ---: | ---: | ---: | --- | --- |',
        `| ${inlineCode(caseSummary.caseId)} | ${caseSummary.auditEntries} | ${caseSummary.passed} | ${caseSummary.blocked} | ${caseSummary.firstTimestamp ?? 'n/a'} | ${caseSummary.lastTimestamp ?? 'n/a'} |`,
      );
    }

    lines.push('', '## Entity counts', '', '| Category | Count |', '| --- | ---: |');
    for (const category of ENTITY_CATEGORIES) {
      lines.push(`| ${category} | ${entityCounts[category] ?? 0} |`);
    }

    lines.push('', '## Audit trail', '');

    if (caseEntries.length === 0) {
      lines.push('_No audit entries recorded for this case._');
    } else {
      lines.push(
        '| Seq | Timestamp (UTC) | Gate | Input SHA-256 | Output SHA-256 | Entry hash |',
        '| ---: | --- | --- | --- | --- | --- |',
      );
      for (const entry of caseEntries) {
        lines.push(
          `| ${entry.sequence} | ${entry.timestamp} | ${entry.gatePassed ? 'PASSED' : 'BLOCKED'} | \`${entry.inputSha256}\` | \`${entry.outputSha256}\` | \`${entry.entryHash}\` |`,
        );
      }
    }

    lines.push('');
    return lines.join('\n');
  }

  private renderChainComplianceMarkdown(report: ComplianceReport): string {
    const chainStatus = report.chain.intact
      ? 'INTACT'
      : `BROKEN at sequence ${report.chain.brokenAtSequence ?? 'unknown'}`;
    const lines: string[] = [
      '# LocalVeil Compliance Report',
      '',
      '- **Scope:** all cases',
      `- **Generated at (UTC):** ${report.generatedAt}`,
      `- **Total checks:** ${report.totals.totalChecks}`,
      `- **Passed checks:** ${report.totals.passedChecks}`,
      `- **High-risk blocks:** ${report.totals.highRiskBlocks}`,
      `- **Global hash chain:** ${chainStatus}`,
      `- **Audit time range (UTC):** ${formatTimeRange(report.timeRange)}`,
      '',
      '## Case summaries',
      '',
    ];

    if (report.caseSummaries.length === 0) {
      lines.push('_No cases recorded._');
    } else {
      lines.push(
        '| Case | Entries | Passed | Blocked | First entry (UTC) | Last entry (UTC) |',
        '| --- | ---: | ---: | ---: | --- | --- |',
      );
      for (const summary of report.caseSummaries) {
        lines.push(
          `| ${inlineCode(summary.caseId)} | ${summary.auditEntries} | ${summary.passed} | ${summary.blocked} | ${summary.firstTimestamp ?? 'n/a'} | ${summary.lastTimestamp ?? 'n/a'} |`,
        );
      }
    }

    lines.push('', '## Entity counts', '', '| Category | Count |', '| --- | ---: |');
    for (const category of ENTITY_CATEGORIES) {
      lines.push(`| ${category} | ${report.totals.entityCounts[category] ?? 0} |`);
    }

    lines.push('', '## Audit trail', '');
    if (report.entries.length === 0) {
      lines.push('_No audit entries recorded._');
    } else {
      lines.push(
        '| Seq | Timestamp (UTC) | Case | Gate | Input SHA-256 | Output SHA-256 | Entry hash |',
        '| ---: | --- | --- | --- | --- | --- | --- |',
      );
      for (const entry of report.entries) {
        lines.push(
          `| ${entry.sequence} | ${entry.timestamp} | ${inlineCode(entry.caseId)} | ${entry.gatePassed ? 'PASSED' : 'BLOCKED'} | \`${entry.inputSha256}\` | \`${entry.outputSha256}\` | \`${entry.entryHash}\` |`,
        );
      }
    }

    lines.push('');
    return lines.join('\n');
  }

  private loadFromDisk(filePath: string): void {
    if (!existsSync(filePath)) {
      return;
    }

    const content = readFileSync(filePath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      if (line.trim().length === 0) {
        continue;
      }

      try {
        const parsed: unknown = JSON.parse(line);
        if (!isAuditLogEntry(parsed)) {
          throw new Error('Audit log line does not match the entry schema');
        }
        this.entries.push(parsed);
      } catch {
        this.corruptAtSequence = this.entries.length + 1;
        break;
      }
    }
  }

  private requireString(value: unknown, name: string): string {
    if (typeof value !== 'string' || value.length === 0) {
      throw new TypeError(`${name} must be a non-empty string`);
    }
    return value;
  }

  private normalizeCounts(counts: EntityCounts): EntityCounts {
    if (!isRecord(counts)) {
      throw new TypeError('entityCounts must be an object');
    }

    const normalized: EntityCounts = {};
    for (const [key, count] of Object.entries(counts)) {
      if (count === undefined) {
        continue;
      }
      if (!(ENTITY_CATEGORIES as readonly string[]).includes(key)) {
        throw new TypeError(`Unknown entity category in entityCounts: ${key}`);
      }
      if (
        typeof count !== 'number' ||
        !Number.isInteger(count) ||
        count < 0
      ) {
        throw new TypeError(`entityCounts.${key} must be a non-negative integer`);
      }
      normalized[key as EntityCategory] = count;
    }
    return normalized;
  }
}
