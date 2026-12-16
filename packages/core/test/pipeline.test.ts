import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GateBlockedError,
  HashChainAuditLogger,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  executeSafePipeline,
  sha256Hex,
  type PolicyPack,
} from '../src/index.js';

test('end-to-end pipeline redacts, dispatches, rehydrates losslessly, and leaves an intact audit chain', async () => {
  const caseId = 'case-e2e';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  const secret = 'sk-live-1234567890abcdef';
  const rawText =
    'Alice Zhang at Acme Robotics Ltd approved invoice INV-2048. ' +
    `API key: ${secret}.`;
  const pack: PolicyPack = {
    id: 'dev-e2e',
    name: 'Development E2E Pack',
    kind: 'dev',
    rules: [
      {
        id: 'person',
        category: 'PERSON',
        pattern: /\bAlice Zhang\b/g,
      },
      {
        id: 'org',
        category: 'ORG',
        pattern: /\bAcme Robotics Ltd\b/g,
      },
      {
        id: 'secret',
        category: 'SECRET',
        pattern: /\bsk-[A-Za-z0-9_-]{4,}\b/g,
      },
    ],
    forbiddenLeakPatterns: [/\bsk-[A-Za-z0-9_-]{8,}\b/g],
  };

  let dispatchCalls = 0;
  let observedSafeText = '';
  const result = await executeSafePipeline({
    caseId,
    rawText,
    pack,
    vault,
    gate,
    audit,
    dispatch: async (safeText) => {
      dispatchCalls += 1;
      observedSafeText = safeText;
      await Promise.resolve();
      // Simulate an external model that echoes the placeholders it received.
      return `Processed: ${safeText}`;
    },
  });

  assert.equal(dispatchCalls, 1);
  assert.equal(observedSafeText, result.safeText);
  assert.ok(result.safeText.includes('[PERSON_A]'));
  assert.ok(result.safeText.includes('[ORG_A]'));
  assert.ok(result.safeText.includes('[SECRET_1]'));
  for (const original of ['Alice Zhang', 'Acme Robotics Ltd', secret]) {
    assert.equal(
      result.safeText.includes(original),
      false,
      `safeText must not contain ${original}`,
    );
  }

  assert.equal(result.dispatchedText, `Processed: ${result.safeText}`);
  assert.equal(result.rehydratedText, `Processed: ${rawText}`);
  assert.equal(result.gateVerdict.passed, true);
  assert.deepEqual(result.gateVerdict.violations, []);
  assert.equal(result.redactions.length, 3);
  assert.deepEqual(result.entityCounts, {
    PERSON: 1,
    ORG: 1,
    SECRET: 1,
  });

  const entries = audit.getEntries();
  assert.equal(entries.length, 1);
  assert.equal(result.auditEntry.sequence, 1);
  assert.equal(result.auditEntry.gatePassed, true);
  assert.equal(result.auditEntry.inputSha256, sha256Hex(rawText));
  assert.equal(
    result.auditEntry.outputSha256,
    sha256Hex(result.rehydratedText),
  );
  assert.deepEqual(result.auditEntry.entityCounts, {
    PERSON: 1,
    ORG: 1,
    SECRET: 1,
  });
  assert.deepEqual(audit.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  const persisted = JSON.stringify(entries);
  for (const sensitive of [
    'Alice Zhang',
    'Acme Robotics Ltd',
    secret,
    '[SECRET_1]',
  ]) {
    assert.equal(
      persisted.includes(sensitive),
      false,
      `audit log must not contain ${sensitive}`,
    );
  }
});

test('a rule that misses a secret is blocked by the gate, dispatch is never called, and the block is audited', async () => {
  const caseId = 'case-blocked';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  const secret = 'sk-live-abcdef1234567890';
  const rawText = `Acme Robotics Ltd uses ${secret} for the integration.`;
  const pack: PolicyPack = {
    id: 'dev-missing-secret-rule',
    name: 'Deliberately Incomplete Pack',
    kind: 'dev',
    rules: [
      {
        id: 'org-only',
        category: 'ORG',
        pattern: /\bAcme Robotics Ltd\b/g,
      },
    ],
    // Neither a custom pattern nor a custom rule protects the sk- key.
    forbiddenLeakPatterns: [],
  };

  let dispatchCalls = 0;
  let caught: GateBlockedError | undefined;
  await assert.rejects(
    executeSafePipeline({
      caseId,
      rawText,
      pack,
      vault,
      gate,
      audit,
      dispatch: () => {
        dispatchCalls += 1;
        return 'this must never be produced';
      },
    }),
    (error: unknown) => {
      assert.ok(error instanceof GateBlockedError, 'expected GateBlockedError');
      caught = error;
      return true;
    },
  );

  assert.equal(dispatchCalls, 0);
  assert.ok(caught);
  assert.equal(caught.caseId, caseId);
  assert.equal(caught.verdict.passed, false);
  const leakViolation = caught.verdict.violations.find(
    (violation) => violation.code === 'FORBIDDEN_LEAK_PATTERN',
  );
  assert.ok(leakViolation);
  assert.equal(leakViolation.snippet.includes(secret), false);
  assert.ok(leakViolation.snippet.includes('*'));
  assert.equal(JSON.stringify(caught.verdict).includes(secret), false);
  assert.equal(caught.message.includes(secret), false);

  const entries = audit.getEntries();
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.ok(entry);
  assert.equal(entry.gatePassed, false);
  assert.equal(entry.inputSha256, sha256Hex(rawText));
  assert.equal(entry.outputSha256, sha256Hex(''));
  assert.deepEqual(entry.entityCounts, { ORG: 1 });
  assert.equal(caught.auditEntry.entryHash, entry.entryHash);
  assert.deepEqual(audit.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });

  const persisted = JSON.stringify(entries);
  assert.equal(persisted.includes(secret), false);
  assert.equal(persisted.includes('Acme Robotics Ltd'), false);
  assert.equal(persisted.includes('[ORG_A]'), false);
});
