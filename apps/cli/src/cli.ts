#!/usr/bin/env node

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  HashChainAuditLogger,
  type GateViolation,
} from '@localveil/core';
import {
  LocalVeilEngine,
  defaultAuditLogPath,
  isPackName,
  suggestOutputFileName,
  type AuditReportFormat,
  type PackName,
  type RedactDocumentResult,
  type RehydrateDocumentResult,
} from '@localveil/engine';
import { startWorkbenchServer } from '@localveil/web';

const USAGE = [
  'LocalVeil CLI — local-first redaction with an encrypted persistent vault',
  '',
  'Usage:',
  '  veil redact <inputFile> --pack <dev|legal|finance> --case <caseId> [--out <outFile>] [--party "公司A,张三"] [--amount-cols "收入,成本"]',
  '  veil rehydrate <inputFile> --pack <dev|legal|finance> --case <caseId> [--out <outFile>]',
  '  veil pipe --pack <dev|legal|finance> [--case <caseId>]',
  '  veil ask <inputFile> --pack <dev|legal|finance> --case <caseId> --prompt "请审查风险" --endpoint http://127.0.0.1:11434/v1 --model qwen2.5 [--api-key ...] [--out <outFile>]',
  '  veil audit verify [--log <audit.jsonl>]',
  '  veil audit report [--case <caseId>] [--format markdown|json] [--log <audit.jsonl>]',
  '  veil serve [--port 4173]',
  '',
  'Notes:',
  '  - State is stored under ./.localveil (vaults, master.key or passphrase.salt, audit.jsonl).',
  '  - Supported document inputs: .docx, .xlsx, .pdf and UTF-8 text (.log, .txt, .sql, .md).',
  '  - PDF inputs are read-only: extracted text is redacted/gated and redacted or restored output is UTF-8 text (.txt).',
  '  - With no license, LocalVeil runs the community tier (text/PDF redaction, gate, in-memory session).',
  '    A pro/team license enables the persistent vault, DOCX/XLSX and finance scaling; team also locks localveil.policy.json and exports compliance reports.',
  '    Activate via LOCALVEIL_LICENSE_KEY or ./.localveil/license.key plus the matching license-public.pem.',
  '  - ask sends only gate-approved redacted text to the configured OpenAI-compatible endpoint.',
  '  - veil serve always binds to 127.0.0.1 and refuses to expose the workbench on 0.0.0.0.',
].join('\n');

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

type CliOptions = Record<string, { type: 'string' }>;

function parseCliArgs(
  args: string[],
  options: CliOptions,
): { values: Record<string, string | undefined>; positionals: string[] } {
  try {
    const parsed = parseArgs({
      args,
      options,
      allowPositionals: true,
      strict: true,
    });
    return {
      values: parsed.values as Record<string, string | undefined>,
      positionals: parsed.positionals,
    };
  } catch (error) {
    throw new CliUsageError(error instanceof Error ? error.message : String(error));
  }
}

function requirePack(value: string | undefined): PackName {
  if (!isPackName(value)) {
    throw new CliUsageError('--pack is required and must be dev, legal or finance');
  }
  return value;
}

function requireOption(
  value: string | undefined,
  optionName: string,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new CliUsageError(`${optionName} is required and must be non-empty`);
  }
  return value.trim();
}

function optionalNonEmpty(
  value: string | undefined,
  optionName: string,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value.trim().length === 0) {
    throw new CliUsageError(`${optionName} must be non-empty when provided`);
  }
  return value;
}

function requireInputFile(
  positionals: readonly string[],
  command: string,
): string {
  if (positionals.length !== 1) {
    throw new CliUsageError(`${command} expects exactly one input file`);
  }
  const inputPath = positionals[0];
  if (inputPath === undefined || inputPath.trim().length === 0) {
    throw new CliUsageError(`${command} input file must be non-empty`);
  }
  return inputPath;
}

