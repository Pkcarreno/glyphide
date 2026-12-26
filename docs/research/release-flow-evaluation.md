# Evaluation: Glyphide Release and Versioning Flow

## Executive Summary

**Verdict: Stop independent releases for internal workspace packages. Switch `release-please` to a single root product release (`"."`), sync `apps/editor/package.json` with `extra-files`, and split Dependabot groups by `dependency-type`.**

The current multi-package release flow creates high tag and changelog noise without external library consumers. It also hides user-facing changes from `apps/editor/CHANGELOG.md` and misses `packages/network-policy` during deploy gating.

- **Zero published npm packages:** All 10 `package.json` files set `"private": true`, declare no `publishConfig`, and have no npm publish workflow. Only `apps/editor/dist` deploys outside the repository (to GitHub Pages).
- **100% lockstep package bumps:** Across all 9 manifest-mode releases since commit `a030640` (2026-07-31), `release-please` bumped all 6 managed packages on every release. This created 54 package releases and 60 `@glyphide/*` tags (6 bootstrap tags at `fe20090` plus 54 release tags), out of 100 total tags.
- **59.3% non-functional release noise:** Ground-truth audit of the 6 `CHANGELOG.md` files shows 32 of 54 package releases (59.3%) contained zero non-dependency functional entries. Of those 32 releases, 29 held only Dependabot `fix(deps)` entries and 3 held only `node-workspace` dependency-bump notices.
- **33.3% zero-code release PRs:** Three of the 9 release PRs (`3.1.2`, `3.1.3`, and `3.3.1`) contained zero product code changes. Each one still created 6 tags, 6 GitHub Releases, and a GitHub Pages deploy.
- **13.2% hidden changelog commits:** Nine of 68 non-dependency `feat`, `fix`, or `perf` commits since `v3.0.0` are absent from `apps/editor/CHANGELOG.md` because they modified only `packages/*`.
- **Silent deploy blind spot:** `packages/network-policy` (commit `c959644`) is absent from `release-please-config.json` and `.release-please-manifest.json`. Because `.github/workflows/release-and-deploy.yml` gates deployment on `apps/editor--release_created`, changes confined to `packages/network-policy` never trigger a release or deploy.

Every claim in this report cites primary sources:

- Repository files, `CHANGELOG.md` files, and git history (`fe20090..a139358`)
- `googleapis/release-please` (`docs/manifest-releaser.md`, `docs/customizing.md`, `docs/design.md`, `docs/troubleshooting.md`, `src/plugins/node-workspace.ts`, `src/updaters/node/package-json.ts`, `src/updaters/generic-json.ts`, `src/strategies/base.ts`, `src/util/filter-commits.ts`, `src/util/commit-exclude.ts`, and `src/manifest.ts`)
- `googleapis/release-please-action` (`_autodocs/configuration.md`, `src/index.ts`, `README.md`, and `CHANGELOG.md` v5.0.0)
- GitHub Dependabot official documentation (`dependabot.yml` options for `commit-message` and `groups`/`dependency-type`)

---

## 1. Current Release Pipeline Inventory

### 1.1 Configuration and Runtime Files

