import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import type { ScaleContext } from './scaler.js';
import type { EntityCategory } from './types.js';
import {
  InMemoryVaultStore,
  type MappingEntry,
  type VaultStore,
} from './vault.js';

export const DEFAULT_DATA_DIRECTORY = '.localveil';
export const MASTER_KEY_FILENAME = 'master.key';
export const PASSPHRASE_SALT_FILENAME = 'passphrase.salt';
export const VAULTS_SUBDIRECTORY = 'vaults';
export const VAULT_FILE_SUFFIX = '.enc.json';

/**
 * Persisted financial scaling settings. `context` is the NumericScaler
 * context; the remaining fields let a later CLI invocation or browser refresh
 * apply the exact same columns without asking the user to repeat `--amount-cols`.
 */
export interface FinanceScaleProfile {
  context: ScaleContext;
  /** Original selectors supplied by the caller, e.g. ["收入", "成本"]. */
  amountColumns: string[];
  /** Resolved 1-based worksheet column numbers, keyed by worksheet name. */
  resolvedColumnsBySheet: Record<string, number[]>;
  headerRow: number;
  dataStartRow: number;
  /** Last row that looks like a totals row, keyed by worksheet name. */
  totalRowIndexBySheet: Record<string, number | null>;
}

export interface EncryptedFileVaultStoreOptions {
  /**
   * The LocalVeil data directory. Defaults to `.localveil` in the current
   * working directory. Vault files live in `<directory>/vaults`.
   */
  directory?: string;
  /** Explicit 32-byte master key. Mutually exclusive with `passphrase`. */
  encryptionKey?: Uint8Array;
  /** Passphrase used with scrypt. Mutually exclusive with `encryptionKey`. */
  passphrase?: string;
}

interface PersistedCasePayload {
  version: 1;
  caseId: string;
  mappings: MappingEntry[];
  financeProfile: FinanceScaleProfile | null;
}

const CASE_FILE_VERSION = 1;
const ENVELOPE_VERSION = 1;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const MASTER_KEY_BYTES = 32;
const PASSPHRASE_SALT_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertCaseId(caseId: unknown): asserts caseId is string {
  if (typeof caseId !== 'string' || caseId.length === 0) {
    throw new TypeError('caseId must be a non-empty string');
  }
}

function ensureDirectory(directory: string): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
}

function readOrCreateSecretFile(path: string, length: number): Buffer {
  ensureDirectory(dirname(path));
  if (existsSync(path)) {
    const existing = readFileSync(path);
    if (existing.length !== length) {
      throw new Error(
        `Invalid secret file ${path}: expected ${length} bytes, found ${existing.length}`,
      );
    }
    return existing;
  }

  const generated = randomBytes(length);
  try {
    writeFileSync(path, generated, { mode: 0o600, flag: 'wx' });
    return generated;
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
    if (code === 'EEXIST') {
      const existing = readFileSync(path);
      if (existing.length !== length) {
        throw new Error(
          `Invalid secret file ${path}: expected ${length} bytes, found ${existing.length}`,
        );
      }
      return existing;
    }
    throw error;
  }
}

function resolveRootKey(
  options: EncryptedFileVaultStoreOptions,
  directory: string,
): Buffer {
  if (options.encryptionKey !== undefined && options.passphrase !== undefined) {
    throw new TypeError('Provide either encryptionKey or passphrase, not both');
  }

  if (options.encryptionKey !== undefined) {
    if (options.encryptionKey.byteLength !== 32) {
      throw new RangeError('Encryption key must be exactly 32 bytes for AES-256-GCM');
    }
    return Buffer.from(options.encryptionKey);
  }

  if (options.passphrase !== undefined) {
    if (typeof options.passphrase !== 'string' || options.passphrase.length === 0) {
      throw new RangeError('passphrase must be a non-empty string');
    }
    const salt = readOrCreateSecretFile(
      join(directory, PASSPHRASE_SALT_FILENAME),
      PASSPHRASE_SALT_BYTES,
    );
    return scryptSync(options.passphrase, salt, 32, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
  }

  return readOrCreateSecretFile(
    join(directory, MASTER_KEY_FILENAME),
    MASTER_KEY_BYTES,
  );
}

function derivePurposeKey(rootKey: Buffer, purpose: string): Buffer {
  return createHmac('sha256', rootKey)
    .update(`localveil:file-vault:${purpose}:v1`)
    .digest();
}

function fileAadFor(caseId: string): Buffer {
  return Buffer.from(
    JSON.stringify(['localveil-vault-file', ENVELOPE_VERSION, caseId]),
    'utf8',
  );
}

function encryptCasePayload(
  payload: PersistedCasePayload,
  caseId: string,
  fileKey: Buffer,
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', fileKey, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  cipher.setAAD(fileAadFor(caseId));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return JSON.stringify({
    version: ENVELOPE_VERSION,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64url'),
    authTag: authTag.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  });
}