function outputPathFor(
  inputPath: string,
  outOption: string | undefined,
  label: 'redacted' | 'restored',
): string {
  const out = optionalNonEmpty(outOption, '--out');
  if (out !== undefined) {
    return resolve(out);
  }
  return join(
    dirname(inputPath),
    suggestOutputFileName(basename(inputPath), label),
  );
}

function printViolations(violations: readonly GateViolation[]): void {
  for (const violation of violations) {
    console.error(
      `violation: [${violation.code}] ${violation.message} | snippet=${violation.snippet}`,
    );
  }
}

function printBlockedRedaction(result: RedactDocumentResult): void {
  console.error('gate: BLOCKED');
  console.error(`case: ${result.caseId}`);
  console.error(`pack: ${result.pack}`);
  console.error(`entities: ${JSON.stringify(result.entityCounts)}`);
  printViolations(result.gateVerdict.violations);
}

function printFailedRehydration(result: RehydrateDocumentResult): void {
  console.error('checks: FAILED');
  console.error(`case: ${result.caseId}`);
  console.error(`pack: ${result.pack}`);
  if (result.conservation !== undefined) {
    console.error(
      `conservation: ${result.conservation.valid ? 'PASS' : 'FAIL'}`,
    );
    for (const column of result.conservation.columns) {
      if (!column.check.valid) {
        console.error(
          `  column: ${column.sheetName}!${column.columnLetter} ` +
            `items=${column.check.itemCountMatches} ` +
            `rawError=${column.check.rawError} rehydratedError=${column.check.rehydratedError}`,
        );
      }
    }
    for (const issue of result.conservation.issues) {
      console.error(`  issue: ${issue}`);
    }
  }
  if (result.unresolvedPlaceholders.length > 0) {
    console.error(
      `unresolved placeholders: ${result.unresolvedPlaceholders.join(', ')}`,
    );
  }
}

async function commandRedact(args: string[]): Promise<number> {
  const { values, positionals } = parseCliArgs(args, {
    pack: { type: 'string' },
    case: { type: 'string' },
    out: { type: 'string' },
    party: { type: 'string' },
    'amount-cols': { type: 'string' },
  });
  const inputArg = requireInputFile(positionals, 'redact');
  const pack = requirePack(values.pack);
  const caseId = requireOption(values.case, '--case');
  const inputPath = resolve(inputArg);
  const input = readFileSync(inputPath);

  const engine = new LocalVeilEngine();
  const result = await engine.redactDocument({
    fileName: basename(inputPath),
    input,
    pack,
    caseId,
    partyNames: values.party,
    amountColumns: values['amount-cols'],
  });

  if (!result.gatePassed || result.buffer === null) {
    printBlockedRedaction(result);
    return 1;
  }

  const outputPath = outputPathFor(inputPath, values.out, 'redacted');
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, result.buffer);

  console.log('gate: PASS');
  console.log(`case: ${caseId}`);
  console.log(`pack: ${result.pack}`);
  console.log(`entities: ${JSON.stringify(result.entityCounts)}`);
  if (result.financeProfile !== undefined) {
    console.log('finance: scaled amount columns recorded in local encrypted vault');
  }
  console.log(`output: ${outputPath}`);
  return 0;
}

async function commandRehydrate(args: string[]): Promise<number> {
  const { values, positionals } = parseCliArgs(args, {
    pack: { type: 'string' },
    case: { type: 'string' },
    out: { type: 'string' },
  });
  const inputArg = requireInputFile(positionals, 'rehydrate');
  const pack = requirePack(values.pack);
  const caseId = requireOption(values.case, '--case');
  const inputPath = resolve(inputArg);
  const input = readFileSync(inputPath);

  const engine = new LocalVeilEngine();
  const result = await engine.rehydrateDocument({
    fileName: basename(inputPath),
    input,
    pack,
    caseId,
  });

  if (!result.checksPassed || result.buffer === null) {
    printFailedRehydration(result);
    return 1;
  }

  const outputPath = outputPathFor(inputPath, values.out, 'restored');
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, result.buffer);

  console.log('checks: PASS');
  console.log(`case: ${caseId}`);
  console.log(`pack: ${result.pack}`);
  console.log(`entities: ${JSON.stringify(result.entityCounts)}`);
  if (result.conservation !== undefined) {
    console.log(
      `conservation: ${result.conservation.valid ? 'PASS' : 'FAIL'} ` +
        `(${result.conservation.columns.length} column${result.conservation.columns.length === 1 ? '' : 's'})`,
    );
  }
  if (result.unresolvedPlaceholders.length > 0) {
    console.error(
      `warning: unresolved placeholders: ${result.unresolvedPlaceholders.join(', ')}`,
    );
  }
  console.log(`output: ${outputPath}`);
  return 0;
}

