# LocalVeil

**LocalVeil is an MIT-licensed, local-first sensitive-data redaction gateway for AI and document workflows.** It redacts text, logs, DOCX, XLSX and PDF-extracted text before data leaves the machine, enforces a zero-leak invariant gate, restores model responses locally from an encrypted case vault, and records a tamper-evident audit chain. It is built for development, legal and finance teams that want to use local or remote AI without handing raw sensitive data to a model provider.

## Quick start

Requires Node.js 20+ and npm; CI uses Node.js 24.

```bash
npm ci
npm run typecheck
npm run build
npm test

# CLI
npm exec --workspace localveil -- veil --help
# or directly:
node apps/cli/dist/src/cli.js --help

# Electron desktop workbench
npm run start --workspace @localveil/desktop

# local web workbench (loopback only)
npm exec --workspace localveil -- veil serve --port 4173
```

Release notes and capability history: [CHANGELOG.md](./CHANGELOG.md).

## Security boundary

- Redaction, the zero-leak gate, vault rehydration, audit hashing and license verification run on the local machine. Outbound content is checked before the AI bridge dispatches it; blocked payloads make zero network requests.
- The AI endpoint is outside the trust boundary. LocalVeil sends only the gated, redacted payload and keeps raw values in the case-scoped local vault.
- Local state is stored under `.localveil/` (gitignored), including the generated `master.key`, encrypted vaults, audit log and optional license files. Never commit `.localveil/` or any private key.
- The official Ed25519 license private key is intentionally outside the repository at `%USERPROFILE%\.localveil-issuer\official-private.pem` (or `~/.localveil-issuer/official-private.pem`). Runtime code ships only the public trust anchor.
- The local web workbench binds to `127.0.0.1`. PDF inputs are text-extraction only; DOCX/XLSX edits preserve the original formats. Audit/compliance exports contain hashes, counts and timestamps, not raw values.
- Scope: this is a local gateway, not a hardened DLP product; it assumes the local host and Node.js runtime are trusted. A compromised host, malicious local process, or endpoint-side data handling is outside the guarantee.

## License

MIT © 2026 LocalVeil contributors. See [LICENSE](./LICENSE).

## Workspace

```text
localveil/
├─ package.json                 # npm workspaces: packages/*, apps/*
├─ tsconfig.base.json           # strict ES2022 / NodeNext
├─ packages/
│  ├─ core/                     # @localveil/core
│  │  ├─ src/
│  │  │  ├─ types.ts            # pack, category and redaction types
│  │  │  ├─ vault.ts            # AES-256-GCM mapping vault
│  │  │  ├─ file-vault.ts       # encrypted persistent vault + finance profiles
│  │  │  ├─ scaler.ts           # financial numeric scaling/conservation
│  │  │  ├─ gate.ts             # zero-leak outbound invariant gate
│  │  │  ├─ audit.ts            # SHA-256 hash-chained audit log
│  │  │  ├─ pipeline.ts         # redact → gate → dispatch → rehydrate → audit
│  │  │  ├─ regex.ts            # stateless global match helper
│  │  │  └─ index.ts            # public exports
│  │  └─ test/                  # node:test suites
│  ├─ pack-dev/                 # @localveil/pack-dev
│  ├─ pack-legal/               # @localveil/pack-legal
│  ├─ pack-finance/             # @localveil/pack-finance
│  ├─ parsers/                  # @localveil/parsers (text, DOCX, XLSX, PDF text extraction)
│  ├─ license/                  # @localveil/license (offline Ed25519 + tiers)
│  ├─ llm-bridge/               # @localveil/llm-bridge (gated native fetch)
│  └─ engine/                   # @localveil/engine shared CLI/web workflow
└─ apps/
   ├─ cli/                      # package "localveil", bin "veil"
   ├─ web/                      # @localveil/web local-only HTTP workbench
   └─ desktop/                  # @localveil/desktop Electron shell + server bundle
```

## Commands

```bash
npm install
npm run typecheck
npm run build
npm test
```

The root `typecheck` command builds all packages in dependency order before
running `tsc --noEmit` in each workspace, so a clean checkout works without a
stale `dist` directory. Build order is core → packs → parsers → license →
llm-bridge → engine → web → CLI → desktop.

