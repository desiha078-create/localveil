import { randomUUID } from 'node:crypto';
import { extname, join, parse as parsePath, resolve } from 'node:path';

import {
  DEFAULT_DATA_DIRECTORY,
  EncryptedFileVaultStore,
  FinancialNumericScaler,
  HashChainAuditLogger,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  countEntityMatches,
  createPlaceholderRegex,
  redactText,
  rehydrateText,
  sha256Hex,
  type AuditLogEntry,
  type ChainVerificationResult,
  type EncryptedFileVaultStoreOptions,
  type EntityCategory,
  type EntityCounts,
  type FinanceScaleProfile,
  type GateVerdict,
  type RedactionMatch,
} from '@localveil/core';
import {
  flattenXlsxText,
  parseDocx,
  parseText,
  parseXlsx,
  rebuildText,
  redactDocx,
  redactXlsx,
  rehydrateDocx,
  rehydrateXlsx,
  type XlsxAmountOptions,
  type XlsxRedactionResult,
  type XlsxRehydrationResult,
} from '@localveil/parsers';

import {
  detectTotalRowIndices,
  verifyXlsxFinanceConservation,
  type FinanceConservationReport,
} from './conservation.js';
import {
  buildPolicyPack,
  normalizeStringList,
  type PackName,
} from './packs.js';

const FINANCE_HEADER_ROW = 1;
const FINANCE_DATA_START_ROW = 2;

export type DocumentKind = 'text' | 'docx' | 'xlsx';

export interface LocalVeilEngineOptions {
  /** LocalVeil data directory; defaults to `.localveil` under the cwd. */
  dataDir?: string;
  /** Explicit 32-byte vault key. */
  encryptionKey?: Uint8Array;
  /** Vault passphrase; mutually exclusive with `encryptionKey`. */
  passphrase?: string;
  /** Override the audit JSONL path; defaults to `<dataDir>/audit.jsonl`. */
  auditLogPath?: string;
}

export interface RedactDocumentOptions {
  fileName: string;
  input: Uint8Array;
  pack: PackName;
  caseId: string;
  /** Legal party names, finance suppliers, or dev custom terms. */
  partyNames?: string | readonly string[];
  /** Finance XLSX amount-column selectors (header names, letters or indexes). */
  amountColumns?: string | readonly string[];
}

export interface RedactDocumentResult {
  gatePassed: boolean;
  /** Present only when the gate passed. */
  buffer: Buffer | null;
  safeText: string;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
  redactionCount: number;
  caseId: string;
  pack: PackName;
  kind: DocumentKind;
  fileName: string;
  mimeType: string;
  auditEntry: AuditLogEntry;
  /** Present when this run created/updated a finance XLSX scaling profile. */
  financeProfile?: FinanceScaleProfile;
}

export interface RehydrateDocumentOptions {
  fileName: string;
  input: Uint8Array;
  pack: PackName;
  caseId: string;
}

export interface RehydrateDocumentResult {
  checksPassed: boolean;
  /** Present only when all checks passed. */
  buffer: Buffer | null;
  caseId: string;
  pack: PackName;
  kind: DocumentKind;
  fileName: string;
  mimeType: string;
  preview: string;
  entityCounts: EntityCounts;
  unresolvedPlaceholders: string[];
  auditEntry: AuditLogEntry;
  conservation?: FinanceConservationReport;
}

export interface PipeTextOptions {
  text: string;
  pack: PackName;
  caseId: string;
  partyNames?: string | readonly string[];
}

export interface PipeTextResult {
  caseId: string;
  safeText: string;
  gatePassed: boolean;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
  auditEntry: AuditLogEntry;
}

export interface EphemeralPipeResult {
  caseId: string;
  safeText: string;
  gatePassed: boolean;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
}

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
}

function isEntityCategory(value: string): value is EntityCategory {
  return (
    value === 'ORG' ||
    value === 'PERSON' ||
    value === 'GOV_ID' ||
    value === 'ACCOUNT' ||
    value === 'SECRET' ||
    value === 'NET_ADDR' ||
    value === 'AMOUNT'
  );
}

/**
 * Counts complete placeholder occurrences and derives their categories.
 * Used for rehydration audit entries and UI summaries.
 */
