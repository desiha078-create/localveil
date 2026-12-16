import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';

import {
  ENTITY_CATEGORIES,
  type EntityCategory,
} from './types.js';

/**
 * The only representation of a mapping that leaves the vault. The original
 * value exists solely inside `originalCipher` as an AES-256-GCM envelope.
 */
export interface MappingEntry {
  readonly caseId: string;
  readonly category: EntityCategory;
  readonly placeholder: string;
  readonly originalCipher: string;
}

/**
 * Storage boundary used by the redaction pipeline and the outbound gate.
 * Implementations must keep mappings isolated by caseId.
 */
export interface VaultStore {
  getOrCreatePlaceholder(
    caseId: string,
    category: EntityCategory,
    original: string,
  ): string;
  resolveToken(caseId: string, token: string): string | undefined;
  listSensitiveOriginals(caseId?: string): string[];
  listMappings(caseId: string): MappingEntry[];
  purge(caseId: string): number;
}

const PLACEHOLDER_SOURCE = String.raw`\[(?:${ENTITY_CATEGORIES.join('|')})_(?:[A-Z]+|\d+)\]`;
const PLACEHOLDER_EXACT = new RegExp(`^(?:${PLACEHOLDER_SOURCE})$`);

/**
 * A fresh global placeholder matcher. Callers should use this instead of
 * sharing a stateful RegExp instance across calls.
 */
export function createPlaceholderRegex(): RegExp {
  return new RegExp(PLACEHOLDER_SOURCE, 'g');
}

/**
 * True only for a complete placeholder in the exact form the vault emits,
 * for example `[ORG_A]`, `[ORG_AA]` or `[SECRET_1]`.
 */
export function isPlaceholder(token: string): boolean {
  return PLACEHOLDER_EXACT.test(token);
}

const CIPHER_VERSION = 'v1';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ALPHA_LABEL_CATEGORIES: ReadonlySet<EntityCategory> = new Set<EntityCategory>([
  'ORG',
  'PERSON',
]);

interface CaseState {
  readonly byFingerprint: Map<string, MappingEntry>;
  readonly byPlaceholder: Map<string, MappingEntry>;
  readonly nextLabelIndex: Map<EntityCategory, number>;
}

function defaultCaseState(): CaseState {
  return {
    byFingerprint: new Map<string, MappingEntry>(),
    byPlaceholder: new Map<string, MappingEntry>(),
    nextLabelIndex: new Map<EntityCategory, number>(),
  };
}

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
}

function assertCategory(value: unknown): asserts value is EntityCategory {
  if (
    typeof value !== 'string' ||
    !(ENTITY_CATEGORIES as readonly string[]).includes(value)
  ) {
    throw new TypeError(`Unknown entity category: ${String(value)}`);
  }
}

function alphaLabel(index: number): string {
  let remaining = Math.max(0, Math.trunc(index));
  let label = '';

  do {
    label = String.fromCharCode(65 + (remaining % 26)) + label;
    remaining = Math.floor(remaining / 26) - 1;
  } while (remaining >= 0);

  return label;
}

function formatPlaceholder(category: EntityCategory, index: number): string {
  const label = ALPHA_LABEL_CATEGORIES.has(category)
    ? alphaLabel(index)
    : String(index + 1);
  return `[${category}_${label}]`;
}

function aadFor(
  caseId: string,
  category: EntityCategory,
  placeholder: string,
): Buffer {
  return Buffer.from(
    JSON.stringify([CIPHER_VERSION, caseId, category, placeholder]),
    'utf8',
  );
}

/**
 * Week-1 vault backed by process memory.
 *
 * Security properties:
 * - `original` is never retained or exposed in plaintext by the store. Lookup
 *   of an existing mapping uses a keyed HMAC fingerprint, and the original
 *   itself is only recoverable by decrypting `originalCipher`.
 * - Ciphertext is AES-256-GCM with a random 96-bit IV and AAD bound to the
 *   case, category and placeholder.
 * - Placeholders and lookup structures are isolated per caseId.
 */
export class InMemoryVaultStore implements VaultStore {
  private readonly key: Buffer;
  private readonly fingerprintKey: Buffer;
  private readonly cases = new Map<string, CaseState>();

  constructor(encryptionKey?: Uint8Array) {
    if (encryptionKey === undefined) {
      this.key = randomBytes(32);
    } else {
      if (encryptionKey.byteLength !== 32) {
        throw new RangeError('Encryption key must be exactly 32 bytes for AES-256-GCM');
      }
      this.key = Buffer.from(encryptionKey);
    }

    this.fingerprintKey = createHmac('sha256', this.key)
      .update('localveil:vault:fingerprint:v1')
      .digest();
  }

  getOrCreatePlaceholder(
    caseId: string,
    category: EntityCategory,
    original: string,
  ): string {
    assertNonEmptyString(caseId, 'caseId');
    assertCategory(category);
    assertNonEmptyString(original, 'original');

    let state = this.cases.get(caseId);
    if (state === undefined) {
      state = defaultCaseState();
      this.cases.set(caseId, state);
    }

    const fingerprint = this.fingerprint(caseId, category, original);
    const existing = state.byFingerprint.get(fingerprint);
    if (existing !== undefined) {
      return existing.placeholder;
    }

    let index = state.nextLabelIndex.get(category) ?? 0;
    let placeholder = formatPlaceholder(category, index);
    while (state.byPlaceholder.has(placeholder)) {
      index += 1;
      placeholder = formatPlaceholder(category, index);
    }
    state.nextLabelIndex.set(category, index + 1);

    const entry: MappingEntry = Object.freeze({
      caseId,
      category,
      placeholder,
      originalCipher: this.encryptOriginal(original, caseId, category, placeholder),
    });

    state.byFingerprint.set(fingerprint, entry);
    state.byPlaceholder.set(placeholder, entry);
    return placeholder;
  }