| File                                                           | Role                                      | Current Behavior and Notes                                                                                                                                            |
| -------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release-please-config.json`                                   | Release Please manifest configuration     | Manages 6 packages with `"plugins": ["node-workspace"]`, `"include-component-in-tag": true`, and `"include-v-in-tag": true`.                                          |
| `.release-please-manifest.json`                                | Version state per managed path            | Tracks 6 separate versions: `3.4.0`, `1.3.0`, `1.2.0`, `1.2.0`, `0.4.0`, and `0.4.0`.                                                                                 |
| `.github/workflows/release-and-deploy.yml`                     | Release, build, and GitHub Pages workflow | Runs `googleapis/release-please-action@v5` on push to `main`. Exports only `apps/editor--release_created`. Runs `build` and `deploy` only when that output is truthy. |
| `.github/dependabot.yml`                                       | Automated dependency updates              | Weekly npm group `all` (`patterns: ["*"]`) with `prefix: fix`, `include: scope`, and `prefix-development: chore`.                                                     |
| `apps/editor/vite.config.ts:9,152`                             | Build-time app version injection          | Reads `./package.json` and defines `import.meta.env.VITE_APP_VERSION`.                                                                                                |
| `apps/editor/src/env.d.ts:4`                                   | Type declaration for app version          | Declares `readonly VITE_APP_VERSION: string`.                                                                                                                         |
| `apps/editor/src/components/organisms/Header.tsx:128`          | Desktop UI version label                  | Renders `Glyphide v{import.meta.env.VITE_APP_VERSION}` inside the header menu.                                                                                        |
| `apps/editor/src/components/organisms/MobileActionBar.tsx:624` | Mobile UI version label                   | Renders `Glyphide v{import.meta.env.VITE_APP_VERSION}` inside the mobile menu.                                                                                        |
| `package.json` and `CHANGELOG.md` (root)                       | Legacy root version and changelog         | Frozen at `3.0.0` (2026-07-27) after the manifest migration in commit `a030640` (2026-07-31).                                                                         |
| `biome.json:24`                                                | Formatter and linter exclusion            | Excludes `**/CHANGELOG.md` from Biome checks.                                                                                                                         |

### 1.2 History of the Current Setup

Before commit `a030640` (2026-07-31), the repository used a single-package root release flow. That period produced 40 tags from `v1.0.0` through `v3.0.0`.

Commit `a030640` migrated `release-please` to manifest mode with 6 managed paths and `node-workspace`. Commits `ba0aa0c` and `3b37ed5` then enabled `include-component-in-tag: true` with npm package names as components to prevent git tag collisions across packages.

### 1.3 Workspace Package Inventory

| Path                          | Package Name                   | Version | `private` | `publishConfig` | Managed by Release Please | Internal `workspace:*` Dependencies                                                                          |
| ----------------------------- | ------------------------------ | ------- | --------- | --------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `package.json`                | `glyphide`                     | `3.0.0` | `true`    | None            | No (frozen)               | None                                                                                                         |
| `apps/editor`                 | `@glyphide/editor`             | `3.4.0` | `true`    | None            | Yes                       | `micropython-engine`, `orchestrator`, `quickjs-engine`, `rpc-protocol`, `url-migration`, `mock-engine` (dev) |
| `packages/rpc-protocol`       | `@glyphide/rpc-protocol`       | `1.3.0` | `true`    | None            | Yes                       | None                                                                                                         |
| `packages/orchestrator`       | `@glyphide/orchestrator`       | `1.2.0` | `true`    | None            | Yes                       | `rpc-protocol`                                                                                               |
| `packages/url-migration`      | `@glyphide/url-migration`      | `1.2.0` | `true`    | None            | Yes                       | None                                                                                                         |
| `packages/quickjs-engine`     | `@glyphide/quickjs-engine`     | `0.4.0` | `true`    | None            | Yes                       | `network-policy`, `rpc-protocol`, `orchestrator` (dev and peer)                                              |
| `packages/micropython-engine` | `@glyphide/micropython-engine` | `0.4.0` | `true`    | None            | Yes                       | `network-policy`, `rpc-protocol`, `orchestrator` (dev and peer)                                              |
| `packages/network-policy`     | `@glyphide/network-policy`     | `0.1.0` | `true`    | None            | No (blind spot)           | None                                                                                                         |
| `packages/mock-engine`        | `@glyphide/mock-engine`        | `0.1.0` | `true`    | None            | No                        | `rpc-protocol`, `orchestrator` (dev and peer)                                                                |
| `packages/integration-tests`  | `@glyphide/integration-tests`  | `0.1.0` | `true`    | None            | No                        | `micropython-engine`, `mock-engine`, `orchestrator`, `quickjs-engine`, `rpc-protocol` (all dev)              |

Every package is private and uses `workspace:*` for internal edges. No package is configured for publication to npm or another registry.

---

## 2. Empirical Release History Audit (3.0.1 to 3.4.0)

The table below classifies all 9 manifest-mode release PRs by the entries that `release-please` wrote in each package `CHANGELOG.md`.

- `CODE(n)`: Contains `n` non-dependency `feat`, `fix`, or `perf` entries.
- `DEPS(n)`: Contains only `n` Dependabot `fix(deps)` entries.
- `CASCADE`: Contains only the `node-workspace` `### Dependencies` bump notice.