`@localveil/core` has no runtime dependencies. Hashing/encryption and tests in
core use only Node built-ins (`node:crypto`, `node:test`, `node:assert/strict`);
the only direct dev dependencies are `typescript` and `@types/node`. The packs
depend only on `@localveil/core`; `@localveil/parsers` adds the lightweight
`jszip` package for OOXML containers and `unpdf` for read-only PDF text
extraction. The CLI and web apps depend on the shared
`@localveil/engine` and add no runtime dependency beyond Node built-ins.
`@localveil/license` and `@localveil/llm-bridge` use only Node built-ins
(Ed25519 via `node:crypto` and native `fetch`).

## Local persistent state

The CLI and web workbench store state in `./.localveil` (ignored by git):

```text
.localveil/
├─ master.key                  # generated 32-byte local master key (default mode)
├─ passphrase.salt             # only when using an explicit passphrase
├─ license.key                 # optional offline Ed25519 license activation
├─ license-public.pem          # optional trust anchor for the license key
├─ audit.jsonl                 # SHA-256 hash-chained audit log
└─ vaults/
   └─ <caseId>.enc.json        # AES-256-GCM encrypted mappings + scale profile
```

`EncryptedFileVaultStore` supports an explicit 32-byte key, a passphrase
(scrypt + a per-directory salt) or the default generated/reused `master.key`.
The vault file is its own AES-256-GCM envelope, and the inner per-original
envelopes remain separately encrypted. The encrypted finance profile stores the
`ScaleContext`, resolved amount columns and total-row positions so `veil
rehydrate` can restore and validate XLSX totals without repeating
`--amount-cols`.

With no license key, LocalVeil runs the `community` tier in memory: text/log and
PDF text redaction, gate checks and a single in-memory session still work, but
no vault, master key or audit JSONL is written. `pro` enables the persistent
encrypted vault, DOCX/XLSX original-format round trips and finance scaling.
`team` additionally enables policy-file locking and compliance report export.

## Licensing and tier boundaries

`@localveil/license` signs and verifies licenses 100% offline with Ed25519.
A license key has the form:

```text
LV1.<base64urlPayload>.<base64urlEd25519Signature>
```

The signed payload is `{ licenseId, tier, holder, seats, issuedAt, expiresAt,
features }`. The signature covers the exact encoded payload, so changing any
payload or signature character fails verification. Expired, not-yet-valid,
malformed and signature-invalid keys are rejected.

| Tier | Entitlements |
| --- | --- |
| `community` | text/log/PDF text redaction, outbound gate, in-memory session |
| `pro` | community + persistent encrypted vault, DOCX/XLSX original-format round trips, finance-fidelity scaling |
| `team` | pro + forced policy-file lock + JSON/Markdown compliance report export |

Activation precedence for the key is: engine option `licenseKey` →
`LOCALVEIL_LICENSE_KEY` → `LOCALVEIL_LICENSE_KEY_FILE` →
`<dataDir>/license.key`. The trust anchor precedence is: option
`licensePublicKeyPem` → `LOCALVEIL_LICENSE_PUBLIC_KEY` →
`LOCALVEIL_LICENSE_PUBLIC_KEY_FILE` → `<dataDir>/license-public.pem` →
the fixed official `OFFICIAL_LICENSE_PUBLIC_KEY_PEM` in
`packages/license/src/official-public-key.ts`. The matching Ed25519 private key
is kept outside the repository at
`%USERPROFILE%\.localveil-issuer\official-private.pem` (or
`~/.localveil-issuer/official-private.pem`). Runtime code never imports or
embeds a private key. A present-but-invalid/expired key fails closed.

Local issuance is provided by `packages/license/scripts/issue-license.mjs`.
Without an explicit key option it reads the official private key from outside
the repository; it can also read a specific private-key file or generate a
fresh offline keypair for development and tests. It never runs inside the
LocalVeil runtime:

```bash
npm run build

# Production issuance (defaults to the official private key outside this repo)
node packages/license/scripts/issue-license.mjs \
  --license-id team-example-1 --tier team --holder "示例客户" --seats 5 \
  --features "persistent-vault,docx,xlsx,finance-scaling,policy-lock,audit-report" \
  --out .localveil/license.key

# Development/test keypair and issuance
node packages/license/scripts/issue-license.mjs --generate-keypair .localveil/dev-keys
node packages/license/scripts/issue-license.mjs \
  --private-key .localveil/dev-keys/private.pem \
  --license-id dev-team-1 --tier team --holder "本地开发" --seats 5 \
  --features "persistent-vault,docx,xlsx,finance-scaling,policy-lock,audit-report" \
  --out .localveil/license.key
# then copy .localveil/dev-keys/public.pem to .localveil/license-public.pem
```

