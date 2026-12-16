# LocalVeil

Local-first sensitive-data gateway core. Text is redacted before it leaves the
machine, checked by a zero-leak invariant gate, and only then dispatched. The
response is restored locally from a case-scoped vault, while a tamper-evident
audit chain records hashes and entity counts only.

Week 2 adds three industry policy packs (development, legal, finance) and
lossless text / Word / Excel parsers.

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
│  └─ parsers/                  # @localveil/parsers (text, DOCX, XLSX)
└─ apps/                        # reserved for desktop/CLI surfaces
```

## Commands

```bash
npm install
npm run typecheck
npm run build
npm test
```

The root `typecheck` command builds `@localveil/core` declarations first so the
other workspaces can typecheck against them on a clean checkout. Build order is
core, then the packs, then parsers.

`@localveil/core` has no runtime dependencies. Hashing/encryption and tests in
core use only Node built-ins (`node:crypto`, `node:test`, `node:assert/strict`);
the only direct dev dependencies are `typescript` and `@types/node`. The packs
depend only on `@localveil/core`; `@localveil/parsers` adds the lightweight
`jszip` package for OOXML containers.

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
- Rule priority resolves overlapping matches (`priority`, then earliest start,
  then longest match), which is how explicit legal party names win over a
  broader organisation suffix pattern.
- Parser redaction works within each text node/run so restoration preserves the
  original formatting structure. DOCX/XLSX values split across separate runs
  are not merged; the gate still rejects any known original or high-risk secret
  that survives in the outbound text.
- XLSX numeric scaling skips formula cells (`<f>`); literal numeric cells keep
  their style indexes and all other worksheet XML byte-for-byte.