| Release PR | Date       | `editor`         | `rpc-protocol`  | `orchestrator`   | `url-migration`   | `quickjs-engine` | `micropython-engine` |
| ---------- | ---------- | ---------------- | --------------- | ---------------- | ----------------- | ---------------- | -------------------- |
| `4463d24`  | 2026-08-01 | `3.0.1` CODE(9)  | `1.0.1` DEPS(2) | `1.0.1` CODE(1)  | `1.0.1` DEPS(2)   | `0.1.1` DEPS(2)  | `0.1.1` DEPS(2)      |
| `ff5d2b8`  | 2026-10-03 | `3.1.0` CODE(14) | `1.1.0` CODE(3) | `1.0.2` CODE(1)* | `1.0.2` CODE(1)*  | `0.2.0` CODE(3)  | `0.2.0` CODE(3)      |
| `d5ffafc`  | 2026-10-07 | `3.1.1` CODE(2)  | `1.1.1` DEPS(2) | `1.0.3` DEPS(2)  | `1.0.3` DEPS(2)   | `0.2.1` DEPS(2)  | `0.2.1` DEPS(2)      |
| `24ae5bc`  | 2026-10-15 | `3.1.2` DEPS(2)  | `1.1.2` DEPS(2) | `1.0.4` DEPS(2)  | `1.0.4` DEPS(2)   | `0.2.2` DEPS(2)  | `0.2.2` DEPS(2)      |
| `b68924d`  | 2026-10-20 | `3.1.3` DEPS(2)  | `1.1.3` DEPS(2) | `1.0.5` DEPS(2)  | `1.0.5` DEPS(2)   | `0.2.3` DEPS(2)  | `0.2.3` DEPS(2)      |
| `82a7f79`  | 2026-12-01 | `3.2.0` CODE(13) | `1.1.4` DEPS(7) | `1.0.6` DEPS(7)  | `1.0.6` DEPS(9)   | `0.2.4` DEPS(7)  | `0.2.4` DEPS(7)      |
| `f6af1ce`  | 2026-12-16 | `3.3.0` CODE(6)  | `1.2.0` CODE(2) | `1.1.0` CODE(2)  | `1.1.0` CODE(2)** | `0.3.0` CODE(2)  | `0.3.0` CODE(2)      |
| `a6b6236`  | 2026-12-22 | `3.3.1` DEPS(1)  | `1.2.1` DEPS(1) | `1.1.1` CASCADE  | `1.1.1` DEPS(1)   | `0.3.1` CASCADE  | `0.3.1` CASCADE      |
| `a139358`  | 2026-12-26 | `3.4.0` CODE(26) | `1.3.0` CODE(2) | `1.2.0` CODE(1)  | `1.2.0` CODE(1)   | `0.4.0` CODE(7)  | `0.4.0` CODE(3)      |

\* In release `3.1.0` (`ff5d2b8`), `orchestrator` and `url-migration` received only commit `0189d19` (`fix(editor): update lucide icon imports and dedupe lezer dependencies`). That commit edited only their `package.json` files.

\*\* In release `3.3.0` (`f6af1ce`), `url-migration` jumped to `1.1.0` partly because commit `4f6c834` (`feat(editor): add performance evaluation pilot, E2E error gates, and fuzzing`) added `fast-check` and `src/codec.fuzz.test.ts` rather than a library feature.

