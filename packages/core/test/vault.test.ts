import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes } from 'node:crypto';
import test from 'node:test';

import {
  InMemoryVaultStore,
  isPlaceholder,
  type MappingEntry,
} from '../src/index.js';

test('same case and (category, original) always produce the same placeholder', () => {
  const vault = new InMemoryVaultStore();
  const caseId = 'case-consistency';

  const firstOrg = vault.getOrCreatePlaceholder(
    caseId,
    'ORG',
    'Acme Robotics Ltd',
  );
  const repeatedOrg = vault.getOrCreatePlaceholder(
    caseId,
    'ORG',
    'Acme Robotics Ltd',
  );
  const secondOrg = vault.getOrCreatePlaceholder(
    caseId,
    'ORG',
    'Globex Corporation',
  );
  const firstSecret = vault.getOrCreatePlaceholder(
    caseId,
    'SECRET',
    'sk-live-1234567890abcdef',
  );
  const repeatedSecret = vault.getOrCreatePlaceholder(
    caseId,
    'SECRET',
    'sk-live-1234567890abcdef',
  );
  const secondSecret = vault.getOrCreatePlaceholder(
    caseId,
    'SECRET',
    'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
  );

  assert.equal(firstOrg, '[ORG_A]');
  assert.equal(repeatedOrg, firstOrg);
  assert.equal(secondOrg, '[ORG_B]');
  assert.notEqual(secondOrg, firstOrg);
  assert.equal(firstSecret, '[SECRET_1]');
  assert.equal(repeatedSecret, firstSecret);
  assert.equal(secondSecret, '[SECRET_2]');
  assert.ok(isPlaceholder(firstOrg));
  assert.ok(isPlaceholder(secondSecret));
  assert.equal(isPlaceholder('[ORG_'), false);
  assert.equal(isPlaceholder('ORG_A]'), false);

  assert.equal(vault.resolveToken(caseId, firstOrg), 'Acme Robotics Ltd');
  assert.equal(vault.resolveToken(caseId, secondOrg), 'Globex Corporation');
  assert.equal(
    vault.resolveToken(caseId, firstSecret),
    'sk-live-1234567890abcdef',
  );
  assert.equal(vault.resolveToken(caseId, '[ORG_Z]'), undefined);
  assert.deepEqual(
    vault.listSensitiveOriginals(caseId).sort(),
    [
      'Acme Robotics Ltd',
      'Globex Corporation',
      'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
      'sk-live-1234567890abcdef',
    ].sort(),
  );
});

test('different caseIds are fully isolated even when token spellings collide', () => {
  const vault = new InMemoryVaultStore();

  const tokenInCaseA = vault.getOrCreatePlaceholder(
    'case-A',
    'ORG',
    'Acme Robotics Ltd',
  );
  const tokenInCaseB = vault.getOrCreatePlaceholder(
    'case-B',
    'ORG',
    'Globex Corporation',
  );

  // Both cases start at [ORG_A], but that token means different things per case.
  assert.equal(tokenInCaseA, '[ORG_A]');
  assert.equal(tokenInCaseB, '[ORG_A]');
  assert.equal(
    vault.resolveToken('case-A', tokenInCaseA),
    'Acme Robotics Ltd',
  );
  assert.equal(
    vault.resolveToken('case-B', tokenInCaseB),
    'Globex Corporation',
  );
  assert.equal(vault.resolveToken('case-A', '[ORG_B]'), undefined);

  // Adding Globex to case-A gets its own case-local token and cannot alter case-B.
  assert.equal(
    vault.getOrCreatePlaceholder('case-A', 'ORG', 'Globex Corporation'),
    '[ORG_B]',
  );
  assert.equal(
    vault.resolveToken('case-A', '[ORG_B]'),
    'Globex Corporation',
  );
  assert.equal(vault.resolveToken('case-B', '[ORG_B]'), undefined);

  assert.deepEqual(vault.listSensitiveOriginals('case-A').sort(), [
    'Acme Robotics Ltd',
    'Globex Corporation',
  ]);
  assert.deepEqual(vault.listSensitiveOriginals('case-B'), [
    'Globex Corporation',
  ]);
});

