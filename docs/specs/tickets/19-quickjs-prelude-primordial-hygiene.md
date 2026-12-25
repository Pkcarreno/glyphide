# 19: QuickJS Prelude Primordial Hygiene and Standard Guest JavaScript Support

**What to build:**
Protect QuickJS guest preludes against prototype pollution through primordial capture, and remove the artificial `Object.prototype` freeze and `Function` / `eval` shadowing in `@glyphide/quickjs-engine` (ADR 0004). Audit all QuickJS preludes (`console`, web APIs lifecycle, `fetch`, utilities) so they capture built-in methods upfront and use null-prototype maps. Replace `R-SEC-QJS-02`, `03`, and `14` with Host Bridge integrity tests under guest prototype pollution plus WASM isolation checks for `new Function` and indirect `eval`.

**Blocked by:**

- 15: Unified Vitest Security Project, Stdout Reporting, and Fail-Closed Suite Cleanup (#399)
- 16: Shared `@glyphide/network-policy` Package and QuickJS Migration (#400)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/403

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] All QuickJS guest preludes capture every built-in primordial they call before user code executes and use null-prototype maps where appropriate.
- [ ] Standard JavaScript features (`eval`, `new Function`, and guest prototype mutations) work inside QuickJS WebAssembly without throwing artificial errors.
- [ ] Guest mutation of `Object.prototype`, `Array.prototype`, `Promise.prototype`, `Function.prototype`, or `JSON.stringify` cannot break `console` Output Entry serialization, timer scheduling, `fetch` policy enforcement, or `URL` Host Bridges, and never mutates host Node or browser prototypes.
- [ ] Security probes confirm `new Function` and indirect `eval` remain confined to QuickJS WebAssembly linear memory and cannot reach host `process`, `indexedDB`, `Worker`, or other host globals.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, `pnpm test`, and `pnpm test:security` pass cleanly.