**Aggregate metrics across all 9 release PRs:**

- **54 package releases total:** 22 (40.7%) with non-dependency entries, 29 (53.7%) Dependabot-only, and 3 (5.6%) cascade-only.
- **Files edited per release PR:** Every release PR modified 13 files (6 `package.json`, 6 `CHANGELOG.md`, and `.release-please-manifest.json`).
- **Source-diff check (excluding `package.json` and `CHANGELOG.md`):** Only 28 of 54 package bumps (51.9%) had any non-manifest file change in the git diff range. The other 26 (48.1%) touched only `package.json` or `CHANGELOG.md`. Note that 6 of those 28 included non-runtime files such as `AGENTS.md` or test files (for example, `packages/url-migration/AGENTS.md` in `3.1.0` and `packages/rpc-protocol/src/guards.fuzz.test.ts` in `3.3.1`).
- **Tag volume:** 60 of 100 total git tags in the repository are `@glyphide/*` package tags (6 bootstrap tags at `fe20090` plus 54 from releases `3.0.1` through `3.4.0`).

---

## 3. Root Causes of Noise and Functional Defects

### 3.1 Private Internal Modules Treated as Public Libraries

The `release-please` design guide (`googleapis/release-please`, `docs/design.md`) states that multi-package manifests serve repositories with multiple releasable libraries. In Glyphide, all 10 `package.json` files set `"private": true` and bundle into one Single-Page Application (SPA). Six separate SemVer tracks add review, changelog, and tag overhead with no external consumer that pins those versions.

### 3.2 The `node-workspace` and `workspace:*` No-Op Cascade

Two upstream behaviors in `googleapis/release-please` interact poorly with `workspace:*` dependencies:

1. `src/plugins/node-workspace.ts` (`buildGraph`) matches local dependencies purely by package name across `dependencies`, `devDependencies`, and `peerDependencies` (`combineDeps`), with no SemVer range check.
2. `src/updaters/node/package-json.ts` (`updateDependencies`) checks `NPM_PROTOCOL_REGEXP = /^[a-z]+:/` and skips rewriting any specifier with a protocol prefix such as `workspace:*`.

As a result, bumping `@glyphide/rpc-protocol` forces `node-workspace` to patch-bump downstream packages and add `### Dependencies` bullets in 5 changelogs. In `a139358`, those bullets claim workspace dependencies bumped to new versions, even though zero dependency lines changed in any `package.json`.

### 3.3 Dependabot `groups.all` Neutralizes `prefix-development: chore`

In `.github/dependabot.yml:7-15`, the npm configuration sets `prefix: fix`, `include: scope`, and `prefix-development: chore`. It also puts all packages into one group (`groups.all` with `patterns: ["*"]`) and no `dependency-type` filter.

According to GitHub Dependabot documentation, a group without `dependency-type` mixes production and development dependencies in one pull request. Whenever a pull request contains at least one production dependency, Dependabot uses `prefix: fix` (`fix(deps):`).

Release `3.3.1` (`a6b6236`) shows the exact failure chain:

