import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HIGH_RISK_LEAK_PATTERNS,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  type PolicyPack,
} from '../src/index.js';

function makePack(overrides: Partial<PolicyPack> = {}): PolicyPack {
  return {
    id: 'test-pack',
    name: 'Test Pack',
    kind: 'dev',
    rules: [],
    forbiddenLeakPatterns: [],
    ...overrides,
  };
}

test('blocks a vault original that survives in outbound text and masks the snippet', () => {
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const pack = makePack();
  const original = 'Alice Zhang';
  vault.getOrCreatePlaceholder('case-gate', 'PERSON', original);

  const verdict = gate.verifyOutbound(
    `Please contact ${original} before Friday.`,
    vault,
    pack,
  );

  assert.equal(verdict.passed, false);
  const violation = verdict.violations.find(
    (item) => item.code === 'RESIDUAL_ORIGINAL',
  );
  assert.ok(violation);
  assert.equal(violation.snippet.includes(original), false);
  assert.equal(violation.snippet, 'Al*******ng');
  assert.ok(violation.snippet.includes('*'));
  assert.equal(violation.message.includes(original), false);
});

test('vault originals from every case are checked, not just the active case', () => {
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  vault.getOrCreatePlaceholder('case-one', 'ORG', 'Acme Robotics Ltd');
  vault.getOrCreatePlaceholder('case-two', 'SECRET', 'sk-live-abcdefghijklmnop');

  const verdict = gate.verifyOutbound(
    'Cross-case leak: sk-live-abcdefghijklmnop is still visible.',
    vault,
    makePack(),
  );

  assert.equal(verdict.passed, false);
  assert.ok(
    verdict.violations.some((item) => item.code === 'RESIDUAL_ORIGINAL'),
  );
});

test('built-in high-risk fallbacks block sk-, ghp_, ID numbers and PEM headers with no rule configuration', () => {
  const gate = new ZeroLeakInvariantGate();
  const pack = makePack();
  const samples = [
    'sk-proj-abc123def456ghi789',
    'sk-live-1234567890abcdef',
    'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
    '110101199003071234',
    'AKIAIOSFODNN7EXAMPLE',
    '-----BEGIN RSA PRIVATE KEY-----',
  ];

  for (const sensitive of samples) {
    const verdict = gate.verifyOutbound(
      `Leaked value: ${sensitive} (end)`,
      new InMemoryVaultStore(),
      pack,
    );
    assert.equal(verdict.passed, false, `${sensitive} must be blocked`);
    const violation = verdict.violations.find(
      (item) => item.code === 'FORBIDDEN_LEAK_PATTERN',
    );
    assert.ok(violation, `missing FORBIDDEN_LEAK_PATTERN for ${sensitive}`);
    assert.equal(violation.snippet.includes(sensitive), false);
    assert.equal(violation.message.includes(sensitive), false);
    assert.ok(violation.snippet.includes('*'));
  }

  // The built-in list is always consulted even with an empty configured list.
  assert.ok(HIGH_RISK_LEAK_PATTERNS.length > 0);
  assert.deepEqual(pack.forbiddenLeakPatterns, []);
  const skOnly = gate.verifyOutbound(
    'sk-12345678',
    new InMemoryVaultStore(),
    makePack(),
  );
  assert.equal(skOnly.passed, false);
});

test('pack-configured forbidden patterns are enforced in addition to built-ins', () => {
  const gate = new ZeroLeakInvariantGate();
  const pack = makePack({ forbiddenLeakPatterns: [/\bINTERNAL-\d{4}\b/g] });

  const verdict = gate.verifyOutbound(
    'Reference INTERNAL-4242 must not leave this machine.',
    new InMemoryVaultStore(),
    pack,
  );

  assert.equal(verdict.passed, false);
  assert.ok(
    verdict.violations.some(
      (item) =>
        item.code === 'FORBIDDEN_LEAK_PATTERN' &&
        item.snippet.includes('*') &&
        !item.snippet.includes('INTERNAL-4242'),
    ),
  );
});

test('clean redacted text with complete placeholders passes', () => {
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  vault.getOrCreatePlaceholder('case-clean', 'ORG', 'Acme Robotics Ltd');
  vault.getOrCreatePlaceholder('case-clean', 'SECRET', 'sk-live-1234567890abcdef');
  const pack = makePack({
    forbiddenLeakPatterns: [/\bsk-[A-Za-z0-9_-]{8,}\b/g],
  });

  const verdict = gate.verifyOutbound(
    'Please review [ORG_A] and [PERSON_B]. Amount [AMOUNT_1] was approved.',
    vault,
    pack,
  );

  assert.equal(verdict.passed, true);
  assert.deepEqual(verdict.violations, []);
  assert.equal(gate.verifyOutbound('', vault, pack).passed, true);
});

test('truncated or malformed placeholder tokens are blocked and masked', () => {
  const gate = new ZeroLeakInvariantGate();
  const pack = makePack();
  const malformedSamples = [
    '[ORG_A',
    'ORG_A]',
    '[ORG_]',
    '[org_a]',
    '[ORG-A]',
    '[SECRET_1',
  ];

  for (const malformed of malformedSamples) {
    const verdict = gate.verifyOutbound(
      `Contact ${malformed} for details.`,
      new InMemoryVaultStore(),
      pack,
    );
    assert.equal(verdict.passed, false, `${malformed} must be blocked`);
    const violation = verdict.violations.find(
      (item) => item.code === 'MALFORMED_PLACEHOLDER',
    );
    assert.ok(violation, `missing MALFORMED_PLACEHOLDER for ${malformed}`);
    assert.equal(violation.snippet.includes(malformed), false);
    assert.ok(violation.snippet.includes('*'));
  }
});