  resolveToken(caseId: string, token: string): string | undefined {
    assertNonEmptyString(caseId, 'caseId');
    if (typeof token !== 'string') {
      return undefined;
    }

    const entry = this.cases.get(caseId)?.byPlaceholder.get(token);
    if (entry === undefined) {
      return undefined;
    }

    return this.decryptEntry(entry);
  }

  /**
   * Decrypts every stored mapping (or only one case) for the outbound gate.
   * Returned values are fresh strings and are never cached by the vault.
   */
  listSensitiveOriginals(caseId?: string): string[] {
    const states: CaseState[] = [];

    if (caseId === undefined) {
      for (const state of this.cases.values()) {
        states.push(state);
      }
    } else {
      assertNonEmptyString(caseId, 'caseId');
      const state = this.cases.get(caseId);
      if (state !== undefined) {
        states.push(state);
      }
    }

    const originals: string[] = [];
    for (const state of states) {
      for (const entry of state.byPlaceholder.values()) {
        originals.push(this.decryptEntry(entry));
      }
    }
    return originals;
  }

  listMappings(caseId: string): MappingEntry[] {
    assertNonEmptyString(caseId, 'caseId');
    const state = this.cases.get(caseId);
    if (state === undefined) {
      return [];
    }
    return Array.from(state.byPlaceholder.values(), (entry) => ({ ...entry }));
  }

  purge(caseId: string): number {
    assertNonEmptyString(caseId, 'caseId');
    const state = this.cases.get(caseId);
    if (state === undefined) {
      return 0;
    }
    const removed = state.byPlaceholder.size;
    this.cases.delete(caseId);
    return removed;
  }

  /**
   * Number of placeholders currently held for a case. Protected helper for
   * persistent subclasses that need to know whether an operation changed it.
   */
  protected mappingCount(caseId: string): number {
    return this.cases.get(caseId)?.byPlaceholder.size ?? 0;
  }

  /**
   * Rehydrates an already-encrypted set of mappings, for example after loading
   * an authenticated encrypted vault file. Every `originalCipher` is validated
   * with this store's key before it becomes resolvable.
   */
  protected loadCaseMappings(
    caseId: string,
    entries: readonly MappingEntry[],
  ): void {
    assertNonEmptyString(caseId, 'caseId');
    const state = defaultCaseState();

    for (const loaded of entries) {
      if (loaded.caseId !== caseId) {
        throw new Error('Vault mapping belongs to a different case');
      }
      assertCategory(loaded.category);
      assertNonEmptyString(loaded.placeholder, 'placeholder');
      assertNonEmptyString(loaded.originalCipher, 'originalCipher');
      if (!PLACEHOLDER_EXACT.test(loaded.placeholder)) {
        throw new Error('Invalid placeholder stored in vault');
      }
      if (state.byPlaceholder.has(loaded.placeholder)) {
        throw new Error('Duplicate placeholder stored in vault');
      }

      const entry: MappingEntry = Object.freeze({
        caseId,
        category: loaded.category,
        placeholder: loaded.placeholder,
        originalCipher: loaded.originalCipher,
      });
      const original = this.decryptEntry(entry);
      const fingerprint = this.fingerprint(caseId, entry.category, original);
      if (state.byFingerprint.has(fingerprint)) {
        throw new Error('Duplicate original stored in vault');
      }
      state.byFingerprint.set(fingerprint, entry);
      state.byPlaceholder.set(entry.placeholder, entry);
    }

    this.cases.set(caseId, state);
  }

  private fingerprint(
    caseId: string,
    category: EntityCategory,
    original: string,
  ): string {
    return createHmac('sha256', this.fingerprintKey)
      .update(JSON.stringify([CIPHER_VERSION, caseId, category, original]), 'utf8')
      .digest('hex');
  }

  private encryptOriginal(
    original: string,
    caseId: string,
    category: EntityCategory,
    placeholder: string,
  ): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    cipher.setAAD(aadFor(caseId, category, placeholder));

    const ciphertext = Buffer.concat([
      cipher.update(original, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return [
      CIPHER_VERSION,
      iv.toString('base64url'),
      authTag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  private decryptEntry(entry: MappingEntry): string {
    const parts = entry.originalCipher.split(':');
    if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
      throw new Error('Invalid encrypted vault envelope');
    }

    const [, ivPart, tagPart, ciphertextPart] = parts;
    if (
      ivPart === undefined ||
      tagPart === undefined ||
      ciphertextPart === undefined ||
      !BASE64URL.test(ivPart) ||
      !BASE64URL.test(tagPart) ||
      !BASE64URL.test(ciphertextPart)
    ) {
      throw new Error('Invalid encrypted vault envelope');
    }

    const iv = Buffer.from(ivPart, 'base64url');
    const authTag = Buffer.from(tagPart, 'base64url');
    const ciphertext = Buffer.from(ciphertextPart, 'base64url');
    if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
      throw new Error('Invalid encrypted vault envelope');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAAD(aadFor(entry.caseId, entry.category, entry.placeholder));
    decipher.setAuthTag(authTag);

    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
  }
}
