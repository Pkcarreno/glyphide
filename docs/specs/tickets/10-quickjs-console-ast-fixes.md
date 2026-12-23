# 10: QuickJS Console AST Fixes (`Invalid Date`, Non-Finite Numbers, `console.dir`)

**What to build:**
Fix three console serialization and API gaps in `@glyphide/quickjs-engine` and `apps/editor`. Guard invalid `Date` values so `console.log(new Date("invalid"))` emits `"Invalid Date"` instead of crashing with `RangeError`. Preserve `NaN`, `Infinity`, and `-Infinity` inside logged collections across JSON serialization and `ConsoleTokenView` rendering. Add standard `console.dir(value)` without `%s` format-specifier interpolation.

**Blocked by:** None (can start immediately).

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/350

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/356)

- [x] Emit a `date` token with value `"Invalid Date"` when logging `new Date("invalid")` instead of throwing `RangeError`.
- [x] Keep valid `Date` ISO string formatting unchanged.
- [x] Preserve `NaN`, `Infinity`, and `-Infinity` inside objects, arrays, maps, and sets as `number` tokens (`"NaN"`, `"Infinity"`, `"-Infinity"`) instead of `null`, and render them cleanly in `ConsoleTokenView`.
- [x] Expose `console.dir(value)` after `INIT` and `Reset`, emitting the value without `%s` or `%d` format-specifier substitution.
- [x] Add adapter unit tests and console token view tests covering all three behaviors.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