test('originals are stored only as AES-256-GCM ciphertext', () => {
  const key = randomBytes(32);
  const vault = new InMemoryVaultStore(key);
  const caseId = 'case-crypto';
  const category = 'ORG';
  const original = 'Acme Robotics Ltd';

  const token = vault.getOrCreatePlaceholder(caseId, category, original);
  const mappings = vault.listMappings(caseId);
  const mapping = mappings[0];
  assert.ok(mapping);
  assert.equal(mappings.length, 1);
  assert.equal(mapping.placeholder, token);
  assert.equal(mapping.category, category);
  assert.equal(mapping.originalCipher.includes(original), false);
  assert.equal(
    mapping.originalCipher.includes(Buffer.from(original).toString('base64url')),
    false,
  );
  assert.match(
    mapping.originalCipher,
    /^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/,
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(mapping, 'original'),
    false,
  );
  assert.equal(
    (mapping as unknown as Record<string, unknown>).original,
    undefined,
  );

  // Independently decrypt the envelope to prove it really is AES-256-GCM and
  // that the IV/tag lengths and AAD binding are what the vault claims.
  const [version, ivPart, tagPart, ciphertextPart] =
    mapping.originalCipher.split(':');
  assert.equal(version, 'v1');
  assert.ok(ivPart);
  assert.ok(tagPart);
  assert.ok(ciphertextPart);

  const iv = Buffer.from(ivPart, 'base64url');
  const authTag = Buffer.from(tagPart, 'base64url');
  assert.equal(iv.length, 12);
  assert.equal(authTag.length, 16);

  const decipher = createDecipheriv('aes-256-gcm', key, iv, {
    authTagLength: 16,
  });
  decipher.setAAD(
    Buffer.from(
      JSON.stringify(['v1', caseId, category, mapping.placeholder]),
      'utf8',
    ),
  );
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  assert.equal(plaintext, original);

  // The same key and same input still produce a fresh random IV/envelope.
  const secondVault = new InMemoryVaultStore(key);
  secondVault.getOrCreatePlaceholder(caseId, category, original);
  const secondMapping = secondVault.listMappings(caseId)[0];
  assert.ok(secondMapping);
  assert.notEqual(secondMapping.originalCipher, mapping.originalCipher);

  // All returned mapping metadata is a copy, not the vault's live object.
  (mapping as { placeholder: string }).placeholder = 'mutated';
  const freshMapping: MappingEntry | undefined = vault.listMappings(caseId)[0];
  assert.ok(freshMapping);
  assert.equal(freshMapping.placeholder, token);
  assert.equal(vault.resolveToken(caseId, token), original);

  assert.throws(
    () => new InMemoryVaultStore(randomBytes(31)),
    /exactly 32 bytes/,
  );
  assert.throws(
    () => new InMemoryVaultStore(randomBytes(33)),
    /exactly 32 bytes/,
  );
});

test('purge removes one case entirely and leaves other cases intact', () => {
  const vault = new InMemoryVaultStore();
  vault.getOrCreatePlaceholder('case-A', 'ORG', 'Acme Robotics Ltd');
  vault.getOrCreatePlaceholder('case-A', 'PERSON', 'Alice Zhang');
  const caseBToken = vault.getOrCreatePlaceholder(
    'case-B',
    'ORG',
    'Globex Corporation',
  );

  assert.equal(vault.purge('case-A'), 2);
  assert.deepEqual(vault.listMappings('case-A'), []);
  assert.deepEqual(vault.listSensitiveOriginals('case-A'), []);
  assert.equal(vault.resolveToken('case-A', '[ORG_A]'), undefined);
  assert.equal(vault.resolveToken('case-A', '[PERSON_A]'), undefined);

  // Case-B is untouched.
  assert.equal(
    vault.resolveToken('case-B', caseBToken),
    'Globex Corporation',
  );
  assert.deepEqual(vault.listSensitiveOriginals('case-B'), [
    'Globex Corporation',
  ]);
  assert.deepEqual(vault.listSensitiveOriginals(), ['Globex Corporation']);

  // A purged case starts fresh and old ciphertext/tokens cannot be resurrected.
  assert.equal(
    vault.getOrCreatePlaceholder('case-A', 'ORG', 'Acme Robotics Ltd'),
    '[ORG_A]',
  );
  assert.equal(
    vault.resolveToken('case-A', '[ORG_A]'),
    'Acme Robotics Ltd',
  );
  assert.equal(vault.purge('case-A'), 1);
  assert.equal(vault.resolveToken('case-A', '[ORG_A]'), undefined);
  assert.equal(vault.purge('unknown-case'), 0);
});
