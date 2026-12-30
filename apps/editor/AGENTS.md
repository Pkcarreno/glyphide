# @glyphide/editor

SolidJS Single Page Application (SPA) providing the user interface for the Glyphide code editor.

## Architecture: EditorCore

- **Horizontal Decoupling**: `EditorCore` is the central aggregate for all business logic, containing reactive domain models (`EngineModel`, `SessionModel`, `SettingsModel`, `OverlayModel`, etc.) and storage adapters. UI components must not maintain global state independently.
- **Commands & Model Access**: The UI communicates with the core via direct domain calls:
  - **Commands (`core.commands.*`)**: Use for cross-model orchestration and multi-step workflows (e.g. `runCode`, `interruptExecution`, `loadFile`, `resetProjectState`, `retryEngineInit`, `selectEngine`, `updateBuffer`, `downloadBufferToFile`, `grantTrust`).
  - **Domain Models**: Use direct methods on models for atomic 1:1 operations and state queries (e.g. `core.overlays.open`, `core.output.clearEntries`, `core.session.setProjectName`).
- **Dependency Inversion**: UI components access the core via dependency injection (`useEditor` context hook).

## Component Architecture & Reactivity

- Organize components under `src/components/{atoms,molecules,organisms,templates,pages}` applying the `atomic-design-fundamentals` skill.
- Build flexible and compound UI components applying the `solid-composition-patterns` skill for composition and SolidJS reactivity invariants.

## Styling & Design Tokens

- Style components using Tailwind CSS utility classes. Avoid custom CSS classes or arbitrary magic values.
- Manage component variants with `class-variance-authority` (CVA) and merge class names using the `cn` helper (`helpers/cn.ts`, powered by `cnfast`).
- **Typography**:
  - Sans-serif (`IBM Plex Sans`) is strictly for UI elements (status bar, menus, tabs).
  - Monospace (`IBM Plex Mono`) is strictly for code buffers, terminal output, and exact-alignment inputs.
  - Base UI text is 14px (`0.875rem`); metadata and keyboard shortcuts are 12px (`0.75rem`).

## Performance & Evaluation Protocol

`apps/editor/e2e/baseline.json` holds the versioned performance reference for Glyphide.

- Run `pnpm eval:perf` and `pnpm eval:diff` before and after any performance or runtime change.
- Run `pnpm eval:size` after any dependency, bundler, or worker change to check Brotli budgets in `apps/editor/.size-limit.json`.
- Accept a performance edit only when runtime errors stay at zero, bundle budgets pass, and target medians improve beyond variance without regressions in other metrics.
- Run `pnpm --filter @glyphide/editor run eval:perf:baseline` to update `apps/editor/e2e/baseline.json` only after accepted improvements.

## Testing

- `vitest.config.ts` runs `dom` tests with `isolate: false`.
- Add any test file that uses `vi.mock`, `vi.resetModules`, `vi.stubGlobal`, `vi.stubEnv`, or mutates browser globals (`location`, `history`, `localStorage`, `matchMedia`, `visualViewport`) to `ISOLATED_FILES`.
