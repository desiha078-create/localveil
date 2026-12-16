import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { basename, join, resolve } from 'node:path';

import {
  InvalidLicenseError,
  LicenseRequiredError,
  LocalVeilEngine,
  isPackName,
  suggestOutputFileName,
  type LocalVeilEngineOptions,
} from '@localveil/engine';

import { WORKBENCH_HTML } from './page.js';

export const WORKBENCH_HOST = '127.0.0.1' as const;
export const DEFAULT_WORKBENCH_PORT = 4173;
const MAX_BODY_BYTES = 32 * 1024 * 1024;

export interface WorkbenchServerOptions {
  port?: number;
  dataDir?: string;
  auditLogPath?: string;
  encryptionKey?: Uint8Array;
  passphrase?: string;
  licenseKey?: string;
  licensePublicKeyPem?: string;
  policyPath?: string;
}

export interface WorkbenchServer {
  server: Server;
  host: typeof WORKBENCH_HOST;
  port: number;
  url: string;
  close(): Promise<void>;
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function applySecurityHeaders(response: ServerResponse): void {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
}

function sendJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Content-Length', body.length);
  response.setHeader('Cache-Control', 'no-store');
  response.end(body);
}

function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (typeof hostHeader !== 'string') {
    return false;
  }
  return /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(hostHeader.trim());
}

function isAllowedLocalOrigin(origin: string | undefined): boolean {
  return (
    origin === undefined ||
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin.trim())
  );
}

function validateLocalRequest(request: IncomingMessage): void {
  if (!isAllowedLocalHost(request.headers.host)) {
    throw new HttpError(403, 'Host is not a local loopback host');
  }
  if (!isAllowedLocalOrigin(request.headers.origin)) {
    throw new HttpError(403, 'Cross-origin requests are not allowed');
  }
}

async function readJsonBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body is too large');
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text.length === 0) {
    throw new HttpError(400, 'A JSON request body is required');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request JSON must be an object');
  }
  return parsed as Record<string, unknown>;
}

function requireString(
  source: Record<string, unknown>,
  field: string,
): string {
  const value = source[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, `"${field}" must be a non-empty string`);
  }
  return value.trim();
}

function readListField(
  source: Record<string, unknown>,
  names: readonly string[],
): string | string[] | undefined {
  for (const name of names) {
    const value = source[name];
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value === 'string') {
      return value;
    }
    if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
      return value as string[];
    }
    throw new HttpError(400, `"${name}" must be a string or an array of strings`);
  }
  return undefined;
}

function readOptionalString(
  source: Record<string, unknown>,
  field: string,
): string | undefined {
  const value = source[field];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, `"${field}" must be a string`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function safeFileName(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return fallback;
  }
  const normalized = value.replace(/\\/g, '/');
  const name = basename(normalized).trim();
  if (name.length === 0 || name === '.' || name === '..') {
    return fallback;
  }
  return name;
}

function decodeBase64(value: string): Buffer {
  let cleaned = value.trim();
  if (cleaned.startsWith('data:')) {
    const comma = cleaned.indexOf(',');
    if (comma === -1) {
      throw new HttpError(400, 'Invalid data URL');
    }
    cleaned = cleaned.slice(comma + 1);
  }
  cleaned = cleaned.replace(/\s+/g, '');
  if (
    cleaned.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)
  ) {
    throw new HttpError(400, '"contentBase64" is not valid base64');
  }
  return Buffer.from(cleaned, 'base64');
}

function decodeRequestInput(body: Record<string, unknown>): Buffer {
  if (typeof body.text === 'string') {
    return Buffer.from(body.text, 'utf8');
  }
  if (typeof body.contentBase64 === 'string') {
    return decodeBase64(body.contentBase64);
  }
  throw new HttpError(400, 'Provide either "text" or "contentBase64"');
}

function requestFileName(
  body: Record<string, unknown>,
  fallback: string,
): string {
  return safeFileName(body.fileName, fallback);
}

