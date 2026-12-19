# Changelog

All notable changes to LocalVeil are documented here.

## [1.0.0] - 2026-12-19

### Added

- `@localveil/core` zero-leak invariant gate and SHA-256 hash-chain audit.
- Development, legal and finance policy packs with deterministic placeholder mapping and rehydration.
- Lossless DOCX redaction and rehydration across split runs while preserving original document structure.
- XLSX redaction with finance numeric fidelity scaling and conservation checks.
- Read-only PDF text extraction for local redaction and gate-protected AI workflows.
- Offline Ed25519 licensing with community/pro/team entitlements, external issuer private key and public trust anchor.
- Gate-protected OpenAI-compatible AI gateway that blocks network dispatch when the outbound payload fails the zero-leak gate.
- `veil` CLI and Electron desktop workbench backed by the shared `@localveil/engine` workflow.
- 72-test verification suite covering core, packs, parsers, licensing, bridge, CLI, web and desktop behavior.