Keep private keys offline; never commit one or copy it into a runtime bundle.
The repository ignores `*.pem`, but that safety net is not a substitute for
checking what is staged.

## Team policy and compliance reports

The engine reads `<project-root>/localveil.policy.json` by default, or
`LOCALVEIL_POLICY_PATH` / the engine `policyPath` option. A present policy file
requires the `team` tier and fails closed otherwise. Admin locks take precedence:

```json
{
  "lockedPack": "finance",
  "customTerms": ["星河秘密项目"],
  "blockedCategories": ["ORG"],
  "requireAudit": true
}
```

- `lockedPack` overrides the pack requested by the CLI, web client or engine.
- `customTerms` are merged with caller terms and always applied.
- `blockedCategories` hard-block an outbound payload whenever placeholders from
  those entity categories would be emitted; no model dispatch occurs.
- `requireAudit` requires the persistent audit mode.

Compliance export is available as readable Markdown and structured JSON:

```bash
node apps/cli/dist/src/cli.js audit report --case case-1
node apps/cli/dist/src/cli.js audit report --case case-1 --format json
node apps/cli/dist/src/cli.js audit report --format json   # whole chain
```

Reports include total checks, blocked/high-risk counts, hash-chain `intact`
status, audit time range, case summaries and hashed audit entries. They never
contain raw inputs, outputs, placeholders or restored originals. The web API
exposes the same team-only export at
`GET /api/audit/report?case=<id>&format=markdown|json` (omit `case` for the
whole chain).

## Gated AI bridge

`@localveil/llm-bridge` is a zero-SDK OpenAI-compatible adapter using Node's
native `fetch`. Its only public model call path composes prompt + extracted
document text, runs `executeSafePipeline` from `@localveil/core`, and performs
the HTTP request exclusively inside the pipeline's `dispatch` callback. The
`ZeroLeakInvariantGate` must return `passed: true` before `dispatch` is called;
a blocked payload performs zero network requests. The prompt and file text are
redacted together, so sensitive values in the instruction cannot bypass the
gate. The model is instructed to preserve placeholders, and the returned answer
is rehydrated locally.

```bash
node apps/cli/dist/src/cli.js ask contract.docx \
  --pack legal --case case-1 \
  --prompt "请审查风险" \
  --endpoint http://127.0.0.1:11434/v1 --model qwen2.5

# OpenAI-compatible remote endpoint with an optional API key:
node apps/cli/dist/src/cli.js ask app.log --pack dev --case case-2 \
  --prompt "总结故障原因" \
  --endpoint https://api.example.com/v1 --model my-model --api-key "$MODEL_API_KEY"
```

Text/log/PDF asks work on the community tier. DOCX/XLSX asks require `pro`;
policy locks and blocked categories still apply when a team policy file is
present.
`veil ask` prints the restored answer to stdout (optionally also writing it with `--out`).
The workbench exposes the same flow at `POST /api/ask` with
`{ fileName, text | contentBase64, pack, caseId, prompt, endpoint, model, apiKey?, partyNames? }`,
and the page includes a minimal "AI 问询" panel.

## CLI

```bash
node apps/cli/dist/src/cli.js redact  contract.docx --pack legal   --case case-1 --party "北京星河科技有限公司,张伟" --out contract.redacted.docx
node apps/cli/dist/src/cli.js rehydrate contract.redacted.docx --pack legal --case case-1 --out contract.restored.docx
node apps/cli/dist/src/cli.js redact  contract.pdf --pack legal --case case-1 --out contract.redacted.txt
node apps/cli/dist/src/cli.js redact  ledger.xlsx --pack finance --case ledger-1 --amount-cols "金额" --out ledger.redacted.xlsx
node apps/cli/dist/src/cli.js rehydrate ledger.redacted.xlsx --pack finance --case ledger-1 --out ledger.restored.xlsx
cat prod.log | node apps/cli/dist/src/cli.js pipe --pack dev
node apps/cli/dist/src/cli.js ask prod.log --pack dev --case case-2 --prompt "请总结风险" --endpoint http://127.0.0.1:11434/v1 --model qwen2.5
node apps/cli/dist/src/cli.js audit verify
node apps/cli/dist/src/cli.js audit report --case case-1
node apps/cli/dist/src/cli.js audit report --case case-1 --format json
node apps/cli/dist/src/cli.js serve --port 4173
```

