#!/usr/bin/env node
/**
 * Local license issuer.
 *
 * By default it reads the official production private key from outside the
 * repository. It can also sign with an explicitly supplied private key or
 * generate a fresh offline Ed25519 keypair for development and tests. The
 * script is never imported by LocalVeil runtime code and never contains an
 * embedded private key.
 */
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { signLicense } from '../dist/src/index.js';

const OFFICIAL_PRIVATE_KEY_PATH = join(
  homedir(),
  '.localveil-issuer',
  'official-private.pem',
);

const USAGE = `LocalVeil license issuer

Generate a fresh Ed25519 keypair:
  node packages/license/scripts/issue-license.mjs --generate-keypair <dir>

Issue a license:
  node packages/license/scripts/issue-license.mjs \\
    --license-id <id> --tier <community|pro|team> --holder <name> --seats <n> \\
    [--issued-at <ISO>] [--expires-at <ISO>] [--features "docx,xlsx"] [--out <license.key>]

By default the official issuer private key is read from:
  ${OFFICIAL_PRIVATE_KEY_PATH}

Use --private-key <private.pem> to sign with a different test/development key.
The runtime verifies with the matching public key. Never ship or commit a
private key.`;

function fail(message) {
  console.error(`Error: ${message}`);
  console.error('');
  console.error(USAGE);
  process.exitCode = 1;
}

function generateKeypair(directory) {
  const target = resolve(directory);
  mkdirSync(target, { recursive: true });
  const privatePath = join(target, 'private.pem');
  const publicPath = join(target, 'public.pem');
  if (existsSync(privatePath) || existsSync(publicPath)) {
    throw new Error(`Refusing to overwrite an existing keypair in ${target}`);
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  writeFileSync(privatePath, privatePem, { mode: 0o600, flag: 'wx' });
  writeFileSync(publicPath, publicPem, { mode: 0o644, flag: 'wx' });
  console.log(`private key: ${privatePath}`);
  console.log(`public key:  ${publicPath}`);
  console.log('Keep private.pem offline; configure the runtime with public.pem.');
}

function issueLicense(values) {
  const privateKeyPath =
    typeof values['private-key'] === 'string' && values['private-key'].length > 0
      ? resolve(values['private-key'])
      : OFFICIAL_PRIVATE_KEY_PATH;
  if (!existsSync(privateKeyPath)) {
    throw new Error(
      `Private key not found: ${privateKeyPath}. Use --private-key <private.pem> or --generate-keypair <dir> for a test keypair.`,
    );
  }
  const licenseId = values['license-id'];
  const tier = values.tier;
  const holder = values.holder;
  const seats = Number.parseInt(values.seats ?? '', 10);
  if (
    typeof licenseId !== 'string' ||
    licenseId.trim().length === 0 ||
    typeof tier !== 'string' ||
    typeof holder !== 'string' ||
    holder.trim().length === 0 ||
    !Number.isInteger(seats) ||
    seats < 1
  ) {
    throw new Error('--license-id, --tier, --holder and --seats are required');
  }

  const issuedAt =
    typeof values['issued-at'] === 'string' && values['issued-at'].length > 0
      ? values['issued-at']
      : new Date().toISOString();
  const expiresAt =
    typeof values['expires-at'] === 'string' && values['expires-at'].length > 0
      ? values['expires-at']
      : null;
  const features =
    typeof values.features === 'string' && values.features.trim().length > 0
      ? values.features
          .split(',')
          .map((feature) => feature.trim())
          .filter((feature) => feature.length > 0)
      : [];

  const privateKeyPem = readFileSync(privateKeyPath, 'utf8');
  const licenseKey = signLicense(
    {
      licenseId,
      tier,
      holder: holder.trim(),
      seats,
      issuedAt,
      expiresAt,
      features,
    },
    privateKeyPem,
  );

  if (typeof values.out === 'string' && values.out.length > 0) {
    writeFileSync(resolve(values.out), `${licenseKey}\n`, 'utf8');
    console.error(`wrote license: ${resolve(values.out)}`);
  }
  console.log(licenseKey);
}

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    options: {
      'generate-keypair': { type: 'string' },
      'private-key': { type: 'string' },
      'license-id': { type: 'string' },
      tier: { type: 'string' },
      holder: { type: 'string' },
      seats: { type: 'string' },
      'issued-at': { type: 'string' },
      'expires-at': { type: 'string' },
      features: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
    strict: true,
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

if (parsed !== undefined) {
  if (parsed.values.help === true) {
    console.log(USAGE);
  } else if (parsed.positionals.length > 0) {
    fail('Positional arguments are not supported');
  } else {
    try {
      if (typeof parsed.values['generate-keypair'] === 'string') {
        generateKeypair(parsed.values['generate-keypair']);
      } else {
        issueLicense(parsed.values);
      }
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
}