function createRequestHandler(
  options: WorkbenchServerOptions,
): (request: IncomingMessage, response: ServerResponse) => void {
  const engineOptions: LocalVeilEngineOptions = {};
  if (options.dataDir !== undefined) {
    engineOptions.dataDir = options.dataDir;
  }
  if (options.auditLogPath !== undefined) {
    engineOptions.auditLogPath = options.auditLogPath;
  }
  if (options.encryptionKey !== undefined) {
    engineOptions.encryptionKey = options.encryptionKey;
  }
  if (options.passphrase !== undefined) {
    engineOptions.passphrase = options.passphrase;
  }
  if (options.licenseKey !== undefined) {
    engineOptions.licenseKey = options.licenseKey;
  }
  if (options.licensePublicKeyPem !== undefined) {
    engineOptions.licensePublicKeyPem = options.licensePublicKeyPem;
  }
  if (options.policyPath !== undefined) {
    engineOptions.policyPath = options.policyPath;
  }

  const newEngine = (overrides?: { licenseKey?: string }): LocalVeilEngine =>
    new LocalVeilEngine(
      overrides?.licenseKey === undefined
        ? engineOptions
        : { ...engineOptions, licenseKey: overrides.licenseKey },
    );
  const resolvedDataDir = resolve(options.dataDir ?? '.localveil');

  return (request, response) => {
    applySecurityHeaders(response);
    void handleRequest(request, response, newEngine, resolvedDataDir).catch(
      (error: unknown) => {
        if (response.headersSent) {
          response.destroy();
          return;
        }
        const status =
          error instanceof HttpError
            ? error.status
            : error instanceof LicenseRequiredError ||
                error instanceof InvalidLicenseError
              ? 403
              : 500;
        const message =
          error instanceof Error ? error.message : 'Internal server error';
        sendJson(response, status, { error: message });
      },
    );
  };
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  newEngine: (overrides?: { licenseKey?: string }) => LocalVeilEngine,
  resolvedDataDir: string,
): Promise<void> {
  validateLocalRequest(request);

  const url = new URL(request.url ?? '/', `http://${WORKBENCH_HOST}`);
  const pathname = url.pathname;
  const method = request.method ?? 'GET';

  if (pathname === '/' || pathname === '/index.html') {
    if (method !== 'GET') {
      throw new HttpError(405, 'Method not allowed');
    }
    const page = Buffer.from(WORKBENCH_HTML, 'utf8');
    response.statusCode = 200;
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Content-Length', page.length);
    response.setHeader('Cache-Control', 'no-store');
    response.end(page);
    return;
  }

  if (pathname === '/favicon.ico') {
    response.statusCode = 204;
    response.end();
    return;
  }

  if (pathname === '/api/health') {
    if (method !== 'GET') {
      throw new HttpError(405, 'Method not allowed');
    }
    sendJson(response, 200, {
      ok: true,
      service: 'localveil-web',
      host: WORKBENCH_HOST,
      dataDir: resolvedDataDir,
    });
    return;
  }

  if (pathname === '/api/license') {
    if (method === 'GET') {
      const engine = newEngine();
      sendJson(response, 200, {
        tier: engine.tier,
        license: engine.license,
        dataDir: resolvedDataDir,
      });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(request);
      const licenseKey = requireString(body, 'licenseKey');
      // Constructing an engine with this override performs offline Ed25519
      // signature, expiry and payload validation and throws on failure.
      newEngine({ licenseKey });
      mkdirSync(resolvedDataDir, { recursive: true });
      writeFileSync(
        join(resolvedDataDir, 'license.key'),
        `${licenseKey}\n`,
        'utf8',
      );
      const active = newEngine();
      sendJson(response, 200, {
        tier: active.tier,
        license: active.license,
        dataDir: resolvedDataDir,
      });
      return;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (pathname === '/api/audit') {
    if (method !== 'GET') {
      throw new HttpError(405, 'Method not allowed');
    }
    const engine = newEngine();
    const allEntries = engine.getAuditEntries();
    const caseFilter = url.searchParams.get('case');
    const entries =
      caseFilter !== null && caseFilter.length > 0
        ? allEntries.filter((entry) => entry.caseId === caseFilter)
        : allEntries;
    const verification = engine.verifyAuditChain();
    sendJson(response, 200, {
      entries,
      verification,
      entryCount: entries.length,
      totalEntries: allEntries.length,
    });
    return;
  }

  if (pathname === '/api/audit/verify') {
    if (method !== 'GET') {
      throw new HttpError(405, 'Method not allowed');
    }
    const engine = newEngine();
    const verification = engine.verifyAuditChain();
    sendJson(response, 200, {
      intact: verification.intact,
      brokenAtSequence: verification.brokenAtSequence,
      entryCount: engine.getAuditEntries().length,
    });
    return;
  }

  if (pathname === '/api/audit/report') {
    if (method !== 'GET') {
      throw new HttpError(405, 'Method not allowed');
    }
    const caseFilter = url.searchParams.get('case');
    const rawFormat = (url.searchParams.get('format') ?? 'markdown').toLowerCase();
    if (rawFormat !== 'markdown' && rawFormat !== 'json') {
      throw new HttpError(400, 'format must be markdown or json');
    }
    const format = rawFormat;
    const engine = newEngine();
    const report = engine.exportAuditReport(
      caseFilter !== null && caseFilter.length > 0 ? caseFilter : null,
      format,
    );
    if (format === 'json') {
      sendJson(response, 200, JSON.parse(report) as unknown);
    } else {
      const body = Buffer.from(report, 'utf8');
      response.statusCode = 200;
      response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      response.setHeader('Content-Length', body.length);
      response.setHeader('Cache-Control', 'no-store');
      response.end(body);
    }
    return;
  }

  if (pathname === '/api/redact') {
    if (method !== 'POST') {
      throw new HttpError(405, 'Method not allowed');
    }
    const body = await readJsonBody(request);
    const pack = requireString(body, 'pack');
    if (!isPackName(pack)) {
      throw new HttpError(400, 'pack must be dev, legal or finance');
    }
    const caseId = requireString(body, 'caseId');
    const input = decodeRequestInput(body);
    const fileName = requestFileName(
      body,
      typeof body.text === 'string' ? 'pasted.txt' : 'upload.bin',
    );
    const partyNames = readListField(body, ['partyNames', 'party']);
    const amountColumns = readListField(body, ['amountColumns', 'amountCols']);

    const engine = newEngine();
    const result = await engine.redactDocument({
      fileName,
      input,
      pack,
      caseId,
      partyNames,
      amountColumns,
    });
    const gatePassed = result.gatePassed && result.buffer !== null;

    sendJson(response, 200, {
      status: gatePassed ? 'passed' : 'blocked',
      gatePassed,
      caseId,
      pack: result.pack,
      kind: result.kind,
      fileName,
      outputFileName: suggestOutputFileName(fileName, 'redacted'),
      mimeType: result.mimeType,
      entityCounts: result.entityCounts,
      redactionCount: result.redactionCount,
      violations: result.gateVerdict.violations,
      preview: result.safeText,
      outputBase64:
        gatePassed && result.buffer !== null
          ? result.buffer.toString('base64')
          : null,
      auditEntry: result.auditEntry,
      financeProfile: result.financeProfile ?? null,
    });
    return;
  }

  if (pathname === '/api/rehydrate') {
    if (method !== 'POST') {
      throw new HttpError(405, 'Method not allowed');
    }
    const body = await readJsonBody(request);
    const pack = requireString(body, 'pack');
    if (!isPackName(pack)) {
      throw new HttpError(400, 'pack must be dev, legal or finance');
    }
    const caseId = requireString(body, 'caseId');
    const input = decodeRequestInput(body);
    const fileName = requestFileName(
      body,
      typeof body.text === 'string' ? 'ai-reply.txt' : 'upload.bin',
    );

    const engine = newEngine();
    const result = await engine.rehydrateDocument({
      fileName,
      input,
      pack,
      caseId,
    });
    const checksPassed = result.checksPassed && result.buffer !== null;

    sendJson(response, 200, {
      status: checksPassed ? 'restored' : 'failed',
      checksPassed,
      caseId,
      pack: result.pack,
      kind: result.kind,
      fileName,
      outputFileName: suggestOutputFileName(fileName, 'restored'),
      mimeType: result.mimeType,
      preview: result.preview,
      entityCounts: result.entityCounts,
      unresolvedPlaceholders: result.unresolvedPlaceholders,
      conservation: result.conservation ?? null,
      outputBase64:
        checksPassed && result.buffer !== null
          ? result.buffer.toString('base64')
          : null,
      auditEntry: result.auditEntry,
    });
    return;
  }

  if (pathname === '/api/ask') {
    if (method !== 'POST') {
      throw new HttpError(405, 'Method not allowed');
    }
    const body = await readJsonBody(request);
    const pack = requireString(body, 'pack');
    if (!isPackName(pack)) {
      throw new HttpError(400, 'pack must be dev, legal or finance');
    }
    const caseId = requireString(body, 'caseId');
    const prompt = requireString(body, 'prompt');
    const endpoint = requireString(body, 'endpoint');
    const model = requireString(body, 'model');
    const apiKey = readOptionalString(body, 'apiKey');
    const input = decodeRequestInput(body);
    const fileName = requestFileName(
      body,
      typeof body.text === 'string' ? 'pasted.txt' : 'upload.bin',
    );
    const partyNames = readListField(body, ['partyNames', 'party']);

    const engine = newEngine();
    const result = await engine.askDocument({
      fileName,
      input,
      pack,
      caseId,
      prompt,
      endpoint,
      model,
      apiKey,
      partyNames,
    });

    sendJson(response, 200, {
      status: result.gatePassed ? 'answered' : 'blocked',
      gatePassed: result.gatePassed,
      caseId,
      pack: result.pack,
      kind: result.kind,
      fileName,
      answer: result.answer,
      preview: result.safeText,
      violations: result.gateVerdict.violations,
      entityCounts: result.entityCounts,
      httpStatus: result.httpStatus,
      auditEntry: result.auditEntry,
    });
    return;
  }

  throw new HttpError(404, 'Not found');
}

/**
 * Starts the local workbench. The listen host is hard-coded to 127.0.0.1;
 * there is deliberately no option to expose it on 0.0.0.0.
 */
export async function startWorkbenchServer(
  options: WorkbenchServerOptions = {},
): Promise<WorkbenchServer> {
  const port = options.port ?? DEFAULT_WORKBENCH_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError('port must be an integer between 0 and 65535');
  }

  const server = createServer(createRequestHandler(options));
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(error);
    };
    server.once('error', onError);
    server.listen(port, WORKBENCH_HOST, () => {
      server.off('error', onError);
      resolve();
    });
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Workbench server did not bind to a TCP port');
  }
  const actualPort = (address as AddressInfo).port;

  return {
    server,
    host: WORKBENCH_HOST,
    port: actualPort,
    url: `http://${WORKBENCH_HOST}:${actualPort}`,
    close: () =>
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
  };
}