The CLI package is named `localveil` and declares the `veil` bin at
`apps/cli/dist/src/cli.js`. After installing and building you can also use the
bin through its workspace, for example
`npm exec --workspace localveil -- veil audit verify`; an `npm install` run
after the first build also creates `node_modules/.bin/veil`. Gate-blocked
commands exit non-zero, write no output file, and print only masked violation
snippets. Audit verification exits non-zero with the exact broken sequence
after tampering. Persistent vault, DOCX/XLSX and finance commands require a
pro or team license; `audit report` and policy locking require team. PDF input
is extracted to text at every tier and redacted/restored PDF downloads are
UTF-8 `.txt` files. Without a key, text/PDF redaction, gating, pipe and ask
still run in community memory mode.

## Local web workbench

Start it from the repository root after building:

```bash
npm exec --workspace localveil -- veil serve --port 4173
# or: node apps/cli/dist/src/cli.js serve --port 4173
# then open http://127.0.0.1:4173
```

`veil serve` (and `startWorkbenchServer`) hard-codes the listen address to
`127.0.0.1`; there is no option to bind `0.0.0.0`. Requests with a non-loopback
`Host` or `Origin` are rejected. The page is a single embedded HTML/CSS/JS
document with no external assets, so it works offline. The refreshed workbench
uses a three-step workflow, light/dark themes, an authorization panel and an
audit drawer with compliance report export. It exposes:

- `GET /api/health` — loopback-only health response including the actual `dataDir`
- `GET /api/license`, `POST /api/license` — read current tier/license and `dataDir`, or verify and persist `{ licenseKey }` to `<dataDir>/license.key`
- `POST /api/redact` — `{ fileName, text | contentBase64, pack, caseId, partyNames?, amountColumns? }`
- `POST /api/rehydrate` — `{ fileName, text | contentBase64, pack, caseId }`
- `POST /api/ask` — `{ fileName, text | contentBase64, pack, caseId, prompt, endpoint, model, apiKey?, partyNames? }`
- `GET /api/audit`, `GET /api/audit/verify` — list entries / verify the hash chain
- `GET /api/audit/report?case=&format=markdown|json` — team-only compliance report

## Desktop shell

`apps/desktop` is a minimal Electron shell around the existing local web
workbench; it does not change the workbench UI. Its esbuild script bundles the
web server and every workspace dependency into `dist/server.cjs`, a single
CommonJS file that exports `startDesktopServer({ dataDir, port? })` and returns
`{ url, port, close() }`. `port` defaults to `0`, so Electron always receives an
OS-assigned `127.0.0.1` port.

```bash
npm run build
npm test --workspace @localveil/desktop
npm run start --workspace @localveil/desktop

npm run pack:dir --workspace @localveil/desktop    # unpacked directory, fastest packaging check
npm run dist:win --workspace @localveil/desktop    # NSIS installer + portable exe
```

Runtime data is redirected to
`path.join(app.getPath('userData'), 'localveil-data')`, so installing under a
read-only location such as `Program Files` does not prevent the vault, master
key or audit log from being written. The shell enables a single-instance lock
and focuses the existing window on a second launch. BrowserWindow uses
`autoHideMenuBar`, `contextIsolation: true`, `nodeIntegration: false` and
`sandbox: true`; `will-navigate` is limited to the exact local server origin
and `setWindowOpenHandler` denies all new windows. The server is closed both on
window close and during `before-quit`. A reproducible, dependency-free Node
script generates the shield-style `build/icon.png` and multi-size
`build/icon.ico`; the main process uses `dist/icon.png`, which the build copies
from the generated PNG.

`electron-builder` is configured for Windows `nsis` + `portable` and macOS
`dmg` targets, with `win.icon`/`mac.icon` explicitly configured and macOS
signing disabled for test builds. Packaging includes `dist/**` only.

## Package APIs

- `@localveil/pack-dev`: `devPack`, `createDevPack(customTerms?)`,
  `redactDevText`, `rehydrateDevText`. Covers `sk-` / GitHub / AWS keys, JWTs,
  database DSNs, IPv4, email, mainland mobile numbers and optional internal
  service names or private domains.
- `@localveil/pack-legal`: `legalPack`, `createLegalPack({ partyNames? })`,
  `redactLegalText`, `rehydrateLegalText`. Explicit party names get priority
  over generic suffix matching, so one party always receives one placeholder.