async function commandAsk(args: string[]): Promise<number> {
  const { values, positionals } = parseCliArgs(args, {
    pack: { type: 'string' },
    case: { type: 'string' },
    prompt: { type: 'string' },
    endpoint: { type: 'string' },
    model: { type: 'string' },
    'api-key': { type: 'string' },
    out: { type: 'string' },
    party: { type: 'string' },
  });
  const inputArg = requireInputFile(positionals, 'ask');
  const pack = requirePack(values.pack);
  const caseId = requireOption(values.case, '--case');
  const prompt = requireOption(values.prompt, '--prompt');
  const endpoint = requireOption(values.endpoint, '--endpoint');
  const model = requireOption(values.model, '--model');
  const apiKey = optionalNonEmpty(values['api-key'], '--api-key');
  const inputPath = resolve(inputArg);
  const input = readFileSync(inputPath);

  const engine = new LocalVeilEngine();
  const result = await engine.askDocument({
    fileName: basename(inputPath),
    input,
    pack,
    caseId,
    prompt,
    endpoint,
    model,
    apiKey,
    partyNames: values.party,
  });

  if (!result.gatePassed || result.answer === null) {
    console.error('gate: BLOCKED');
    console.error(`case: ${result.caseId}`);
    console.error(`pack: ${result.pack}`);
    console.error(`entities: ${JSON.stringify(result.entityCounts)}`);
    printViolations(result.gateVerdict.violations);
    return 1;
  }

  const out = optionalNonEmpty(values.out, '--out');
  if (out !== undefined) {
    const outputPath = resolve(out);
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, result.answer, 'utf8');
    console.error(`output: ${outputPath}`);
  }
  process.stdout.write(
    result.answer.endsWith('\n') ? result.answer : `${result.answer}\n`,
  );
  return 0;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function commandPipe(args: string[]): Promise<number> {
  const { values, positionals } = parseCliArgs(args, {
    pack: { type: 'string' },
    case: { type: 'string' },
    party: { type: 'string' },
  });
  if (positionals.length > 0) {
    throw new CliUsageError('pipe does not accept positional arguments');
  }
  const pack = requirePack(values.pack);
  const caseId = optionalNonEmpty(values.case, '--case');
  const text = await readStdin();
  const engine = new LocalVeilEngine();
  const result = await engine.pipeText({
    text,
    pack,
    caseId,
    partyNames: values.party,
  });
  if (!result.gatePassed) {
    console.error('gate: BLOCKED');
    console.error(`case: ${result.caseId}`);
    console.error(`pack: ${result.pack}`);
    console.error(`entities: ${JSON.stringify(result.entityCounts)}`);
    printViolations(result.gateVerdict.violations);
    return 1;
  }
  process.stdout.write(result.safeText);
  return 0;
}

function commandAuditVerify(args: string[]): number {
  const { values, positionals } = parseCliArgs(args, {
    log: { type: 'string' },
  });
  if (positionals.length > 0) {
    throw new CliUsageError('audit verify does not accept positional arguments');
  }
  const logPath = resolve(optionalNonEmpty(values.log, '--log') ?? defaultAuditLogPath());
  if (!existsSync(logPath)) {
    console.error(`Audit log not found: ${logPath}`);
    return 1;
  }
  const logger = new HashChainAuditLogger({ filePath: logPath });
  const verification = logger.verifyChain();
  const entries = logger.getEntries();
  if (verification.intact) {
    console.log(`audit: INTACT (${entries.length} entries)`);
  } else {
    console.log(
      `audit: BROKEN at sequence ${verification.brokenAtSequence} (${entries.length} entries read)`,
    );
  }
  console.log(`log: ${logPath}`);
  return verification.intact ? 0 : 1;
}