function decryptCasePayload(
  envelope: unknown,
  caseId: string,
  fileKey: Buffer,
): unknown {
  if (
    !isRecord(envelope) ||
    envelope.version !== ENVELOPE_VERSION ||
    envelope.algorithm !== 'aes-256-gcm' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.authTag !== 'string' ||
    typeof envelope.ciphertext !== 'string' ||
    !BASE64URL.test(envelope.iv) ||
    !BASE64URL.test(envelope.authTag) ||
    !BASE64URL.test(envelope.ciphertext)
  ) {
    throw new Error('Invalid vault file envelope');
  }

  const iv = Buffer.from(envelope.iv, 'base64url');
  const authTag = Buffer.from(envelope.authTag, 'base64url');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('Invalid vault file envelope');
  }

  const decipher = createDecipheriv('aes-256-gcm', fileKey, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAAD(fileAadFor(caseId));
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext) as unknown;
}

function isScaleContext(value: unknown): value is ScaleContext {
  return (
    isRecord(value) &&
    typeof value.factor === 'number' &&
    Number.isFinite(value.factor) &&
    value.factor > 0 &&
    typeof value.decimals === 'number' &&
    Number.isInteger(value.decimals) &&
    value.decimals >= 0
  );
}

function isIntegerRecord(
  value: unknown,
  nullable: boolean,
): value is Record<string, number | null> {
  if (!isRecord(value)) {
    return false;
  }
  for (const child of Object.values(value)) {
    if (nullable && child === null) {
      continue;
    }
    if (typeof child !== 'number' || !Number.isInteger(child) || child < 0) {
      return false;
    }
  }
  return true;
}

function isColumnArrayRecord(value: unknown): value is Record<string, number[]> {
  if (!isRecord(value)) {
    return false;
  }
  for (const child of Object.values(value)) {
    if (
      !Array.isArray(child) ||
      !child.every(
        (column) =>
          typeof column === 'number' &&
          Number.isInteger(column) &&
          column >= 1,
      )
    ) {
      return false;
    }
  }
  return true;
}

function isFinanceProfile(value: unknown): value is FinanceScaleProfile {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isScaleContext(value.context) &&
    Array.isArray(value.amountColumns) &&
    value.amountColumns.every((column) => typeof column === 'string') &&
    isColumnArrayRecord(value.resolvedColumnsBySheet) &&
    typeof value.headerRow === 'number' &&
    Number.isInteger(value.headerRow) &&
    value.headerRow >= 0 &&
    typeof value.dataStartRow === 'number' &&
    Number.isInteger(value.dataStartRow) &&
    value.dataStartRow >= 1 &&
    isIntegerRecord(value.totalRowIndexBySheet, true)
  );
}

function cloneFinanceProfile(profile: FinanceScaleProfile): FinanceScaleProfile {
  const resolved: Record<string, number[]> = {};
  for (const [sheet, columns] of Object.entries(profile.resolvedColumnsBySheet)) {
    resolved[sheet] = [...columns];
  }
  const totals: Record<string, number | null> = {};
  for (const [sheet, row] of Object.entries(profile.totalRowIndexBySheet)) {
    totals[sheet] = row;
  }
  return {
    context: { ...profile.context },
    amountColumns: [...profile.amountColumns],
    resolvedColumnsBySheet: resolved,
    headerRow: profile.headerRow,
    dataStartRow: profile.dataStartRow,
    totalRowIndexBySheet: totals,
  };
}

