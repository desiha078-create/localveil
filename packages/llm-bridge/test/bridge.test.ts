import assert from 'node:assert/strict';
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';

import {
  GateBlockedError,
  HashChainAuditLogger,
  InMemoryVaultStore,
  ZeroLeakInvariantGate,
  type PolicyPack,
} from '@localveil/core';
import { createDevPack } from '@localveil/pack-dev';

import {
  askOpenAiCompatible,
  parseChatCompletionContent,
  resolveChatCompletionsUrl,
} from '../src/index.js';

interface CapturedRequest {
  path: string;
  headers: IncomingHttpHeaders;
  bodyText: string;
  body: any;
}

interface MockModel {
  endpoint: string;
  capture: {
    count: number;
    requests: CapturedRequest[];
  };
}

async function startMockModel(
  t: TestContext,
  responseContent: string,
): Promise<MockModel> {
  const capture: MockModel['capture'] = { count: 0, requests: [] };
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      const bodyText = Buffer.concat(chunks).toString('utf8');
      capture.count += 1;
      capture.requests.push({
        path: request.url ?? '',
        headers: request.headers,
        bodyText,
        body: JSON.parse(bodyText) as unknown,
      });
      const payload = JSON.stringify({
        id: 'chatcmpl-local-test',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: responseContent },
            finish_reason: 'stop',
          },
        ],
      });
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
      });
      response.end(payload);
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
        server.closeAllConnections();
      }),
  );

  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string');
  const port = (address as AddressInfo).port;
  return {
    endpoint: `http://127.0.0.1:${port}/v1`,
    capture,
  };
}

test('model receives only gated redacted text and the final answer is losslessly rehydrated', async (t) => {
  const modelReply =
    '审查结论：请核对 [NET_ADDR_1]、[NET_ADDR_2] 与 [SECRET_1]，来源 [NET_ADDR_3] 已记录。';
  const mock = await startMockModel(t, modelReply);
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  const prompt = '请审查 alice.prompt@example.org 提到的风险';
  const documentText =
    '联系人 bob@example.com，密钥 sk-live-bridge-1234567890，来源 10.1.2.3。';
  const apiKey = 'test-api-key-do-not-log';

  const result = await askOpenAiCompatible({
    endpoint: mock.endpoint,
    model: 'qwen2.5',
    apiKey,
    prompt,
    documentText,
    caseId: 'case-bridge-normal',
    pack: createDevPack(),
    vault,
    gate,
    audit,
  });

  const sensitiveValues = [
    'alice.prompt@example.org',
    'bob@example.com',
    'sk-live-bridge-1234567890',
    '10.1.2.3',
  ];
  assert.equal(result.safeText.includes('alice.prompt@example.org'), false);
  assert.equal(result.safeText.includes('bob@example.com'), false);
  assert.equal(result.safeText.includes('sk-live-bridge-1234567890'), false);
  assert.equal(result.safeText.includes('10.1.2.3'), false);
  for (const placeholder of [
    '[NET_ADDR_1]',
    '[NET_ADDR_2]',
    '[NET_ADDR_3]',
    '[SECRET_1]',
  ]) {
    assert.ok(result.safeText.includes(placeholder), `missing ${placeholder}`);
  }

  assert.equal(mock.capture.count, 1);
  const request = mock.capture.requests[0];
  assert.ok(request);
  assert.equal(request.path, '/v1/chat/completions');
  assert.equal(request.headers.authorization, `Bearer ${apiKey}`);
  assert.equal(request.body.model, 'qwen2.5');
  assert.equal(request.body.stream, false);
  assert.equal(request.body.messages[0].role, 'system');
  assert.equal(request.body.messages[1].role, 'user');
  assert.equal(request.body.messages[1].content, result.safeText);
  for (const sensitive of [...sensitiveValues, apiKey]) {
    assert.equal(
      request.bodyText.includes(sensitive),
      false,
      `HTTP request body must not contain ${sensitive}`,
    );
  }
  assert.ok(request.bodyText.includes('[SECRET_1]'));

  assert.equal(result.gateVerdict.passed, true);
  assert.equal(result.rawAnswer, modelReply);
  assert.equal(
    result.answer,
    '审查结论：请核对 alice.prompt@example.org、bob@example.com 与 sk-live-bridge-1234567890，来源 10.1.2.3 已记录。',
  );
  assert.equal(result.httpStatus, 200);
  assert.equal(
    result.completionsUrl,
    `${mock.endpoint}/chat/completions`,
  );
  assert.deepEqual(result.entityCounts, { NET_ADDR: 3, SECRET: 1 });
  assert.equal(result.auditEntry.gatePassed, true);
  assert.deepEqual(audit.verifyChain(), {
    intact: true,
    brokenAtSequence: null,
  });
  assert.equal(audit.getEntries().length, 1);
});

test('a gate failure performs zero model requests and still records the failed audit entry', async (t) => {
  const mock = await startMockModel(t, 'this response must never be requested');
  const vault = new InMemoryVaultStore();
  const gate = new ZeroLeakInvariantGate();
  const audit = new HashChainAuditLogger();
  const incompletePack: PolicyPack = {
    id: 'bridge-incomplete-pack',
    name: 'Incomplete Bridge Pack',
    kind: 'dev',
    rules: [],
    forbiddenLeakPatterns: [],
  };

  await assert.rejects(
    askOpenAiCompatible({
      endpoint: mock.endpoint,
      model: 'qwen2.5',
      prompt: '请审查风险',
      documentText: 'do not leak sk-live-gate-block-1234567890',
      caseId: 'case-bridge-blocked',
      pack: incompletePack,
      vault,
      gate,
      audit,
    }),
    (error: unknown) => {
      assert.ok(error instanceof GateBlockedError);
      assert.equal(error.verdict.passed, false);
      assert.equal(error.verdict.violations.length > 0, true);
      return true;
    },
  );

  assert.equal(mock.capture.count, 0);
  assert.equal(mock.capture.requests.length, 0);
  const entries = audit.getEntries();
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.gatePassed, false);
  assert.equal(
    JSON.stringify(entries).includes('sk-live-gate-block-1234567890'),
    false,
  );
});

test('chat endpoint and response parsing helpers handle OpenAI-compatible shapes', () => {
  assert.equal(
    resolveChatCompletionsUrl('http://127.0.0.1:11434/v1'),
    'http://127.0.0.1:11434/v1/chat/completions',
  );
  assert.equal(
    resolveChatCompletionsUrl('http://127.0.0.1:11434/v1/'),
    'http://127.0.0.1:11434/v1/chat/completions',
  );
  assert.equal(
    resolveChatCompletionsUrl('http://127.0.0.1:11434'),
    'http://127.0.0.1:11434/v1/chat/completions',
  );
  assert.equal(
    resolveChatCompletionsUrl(
      'https://example.invalid/custom/v1/chat/completions',
    ),
    'https://example.invalid/custom/v1/chat/completions',
  );
  assert.throws(
    () => resolveChatCompletionsUrl('ftp://example.invalid/v1'),
    /http or https/,
  );

  assert.equal(
    parseChatCompletionContent({
      choices: [{ message: { role: 'assistant', content: 'ok' } }],
    }),
    'ok',
  );
  assert.equal(parseChatCompletionContent({ choices: [{ text: 'legacy' }] }), 'legacy');
  assert.throws(
    () => parseChatCompletionContent({ choices: [] }),
    /did not contain choices/,
  );
  assert.throws(
    () => parseChatCompletionContent({}),
    /did not contain choices/,
  );
});
