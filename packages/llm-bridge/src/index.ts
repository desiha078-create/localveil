import {
  executeSafePipeline,
  type AuditLogEntry,
  type AuditLogger,
  type EntityCounts,
  type GateVerdict,
  type InvariantGate,
  type PolicyPack,
  type VaultStore,
} from '@localveil/core';

export const DEFAULT_SYSTEM_PROMPT =
  'You are reviewing locally redacted content. Placeholders such as [ORG_A], [PERSON_A], [SECRET_1] and [AMOUNT_1] stand in for protected local values. Preserve every placeholder exactly, never guess or invent the original value, and refer to placeholders in your answer.';

const DEFAULT_TIMEOUT_MS = 120_000;
const BEGIN_DOCUMENT_MARKER = '----- BEGIN LOCALVEIL DOCUMENT -----';
const END_DOCUMENT_MARKER = '----- END LOCALVEIL DOCUMENT -----';

export interface AskOpenAiCompatibleOptions {
  /** Base endpoint, e.g. http://127.0.0.1:11434/v1 (or a full .../chat/completions URL). */
  endpoint: string;
  model: string;
  apiKey?: string;
  /** User instruction; it is redacted together with documentText before any network call. */
  prompt: string;
  /** Extracted raw document/log text; never sent unredacted. */
  documentText: string;
  caseId: string;
  pack: PolicyPack;
  vault: VaultStore;
  gate: InvariantGate;
  audit: AuditLogger;
  timeoutMs?: number;
}

export interface AskOpenAiCompatibleResult {
  /** AI response with all resolvable placeholders restored locally. */
  answer: string;
  /** AI response as returned by the model, still containing placeholders. */
  rawAnswer: string;
  /** Redacted outbound user message that passed the gate. */
  safeText: string;
  gateVerdict: GateVerdict;
  entityCounts: EntityCounts;
  auditEntry: AuditLogEntry;
  httpStatus: number;
  completionsUrl: string;
}

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
}

/**
 * Resolves an OpenAI-compatible endpoint to its chat completions URL.
 * A bare origin gets the conventional /v1/chat/completions path; a /v1 base
 * gets /chat/completions appended; an already complete URL is kept as-is.
 */
export function resolveChatCompletionsUrl(endpoint: string): string {
  if (typeof endpoint !== 'string' || endpoint.trim().length === 0) {
    throw new TypeError('endpoint must be a non-empty http(s) URL');
  }
  let url: URL;
  try {
    url = new URL(endpoint.trim());
  } catch {
    throw new TypeError('endpoint must be a valid http(s) URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError('endpoint must use http or https');
  }

  let path = url.pathname.replace(/\/+$/g, '');
  if (path.length === 0) {
    path = '/v1/chat/completions';
  } else if (!path.endsWith('/chat/completions')) {
    path = `${path}/chat/completions`;
  }
  url.pathname = path;
  return url.toString();
}

/**
 * Extracts assistant content from an OpenAI-compatible chat completion body.
 */
export function parseChatCompletionContent(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('Model response must be a JSON object');
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error('Model response did not contain choices');
  }
  const first = choices[0];
  if (typeof first !== 'object' || first === null) {
    throw new Error('Model response choice is malformed');
  }
  const message = (first as { message?: unknown }).message;
  if (typeof message === 'object' && message !== null) {
    const content = (message as { content?: unknown }).content;
    if (typeof content === 'string') {
      return content;
    }
  }
  const legacyText = (first as { text?: unknown }).text;
  if (typeof legacyText === 'string') {
    return legacyText;
  }
  throw new Error('Model response did not contain choices[0].message.content');
}

interface ModelRequestResult {
  content: string;
  httpStatus: number;
}

async function requestChatCompletion(
  options: AskOpenAiCompatibleOptions,
  completionsUrl: string,
  safeText: string,
): Promise<ModelRequestResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('timeoutMs must be a positive finite number');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (typeof options.apiKey === 'string' && options.apiKey.length > 0) {
    headers.Authorization = `Bearer ${options.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(completionsUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: options.model,
        messages: [
          { role: 'system', content: DEFAULT_SYSTEM_PROMPT },
          { role: 'user', content: safeText },
        ],
        stream: false,
      }),
    });
    const responseText = await response.text();
    if (!response.ok) {
      const excerpt = responseText.trim().slice(0, 300);
      throw new Error(
        `Model endpoint returned HTTP ${response.status}${excerpt.length > 0 ? `: ${excerpt}` : ''}`,
      );
    }
    let payload: unknown;
    try {
      payload = JSON.parse(responseText) as unknown;
    } catch {
      throw new Error('Model endpoint returned invalid JSON');
    }
    return {
      content: parseChatCompletionContent(payload),
      httpStatus: response.status,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Model request timed out after ${timeoutMs} ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The only public model call path. It composes prompt + document, passes that
 * raw text through @localveil/core's executeSafePipeline, and performs fetch
 * exclusively inside the dispatch callback. If the outbound gate does not
 * return passed:true, executeSafePipeline throws before dispatch is invoked,
 * so no connection or HTTP request is made.
 */
export async function askOpenAiCompatible(
  options: AskOpenAiCompatibleOptions,
): Promise<AskOpenAiCompatibleResult> {
  assertNonEmptyString(options.endpoint, 'endpoint');
  assertNonEmptyString(options.model, 'model');
  assertNonEmptyString(options.prompt, 'prompt');
  assertNonEmptyString(options.caseId, 'caseId');
  if (typeof options.documentText !== 'string') {
    throw new TypeError('documentText must be a string');
  }
  const completionsUrl = resolveChatCompletionsUrl(options.endpoint);
  const rawText = `${options.prompt}\n\n${BEGIN_DOCUMENT_MARKER}\n${options.documentText}\n${END_DOCUMENT_MARKER}`;

  let httpStatus = 0;
  const pipelineResult = await executeSafePipeline({
    caseId: options.caseId,
    rawText,
    pack: options.pack,
    vault: options.vault,
    gate: options.gate,
    audit: options.audit,
    dispatch: async (safeText) => {
      const modelResult = await requestChatCompletion(
        options,
        completionsUrl,
        safeText,
      );
      httpStatus = modelResult.httpStatus;
      return modelResult.content;
    },
  });

  return {
    answer: pipelineResult.rehydratedText,
    rawAnswer: pipelineResult.dispatchedText,
    safeText: pipelineResult.safeText,
    gateVerdict: pipelineResult.gateVerdict,
    entityCounts: pipelineResult.entityCounts,
    auditEntry: pipelineResult.auditEntry,
    httpStatus,
    completionsUrl,
  };
}