1. Commit `b8ac538` (PR #333) grouped 12 updates under `fix(deps): bump the all group across 1 directory with 12 updates`.
2. In `packages/rpc-protocol/package.json`, `b8ac538` updated only `fast-check` (a `devDependency`).
3. Because the commit used `fix(deps):`, `release-please` bumped `@glyphide/rpc-protocol` to `1.2.1`.
4. `node-workspace` then cascaded patch bumps to `orchestrator` (`1.1.1`), `quickjs-engine` (`0.3.1`), and `micropython-engine` (`0.3.1`).
5. One dependency PR produced 6 tags, 6 GitHub Releases, and a GitHub Pages deploy with zero product code changes.

### 3.4 Split Changelogs Hide User-Facing Changes

`release-please` attaches a commit to a package changelog only when the commit edits a file inside that package path. `node-workspace` adds only a version-bump line (for example, `@glyphide/micropython-engine bumped to 0.4.0`) to `apps/editor/CHANGELOG.md`, not the commit description.

Across releases `3.0.1` through `3.4.0`, 9 of 68 (13.2%) non-dependency `feat`, `fix`, or `perf` commits are missing from `apps/editor/CHANGELOG.md`:

| Commit    | Message                                                                                            | Touched Directories                                                                               |
| --------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `e3ab132` | `feat(micropython-engine): isolate import js, harden HTTP bridge, and validate INIT (#402) (#410)` | `packages/integration-tests`, `packages/micropython-engine`, `pnpm-lock.yaml`                     |
| `7186ea2` | `feat(url-migration): add streaming 512 KB decompression cap (#401) (#409)`                        | `packages/url-migration`                                                                          |
| `c959644` | `feat(network-policy): extract shared network policy package and migrate QuickJS (#400) (#408)`    | `AGENTS.md`, `packages/network-policy`, `packages/quickjs-engine`, `pnpm-lock.yaml`, `turbo.json` |
| `868dad9` | `fix(engines): reduce output batch streaming latency for low-volume logs (#364)`                   | `packages/micropython-engine`, `packages/quickjs-engine`                                          |
| `8361813` | `feat(rpc-protocol): add ENGINE.OUTPUT_BATCH codec and dispatch (#338) (#342)`                     | `packages/orchestrator`, `packages/rpc-protocol`                                                  |
| `27cc220` | `fix(url-migration): avoid stack overflow when encoding large share payloads (#327)`               | `packages/url-migration`                                                                          |
| `2d2dd5e` | `fix(mock-engine): align tsconfig rootDir and include with worker entry`                           | `packages/mock-engine`                                                                            |
| `3b37ed5` | `fix: namespace release-please tags with npm package names`                                        | `release-please-config.json`                                                                      |
| `ba0aa0c` | `fix: namespace release-please tags per package`                                                   | `release-please-config.json`                                                                      |

A user reading the `@glyphide/editor` v3.4.0 release notes misses the MicroPython isolation hardening (`e3ab132`), the URL decompression cap (`7186ea2`), the shared network policy (`c959644`), the streaming latency fix (`868dad9`), and the `ENGINE.OUTPUT_BATCH` codec (`8361813`).

### 3.5 Silent Deploy Blind Spot and Stale Root Metadata

Commit `c959644` added `packages/network-policy`, which both `quickjs-engine` and `micropython-engine` import via `workspace:*`. That package is absent from `release-please-config.json` and `.release-please-manifest.json`. A future fix touching only `packages/network-policy` triggers zero `release-please` packages, leaves `apps/editor--release_created` unset, and never deploys to `glyphide.com`.

Root `package.json` and root `CHANGELOG.md` are still frozen at `3.0.0` (2026-07-27). They diverge from `apps/editor/package.json` (`3.4.0`).

Minor historical note: releases `3.0.1` through `3.2.0` also printed duplicate changelog bullets (two SHAs per PR) from non-squash merge commits such as `8eebaf9` and `9e3064d`. Squash merges removed that duplication starting around PR #311.

---

## 4. Evaluation of Architecture Options

| Option                                             | Tags per Release | Files Edited per Release PR | Unified Changelog | Covers `packages/*` Deploys | Verdict          |
| -------------------------------------------------- | ---------------- | --------------------------- | ----------------- | --------------------------- | ---------------- |
| **A. Single root release (`"."`) + `extra-files`** | 1                | 3 to 4                      | Yes               | Yes (automatic)             | **Recommended**  |
| B. Multi-package + `linked-versions`               | 6+               | 13+                         | No                | Only listed packages        | Reject           |
| C. Multi-package without `node-workspace`          | 1 to 6           | Variable                    | No                | Broken without redesign     | Reject           |
| D. Track only `apps/editor`                        | 1                | 3                           | No                | No (misses `packages/*`)    | Reject           |
| E. Drop `release-please` (CD on push to `main`)    | 0 (or manual)    | 0                           | No                | Yes (every push)            | Alternative only |

### Option A (Recommended): Single Root Release (`"."`) + `extra-files`

Configuring `"."` in `release-please-config.json` tracks the entire repository as one product (`v3.5.0`). It matches every workspace path automatically (`src/util/commit-exclude.ts`, where `ROOT_PROJECT_PATH` matches all files), including `packages/network-policy` and future packages.

- **Clean outputs:** Each release creates 1 tag (`v3.5.0`), 1 GitHub Release, and 1 entry in root `CHANGELOG.md`.
- **Small diffs:** Each release PR edits `package.json`, `apps/editor/package.json`, `CHANGELOG.md`, and `.release-please-manifest.json` (4 files instead of 13).
- **Safe `VITE_APP_VERSION` sync:** `GenericJson` (`src/updaters/generic-json.ts`) updates `apps/editor/package.json` via `jsonpath: "$.version"` while preserving indentation and trailing newlines. Alternatively, `apps/editor/vite.config.ts:9` can read `../../package.json` directly to eliminate `extra-files` (reducing release PRs to 3 files).
- **Supported action output:** `googleapis/release-please-action@v5` emits unprefixed `release_created` (`true`) when `path === '.'` (`src/index.ts` and `_autodocs/configuration.md`).
- **Optional noise filter:** `exclude-paths` works on `"."` (`src/util/commit-exclude.ts`). Add `packages/mock-engine` and `packages/integration-tests` to `exclude-paths` if test-only fixes should not bump the app version.
- **Reversible:** If a package later gains external npm users, re-add that package path to `release-please-config.json` and `.release-please-manifest.json`.

### Options B, C, and D (Rejected)

- **Option B (`linked-versions`):** Keeps all 6+ package versions, 6+ tags, 6+ GitHub Releases, and split changelogs. It also fails to cover unregistered packages unless they join the list.
- **Option C (drop `node-workspace`):** Stops cascades, but a fix inside `packages/*` no longer bumps `apps/editor`. That either blocks deployment or forces the workflow to deploy on `releases_created` without updating `VITE_APP_VERSION`.
- **Option D (track only `apps/editor`):** Silently drops commits confined to `packages/*`, including security and protocol fixes.

### Option E (Alternative Only): Continuous Deploy on Every Push to `main`

Removing `release-please` eliminates release PRs and version tags completely. Every push to `main` builds and deploys to GitHub Pages immediately. This removes automated SemVer, automated release notes, and controlled Progressive Web App (PWA) update prompts (`registerType: "prompt"` in `apps/editor/vite.config.ts:183`). Select Option E only if you prefer unversioned continuous deployment over SemVer releases.

---

## 5. Orthogonal Decision: Dependabot Policy

This decision is independent of Option A and applies to `.github/dependabot.yml`. Right now, `groups.all` mixes runtime and development packages, forcing `fix(deps):` on every batch.

| Choice                                  | Configuration Change                                                                                                                                                                          | Effect on Releases and PWA Updates                                                                                                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Choice 1 (Recommended for this PWA)** | Split into `production-dependencies` (`dependency-type: "production"`) and `development-dependencies` (`dependency-type: "development"`). Keep `prefix: fix` and `prefix-development: chore`. | Dev-only updates emit `chore(deps-dev):` and trigger zero releases. Runtime updates (`solid-js`, `codemirror`, `fflate`, WASM packages) emit `fix(deps):` and ship a patch release when the shipped bundle changes. |
| **Choice 2 (Zero dep-only releases)**   | Split into the same two groups, and set both `prefix: chore` and `prefix-development: chore`.                                                                                                 | Dependency updates never create standalone releases. They ship with the next `feat`, `fix`, or `perf` commit. Urgent security bumps need a manual `fix:` commit or `Release-As`.                                    |

---

## 6. Target Configuration Blueprint and Migration Notes

> **Status:** Applied on branch `docs/research-release-flow`. Option A and Dependabot Choice 1 are active with expanded `exclude-paths`, consolidated root `CHANGELOG.md` (workspace-cascade blocks removed), frozen internal package versions, unchanged `workflow_dispatch`, and local tag `v3.4.0` on `a139358b87903da728dc065bc66e32d6f7e524f5`.

### 6.1 Applied `release-please-config.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "packages": {
    ".": {
      "release-type": "node",
      "package-name": "glyphide",
      "include-component-in-tag": false,
      "include-v-in-tag": true,
      "exclude-paths": [
        ".agents",
        ".github",
        "docs",
        "packages/mock-engine",
        "packages/integration-tests"
      ],
      "extra-files": [
        {
          "type": "json",
          "path": "apps/editor/package.json",
          "jsonpath": "$.version"
        }
      ]
    }
  }
}
```

Note on root lockfile updates: `src/util/commit-exclude.ts` matches directory prefixes (`path/`). Dependabot security pull requests that modify only root `pnpm-lock.yaml` therefore still reach the root `"."` release PR until a user merges that PR.

### 6.2 Proposed `.release-please-manifest.json`

```json
{
  ".": "3.4.0"
}
```

### 6.3 Proposed `.github/workflows/release-and-deploy.yml` Changes

Replace the path-prefixed output with the root output documented for `googleapis/release-please-action@v5`:

```yaml
    outputs:
      release_created: ${{ steps.release.outputs.release_created }}

  build:
    runs-on: ubuntu-latest
    needs: [ release ]
    if: ${{ needs.release.outputs.release_created == 'true' }}