export function countPlaceholders(text: string): EntityCounts {
  const counts: EntityCounts = {};
  for (const match of text.matchAll(createPlaceholderRegex())) {
    const category = /^\[([A-Z_]+)_/.exec(match[0])?.[1];
    if (category !== undefined && isEntityCategory(category)) {
      counts[category] = (counts[category] ?? 0) + 1;
    }
  }
  return counts;
}

export function collectUnresolvedPlaceholders(text: string): string[] {
  const unresolved = new Set<string>();
  for (const match of text.matchAll(createPlaceholderRegex())) {
    unresolved.add(match[0]);
  }
  return [...unresolved];
}

export function detectDocumentKind(fileName: string): DocumentKind {
  const extension = extname(fileName).toLowerCase();
  if (extension === '.docx') {
    return 'docx';
  }
  if (extension === '.xlsx') {
    return 'xlsx';
  }
  return 'text';
}

export function mimeTypeForFileName(fileName: string): string {
  switch (extname(fileName).toLowerCase()) {
    case '.docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.md':
      return 'text/markdown; charset=utf-8';
    default:
      return 'text/plain; charset=utf-8';
  }
}

/**
 * Suggests a non-destructive output basename, e.g. `server.log` becomes
 * `server.redacted.log`.
 */
export function suggestOutputFileName(
  fileName: string,
  label: 'redacted' | 'restored',
): string {
  const parsed = parsePath(fileName);
  return `${parsed.name}.${label}${parsed.ext}`;
}

export function defaultAuditLogPath(dataDir?: string): string {
  return join(resolve(dataDir ?? DEFAULT_DATA_DIRECTORY), 'audit.jsonl');
}

function cloneResolvedColumns(
  source: Record<string, number[]>,
): Record<string, number[]> {
  const copy: Record<string, number[]> = {};
  for (const [sheetName, columns] of Object.entries(source)) {
    copy[sheetName] = [...columns];
  }
  return copy;
}

/**
 * Shared local workflow engine used by both the CLI and the local web
 * workbench. A fresh engine instance is cheap and is intended to be created
 * per CLI invocation or per web request, so persisted state is always reloaded
 * from disk.
 */
export class LocalVeilEngine {
  readonly dataDir: string;
  readonly auditLogPath: string;
  private readonly audit: HashChainAuditLogger;
  private readonly vaultOptions: EncryptedFileVaultStoreOptions;
  private cachedVault: EncryptedFileVaultStore | undefined;

  constructor(options: LocalVeilEngineOptions = {}) {
    this.dataDir = resolve(options.dataDir ?? DEFAULT_DATA_DIRECTORY);
    this.auditLogPath = resolve(
      options.auditLogPath ?? join(this.dataDir, 'audit.jsonl'),
    );
    this.audit = new HashChainAuditLogger({ filePath: this.auditLogPath });

    const vaultOptions: EncryptedFileVaultStoreOptions = {
      directory: this.dataDir,
    };
    if (options.encryptionKey !== undefined) {
      vaultOptions.encryptionKey = options.encryptionKey;
    }
    if (options.passphrase !== undefined) {
      vaultOptions.passphrase = options.passphrase;
    }
    this.vaultOptions = vaultOptions;
  }

  /**
   * The persistent vault is created lazily so read-only audit operations do
   * not generate master.key or any vault files.
   */
  get vault(): EncryptedFileVaultStore {
    if (this.cachedVault === undefined) {
      this.cachedVault = new EncryptedFileVaultStore(this.vaultOptions);
    }
    return this.cachedVault;
  }

  getAuditEntries(): AuditLogEntry[] {
    return this.audit.getEntries();
  }

  verifyAuditChain(): ChainVerificationResult {
    return this.audit.verifyChain();
  }

  exportAuditReport(caseId: string): string {
    assertNonEmptyString(caseId, 'caseId');
    return this.audit.exportComplianceReport(caseId);
  }

  async redactDocument(
    options: RedactDocumentOptions,
  ): Promise<RedactDocumentResult> {
    const { fileName, pack: packName, caseId } = options;
    assertNonEmptyString(caseId, 'caseId');
    assertNonEmptyString(fileName, 'fileName');
    const input = Buffer.from(options.input);
    const kind = detectDocumentKind(fileName);
    const pack = buildPolicyPack(packName, options.partyNames);
    const vault = this.vault;
    const gate = new ZeroLeakInvariantGate();
    const amountColumnSelectors = normalizeStringList(options.amountColumns);

    let safeText = '';
    let gateVerdict: GateVerdict = { passed: false, violations: [] };
    let outputBuffer: Buffer | undefined;
    let redactionMatches: RedactionMatch[] = [];
    let candidateFinanceProfile: FinanceScaleProfile | undefined;

    if (kind === 'text') {
      const parsed = parseText(input, { fileName });
      const redacted = redactText(parsed.text, pack, vault, caseId);
      safeText = redacted.safeText;
      redactionMatches = redacted.matches;
      gateVerdict = gate.verifyOutbound(safeText, vault, pack);
      if (gateVerdict.passed) {
        outputBuffer = rebuildText(parsed, safeText);
      }
    } else if (kind === 'docx') {
      const redacted = await redactDocx(input, pack, vault, caseId);
      safeText = redacted.safeText;
      redactionMatches = redacted.matches;
      gateVerdict = gate.verifyOutbound(safeText, vault, pack);
      if (gateVerdict.passed) {
        outputBuffer = redacted.buffer;
      }
    } else {
      let redacted: XlsxRedactionResult;
      if (packName === 'finance' && amountColumnSelectors.length > 0) {
        const originalWorkbook = await parseXlsx(input);
        const existingProfile = vault.getFinanceProfile(caseId);
        const scaler = new FinancialNumericScaler();
        const context = existingProfile?.context ?? scaler.createContext(2);
        const amountOptions: XlsxAmountOptions = {
          columns: amountColumnSelectors,
          scaler,
          context,
          headerRow: FINANCE_HEADER_ROW,
          dataStartRow: FINANCE_DATA_START_ROW,
        };
        redacted = await redactXlsx(input, pack, vault, caseId, amountOptions);

        if (
          Object.values(redacted.amountColumnsBySheet).some(
            (columns) => columns.length > 0,
          )
        ) {
          candidateFinanceProfile = {
            context,
            amountColumns: [...amountColumnSelectors],
            resolvedColumnsBySheet: cloneResolvedColumns(
              redacted.amountColumnsBySheet,
            ),
            headerRow: FINANCE_HEADER_ROW,
            dataStartRow: FINANCE_DATA_START_ROW,
            totalRowIndexBySheet: detectTotalRowIndices(originalWorkbook),
          };
        }
      } else {
        redacted = await redactXlsx(input, pack, vault, caseId);
      }
      safeText = redacted.safeText;
      redactionMatches = redacted.redactions;
      gateVerdict = gate.verifyOutbound(safeText, vault, pack);
      if (gateVerdict.passed) {
        outputBuffer = redacted.buffer;
      }
    }

    const entityCounts = countEntityMatches(redactionMatches);
    const inputSha256 = sha256Hex(input);
    let savedFinanceProfile: FinanceScaleProfile | undefined;
    if (gateVerdict.passed && candidateFinanceProfile !== undefined) {
      vault.setFinanceProfile(caseId, candidateFinanceProfile);
      savedFinanceProfile = candidateFinanceProfile;
    }
    const outputSha256 =
      gateVerdict.passed && outputBuffer !== undefined
        ? sha256Hex(outputBuffer)
        : sha256Hex('');
    const auditEntry = this.audit.log({
      caseId,
      inputSha256,
      outputSha256,
      entityCounts,
      gatePassed: gateVerdict.passed,
    });

    const result: RedactDocumentResult = {
      gatePassed: gateVerdict.passed,
      buffer:
        gateVerdict.passed && outputBuffer !== undefined ? outputBuffer : null,
      safeText,
      gateVerdict,
      entityCounts,
      redactionCount: redactionMatches.length,
      caseId,
      pack: packName,
      kind,
      fileName,
      mimeType: mimeTypeForFileName(fileName),
      auditEntry,
    };
    if (savedFinanceProfile !== undefined) {
      result.financeProfile = savedFinanceProfile;
    }
    return result;
  }

  async rehydrateDocument(
    options: RehydrateDocumentOptions,
  ): Promise<RehydrateDocumentResult> {
    const { fileName, pack: packName, caseId } = options;
    assertNonEmptyString(caseId, 'caseId');
    assertNonEmptyString(fileName, 'fileName');
    const input = Buffer.from(options.input);
    const kind = detectDocumentKind(fileName);
    const vault = this.vault;

    let checksPassed = true;
    let outputBuffer: Buffer | null = null;
    let preview = '';
    let entityCounts: EntityCounts = {};
    let unresolvedPlaceholders: string[] = [];
    let conservation: FinanceConservationReport | undefined;

    if (kind === 'text') {
      const parsed = parseText(input, { fileName });
      entityCounts = countPlaceholders(parsed.text);
      const restoredText = rehydrateText(parsed.text, vault, caseId);
      outputBuffer = rebuildText(parsed, restoredText);
      preview = restoredText;
      unresolvedPlaceholders = collectUnresolvedPlaceholders(restoredText);
    } else if (kind === 'docx') {
      const parsed = await parseDocx(input);
      entityCounts = countPlaceholders(parsed.text);
      const restored = await rehydrateDocx(input, vault, caseId);
      outputBuffer = restored.buffer;
      preview = restored.text;
      unresolvedPlaceholders = restored.unresolvedPlaceholders;
    } else {
      const inputWorkbook = await parseXlsx(input);
      entityCounts = countPlaceholders(flattenXlsxText(inputWorkbook));
      const profile =
        packName === 'finance' ? vault.getFinanceProfile(caseId) : undefined;
      const hasResolvedColumns =
        profile !== undefined &&
        Object.values(profile.resolvedColumnsBySheet).some(
          (columns) => columns.length > 0,
        );

      let restored: XlsxRehydrationResult;
      if (profile !== undefined && hasResolvedColumns) {
        const scaler = new FinancialNumericScaler();
        const amountOptions: XlsxAmountOptions = {
          resolvedColumnsBySheet: profile.resolvedColumnsBySheet,
          headerRow: profile.headerRow,
          dataStartRow: profile.dataStartRow,
          scaler,
          context: profile.context,
        };
        restored = await rehydrateXlsx(input, vault, caseId, amountOptions);
        conservation = verifyXlsxFinanceConservation(
          inputWorkbook,
          restored.workbook,
          profile,
          scaler,
        );
        checksPassed = conservation.valid;
      } else {
        restored = await rehydrateXlsx(input, vault, caseId);
      }
      preview = flattenXlsxText(restored.workbook);
      unresolvedPlaceholders = restored.unresolvedPlaceholders;
      outputBuffer = checksPassed ? restored.buffer : null;
    }

    const outputSha256 =
      checksPassed && outputBuffer !== null
        ? sha256Hex(outputBuffer)
        : sha256Hex('');
    const auditEntry = this.audit.log({
      caseId,
      inputSha256: sha256Hex(input),
      outputSha256,
      entityCounts,
      gatePassed: checksPassed,
    });

    const result: RehydrateDocumentResult = {
      checksPassed,
      buffer: checksPassed ? outputBuffer : null,
      caseId,
      pack: packName,
      kind,
      fileName,
      mimeType: mimeTypeForFileName(fileName),
      preview,
      entityCounts,
      unresolvedPlaceholders,
      auditEntry,
    };
    if (conservation !== undefined) {
      result.conservation = conservation;
    }
    return result;
  }

  /**
   * Persistent stdin-pipe path. Mappings and the audit entry are retained for
   * a caller-supplied caseId, so a later rehydrate can resolve the output.
   */
  async pipeText(options: PipeTextOptions): Promise<PipeTextResult> {
    assertNonEmptyString(options.caseId, 'caseId');
    if (typeof options.text !== 'string') {
      throw new TypeError('text must be a string');
    }
    const pack = buildPolicyPack(options.pack, options.partyNames);
    const vault = this.vault;
    const gate = new ZeroLeakInvariantGate();
    const redacted = redactText(options.text, pack, vault, options.caseId);
    const gateVerdict = gate.verifyOutbound(redacted.safeText, vault, pack);
    const entityCounts = countEntityMatches(redacted.matches);
    const auditEntry = this.audit.log({
      caseId: options.caseId,
      inputSha256: sha256Hex(options.text),
      outputSha256: gateVerdict.passed
        ? sha256Hex(redacted.safeText)
        : sha256Hex(''),
      entityCounts,
      gatePassed: gateVerdict.passed,
    });

    return {
      caseId: options.caseId,
      safeText: redacted.safeText,
      gatePassed: gateVerdict.passed,
      gateVerdict,
      entityCounts,
      auditEntry,
    };
  }
}

/**
 * In-memory text redaction used by `veil pipe` when no caseId was supplied.
 * Nothing is written to disk and no audit entry is created.
 */
export function redactTextEphemerally(options: {
  text: string;
  pack: PackName;
  partyNames?: string | readonly string[];
  caseId?: string;
}): EphemeralPipeResult {
  if (typeof options.text !== 'string') {
    throw new TypeError('text must be a string');
  }
  const caseId = options.caseId ?? `pipe-${randomUUID()}`;
  const pack = buildPolicyPack(options.pack, options.partyNames);
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const redacted = redactText(options.text, pack, vault, caseId);
  const gateVerdict = gate.verifyOutbound(redacted.safeText, vault, pack);

  return {
    caseId,
    safeText: redacted.safeText,
    gatePassed: gateVerdict.passed,
    gateVerdict,
    entityCounts: countEntityMatches(redacted.matches),
  };
}
