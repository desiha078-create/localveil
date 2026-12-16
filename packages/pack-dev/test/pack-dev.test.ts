import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HashChainAuditLogger,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  executeSafePipeline,
} from '@localveil/core';

import {
  createDevPack,
  devPack,
  redactDevText,
  rehydrateDevText,
} from '../src/index.js';

const JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyIsInJvbGUiOiJhZG1pbiJ9.c2lnbmF0dXJlLWRlbW8tMTIzNDU2';

test('mixed production-style error log is redacted, passes the gate, and rehydrates exactly', async () => {
  const caseId = 'case-dev-log';
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  const dsn =
    'postgres://svc_pay:P@ssw0rd!@10.24.8.17:5432/payments?sslmode=require';
  const rawLog = [
    '2026-12-16T07:12:03Z ERROR payment-worker request failed',
    `  dsn=${dsn}`,
    `  authorization: Bearer ${JWT}`,
    '  upstream=http://10.24.0.15:8080/internal/charge',
    '  oncall=+86 138 0013 8000 email=oncall@corp.example.com',
    '  apiKey=sk-proj-AbCdEf1234567890GhiJklMnOpQrStUvWx',
    '  ghToken=ghp_1234567890abcdefghijklmnopqrstuvwxyz',
  ].join('\n');

  let dispatchCalls = 0;
  const result = await executeSafePipeline({
    caseId,
    rawText: rawLog,
    pack: devPack,
    vault,
    gate,
    audit,
    dispatch: async (safeText) => {
      dispatchCalls += 1;
      return `AI processed:\n${safeText}`;
    },
  });

  assert.equal(dispatchCalls, 1);
  assert.ok(result.safeText.includes('dsn=[SECRET_1]'));
  assert.ok(result.safeText.includes('authorization: [SECRET_2]'));
  assert.ok(
    result.safeText.includes('upstream=http://[NET_ADDR_1]:8080/internal/charge'),
  );
  assert.ok(
    result.safeText.includes('oncall=[PERSON_A] email=[NET_ADDR_2]'),
  );
  assert.ok(result.safeText.includes('apiKey=[SECRET_3]'));
  assert.ok(result.safeText.includes('ghToken=[SECRET_4]'));

  const sensitiveValues = [
    dsn,
    'P@ssw0rd!',
    JWT,
    '10.24.8.17',
    '10.24.0.15',
    '138 0013 8000',
    'oncall@corp.example.com',
    'sk-proj-AbCdEf1234567890GhiJklMnOpQrStUvWx',
    'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
  ];
  for (const sensitive of sensitiveValues) {
    assert.equal(
      result.safeText.includes(sensitive),
      false,
      `safeText must not contain ${sensitive}`,
    );
  }

  assert.equal(result.gateVerdict.passed, true);
  assert.deepEqual(result.gateVerdict.violations, []);
  assert.deepEqual(gate.verifyOutbound(result.safeText, vault, devPack), {
    passed: true,
    violations: [],
  });
  assert.equal(result.rehydratedText, `AI processed:\n${rawLog}`);
  assert.deepEqual(result.entityCounts, {
    SECRET: 4,
    NET_ADDR: 2,
    PERSON: 1,
  });

  const entries = audit.getEntries();
  assert.equal(entries.length, 1);
  assert.equal(result.auditEntry.gatePassed, true);
  assert.deepEqual(audit.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
  const persisted = JSON.stringify(entries);
  for (const sensitive of sensitiveValues) {
    assert.equal(persisted.includes(sensitive), false);
  }
});

test('default pack covers all advertised developer identifier and contact classes', () => {
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const rawJwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiI0MiJ9.c2lnbmF0dXJl';
  const samples = [
    'sk-live-abcdefgh12345678',
    'ghp_abcdefgh12345678',
    'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz',
    'AKIAIOSFODNN7EXAMPLE',
    `Bearer ${JWT}`,
    rawJwt,
    'postgres://svc:secret@db.internal:5432/app',
    'mysql://svc:secret@db.internal:3306/app',
    'mongodb+srv://svc:secret@cluster0.example.net/app?retryWrites=true',
    '8.8.8.8',
    '192.168.1.20',
    'alice@example.org',
    '+86 139 1234 5678',
  ];
  const rawText = samples.map((value, index) => `${index}:${value}`).join('\n');

  const { safeText, matches } = redactDevText(rawText, vault, 'case-dev-all');

  for (const sample of samples) {
    assert.equal(
      safeText.includes(sample),
      false,
      `${sample} should be redacted`,
    );
  }
  assert.ok(safeText.includes('[SECRET_1]'));
  assert.ok(safeText.includes('[NET_ADDR_1]'));
  assert.ok(safeText.includes('[PERSON_A]'));
  assert.ok(matches.length >= samples.length);
  assert.equal(
    matches.some((match) => match.category === 'SECRET'),
    true,
  );
  assert.equal(
    matches.some((match) => match.category === 'NET_ADDR'),
    true,
  );
  assert.equal(
    matches.some((match) => match.category === 'PERSON'),
    true,
  );

  assert.equal(gate.verifyOutbound(safeText, vault, devPack).passed, true);
  assert.equal(rehydrateDevText(safeText, vault, 'case-dev-all'), rawText);
});

test('custom internal service names and private domains are redacted, with subdomains matched as one host', () => {
  const pack = createDevPack(['billing-api', '*.corp.internal']);
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const rawText = [
    'billing-api timed out calling https://api.corp.internal/v1/charges',
    'retry billing-api via https://payments.corp.internal/charge',
  ].join('\n');

  const { safeText } = redactDevText(rawText, vault, 'case-dev-custom', pack);

  assert.ok(safeText.includes('[ORG_A] timed out calling'));
  assert.ok(safeText.includes('https://[NET_ADDR_1]/v1/charges'));
  assert.ok(safeText.includes('retry [ORG_A] via'));
  assert.ok(safeText.includes('https://[NET_ADDR_2]/charge'));
  assert.equal(safeText.includes('billing-api'), false);
  assert.equal(safeText.includes('corp.internal'), false);
  assert.equal(gate.verifyOutbound(safeText, vault, pack).passed, true);
  assert.equal(rehydrateDevText(safeText, vault, 'case-dev-custom'), rawText);

  // Unconfigured factories must not inherit terms from a customized pack.
  const plainVault = new InMemoryVaultStore();
  const plain = redactDevText(rawText, plainVault, 'case-dev-plain');
  assert.ok(plain.safeText.includes('billing-api'));
  assert.ok(plain.safeText.includes('api.corp.internal'));
});

test('dev pack forbidden patterns block raw credentials even when the vault is empty', () => {
  const gate = new ZeroLeakInvariantGate();
  const vault = new InMemoryVaultStore();
  const leakedDsn = 'postgres://svc:topsecret@10.0.0.4:5432/app';
  const rawOutbound = `dsn=${leakedDsn}\njwt=${JWT}\nmail=alice@example.org`;

  const verdict = gate.verifyOutbound(rawOutbound, vault, devPack);

  assert.equal(verdict.passed, false);
  assert.ok(
    verdict.violations.some(
      (violation) => violation.code === 'FORBIDDEN_LEAK_PATTERN',
    ),
  );
  for (const sensitive of [leakedDsn, JWT, 'topsecret']) {
    assert.equal(JSON.stringify(verdict).includes(sensitive), false);
  }
  for (const violation of verdict.violations) {
    assert.ok(violation.snippet.includes('*'));
  }
});
