# TypeScript 7.1 Migration Viability Research Report

## Executive Summary

**Verdict: Highly viable and recommended now.** Estimated migration effort: **15 to 30 minutes**.

Glyphide already runs TypeScript `7.0.2` across all 8 workspace packages (migrated in commit `02ac8bf` / PR `#218` on 2026-09-30). Upgrading to `typescript@7.1.2` (stable `latest` release, published 2026-12-17) and bumping `tsdown` from `^0.23.10` to `^0.23.11` (which pulls `rolldown-plugin-dts` `0.31.3`, released 2026-12-19) is a low-risk minor upgrade. It gives one immediate structural win: it replaces the deprecated TypeScript `7.0` Command-Line Interface (CLI) subprocess fallback in `rolldown-plugin-dts` (scheduled for removal in the next minor release) with the stable, in-memory asynchronous declaration emit API (`typescript/async`).

A static audit of all 249 `.ts` and `.tsx` files across `apps/` and `packages/` found **zero** hits for documented TypeScript `7.1` breaking changes.

### Primary Sources

- Official announcement: [Announcing TypeScript 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/) (Microsoft Developer Blogs, 2026-12-17)
- Releases: [`microsoft/TypeScript` `v7.1.2`](https://github.com/microsoft/TypeScript/releases/tag/v7.1.2) and [`vscode-typescript/v1.1.0`](https://github.com/microsoft/TypeScript/releases/tag/vscode-typescript/v1.1.0)
- TypeScript `7.1` issues and pull requests: [`#63702`](https://github.com/microsoft/TypeScript/issues/63702), [`#63708`](https://github.com/microsoft/TypeScript/issues/63708), [`#64237`](https://github.com/microsoft/TypeScript/pull/64237), [`#64307`](https://github.com/microsoft/TypeScript/pull/64307), [`#64604`](https://github.com/microsoft/TypeScript/pull/64604), [`#65352`](https://github.com/microsoft/TypeScript/pull/65352), [`#65434`](https://github.com/microsoft/TypeScript/pull/65434), [`#63608`](https://github.com/microsoft/TypeScript/pull/63608), [`#63915`](https://github.com/microsoft/TypeScript/pull/63915), [`#63931`](https://github.com/microsoft/TypeScript/pull/63931), [`#64096`](https://github.com/microsoft/TypeScript/pull/64096), [`#64174`](https://github.com/microsoft/TypeScript/pull/64174), [`#65289`](https://github.com/microsoft/TypeScript/pull/65289), [`#65969`](https://github.com/microsoft/TypeScript/issues/65969), and [`typescript-go#4712`](https://github.com/microsoft/typescript-go/pull/4712)
- Tooling releases and package sources: [`rolldown-plugin-dts` `v0.31.0`–`v0.31.3`](https://github.com/sxzz/rolldown-plugin-dts/releases/tag/v0.31.3) ([`#420`](https://github.com/sxzz/rolldown-plugin-dts/issues/420), [`#421`](https://github.com/sxzz/rolldown-plugin-dts/issues/421)), [`tsdown` `0.23.10`–`0.23.11`](https://github.com/rolldown/tsdown/releases), `typescript@7.0.2` and `7.1.2` npm manifests, `@typescript/typescript-wasip1-wasm@7.1.2`, and `cosmiconfig@9.0.2`
- Glyphide repository: all 8 workspace `package.json` files, 9 `tsconfig.json` files, 6 `tsdown.config.ts` files, `pnpm-lock.yaml`, `.nvmrc`, `.github/workflows/precheck.yml`, `.github/actions/setup-node-pnpm-install/action.yml`, and all 249 `.ts`/`.tsx` files

---

## 1. Release Status and Package Surface (`7.0.2` to `7.1.2`)

### Release Timeline (npm Registry)

| Version                | Publish Date (UTC) | npm Dist-Tag | Status in Glyphide                    |
| ---------------------- | ------------------ | ------------ | ------------------------------------- |
| `7.0.2`                | `2026-07-08`       | —            | Currently locked in `pnpm-lock.yaml`  |
| `7.1.0-beta`           | `2026-10-20`       | `beta`       | Superseded                            |
| `7.1.1-rc`             | `2026-12-04`       | `rc`         | Superseded                            |
| `7.1.2`                | `2026-12-17`       | `latest`     | Target stable release                 |
| `7.2.0-dev.20261217.1` | `2026-12-17`       | `next`       | Active development (plan in `#65969`) |

### Package Manifest Comparison (`typescript@7.0.2` vs `7.1.2`)

- **Node.js requirement**: `engines.node` stays `>=16.20.0`. Glyphide pins `.nvmrc` to `v24.18.0`, which satisfies both `typescript@7.1.2` and `rolldown-plugin-dts@0.31.3` (`^22.18.0 || ^24.11.0 || >=26.0.0`).
- **Root export**: `"."` stays `"./lib/version.cjs"`, exporting `version` and `versionMajorMinor` (`"7.1"`). The classic JavaScript compiler API remains absent from the root export.
- **Stable subpath exports**: `7.0.2` exposed `./unstable/sync`, `./unstable/async`, `./unstable/fs`, `./unstable/ast`, and related `./unstable/*` paths. `7.1.2` removes the `./unstable/*` prefix and exports `./sync`, `./async`, `./fs`, `./ast`, `./ast/is`, `./ast/factory`, `./ast/clone`, `./ast/utils`, `./ast/scanner`, `./ast/visitor`, `./path`, `./proto`, `./vscode`, and `./wasm`. It also exposes `./sync/transport`, `./async/transport`, and three JSON schemas (`tsconfig.schema.json`, `jsconfig.schema.json`, `contentmapper.schema.json`).
- **Native binary footprint**: `@typescript/typescript-linux-x64` grows from `27,945,990` bytes (`27.95 MB`) unpacked in `7.0.2` to `30,682,668` bytes (`30.68 MB`) unpacked in `7.1.2`. TypeScript is a development dependency only, so this causes zero production bundle impact. Android ARM64 (`@typescript/typescript-android-arm64`) joins the optional platform dependency list.

---

## 2. Current TypeScript Footprint in Glyphide

Glyphide contains 249 `.ts` and `.tsx` files across 8 workspace packages and 9 `tsconfig.json` files. The root `package.json` declares no direct `typescript` dependency.

| Package                       | `.ts`/`.tsx` Files | Test/Spec Files | `typescript` Range | `typecheck` Command                                 | Build Script               |
| ----------------------------- | -----------------: | --------------: | ------------------ | --------------------------------------------------- | -------------------------- |
| `apps/editor`                 |                159 |              72 | `^7.0.2`           | `tsc --noEmit && tsc --noEmit -p e2e/tsconfig.json` | `vite build`               |
| `packages/integration-tests`  |                 25 |              16 | `^7.0.2`           | `tsc --noEmit`                                      | None                       |
| `packages/micropython-engine` |                 13 |               4 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| `packages/mock-engine`        |                  6 |               1 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| `packages/orchestrator`       |                 11 |               3 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| `packages/quickjs-engine`     |                 11 |               3 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| `packages/rpc-protocol`       |                  6 |               2 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| `packages/url-migration`      |                 18 |               4 | `^7.0.2`           | `tsc --noEmit`                                      | `tsdown` (`^0.23.10`)      |
| **Total (8 packages)**        |            **249** |         **105** | `^7.0.2`           | 9 `tsconfig.json` files                             | 6 `tsdown.config.ts` files |

All 9 `tsconfig.json` files already use TypeScript `7`-compatible compiler options: `module: "ESNext"`, `moduleResolution: "bundler"` (or `"Bundler"`), `strict: true`, `skipLibCheck: true`, `allowImportingTsExtensions: true`, and either `noEmit: true` or `declaration: true` with `emitDeclarationOnly: true`. None use deprecated options (`baseUrl`, `node10`, `es5`, `rewriteRelativeImportExtensions`, or `contentMappers`). Zero files in `apps/` or `packages/` import `"typescript"` or `"typescript/unstable/*"`.

---

## 3. Tooling and Ecosystem Compatibility Audit

| Tool / Package                               | Current Version             | Depends on `typescript`? | Status with TS `7.1.2`       | Action Needed                                                |
| -------------------------------------------- | --------------------------- | ------------------------ | ---------------------------- | ------------------------------------------------------------ |
| `tsdown` + `rolldown-plugin-dts`             | `0.23.10` / `0.31.0`        | Yes (optional peer)      | Compatible; upgrades backend | Bump `tsdown` to `^0.23.11` (`rolldown-plugin-dts` `0.31.3`) |
| `@commitlint/cli` -> `cosmiconfig`           | `21.3.0` / `9.0.2`          | Yes (optional peer)      | Compatible (unused)          | None                                                         |
| `@biomejs/biome` + `ultracite`               | `2.6.11` / `8.3.2`          | No                       | Compatible                   | None (check syntax before using new TS `7.1` syntax)         |
| `knip`                                       | `6.55.0`                    | No                       | Compatible                   | None                                                         |
| `vite` / `rolldown` / `@solidjs/vite-plugin` | `8.4.2` / `1.5.0` / `3.0.1` | No                       | Compatible                   | None                                                         |
| `@tailwindcss/vite` / `vite-plugin-pwa`      | `4.3.5` / `2.0.0`           | No                       | Compatible                   | None                                                         |
| `vitest` / `@playwright/test`                | `5.1.2` / `1.66.0`          | No                       | Compatible                   | None                                                         |
| VS Code extension (`native-preview`)         | —                           | Bundles TS               | Supported (`v1.1.0`)         | Update local extension to `>= v1.1.0`                        |

### 3.1 `tsdown` (`0.23.10` -> `0.23.11`) and `rolldown-plugin-dts` (`0.31.0` -> `0.31.3`)

This is the main tooling impact and the strongest reason to upgrade now. Inspection of `rolldown-plugin-dts` (`dist/index.mjs`) shows two distinct code paths:

1. **Current behavior on TypeScript `7.0.2`**: `isLegacyTsgo()` returns `true` and selects `TsgoCliGenerator` (`src/generator/tsgo-cli.ts`). That generator spawns the `tsc` binary into a temporary OS directory (`mkdtemp`), runs `--declaration --emitDeclarationOnly --noCheck`, reads `.d.ts` files from disk, and prints this warning: `"The \`tsgo\` generator on TypeScript 7.0 is deprecated and will be removed in the next minor. Upgrade to TypeScript 7.1 or later."`
2. **New behavior on TypeScript `7.1.2`**: `tryLoadTsgoApi()` resolves `typescript/async` and detects `Program.prototype.getDeclarationEmit`. It automatically selects `TsgoGenerator` (`src/generator/tsgo.ts`), which opens a persistent snapshot (`createSnapshot({ openProjects: [tsconfig] })`) and emits declarations in memory via `project.program.getDeclarationEmit([tsFileName])`.

Bumping `tsdown` from `^0.23.10` to `^0.23.11` in the same pull request cleans up the peer dependency and warning behavior:

- `tsdown@0.23.10` installs `rolldown-plugin-dts@0.31.0`, whose peer range is `^5.0.0 || ^6.0.0 || ~7.0.0 || ~7.1.0-0 || ~7.1.1-0`. It accepts `7.1.2`, but still prints `"TypeScript Go is experimental. Some options will be unavailable."`
- `tsdown@0.23.11` depends on `rolldown-plugin-dts@^0.31.3`. Release `v0.31.3` (2026-12-19) removes the experimental warning ([`#421`](https://github.com/sxzz/rolldown-plugin-dts/issues/421)), drops `7.1` pre-release support ([`#420`](https://github.com/sxzz/rolldown-plugin-dts/issues/420)), and updates the peer range to `^5.0.0 || ^6.0.0 || ~7.0.0 || ~7.1.0`.

`TsgoGenerator` resolves each `tsdown` entry file against `tsconfig.json` `include` and `exclude` patterns. Commit `2d2dd5e` already updated `packages/mock-engine/tsconfig.json` to include `worker/**/*`. All 6 library `tsconfig.json` files now match their `tsdown.config.ts` entry sets (`src/**/*`, plus `worker/**/*` in the three engine packages). No `tsdown.config.ts` enables `sourcemap`, so omitting `declarationMap` in `orchestrator`, `rpc-protocol`, and `url-migration` triggers no warning.

### 3.2 `cosmiconfig` (`9.0.2`) via `@commitlint/cli`

`cosmiconfig@9.0.2` declares optional peer `typescript: ">=4.9.5"`. Its `dist/loaders.js` calls `typescript.transpileModule` only when loading `.ts` configuration files. Glyphide uses `commitlint.config.js` (ESM JavaScript), so `cosmiconfig` never loads `typescript`. Behavior stays identical to `7.0.2`. (`cosmiconfig@10.0.1` drops the `typescript` peer dependency.)

### 3.3 `@biomejs/biome` (`2.6.11`), `ultracite` (`8.3.2`), and `knip` (`6.55.0`)

Biome and Knip carry zero dependency on `typescript`. Biome uses its own Rust parser and type inference, and Knip uses `oxc-parser`, `oxc-resolver`, and `get-tsconfig`. Upgrading `typescript` to `7.1.2` does not affect either tool.

Before adopting new TypeScript `7.1` syntax later (such as `import source` or `declare module "*" with { type: "..." }`), test Biome parser and `noUnresolvedImports` behavior. Open and recent issues include [`biomejs/biome#13178`](https://github.com/biomejs/biome/issues/13178) and [`biomejs/biome#12348`](https://github.com/biomejs/biome/issues/12348).

### 3.4 Bundler, Test Runner, and Editor Tooling

- `vite@8.4.2` and `rolldown@1.5.0` strip TypeScript through Oxc and Rolldown, not `tsc`.
- `vitest@5.1.2` runs `vitest run` without `--typecheck`. `@playwright/test@1.66.0` runs end-to-end tests independently while `apps/editor` executes `tsc --noEmit -p e2e/tsconfig.json`.
- `vscode-typescript/v1.1.0` (2026-12-17) bundles TypeScript `7.1.2` for the `TypeScriptTeam.native-preview` extension.

---

## 4. Breaking Changes Audit Against Glyphide

### 4.1 Stronger Checks on Distributive Type Parameters

TypeScript `7.1` distinguishes between distributed and non-distributed type parameters in conditional types ([`#63708`](https://github.com/microsoft/TypeScript/issues/63708), PR [`#64237`](https://github.com/microsoft/TypeScript/pull/64237), PR [`#64307`](https://github.com/microsoft/TypeScript/pull/64307)). Inside `T extends X ? A : B`, `T` represents a subset of the original union. A second parameter `U extends T` is no longer assignable to the distributed `T`.

Scan of all 249 `.ts` and `.tsx` files found only three conditional type aliases:

| File and Line                                   | Type Alias                     | Distributive Risk                                                                      |
| ----------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------- |
| `packages/orchestrator/src/message-bus.ts:42`   | `OutgoingRequest<M>`           | None (`undefined extends ...` is non-distributive)                                     |
| `packages/orchestrator/src/message-bus.ts:52`   | `OutgoingNotification<M>`      | None (indexed access `HostToEngineNotifications[M]` is non-distributive)               |
| `packages/orchestrator/src/orchestrator.ts:156` | `InferEnginePayload<TFactory>` | None (single parameter `TFactory`, inferred `P` checked against `EngineOutputPayload`) |

First-party hit count: **zero**. Residual risk comes only from call-site instantiations of conditional types inside third-party dependencies (`solid-js@2.0.5`, `@solidjs/web@2.0.5`, `fast-check@4.11.0`, `class-variance-authority@0.7.1`) even with `skipLibCheck: true`. Running `pnpm typecheck` confirms compatibility.

### 4.2 DOM and `lib.d.ts` Updates

TypeScript `7.1` updates bundled DOM and standard library declarations ([`#63702`](https://github.com/microsoft/TypeScript/issues/63702), PR [`#64604`](https://github.com/microsoft/TypeScript/pull/64604), PR [`#65434`](https://github.com/microsoft/TypeScript/pull/65434), PR [`#65352`](https://github.com/microsoft/TypeScript/pull/65352), PR [`#63608`](https://github.com/microsoft/TypeScript/pull/63608)). Potential breaking changes include:

- `WritableStreamDefaultWriter.write()` and `TransformStreamDefaultController.enqueue()` require a chunk argument.
- Several SVG geometry APIs use `SVGPoint`, `SVGRect`, and `SVGMatrix` instead of `DOM*` types.
- `SVGFilterElement` no longer inherits `SVGURIReference`.
- `HTMLImageElement.crossOrigin` narrows to `"anonymous" | "use-credentials" | null`.
- `Atomics.pause` drops an obsolete parameter.
- `Temporal.ZonedDateTime.prototype.toLocaleString` disallows the `timeZone` option.
- `Intl.PluralRules` drops its callable signature without `new`.

Repository grep for all listed APIs (`WritableStreamDefaultWriter`, `TransformStreamDefaultController`, `SVGPoint`, `SVGRect`, `SVGMatrix`, `SVGFilterElement`, `SVGURIReference`, `crossOrigin`, `Atomics.pause`, `Intl.PluralRules`, `Temporal.`, `getBBox`, `createSVGPoint`, `getScreenCTM`) returned **zero matches** across `apps/` and `packages/`.

### 4.3 Removal of `./unstable/*` Package Subpaths

TypeScript `7.1.2` replaces `./unstable/*` exports with unprefixed paths (`./sync`, `./async`, `./fs`, `./ast`, and others). Glyphide contains zero imports of `"typescript"`. Both `rolldown-plugin-dts@0.31.0` and `0.31.3` already import `typescript/async` and `typescript/fs`.

---

## 5. Performance Gains and Relevance of New Features

### 5.1 Official Compiler Benchmarks (4 Checker Threads, `--noEmit`)

Microsoft published the following TypeScript `7.0` versus `7.1` measurements in [Announcing TypeScript 7.1](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/):

| Codebase        | TS `7.0` Time | TS `7.1` Time | Speedup | Time Reduction | TS `7.0` Memory | TS `7.1` Memory | Memory Reduction |
| --------------- | ------------: | ------------: | ------: | -------------: | --------------: | --------------: | ---------------: |
| `bluesky`       |       `3.97s` |        `3.3s` |  `1.2x` |        `16.9%` |     `2,036 MiB` |     `1,466 MiB` |          `28.0%` |
| `mui-docs`      |       `19.1s` |       `8.77s` |  `2.2x` |        `54.2%` |     `7,043 MiB` |     `3,580 MiB` |          `49.2%` |
| `sentry`        |       `17.5s` |       `12.8s` |  `1.4x` |        `26.6%` |     `6,459 MiB` |     `4,668 MiB` |          `27.7%` |
| `t3code-server` |         `23s` |       `16.9s` |  `1.4x` |        `26.5%` |     `6,716 MiB` |     `4,768 MiB` |          `29.0%` |
| `vscode`        |       `19.4s` |       `14.9s` |  `1.3x` |        `23.0%` |     `8,401 MiB` |     `6,162 MiB` |          `26.6%` |

Scope note: Glyphide contains 249 files across 8 packages. Absolute CI wall-clock savings will be smaller than in multi-thousand-file repositories. The clearest practical wins for Glyphide are lower memory usage and replacing `TsgoCliGenerator` disk round-trips with in-memory `TsgoGenerator` declaration emit.

### 5.2 Feature-by-Feature Relevance Matrix

| TypeScript `7.1` Feature                                                         | Primary Reference                                                                    | Relevance to Glyphide                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Modular API (`typescript/async`, `typescript/sync`, `typescript/fs`)             | [Announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/) | **Immediate indirect benefit**: `rolldown-plugin-dts` uses `typescript/async` for declaration emit in 6 packages.                                                                                                                                                                                                                                                                                                                          |
| `--target es2026` and `--lib es2026`                                             | PR [`#64096`](https://github.com/microsoft/TypeScript/pull/64096)                    | **Future optional**: adds `Uint8Array.prototype.toBase64()`, `Uint8Array.fromBase64()`, `Error.isError()`, `Map.prototype.getOrInsert()`, `JSON.rawJSON()`, `Math.sumPrecise()`, `Iterator.concat()`, and `Array.fromAsync()`. Relevant later to `packages/url-migration/src/codec.ts` (currently manual chunked `btoa`/`atob` plus `js-base64`). Keep `apps/editor/tsconfig.json` `lib` at `es2022` until target browsers support ES2026. |
| Source phase imports (`import source` / `import.source`)                         | PR [`#63915`](https://github.com/microsoft/TypeScript/pull/63915)                    | **Not ready for browsers**: types `.wasm` imports as `WebAssembly.Module`, conceptually related to `packages/micropython-engine/src/micropython.d.ts:19` (`?url` import) and `packages/quickjs-engine`. Browser and Vite/Rolldown production support is not yet universal.                                                                                                                                                                 |
| Import attributes in ambient modules (`declare module "*" with { type: "..." }`) | PR [`#63931`](https://github.com/microsoft/TypeScript/pull/63931)                    | **Not needed now**: `apps/editor/src/types/solid-shims.d.ts` and `packages/micropython-engine/src/micropython.d.ts` use no import attributes.                                                                                                                                                                                                                                                                                              |
| Content Mappers (`contentMappers` + `--runExternalCode`)                         | [`typescript-go#4712`](https://github.com/microsoft/typescript-go/pull/4712)         | **Not applicable**: targets single-file templates (`.vue`, `.svelte`, `.astro`, `.mdx`). SolidJS uses standard `.tsx`.                                                                                                                                                                                                                                                                                                                     |
| `--disableDynamicImportExtensionRewriting`                                       | PR [`#65289`](https://github.com/microsoft/TypeScript/pull/65289)                    | **Not applicable**: applies only when `--rewriteRelativeImportExtensions` is active. Glyphide does not enable it.                                                                                                                                                                                                                                                                                                                          |
| Experimental `@typescript/typescript-wasip1-wasm` (`typescript/wasm`)            | PR [`#64174`](https://github.com/microsoft/TypeScript/pull/64174)                    | **Future option only**: could enable in-browser TypeScript checking inside `apps/editor`, but the npm package is `57,603,825` bytes (`57.6 MB`) unpacked and marked experimental. Any adoption needs a dedicated lazy worker and cache budget.                                                                                                                                                                                             |

---

## 6. Recommended Migration Steps and Verification Checklist

Estimated duration: **15 to 30 minutes**. Keep existing `tsconfig.json` `target` and `lib` values unchanged to isolate compiler changes from browser runtime changes.

1. Change `"typescript": "^7.0.2"` to `"typescript": "^7.1.2"` in all 8 workspace `package.json` files (`apps/editor` and all 7 `packages/*`).
2. Change `"tsdown": "^0.23.10"` to `"tsdown": "^0.23.11"` in the 6 library `package.json` files so `rolldown-plugin-dts` updates to `0.31.3` and removes the experimental warning.
3. Run `pnpm install` and examine `pnpm-lock.yaml` to confirm single resolution of `typescript@7.1.2` and `rolldown-plugin-dts@0.31.3` with zero peer warnings.
4. Run full repository checks: `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm lint`, and `pnpm knip`.
5. Compare emitted `dist/**/*.d.mts` files across the 6 library packages before and after the bump to confirm output parity under `TsgoGenerator`.
6. Update the local VS Code extension (`TypeScriptTeam.native-preview`) to `v1.1.0` or later for editor parity.
