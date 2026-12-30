# @glyphide/integration-tests

Dedicated workspace package for cross-engine integration tests and runtime security validation.

## Architecture

- **Engine Validation**: Exercises `EngineOrchestrator` across all supported engines (`quickjs-engine`, `micropython-engine`, `mock-engine`).
- **Unified Vitest Projects**: `vitest.config.ts` defines two Vitest projects with native stdout reporters (`default` locally, `default` plus `github-actions` in CI):
  - `integration`: Runs functional integration and protocol conformance specs under `node` (with `happy-dom` only on `orchestrator-micropython/fetch.spec.ts` for `XMLHttpRequest`).
  - `security`: Runs adversarial security specs under `node` with forked parallel files (`pool: "forks"`, `maxWorkers: 2`, `fileParallelism: true`, `sequence.groupOrder: 1`, 20 s timeout, `passWithNoTests: false`).
- **Commands**: `pnpm test` runs both projects through Turborepo. `pnpm test:security` filters to the `security` project only.
- **Security Reference**: See `docs/security/threat-model.md` for trust boundaries, invariants, and verification tiers.
