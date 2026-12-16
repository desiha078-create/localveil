import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  EncryptedFileVaultStore,
  type FinanceScaleProfile,
} from '../src/index.js';

test('encrypted file vault persists mappings and finance scaling across instances', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-file-vault-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const encryptionKey = randomBytes(32);
  const caseId = 'case-persist';
  const firstOriginal = '北京星河科技有限公司';
  const secret = 'sk-live-persisted-1234567890';

  const firstInstance = new EncryptedFileVaultStore({
    directory,
    encryptionKey,
  });
  const orgToken = firstInstance.getOrCreatePlaceholder(
    caseId,
    'ORG',
    firstOriginal,
  );
  const secretToken = firstInstance.getOrCreatePlaceholder(
    caseId,
    'SECRET',
    secret,
  );
  assert.equal(orgToken, '[ORG_A]');
  assert.equal(secretToken, '[SECRET_1]');

  const profile: FinanceScaleProfile = {
    context: { factor: 1.37, decimals: 2 },
    amountColumns: ['金额'],
    resolvedColumnsBySheet: { Sheet1: [2] },
    headerRow: 1,
    dataStartRow: 2,
    totalRowIndexBySheet: { Sheet1: 4 },
  };
  firstInstance.setFinanceProfile(caseId, profile);
  assert.deepEqual(firstInstance.getScaleContext(caseId), profile.context);
  assert.equal(
    existsSync(join(directory, 'master.key')),
    false,
    'an explicit key must not create a local master key file',
  );

  const vaultPath = firstInstance.filePathForCase(caseId);
  assert.ok(vaultPath.endsWith('case-persist.enc.json'));
  const encryptedAtRest = readFileSync(vaultPath, 'utf8');
  assert.match(encryptedAtRest, /"algorithm":"aes-256-gcm"/);
  for (const plaintext of [
    firstOriginal,
    secret,
    orgToken,
    secretToken,
    '"factor"',
    '"mappings"',
    '北京星河',
  ]) {
    assert.equal(
      encryptedAtRest.includes(plaintext),
      false,
      `encrypted file must not contain ${plaintext}`,
    );
  }

  // Simulate a new CLI process or page refresh: a brand-new object instance
  // reads the encrypted file and must resolve and continue the same mapping.
  const secondInstance = new EncryptedFileVaultStore({
    directory,
    encryptionKey,
  });
  assert.equal(secondInstance.resolveToken(caseId, orgToken), firstOriginal);
  assert.equal(secondInstance.resolveToken(caseId, secretToken), secret);
  assert.deepEqual(secondInstance.getScaleContext(caseId), profile.context);
  assert.deepEqual(secondInstance.getFinanceProfile(caseId), profile);
  assert.deepEqual(
    secondInstance.listSensitiveOriginals().sort(),
    [firstOriginal, secret].sort(),
  );

  const nextToken = secondInstance.getOrCreatePlaceholder(
    caseId,
    'ORG',
    '上海云帆贸易有限公司',
  );
  assert.equal(nextToken, '[ORG_B]');

  const thirdInstance = new EncryptedFileVaultStore({
    directory,
    encryptionKey,
  });
  assert.equal(
    thirdInstance.resolveToken(caseId, nextToken),
    '上海云帆贸易有限公司',
  );
  assert.deepEqual(
    thirdInstance.listMappings(caseId).map((entry) => entry.placeholder),
    ['[ORG_A]', '[SECRET_1]', '[ORG_B]'],
  );

  // A separate case lives in a separate encrypted file.
  thirdInstance.getOrCreatePlaceholder('case-other', 'ORG', 'Acme Robotics Ltd');
  assert.notEqual(
    thirdInstance.filePathForCase('case-other'),
    vaultPath,
  );
  assert.equal(
    thirdInstance.filePathForCase('case-other').endsWith('case-other.enc.json'),
    true,
  );

  assert.equal(secondInstance.purge(caseId), 3);
  assert.equal(existsSync(vaultPath), false);
  const afterPurge = new EncryptedFileVaultStore({ directory, encryptionKey });
  assert.equal(afterPurge.resolveToken(caseId, orgToken), undefined);
  assert.deepEqual(afterPurge.listSensitiveOriginals(caseId), []);
});

test('without a key or passphrase the vault generates and reuses .localveil/master.key', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-master-key-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const caseId = 'case-master-key';

  const firstInstance = new EncryptedFileVaultStore({ directory });
  const masterKeyPath = join(directory, 'master.key');
  assert.equal(existsSync(masterKeyPath), true);
  const masterKey = readFileSync(masterKeyPath);
  assert.equal(masterKey.length, 32);
  const token = firstInstance.getOrCreatePlaceholder(
    caseId,
    'ORG',
    'Acme Robotics Ltd',
  );

  const secondInstance = new EncryptedFileVaultStore({ directory });
  assert.equal(Buffer.compare(readFileSync(masterKeyPath), masterKey), 0);
  assert.equal(secondInstance.resolveToken(caseId, token), 'Acme Robotics Ltd');
  assert.equal(existsSync(join(directory, 'passphrase.salt')), false);
});

test('passphrase mode derives a stable key and rejects a wrong passphrase', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'localveil-passphrase-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const caseId = 'case-passphrase';
  const passphrase = 'correct horse battery staple';
  const original = '上海云帆贸易有限公司';

  const firstInstance = new EncryptedFileVaultStore({
    directory,
    passphrase,
  });
  const token = firstInstance.getOrCreatePlaceholder(
    caseId,
    'ORG',
    original,
  );
  assert.equal(existsSync(join(directory, 'passphrase.salt')), true);
  assert.equal(existsSync(join(directory, 'master.key')), false);

  const secondInstance = new EncryptedFileVaultStore({
    directory,
    passphrase,
  });
  assert.equal(secondInstance.resolveToken(caseId, token), original);

  const wrongInstance = new EncryptedFileVaultStore({
    directory,
    passphrase: 'this is the wrong passphrase',
  });
  assert.throws(
    () => wrongInstance.listMappings(caseId),
    /Failed to decrypt vault file/,
  );
  assert.throws(
    () => new EncryptedFileVaultStore({ directory, passphrase: '' }),
    /non-empty string/,
  );
  assert.throws(
    () =>
      new EncryptedFileVaultStore({
        directory,
        passphrase,
        encryptionKey: randomBytes(32),
      }),
    /not both/,
  );
});
