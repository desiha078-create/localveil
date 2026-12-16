# LocalVeil

Local-first sensitive-data gateway core. Text is redacted before it leaves the
machine, checked by a zero-leak invariant gate, and only then dispatched. The
response is restored locally from a case-scoped vault, while a tamper-evident
audit chain records hashes and entity counts only.

## Workspace

```text
localveil/
├─ package.json                 # npm workspaces: packages/*, apps/*
├─ tsconfig.base.json           # strict ES2022 / NodeNext
├─ packages/
│  └─ core/                     # @localveil/core
│     ├─ src/
│     │  ├─ types.ts            # pack, category and redaction types
│     │  ├─ vault.ts            # AES-256-GCM mapping vault
│     │  ├─ scaler.ts           # financial numeric scaling/conservation
│     │  ├─ gate.ts             # zero-leak outbound invariant gate
│     │  ├─ audit.ts            # SHA-256 hash-chained audit log
│     │  ├─ pipeline.ts         # redact → gate → dispatch → rehydrate → audit
│     │  ├─ regex.ts            # stateless global match helper
│     │  └─ index.ts            # public exports
│     └─ test/                  # node:test suites
└─ apps/                        # reserved for desktop/CLI surfaces
```

## Commands

```bash
npm install
npm run typecheck
npm run build
npm test
```

`@localveil/core` has no runtime dependencies. Hashing/encryption and tests use
only Node built-ins (`node:crypto`, `node:test`, `node:assert/strict`); the only
direct dev dependencies are `typescript` and `@types/node`.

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
