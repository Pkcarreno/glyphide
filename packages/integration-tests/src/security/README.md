# Security Tests

Adversarial test suite for the Glyphide execution engines (`@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, and `@glyphide/orchestrator`).

## Architecture

These tests run as the `security` Vitest project inside `packages/integration-tests/vitest.config.ts`.
Each test executes a proof of concept (PoC) against a real engine adapter through `EngineOrchestrator` and `DirectTransport`.
The suite fails closed on assertion failures, unexpected output, uncaught exceptions, or process aborts.
Vitest prints results to stdout with the `default` reporter locally and adds `github-actions` when `CI` is set.
Test runs write zero files to the repository.

## Running

Run the full unified workspace suite (unit, integration, and security tests):

```bash
pnpm test
```

Run only the Vitest `security` project:

```bash
pnpm test:security
```

Run a single engine directory:

```bash
pnpm --filter @glyphide/integration-tests exec \
  vitest run --project security src/security/micropython
```

Run a single scenario by name pattern:

```bash
pnpm --filter @glyphide/integration-tests exec \
  vitest run --project security -t "R-SEC-QJS-06"
```

## Layout

```text
src/security/
├── helpers/
│   ├── engine-factory.ts          # createSecurityContext()
│   └── security-test-utils.ts     # PoC constants and assertion helpers
├── micropython/
│   ├── sandbox-isolation.security.spec.ts
│   ├── network-security.security.spec.ts
│   ├── resource-limits.security.spec.ts
│   └── error-recovery.security.spec.ts
├── quickjs/
│   ├── sandbox-isolation.security.spec.ts
│   ├── network-security.security.spec.ts
│   ├── resource-limits.security.spec.ts
│   └── error-recovery.security.spec.ts
└── orchestrator/
    ├── rate-limiting.security.spec.ts
    └── worker-cleanup.security.spec.ts
```

## Conventions

- Each test name embeds a stable `R-SEC-XX-NN` identifier (`MP`, `QJS`, or `ORC`).
- Each PoC lives as a self-contained string constant in `helpers/security-test-utils.ts`.
- Network PoCs that need a target URL use the `{{TARGET}}` placeholder and substitute it with `injectTarget()`.
- Every spec calls `disposeAll()` in `afterEach` so failed runs do not leak Transports or WASM contexts.

## Isolation Settings

- `environment: "node"` with `pool: "forks"`, `maxWorkers: 1`, `fileParallelism: false`, and `sequence: { concurrent: false }`.
- `testTimeout: 20_000`, `hookTimeout: 20_000`, `teardownTimeout: 5000`, and `passWithNoTests: false`.
- `createSecurityContext()` sets a 10 MB memory limit and a 5 s timeout by default.

## Adding a Scenario

1. Add a `SecurityScenario` constant in `helpers/security-test-utils.ts` with a unique `R-SEC-*-NN` identifier.
2. Add the test in the matching `*.security.spec.ts` file and assert fail-closed rejection.
3. Update the security invariants matrix in `docs/security/threat-model.md`.

## See Also

- `docs/security/threat-model.md` — static trust boundaries, security invariants, and verification tiers
- `docs/adr/0004-engine-security-boundaries-and-network-policy.md` — architecture decisions for engine security boundaries