- `@localveil/pack-finance`: `financePack`,
  `createFinancePack({ supplierNames? })`, `redactFinanceText`,
  `rehydrateFinanceText`, `scaleFinanceTableValues`,
  `rehydrateFinanceTableValues`. Table rehydration verifies every amount column
  through `NumericScaler.verifyConservation`; the raw baseline is kept out of
  the outbound object and can alternatively be passed explicitly.
- `@localveil/parsers`:
  - `parseText`, `rebuildText` preserve original newlines, BOM and SQL/Markdown
    structure.
  - `parseDocx`, `redactDocx`, `rehydrateDocx`, `applyDocxTextEdits`,
    `appendDocxReviewComments` edit only `<w:t>` node content and append a
    review appendix, leaving fonts, paragraphs, tables and styles untouched.
    Redaction/rehydration concatenate each paragraph's `<w:t>` nodes for
    matching, so entities or placeholders split over several runs are handled;
    the complete replacement is written into the first hit run.
  - `parseXlsx`, `redactXlsx`, `rehydrateXlsx`, `flattenXlsxText` distinguish
    shared/inline strings from numeric cells, edit shared strings in place, and
    scale only explicitly selected amount columns.
  - `extractPdfText` extracts read-only plain text from PDF bytes without a
    browser worker or native dependency. PDF output is UTF-8 text, never a
    reconstructed PDF.
- `@localveil/core` (week 3): `EncryptedFileVaultStore`, `FinanceScaleProfile`,
  `getFinanceProfile` / `setFinanceProfile` and `getScaleContext` /
  `setScaleContext`. Week 4 adds `buildComplianceReport`,
  `exportComplianceJson` and enhanced `exportComplianceReport`.
- `@localveil/license`: `signLicense`, `verifyLicense`,
  `checkFeatureEntitlement`, `getEntitledFeatures`, `LICENSE_FEATURES` and
  `DEFAULT_LICENSE_PUBLIC_KEY_PEM` / `OFFICIAL_LICENSE_PUBLIC_KEY_PEM`.
  `signLicense`/`verifyLicense` use Ed25519; verification enforces schema and
  validity timestamps, and `verifyLicense` uses the official public key when no
  custom trust anchor is supplied.
- `@localveil/llm-bridge`: `askOpenAiCompatible` and chat helpers. The public
  call path only performs `fetch` inside `executeSafePipeline`'s dispatch after
  the gate passes.
- `@localveil/engine`: shared `LocalVeilEngine` used by CLI and web. It
  orchestrates tier entitlements, policy lock, persistent vault/audit, document
  redaction, rehydration, finance XLSX conservation, gated AI asks and
  compliance reporting.

## Security invariants

- Placeholders are deterministic per `(caseId, category, original)`, but mappings
  from different cases never resolve into each other.
- The vault stores originals only inside AES-256-GCM envelopes. Deduplication
  uses keyed HMAC fingerprints, never a plaintext index.
- The outbound gate always checks three things: decrypted vault originals,
  built-in high-risk patterns (even when a pack forgot them), and placeholder
  bracket integrity. Violation snippets are masked.
- Audit entries contain SHA-256 input/output hashes, entity counts and the gate
  result. A broken hash-chain link reports the exact failing sequence.
- A blocked outbound payload never reaches `dispatch`; the failed attempt is
  still recorded in the audit chain.
- License signatures are verified offline with Ed25519 before any non-community
  feature is enabled. A missing key means community; an invalid or expired key
  fails closed.
- A policy file requires the team tier. Locked packs/custom terms override
  caller choices, and blocked categories prevent model dispatch before any HTTP
  request is made.
- The AI bridge redacts the prompt and document together through
  `executeSafePipeline`; API keys stay in request headers and are never logged.
- Compliance JSON/Markdown exports contain hashes, counts, chain status and
  timestamps only; no raw inputs, outputs, placeholders or originals.
- Persistent vault files and finance scale profiles are encrypted with
  AES-256-GCM on disk; never commit `.localveil/` or the master key.
- Rule priority resolves overlapping matches (`priority`, then earliest start,
  then longest match), which is how explicit legal party names win over a
  broader organisation suffix pattern.
- DOCX redaction/rehydration concatenates each paragraph's runs for matching,
  so values or placeholders split across runs are handled, while all original
  run, paragraph and table elements remain in place. XLSX redaction remains
  cell/text-node scoped. PDF files are extraction-only inputs; the outbound
  gate still runs on the extracted text before any model dispatch.
- XLSX numeric scaling skips formula cells (`<f>`); literal numeric cells keep
  their style indexes and all other worksheet XML byte-for-byte.