function commandAuditReport(args: string[]): number {
  const { values, positionals } = parseCliArgs(args, {
    log: { type: 'string' },
    case: { type: 'string' },
    format: { type: 'string' },
  });
  if (positionals.length > 0) {
    throw new CliUsageError('audit report does not accept positional arguments');
  }
  const caseId = optionalNonEmpty(values.case, '--case');
  const rawFormat = values.format ?? 'markdown';
  if (rawFormat !== 'markdown' && rawFormat !== 'json') {
    throw new CliUsageError('--format must be markdown or json');
  }
  const format: AuditReportFormat = rawFormat;
  const logPath = resolve(optionalNonEmpty(values.log, '--log') ?? defaultAuditLogPath());
  if (!existsSync(logPath)) {
    console.error(`Audit log not found: ${logPath}`);
    return 1;
  }
  const engine = new LocalVeilEngine({ auditLogPath: logPath });
  const report = engine.exportAuditReport(caseId ?? null, format);
  process.stdout.write(format === 'json' ? `${report}\n` : report);
  return 0;
}

async function commandAudit(args: string[]): Promise<number> {
  const subcommand = args[0];
  if (subcommand === 'verify') {
    return commandAuditVerify(args.slice(1));
  }
  if (subcommand === 'report') {
    return commandAuditReport(args.slice(1));
  }
  throw new CliUsageError('audit expects "verify" or "report"');
}

async function commandServe(args: string[]): Promise<number> {
  const { values, positionals } = parseCliArgs(args, {
    port: { type: 'string' },
  });
  if (positionals.length > 0) {
    throw new CliUsageError('serve does not accept positional arguments');
  }

  const rawPort = values.port ?? '4173';
  if (!/^\d+$/.test(rawPort)) {
    throw new CliUsageError('--port must be an integer between 0 and 65535');
  }
  const port = Number.parseInt(rawPort, 10);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new CliUsageError('--port must be an integer between 0 and 65535');
  }

  const workbench = await startWorkbenchServer({ port });
  console.log(`LocalVeil workbench: ${workbench.url}`);
  console.log('Listening only on 127.0.0.1. Press Ctrl+C to stop.');

  return new Promise<number>((resolvePromise) => {
    let closing = false;
    const shutdown = (): void => {
      if (closing) {
        return;
      }
      closing = true;
      void workbench.close().then(
        () => resolvePromise(0),
        (error: unknown) => {
          console.error(
            `Failed to stop workbench: ${error instanceof Error ? error.message : String(error)}`,
          );
          resolvePromise(1);
        },
      );
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

async function main(argv: string[]): Promise<number> {
  if (argv.length === 0) {
    console.error(USAGE);
    return 1;
  }
  const [command, ...rest] = argv;
  if (command === '--help' || command === '-h' || command === 'help') {
    console.log(USAGE);
    return 0;
  }

  try {
    switch (command) {
      case 'redact':
        return await commandRedact(rest);
      case 'rehydrate':
        return await commandRehydrate(rest);
      case 'pipe':
        return await commandPipe(rest);
      case 'ask':
        return await commandAsk(rest);
      case 'audit':
        return await commandAudit(rest);
      case 'serve':
        return await commandServe(rest);
      default:
        throw new CliUsageError(`Unknown command: ${command ?? ''}`);
    }
  } catch (error) {
    if (error instanceof CliUsageError) {
      console.error(`Error: ${error.message}`);
      console.error('');
      console.error(USAGE);
    } else {
      console.error(
        `Error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return 1;
  }
}

main(process.argv.slice(2))
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
