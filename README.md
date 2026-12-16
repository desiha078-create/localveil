# LocalVeil

Local-first sensitive-data gateway core. Text is redacted before it leaves the
machine, checked by a zero-leak invariant gate, and only then dispatched. The
response is restored locally from a case-scoped vault, while a tamper-evident
audit chain records hashes and entity counts only.

Week 2 added three industry policy packs (development, legal, finance) and
lossless text / Word / Excel parsers. Week 3 adds an encrypted on-disk vault,
the `veil` CLI and a local-only web workbench.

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
│  ├─ parsers/                  # @localveil/parsers (text, DOCX, XLSX)
│  └─ engine/                   # @localveil/engine shared CLI/web workflow
└─ apps/
   ├─ cli/                      # package "localveil", bin "veil"
   └─ web/                      # @localveil/web local-only HTTP workbench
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
stale `dist` directory. Build order is core → packs → parsers → engine → web →
CLI.

`@localveil/core` has no runtime dependencies. Hashing/encryption and tests in
core use only Node built-ins (`node:crypto`, `node:test`, `node:assert/strict`);
the only direct dev dependencies are `typescript` and `@types/node`. The packs
depend only on `@localveil/core`; `@localveil/parsers` adds the lightweight
`jszip` package for OOXML containers. The CLI and web apps depend on the shared
`@localveil/engine` and add no runtime dependency beyond Node built-ins.

## Local persistent state

The CLI and web workbench store state in `./.localveil` (ignored by git):

```text
.localveil/
├─ master.key                  # generated 32-byte local master key (default mode)
├─ passphrase.salt             # only when using an explicit passphrase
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

## CLI

```bash
node apps/cli/dist/src/cli.js redact  contract.docx --pack legal   --case case-1 --party "北京星河科技有限公司,张伟" --out contract.redacted.docx
node apps/cli/dist/src/cli.js rehydrate contract.redacted.docx --pack legal --case case-1 --out contract.restored.docx
node apps/cli/dist/src/cli.js redact  ledger.xlsx --pack finance --case ledger-1 --amount-cols "金额" --out ledger.redacted.xlsx
node apps/cli/dist/src/cli.js rehydrate ledger.redacted.xlsx --pack finance --case ledger-1 --out ledger.restored.xlsx
cat prod.log | node apps/cli/dist/src/cli.js pipe --pack dev
node apps/cli/dist/src/cli.js audit verify
node apps/cli/dist/src/cli.js audit report --case case-1
node apps/cli/dist/src/cli.js serve --port 4173
```

The CLI package is named `localveil` and declares the `veil` bin at
`apps/cli/dist/src/cli.js`. After installing and building you can also use the
bin through its workspace, for example
`npm exec --workspace localveil -- veil audit verify`; an `npm install` run
after the first build also creates `node_modules/.bin/veil`. Gate-blocked
commands exit non-zero, write no output file, and print only masked violation
snippets. Audit verification exits non-zero with the exact broken sequence
after tampering.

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
document with no external assets, so it works offline. It exposes three
JSON endpoints used by the UI:

- `POST /api/redact` — `{ fileName, text | contentBase64, pack, caseId, partyNames?, amountColumns? }`
- `POST /api/rehydrate` — `{ fileName, text | contentBase64, pack, caseId }`
- `GET /api/audit`, `GET /api/audit/verify` — list entries / verify the hash chain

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
  - `parseXlsx`, `redactXlsx`, `rehydrateXlsx`, `flattenXlsxText` distinguish
    shared/inline strings from numeric cells, edit shared strings in place, and
    scale only explicitly selected amount columns.
- `@localveil/core` (week 3): `EncryptedFileVaultStore`, `FinanceScaleProfile`,
  `getFinanceProfile` / `setFinanceProfile` and `getScaleContext` /
  `setScaleContext`.
- `@localveil/engine`: shared `LocalVeilEngine` used by CLI and web. It
  orchestrates pack selection, persistent vault/audit, document redaction,
  rehydration, finance XLSX conservation and audit reporting.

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
- Persistent vault files and finance scale profiles are encrypted with
  AES-256-GCM on disk; never commit `.localveil/` or the master key.
- Rule priority resolves overlapping matches (`priority`, then earliest start,
  then longest match), which is how explicit legal party names win over a
  broader organisation suffix pattern.
- Parser redaction works within each text node/run so restoration preserves the
  original formatting structure. DOCX/XLSX values split across separate runs
  are not merged; the gate still rejects any known original or high-risk secret
  that survives in the outbound text.
- XLSX numeric scaling skips formula cells (`<f>`); literal numeric cells keep
  their style indexes and all other worksheet XML byte-for-byte.