```

### 6.4 Proposed `.github/dependabot.yml` Groups (Choice 1)

```yaml
commit-message:
  prefix: fix
  include: scope
  prefix-development: chore
groups:
  solid:
    patterns:
      - "solid-js"
      - "@solidjs/*"
  production-dependencies:
    dependency-type: "production"
    patterns:
      - "*"
  development-dependencies:
    dependency-type: "development"
    patterns:
      - "*"
```

### 6.5 Critical Cutover Notes

Do not rely on `bootstrap-sha` for this migration. Per `googleapis/release-please` (`docs/manifest-releaser.md`), `bootstrap-sha` is ignored after a repository merges its first `release-please` PR.

Tag `v3.4.0` does not exist yet. The last root tag is `v3.0.0` (`fe20090`), while commit `a139358b87903da728dc065bc66e32d6f7e524f5` holds `@glyphide/editor-v3.4.0`. Without a marker, `release-please` can fail to match `v3.4.0` (`docs/troubleshooting.md`).

Use one of these two cutover methods:

1. **Create tag `v3.4.0` (cleanest compare links):** Tag `a139358b87903da728dc065bc66e32d6f7e524f5` as `v3.4.0` before merging the config migration PR. `release-please` finds `v3.4.0` directly, and GitHub compare links (`v3.4.0...v3.5.0`) resolve cleanly.
2. **Temporary `last-release-sha`:** Set `"last-release-sha": "a139358b87903da728dc065bc66e32d6f7e524f5"` at the top level of `release-please-config.json` (`docs/manifest-releaser.md` confirms it is never ignored). Remove that key right after the first root release PR merges.

Complete these cleanup items during implementation:

- Bump root `package.json` `version` from `3.0.0` to `3.4.0` so it matches `.release-please-manifest.json` and `apps/editor/package.json`.
- Decide whether to delete the 6 per-package `CHANGELOG.md` files or keep them as frozen archives.
- Keep all 60 historical `@glyphide/*` git tags untouched so old compare links stay valid.