function validatePayload(
  payload: unknown,
  caseId: string,
): asserts payload is PersistedCasePayload {
  if (
    !isRecord(payload) ||
    payload.version !== CASE_FILE_VERSION ||
    payload.caseId !== caseId ||
    !Array.isArray(payload.mappings)
  ) {
    throw new Error('Invalid decrypted vault payload');
  }
  if (
    payload.financeProfile !== null &&
    payload.financeProfile !== undefined &&
    !isFinanceProfile(payload.financeProfile)
  ) {
    throw new Error('Invalid finance profile in decrypted vault payload');
  }
}

/**
 * Persistent, encrypted LocalVeil vault.
 *
 * Every `<directory>/vaults/<caseId>.enc.json` file is itself an AES-256-GCM
 * envelope. Its plaintext (mappings plus the optional finance scale profile)
 * is only ever held in memory. The per-original `originalCipher` envelopes are
 * still present inside that encrypted payload, so the inner vault key and the
 * outer file key are derived separately from the root key.
 *
 * Key resolution order:
 * 1. explicit `encryptionKey` (32 bytes),
 * 2. scrypt-derived key from `passphrase` plus `<directory>/passphrase.salt`,
 * 3. a reused/generated 32-byte `<directory>/master.key`.
 */
export class EncryptedFileVaultStore
  extends InMemoryVaultStore
  implements VaultStore
{
  readonly directory: string;
  readonly vaultDirectory: string;
  private readonly fileKey: Buffer;
  private readonly loadedCases = new Set<string>();
  private readonly financeProfiles = new Map<string, FinanceScaleProfile>();

  constructor(options: EncryptedFileVaultStoreOptions = {}) {
    const directory = resolve(options.directory ?? DEFAULT_DATA_DIRECTORY);
    const rootKey = resolveRootKey(options, directory);
    super(derivePurposeKey(rootKey, 'inner-vault'));

    this.directory = directory;
    this.vaultDirectory = join(directory, VAULTS_SUBDIRECTORY);
    this.fileKey = derivePurposeKey(rootKey, 'file-encryption');
    ensureDirectory(this.vaultDirectory);
  }

  filePathForCase(caseId: string): string {
    assertCaseId(caseId);
    const safeName = encodeURIComponent(caseId).replace(/\*/g, '%2A');
    return join(this.vaultDirectory, `${safeName}${VAULT_FILE_SUFFIX}`);
  }

  override getOrCreatePlaceholder(
    caseId: string,
    category: EntityCategory,
    original: string,
  ): string {
    this.ensureLoaded(caseId);
    const before = this.mappingCount(caseId);
    const placeholder = super.getOrCreatePlaceholder(caseId, category, original);
    if (this.mappingCount(caseId) !== before) {
      this.persistCase(caseId);
    }
    return placeholder;
  }

  override resolveToken(caseId: string, token: string): string | undefined {
    this.ensureLoaded(caseId);
    return super.resolveToken(caseId, token);
  }

  override listSensitiveOriginals(caseId?: string): string[] {
    if (caseId === undefined) {
      for (const storedCaseId of this.listStoredCaseIds()) {
        this.ensureLoaded(storedCaseId);
      }
      return super.listSensitiveOriginals();
    }
    this.ensureLoaded(caseId);
    return super.listSensitiveOriginals(caseId);
  }

  override listMappings(caseId: string): MappingEntry[] {
    this.ensureLoaded(caseId);
    return super.listMappings(caseId);
  }

  override purge(caseId: string): number {
    this.ensureLoaded(caseId);
    const removed = super.purge(caseId);
    this.financeProfiles.delete(caseId);
    this.loadedCases.delete(caseId);
    rmSync(this.filePathForCase(caseId), { force: true });
    return removed;
  }

  getScaleContext(caseId: string): ScaleContext | undefined {
    const profile = this.getFinanceProfile(caseId);
    return profile === undefined ? undefined : { ...profile.context };
  }

  setScaleContext(caseId: string, context: ScaleContext): void {
    assertCaseId(caseId);
    if (!isScaleContext(context)) {
      throw new RangeError('ScaleContext requires a positive finite factor and non-negative integer decimals');
    }
    this.ensureLoaded(caseId);
    const existing = this.financeProfiles.get(caseId);
    const profile: FinanceScaleProfile =
      existing === undefined
        ? {
            context: { ...context },
            amountColumns: [],
            resolvedColumnsBySheet: {},
            headerRow: 1,
            dataStartRow: 2,
            totalRowIndexBySheet: {},
          }
        : { ...cloneFinanceProfile(existing), context: { ...context } };
    this.financeProfiles.set(caseId, profile);
    this.persistCase(caseId);
  }

  getFinanceProfile(caseId: string): FinanceScaleProfile | undefined {
    this.ensureLoaded(caseId);
    const profile = this.financeProfiles.get(caseId);
    return profile === undefined ? undefined : cloneFinanceProfile(profile);
  }

  setFinanceProfile(caseId: string, profile: FinanceScaleProfile): void {
    assertCaseId(caseId);
    if (!isFinanceProfile(profile)) {
      throw new RangeError('Invalid finance scale profile');
    }
    this.ensureLoaded(caseId);
    this.financeProfiles.set(caseId, cloneFinanceProfile(profile));
    this.persistCase(caseId);
  }

  private listStoredCaseIds(): string[] {
    if (!existsSync(this.vaultDirectory)) {
      return [];
    }
    return readdirSync(this.vaultDirectory, { withFileTypes: true })
      .filter(
        (entry) => entry.isFile() && entry.name.endsWith(VAULT_FILE_SUFFIX),
      )
      .map((entry) => {
        const encoded = entry.name.slice(0, -VAULT_FILE_SUFFIX.length);
        try {
          return decodeURIComponent(encoded);
        } catch {
          throw new Error(`Invalid vault filename encoding: ${entry.name}`);
        }
      })
      .sort();
  }

  private ensureLoaded(caseId: string): void {
    assertCaseId(caseId);
    if (this.loadedCases.has(caseId)) {
      return;
    }

    const path = this.filePathForCase(caseId);
    if (existsSync(path)) {
      let envelope: unknown;
      try {
        envelope = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      } catch (error) {
        throw new Error(
          `Failed to read vault file for case "${caseId}": ${errorMessage(error)}`,
        );
      }

      let payload: unknown;
      try {
        payload = decryptCasePayload(envelope, caseId, this.fileKey);
      } catch {
        throw new Error(
          `Failed to decrypt vault file for case "${caseId}" (wrong key/passphrase or tampered file)`,
        );
      }
      validatePayload(payload, caseId);
      this.loadCaseMappings(caseId, payload.mappings);
      if (payload.financeProfile !== null && payload.financeProfile !== undefined) {
        this.financeProfiles.set(caseId, cloneFinanceProfile(payload.financeProfile));
      }
    }

    this.loadedCases.add(caseId);
  }

  private persistCase(caseId: string): void {
    const mappings = super.listMappings(caseId);
    const financeProfile = this.financeProfiles.get(caseId);
    if (mappings.length === 0 && financeProfile === undefined) {
      rmSync(this.filePathForCase(caseId), { force: true });
      return;
    }

    const payload: PersistedCasePayload = {
      version: CASE_FILE_VERSION,
      caseId,
      mappings,
      financeProfile:
        financeProfile === undefined ? null : cloneFinanceProfile(financeProfile),
    };
    const envelope = encryptCasePayload(payload, caseId, this.fileKey);
    ensureDirectory(this.vaultDirectory);
    const path = this.filePathForCase(caseId);
    const temporaryPath = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(temporaryPath, envelope, { encoding: 'utf8', mode: 0o600 });
    try {
      renameSync(temporaryPath, path);
    } catch (error) {
      rmSync(temporaryPath, { force: true });
      throw error;
    }
  }
}
