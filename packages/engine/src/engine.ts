import { randomUUID } from 'node:crypto';
import { extname, join, parse as parsePath, resolve } from 'node:path';

import {
  DEFAULT_DATA_DIRECTORY,
  EncryptedFileVaultStore,
  FinancialNumericScaler,
  GateBlockedError,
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
  type InvariantGate,
  type PolicyPack,
  type RedactionMatch,
  type VaultStore,
} from '@localveil/core';
import {
  LICENSE_FEATURES,
  checkFeatureEntitlement,
  type LicenseFeature,
  type LicensePayload,
  type LicenseTier,
} from '@localveil/license';
import { askOpenAiCompatible } from '@localveil/llm-bridge';
import {
  extractPdfText,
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
import { LicenseRequiredError } from './errors.js';
import { resolveLicense } from './license-runtime.js';
import {
  buildPolicyPack,
  normalizeStringList,
  type PackName,
} from './packs.js';
import {
  loadLocalVeilPolicy,
  withPolicyGate,
  type LocalVeilPolicy,
} from './policy.js';

const FINANCE_HEADER_ROW = 1;
const FINANCE_DATA_START_ROW = 2;

export type DocumentKind = 'text' | 'docx' | 'xlsx' | 'pdf';

export interface LocalVeilEngineOptions {
  /** LocalVeil data directory; defaults to `.localveil` under the cwd. */
  dataDir?: string;
  /** Explicit 32-byte vault key. */
  encryptionKey?: Uint8Array;
  /** Vault passphrase; mutually exclusive with `encryptionKey`. */
  passphrase?: string;
  /** Override the audit JSONL path; defaults to `<dataDir>/audit.jsonl`. */
  auditLogPath?: string;
  /**
   * Offline Ed25519 license. When omitted, the engine also checks
   * LOCALVEIL_LICENSE_KEY and <dataDir>/license.key before falling back to the
   * community tier.
   */
  licenseKey?: string;
  /** Override the trust-anchor public key (tests / private deployments). */
  licensePublicKeyPem?: string;
  /** Optional path to localveil.policy.json (or LOCALVEIL_POLICY_PATH). */
  policyPath?: string;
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
  /** When omitted, an in-memory anonymous case is used for this call. */
  caseId?: string;
  partyNames?: string | readonly string[];
}

export interface PipeTextResult {
  caseId: string;
  pack: PackName;
  safeText: string;
  gatePassed: boolean;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
  auditEntry: AuditLogEntry;
}

export interface AskDocumentOptions {
  fileName: string;
  input: Uint8Array;
  pack: PackName;
  caseId: string;
  prompt: string;
  endpoint: string;
  model: string;
  apiKey?: string;
  partyNames?: string | readonly string[];
  timeoutMs?: number;
}

export interface AskDocumentResult {
  gatePassed: boolean;
  answer: string | null;
  rawAnswer: string | null;
  safeText: string | null;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
  auditEntry: AuditLogEntry;
  caseId: string;
  pack: PackName;
  kind: DocumentKind;
  fileName: string;
  httpStatus: number | null;
}

export type AuditReportFormat = 'markdown' | 'json';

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
  if (extension === '.pdf') {
    return 'pdf';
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
    case '.pdf':
      // PDFs are read-only inputs; the redacted/restored download is UTF-8 text.
      return 'text/plain; charset=utf-8';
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
  if (parsed.ext.toLowerCase() === '.pdf') {
    return `${parsed.name}.${label}.txt`;
  }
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
  readonly tier: LicenseTier;
  readonly license: LicensePayload | null;
  readonly entitlements: readonly LicenseFeature[];
  readonly policy: LocalVeilPolicy | null;
  readonly policyPath: string | null;
  private readonly audit: HashChainAuditLogger;
  private readonly vaultOptions: EncryptedFileVaultStoreOptions;
  private cachedVault: EncryptedFileVaultStore | undefined;
  private cachedMemoryVault: InMemoryVaultStore | undefined;

  constructor(options: LocalVeilEngineOptions = {}) {
    this.dataDir = resolve(options.dataDir ?? DEFAULT_DATA_DIRECTORY);
    this.auditLogPath = resolve(
      options.auditLogPath ?? join(this.dataDir, 'audit.jsonl'),
    );
    const resolvedLicense = resolveLicense({
      dataDir: this.dataDir,
      licenseKey: options.licenseKey,
      licensePublicKeyPem: options.licensePublicKeyPem,
    });
    this.tier = resolvedLicense.tier;
    this.license = resolvedLicense.payload;
    this.entitlements = resolvedLicense.features;

    const loadedPolicy = loadLocalVeilPolicy(options.policyPath);
    this.policy = loadedPolicy.policy;
    this.policyPath = loadedPolicy.path;
    if (
      this.policy !== null &&
      !this.hasFeature(LICENSE_FEATURES.POLICY_LOCK)
    ) {
      throw new LicenseRequiredError(
        LICENSE_FEATURES.POLICY_LOCK,
        this.tier,
        'enforcing localveil.policy.json',
      );
    }

    const persistentState = this.hasFeature(
      LICENSE_FEATURES.PERSISTENT_VAULT,
    );
    this.audit = persistentState
      ? new HashChainAuditLogger({ filePath: this.auditLogPath })
      : new HashChainAuditLogger();
    if (this.policy?.requireAudit === true && !persistentState) {
      throw new LicenseRequiredError(
        LICENSE_FEATURES.PERSISTENT_VAULT,
        this.tier,
        'required persistent audit',
      );
    }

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

  hasFeature(feature: LicenseFeature): boolean {
    return checkFeatureEntitlement(this.tier, feature);
  }

  private requireFeature(feature: LicenseFeature, operation?: string): void {
    if (!this.hasFeature(feature)) {
      throw new LicenseRequiredError(feature, this.tier, operation);
    }
  }

  private effectivePackName(requested: PackName): PackName {
    return this.policy?.lockedPack ?? requested;
  }

  private effectiveTerms(
    requested: string | readonly string[] | undefined,
  ): string[] {
    return normalizeStringList([
      ...(this.policy?.customTerms ?? []),
      ...normalizeStringList(requested),
    ]);
  }

  private resolvePolicyPack(
    requested: PackName,
    terms: string | readonly string[] | undefined,
  ): { packName: PackName; pack: PolicyPack } {
    const packName = this.effectivePackName(requested);
    return {
      packName,
      pack: buildPolicyPack(packName, this.effectiveTerms(terms)),
    };
  }

  private createGate(): InvariantGate {
    return withPolicyGate(new ZeroLeakInvariantGate(), this.policy);
  }

  private getPersistentVault(): EncryptedFileVaultStore {
    if (this.cachedVault === undefined) {
      this.cachedVault = new EncryptedFileVaultStore(this.vaultOptions);
    }
    return this.cachedVault;
  }

  private getMemoryVault(): InMemoryVaultStore {
    if (this.cachedMemoryVault === undefined) {
      this.cachedMemoryVault = new InMemoryVaultStore();
    }
    return this.cachedMemoryVault;
  }

  /**
   * Pro/team runs use the persistent encrypted vault; community runs keep a
   * single-session in-memory vault. Both are created lazily so read-only audit
   * operations do not generate master.key or any vault files.
   */
  get vault(): VaultStore {
    return this.hasFeature(LICENSE_FEATURES.PERSISTENT_VAULT)
      ? this.getPersistentVault()
      : this.getMemoryVault();
  }

  getAuditEntries(): AuditLogEntry[] {
    return this.audit.getEntries();
  }

  verifyAuditChain(): ChainVerificationResult {
    return this.audit.verifyChain();
  }

  /**
   * Team-only compliance report export. Omit caseId for the chain-wide report;
   * pass a caseId for a case-scoped report.
   */
  exportAuditReport(
    caseId?: string | null,
    format: AuditReportFormat = 'markdown',
  ): string {
    this.requireFeature(LICENSE_FEATURES.AUDIT_REPORT, 'compliance report export');
    if (caseId !== undefined && caseId !== null) {
      assertNonEmptyString(caseId, 'caseId');
    }
    return format === 'json'
      ? this.audit.exportComplianceJson(caseId)
      : this.audit.exportComplianceReport(caseId);
  }

  exportAuditReportJson(caseId?: string | null): string {
    return this.exportAuditReport(caseId, 'json');
  }

  async redactDocument(
    options: RedactDocumentOptions,
  ): Promise<RedactDocumentResult> {
    const { fileName, pack: requestedPack, caseId } = options;
    assertNonEmptyString(caseId, 'caseId');
    assertNonEmptyString(fileName, 'fileName');
    const input = Buffer.from(options.input);
    const kind = detectDocumentKind(fileName);
    const amountColumnSelectors = normalizeStringList(options.amountColumns);
    this.requireFeature(LICENSE_FEATURES.TEXT_REDACT, 'document redaction');
    this.requireFeature(LICENSE_FEATURES.GATE, 'outbound gate verification');
    if (kind === 'docx') {
      this.requireFeature(LICENSE_FEATURES.DOCX, 'DOCX redaction');
    } else if (kind === 'xlsx') {
      this.requireFeature(LICENSE_FEATURES.XLSX, 'XLSX redaction');
    }
    const resolvedPack = this.resolvePolicyPack(
      requestedPack,
      options.partyNames,
    );
    const { packName, pack } = resolvedPack;
    if (
      kind === 'xlsx' &&
      packName === 'finance' &&
      amountColumnSelectors.length > 0
    ) {
      this.requireFeature(
        LICENSE_FEATURES.FINANCE_SCALING,
        'finance-fidelity scaling',
      );
    }
    const vault = this.vault;
    const gate = this.createGate();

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
    } else if (kind === 'pdf') {
      const extracted = await extractPdfText(input);
      const redacted = redactText(extracted, pack, vault, caseId);
      safeText = redacted.safeText;
      redactionMatches = redacted.matches;
      gateVerdict = gate.verifyOutbound(safeText, vault, pack);
      if (gateVerdict.passed) {
        outputBuffer = Buffer.from(safeText, 'utf8');
      }
    } else {
      let redacted: XlsxRedactionResult;
      if (packName === 'finance' && amountColumnSelectors.length > 0) {
        const persistentVault = this.getPersistentVault();
        const originalWorkbook = await parseXlsx(input);
        const existingProfile = persistentVault.getFinanceProfile(caseId);
        const scaler = new FinancialNumericScaler();
        const context = existingProfile?.context ?? scaler.createContext(2);
        const amountOptions: XlsxAmountOptions = {
          columns: amountColumnSelectors,
          scaler,
          context,
          headerRow: FINANCE_HEADER_ROW,
          dataStartRow: FINANCE_DATA_START_ROW,
        };
        redacted = await redactXlsx(
          input,
          pack,
          persistentVault,
          caseId,
          amountOptions,
        );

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
      this.getPersistentVault().setFinanceProfile(caseId, candidateFinanceProfile);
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
    const { fileName, pack: requestedPack, caseId } = options;
    assertNonEmptyString(caseId, 'caseId');
    assertNonEmptyString(fileName, 'fileName');
    const input = Buffer.from(options.input);
    const kind = detectDocumentKind(fileName);
    const packName = this.effectivePackName(requestedPack);
    this.requireFeature(LICENSE_FEATURES.TEXT_REDACT, 'document rehydration');
    if (kind === 'docx') {
      this.requireFeature(LICENSE_FEATURES.DOCX, 'DOCX rehydration');
    } else if (kind === 'xlsx') {
      this.requireFeature(LICENSE_FEATURES.XLSX, 'XLSX rehydration');
    }
    if (kind === 'xlsx' && packName === 'finance') {
      this.requireFeature(
        LICENSE_FEATURES.FINANCE_SCALING,
        'finance-fidelity XLSX rehydration',
      );
    }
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
    } else if (kind === 'pdf') {
      const extracted = await extractPdfText(input);
      entityCounts = countPlaceholders(extracted);
      const restoredText = rehydrateText(extracted, vault, caseId);
      outputBuffer = Buffer.from(restoredText, 'utf8');
      preview = restoredText;
      unresolvedPlaceholders = collectUnresolvedPlaceholders(restoredText);
    } else {
      const inputWorkbook = await parseXlsx(input);
      entityCounts = countPlaceholders(flattenXlsxText(inputWorkbook));
      const persistentVault =
        packName === 'finance' ? this.getPersistentVault() : undefined;
      const profile = persistentVault?.getFinanceProfile(caseId);
      const xlsxVault: VaultStore = persistentVault ?? vault;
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
        restored = await rehydrateXlsx(
          input,
          xlsxVault,
          caseId,
          amountOptions,
        );
        conservation = verifyXlsxFinanceConservation(
          inputWorkbook,
          restored.workbook,
          profile,
          scaler,
        );
        checksPassed = conservation.valid;
      } else {
        restored = await rehydrateXlsx(input, xlsxVault, caseId);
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
   * Parses a file, builds the policy-controlled pack, and runs the AI bridge.
   * The bridge calls executeSafePipeline; the HTTP request is only reachable
   * through its dispatch callback, which the zero-leak gate must approve.
   */
  async askDocument(options: AskDocumentOptions): Promise<AskDocumentResult> {
    const { fileName, pack: requestedPack, caseId } = options;
    assertNonEmptyString(caseId, 'caseId');
    assertNonEmptyString(fileName, 'fileName');
    assertNonEmptyString(options.prompt, 'prompt');
    assertNonEmptyString(options.endpoint, 'endpoint');
    assertNonEmptyString(options.model, 'model');
    const input = Buffer.from(options.input);
    const kind = detectDocumentKind(fileName);
    this.requireFeature(LICENSE_FEATURES.TEXT_REDACT, 'AI document review');
    this.requireFeature(LICENSE_FEATURES.GATE, 'outbound gate verification');
    if (kind === 'docx') {
      this.requireFeature(LICENSE_FEATURES.DOCX, 'DOCX AI review');
    } else if (kind === 'xlsx') {
      this.requireFeature(LICENSE_FEATURES.XLSX, 'XLSX AI review');
    }
    const { packName, pack } = this.resolvePolicyPack(
      requestedPack,
      options.partyNames,
    );
    const vault = this.vault;
    const gate = this.createGate();

    let documentText: string;
    if (kind === 'text') {
      documentText = parseText(input, { fileName }).text;
    } else if (kind === 'docx') {
      documentText = (await parseDocx(input)).text;
    } else if (kind === 'pdf') {
      documentText = await extractPdfText(input);
    } else {
      documentText = flattenXlsxText(await parseXlsx(input));
    }

    try {
      const response = await askOpenAiCompatible({
        endpoint: options.endpoint,
        model: options.model,
        prompt: options.prompt,
        documentText,
        caseId,
        pack,
        vault,
        gate,
        audit: this.audit,
        ...(options.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
        ...(options.timeoutMs !== undefined
          ? { timeoutMs: options.timeoutMs }
          : {}),
      });
      return {
        gatePassed: true,
        answer: response.answer,
        rawAnswer: response.rawAnswer,
        safeText: response.safeText,
        gateVerdict: response.gateVerdict,
        entityCounts: response.entityCounts,
        auditEntry: response.auditEntry,
        caseId,
        pack: packName,
        kind,
        fileName,
        httpStatus: response.httpStatus,
      };
    } catch (error) {
      if (error instanceof GateBlockedError) {
        return {
          gatePassed: false,
          answer: null,
          rawAnswer: null,
          safeText: null,
          gateVerdict: error.verdict,
          entityCounts: error.auditEntry.entityCounts,
          auditEntry: error.auditEntry,
          caseId,
          pack: packName,
          kind,
          fileName,
          httpStatus: null,
        };
      }
      throw error;
    }
  }

  /**
   * Stdin-pipe path. A caller-supplied caseId retains mappings and audit state
   * for a later rehydrate when persistence is licensed; without a caseId the
   * call uses an anonymous in-memory vault for that single operation.
   */
  async pipeText(options: PipeTextOptions): Promise<PipeTextResult> {
    if (typeof options.text !== 'string') {
      throw new TypeError('text must be a string');
    }
    if (options.caseId !== undefined) {
      assertNonEmptyString(options.caseId, 'caseId');
    }
    this.requireFeature(LICENSE_FEATURES.TEXT_REDACT, 'pipe redaction');
    this.requireFeature(LICENSE_FEATURES.GATE, 'outbound gate verification');
    const anonymous = options.caseId === undefined;
    const caseId = options.caseId ?? `pipe-${randomUUID()}`;
    const { packName, pack } = this.resolvePolicyPack(
      options.pack,
      options.partyNames,
    );
    const vault = anonymous ? new InMemoryVaultStore() : this.vault;
    const gate = this.createGate();
    const redacted = redactText(options.text, pack, vault, caseId);
    const gateVerdict = gate.verifyOutbound(redacted.safeText, vault, pack);
    const entityCounts = countEntityMatches(redacted.matches);
    const auditEntry = this.audit.log({
      caseId,
      inputSha256: sha256Hex(options.text),
      outputSha256: gateVerdict.passed
        ? sha256Hex(redacted.safeText)
        : sha256Hex(''),
      entityCounts,
      gatePassed: gateVerdict.passed,
    });

    return {
      caseId,
      pack: packName,
      safeText: redacted.safeText,
      gatePassed: gateVerdict.passed,
      gateVerdict,
      entityCounts,
      auditEntry,
    };
  }
}

/**
 * Low-level one-shot in-memory text redaction helper. It intentionally does
 * not apply license or policy enforcement; product CLI/web paths route through
 * LocalVeilEngine instead.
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
