# 15: Unified Vitest Security Project, Stdout Reporting, and Fail-Closed Suite Cleanup

**What to build:**
Unify integration and security tests in `@glyphide/integration-tests` under one Vitest configuration using Vitest 5 projects (`integration` under `happy-dom` and `security` under `node`). Use native stdout reporters (`default` locally, `github-actions` in CI). Delete the standalone security Vitest config, custom Markdown security reporter (and its `process.exit(0)` crash handler), and tracked dated audit file. Remove the separate security task from Turborepo so `pnpm test` and `lefthook` run the full suite with sound caching. Keep `pnpm test:security` as a project filter alias, tighten false-green probes (`R-SEC-MP-08`, `R-SEC-MP-12`, `R-SEC-QJS-15`, `R-SEC-ORC-01`), and update docs.

**Blocked by:**

- None (can start immediately)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/399

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] `@glyphide/integration-tests` runs both the `integration` project (`happy-dom`) and the `security` project (`node`, forked pool, `maxWorkers: 1`, sequential, 20-second timeout, `passWithNoTests: false`) from one unified Vitest configuration.
- [ ] Configure native Vitest stdout reporters (`default` locally and `default` plus `github-actions` in CI) so tests write zero files to the repository.
- [ ] Delete the standalone security Vitest config, custom Markdown security reporter (with its `process.exit(0)` crash handler), and tracked dated audit file.
- [ ] Run the unified suite through the root Turborepo `test` task with no separate security task, and point `pnpm test:security` at the Vitest `security` project.
- [ ] The MicroPython list memory-bomb probe fails closed on unexpected output rather than swallowing assertion errors.
- [ ] Both MicroPython and QuickJS error-recovery probes assert that the hostile action failed with an isolation or policy rejection and that a subsequent clean run succeeds.
- [ ] The orchestrator rapid-creation probe wraps the Transport factory with an active-Transport counter and asserts zero active Transports after `Terminate`.
- [ ] Integration-test documentation references the static Threat Model document and removes all broken references to the dated audit file and non-existent checklist.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm knip`, `pnpm test`, and `pnpm test:security` pass cleanly and leave `git status` clean.
