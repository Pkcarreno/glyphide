# Specification: Mobile Edge-to-Edge Workspace and Double-Tier Floating Action Bar

- **Scope**: `apps/editor` and `DESIGN.md`
- **Reference**: `DESIGN.md`, `GLOSSARY.md`, and `apps/editor/AGENTS.md`

---

## Problem Statement

On viewports below `768px` (`md`), `WorkspaceLayout` stacks `EditorPane` and `ConsolePane` vertically between `Header` (`52px` on coarse pointers) and `StatusBar` (`24px`). `ConsolePane` adds another top bar (`~36px`) for its `Output` label and `Clear` button.

Five usability issues result from this layout:

1. **Severe vertical space loss.** Persistent top and bottom chrome consumes more than `110px` on small screens. Splitting the remaining area between two stacked panes leaves little room for either code or output.
2. **Poor thumb ergonomics.** Primary actions (`Run`, `Stop`, `Menu`) sit at the top edge of the screen, outside the natural mobile thumb zone.
3. **Fragile mobile status bar.** `StatusBar` already hides `OutputUsageIndicator`, the engine selector, and engine settings below `md` to prevent overflow. Adding a pane switcher to `StatusBar` makes the bar even tighter.
4. **Redundant console header on desktop and mobile.** Because `isClearOnRunEnabled` defaults to `true`, users rarely click `Clear` manually. Keeping a full-width top bar inside `ConsolePane` spends vertical space on a static heading and an occasional action.
5. **Trapped scrolling and blocked bottom lines on mobile.** Locking the root container to `h-dvh overflow-hidden` traps scrolling inside inner containers. Mobile Chrome and Safari only retract their address bars during root document scrolling. Also, Tailwind `@layer utilities` bottom padding loses to CodeMirror's unlayered `baseTheme`, and `VirtualList` ignores outer scroll-container padding in its spacer height and `autoTail` math.

---

## Solution

Keep desktop (`>= 768px`) in its existing split horizontal layout (`Header`, `EditorPane`, `Resizer`, `ConsolePane`, `StatusBar`), while turning mobile (`< 768px`) into a single-pane edge-to-edge workspace controlled from the bottom thumb zone:

1. **Single-pane mobile workspace (`< 768px`).** Hide `Header` and `StatusBar` below `md`. Show either `EditorPane` or `ConsolePane` across the full viewport while keeping both panes mounted to preserve editor and console state. Unlock root document vertical scrolling (`min-h-dvh`) below `md` so scrolling in `Code` or `Output` retracts the mobile browser address bar. Keep desktop (`>= 768px`) in locked container scrolling.
2. **Double-tier floating action bar (`MobileActionBar`).** Render a detached floating dock above `safe-area-inset-bottom` in _Bit-Perfect Noir_ style (flat tonal surfaces, crisp `1px` borders, `rounded-lg` corners, no blurred drop shadows). Respect `bottom`, `left`, and `right` browser safe-area insets with explicit `0px` fallbacks. Let mobile panes bleed behind the bottom safe area with shared dock scroll clearance (`--mobile-dock-clearance`):
   - **Upper action capsule:** Houses the two-tab `Code`/`Output` pane switcher, state-driven primary action (`Run`/`Stop`/`Trust`/`Retry`), one contextual action slot (`Clear` or `Reload`), and an overflow `More` menu using the existing upward `Dropdown`.
   - **Lower tucked context bar:** A narrower read-only tray attached below the upper capsule. Collapsed, it shows engine status and one active-pane metric with an expand toggle. Expanded, it grows upward to show complete read-only session telemetry.
3. **Headerless `ConsolePane` on all viewports.** Remove the internal `Output` / `Clear` bar from `ConsolePane`. Place `Clear` in `StatusBar` next to `OutputUsageIndicator` on desktop, and in the contextual slot of `MobileActionBar` on mobile.
4. **Clean virtual keyboard and toast coordination.** Hide `MobileActionBar` when `window.visualViewport` shrinks by more than `150px` (soft keyboard open), and move `Toaster` to the top edge on viewports below `md`.

---

## User Stories

1. As a mobile user, I want the code editor or console output to fill the full screen edge to edge, so that I can focus on one task with maximum reading and editing space.
2. As a mobile user, I want `Run`, `Stop`, pane switching, and menus near the bottom edge, so that I can operate the editor with one thumb.
3. As a mobile user, I want a compact read-only status strip tucked under the action bar that expands on demand, so that I can inspect session telemetry without cluttering the workspace.
4. As a mobile user tapping `Run` from the editor, I want the view to switch to `Output` automatically, while background `Auto-Run` keeps me in `Code` and lights up an indicator dot on the toggler.
5. As a mobile user typing code, I want the floating bar to hide while the virtual keyboard is open, so that typing gets maximum height without iOS Safari viewport jitter.
6. As a mobile user reading the end of a file or log stream, I want extra bottom scroll padding inside both panes, so that the floating bar never permanently covers the last line.
7. As a mobile user scrolling code or output, I want the browser address bar to retract and the floating dock to stay clear of OS gesture bars and notches, so that I get real edge-to-edge height.
8. As a mobile user switching between `Code` and `Output`, I want my CodeMirror undo history, cursor position, selection, scroll offset, and expanded console groups preserved.
9. As a desktop user, I want the current split layout, `Header`, `Resizer`, and `StatusBar` unchanged, with `ConsolePane` gaining vertical space by moving `Clear` to `StatusBar`.
10. As a maintainer, I want `activePane` state isolated inside `WorkspaceLayout`, so that `EditorCore` stays focused on pure domain logic.

---

## Implementation Decisions

### 1. Responsive Breakpoint and State Ownership (`WorkspaceLayout.tsx`, `EditorPage.tsx`)

- Keep `md` (`768px`, `DESKTOP_BREAKPOINT_PX`) as the sole layout breakpoint between desktop split mode and mobile single-pane mode.
- Keep `@media (pointer: coarse)` strictly for `44px` touch-target sizing.
- Extend `WorkspaceLayoutContextValue` in `apps/editor/src/components/templates/WorkspaceLayout.tsx` with:
  - `activePane: Accessor<"editor" | "console">` (default `"editor"`).
  - `setActivePane: (pane: "editor" | "console") => void`.
- Keep `EditorCore` (`apps/editor/src/core/editor-core.ts`) unchanged. Responsive pane selection is presentation layout state, matching `editorSize`.
- Hide `WorkspaceLayout.Header` and `WorkspaceLayout.StatusBar` on viewports below `md` (`hidden md:block`).
- Add a `WorkspaceLayout.MobileBar` slot inside `WorkspaceLayout.Root` (visible only on `< md` via `md:hidden`) so `MobileActionBar` consumes `useWorkspaceLayout()` directly.
- Keep both `EditorPane` and `ConsolePane` mounted at all times across breakpoint changes and mobile pane switches:
  - Hide the inactive pane on `< md` via CSS (`data-active` attribute with `hidden md:flex` when inactive and `flex` when active).
  - Preserve CodeMirror `EditorView` state (undo stack, cursor, selection, scroll) and `ConsolePane` projection and `VirtualList` state.
  - On `< md`, remove the split height constraint (`h-1/3 min-h-[200px]`) from `WorkspaceLayout.Console` so the active console fills the full viewport height (`h-full flex-1`).
  - Verify CodeMirror and `VirtualList` recalculate layout cleanly when transitioning from `display: none` back to visible.
- Unlock mobile document-level vertical scrolling (`< md`) so mobile Chrome and Safari retract their address bars naturally:
  - `WorkspaceLayout.Root` uses `min-h-dvh md:h-dvh md:overflow-hidden`. Desktop keeps locked container scrolling while mobile scrolls `window`.
  - `SafeAreaContainer` omits `pb-safearea-b` and `overflow-hidden` below `md` (`pt-safearea-t pr-safearea-r pl-safearea-l md:pb-safearea-b md:overflow-hidden`). Mobile panes bleed edge to edge behind the bottom safe area.
  - `CodeField` switches below `768px` (through `@media (max-width: 767px)` inside `EditorView.theme`) to `height: auto` and `min-height: 100dvh` on `&`, and `overflow-x: auto` with `overflow-y: visible` on `.cm-scroller`. CodeMirror 6 then scrolls `window` natively while keeping horizontal scrolling.
  - `VirtualList` supports a `scrollMode?: "container" | "window"` prop. `ConsolePane` selects `"window"` below `768px` and `"container"` on `>= 768px`. Window mode tracks `window.scrollY` and viewport height while keeping `SparseHeightIndex`, `10,000,000 px` virtual scroll scaling, and sticky `autoTail`.
  - Save and restore `window.scrollY` per pane when switching between `Code` and `Output` below `md`. Honor pinned `autoTail` when returning to `Console`.
- Define a shared CSS custom property `--mobile-dock-clearance` (`7.5rem` / `120px`, combined with `env(safe-area-inset-bottom, 0px)`) so both panes clear the floating dock:
  - In `CodeField`: apply mobile `paddingBottom: calc(var(--mobile-dock-clearance) + env(safe-area-inset-bottom, 0px))` on `.cm-content` inside `EditorView.theme(...)`. Unlayered theme rules override CodeMirror's unlayered `baseTheme`, whereas Tailwind `@layer utilities` loses the cascade. Also register `EditorView.scrollMargins` returning the bottom clearance below `768px` (and `0` on desktop or when the virtual keyboard hides the dock) so the active caret never hides behind `MobileActionBar`.
  - In `VirtualList` and `ConsolePane`: replace outer `pb-32` with an explicit `bottomPadding` prop. Integrate `bottomPadding` directly into `VirtualList` spacer height, `scrollMapping`, and the `autoTail` bottom target so the last Output Rows always scroll above `MobileActionBar` across Chrome, Safari, and Firefox.

### 2. Double-Tier Floating Dock (`MobileActionBar`, `< 768px`)

Create a dedicated mobile organism (for example `apps/editor/src/components/organisms/MobileActionBar.tsx`) composed of clean subcomponents following `atomic-design-fundamentals` and `solid-composition-patterns`.

#### Visual Container (_Bit-Perfect Noir_)

- Anchor the dock fixed at the bottom center with full safe-area insets (`bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]`, `left-[calc(env(safe-area-inset-left,0px)+0.75rem)]`, `right-[calc(env(safe-area-inset-right,0px)+0.75rem)]`) and `z-30` (below `Dropdown` and `Dialog` portals at `z-50`). Explicit `0px` fallbacks keep the dock clear of landscape notches and dynamic browser bottom toolbars as they retract or appear.
- Use tonal surface contrast (`bg-surface` for the upper capsule, `bg-surface-variant` or `bg-background` for the tucked lower tray) and crisp `1px` borders (`border-outline` / `border-outline-variant`) with `rounded-lg` corners and no blurred drop shadows.
- Enforce `44px` minimum touch targets on every interactive control in the upper capsule and dropdown menu.

#### Upper Action Capsule

Full dock width with 3 fixed controls and 1 contextual slot:

1. **Pane Switcher (`Code` | `Output`).**
   - Uses a two-tab `tablist` with a sliding tonal fill and centered bottom accent bar (no outer track border, no icons) and roving `tabindex` keyboard support (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
   - Calls `layout.setActivePane(...)` idempotently to switch between `"editor"` and `"console"`.
   - Displays a fixed indicator dot on the `Output` tab when new output arrives while `activePane() === "editor"`:
     - Acid Lime (`bg-primary`) when new standard Output Entries arrive.
     - Error red (`bg-error`) when any new row has `OutputTypeCode.Error` or `OutputTypeCode.Stderr`.
   - Clears the indicator when `activePane()` switches to `"console"` or when `core.output.clearEntries()` runs.
2. **Primary Action Button.**
   - Resolves state in priority order:
     1. `core.session.isTrustRequired()` is true: render warning-styled `Trust` button that opens `core.overlays.open("trust-required")`.
     2. Engine async boundary is in error state (`<Errored>`): render `Retry` button that calls `core.commands.retryEngineInit()`.
     3. Execution is pending or running (`isRunPending()`): render `Stop` button that calls `core.commands.interruptExecution()`.
     4. Default ready state: render Acid Lime primary `Run` button that calls `core.commands.runCode()` and switches `layout.setActivePane("console")`.
3. **Contextual Slot (rendered only when applicable).**
   - In `Output` pane with `retainedEntries + evictedEntries > 0`: render `Clear` icon button calling `core.output.clearEntries()`. `Clear` takes priority over `Reload` while viewing `Output`.
   - In `Code` pane (or in `Output` with zero entries) when `pwa.updateAvailable()` is true: render `Reload` button calling `pwa.applyUpdate()`.
4. **Overflow Menu (`More`).**
   - Compact icon button (`MoreHorizontal` or `EllipsisVertical`). It does not require the app logo.
   - Displays an Acid Lime indicator dot whenever `pwa.updateAvailable()` is true.
   - Opens existing `Dropdown` (`apps/editor/src/components/atoms/Dropdown.tsx`) upward (`placement="top-end"`) with `44px` coarse-pointer menu items:
     - `Rename Project` (`core.overlays.open("project-rename")`)
     - `New Project` (`href="/" target="_blank"`)
     - `Open File` (`core.overlays.open("load-file")`)
     - `Share` (`core.commands.openShare()`)
     - `Select Engine` (`core.overlays.open("engine-selector")`)
     - `Engine Settings` (`core.overlays.open("engine-settings")`)
     - `Settings` (`core.overlays.toggle("settings")`)
     - `Reload App` (shown when `pwa.updateAvailable()` is true, calling `pwa.applyUpdate()`)
     - `GitHub` external link and `Glyphide v{VITE_APP_VERSION}` caption.

#### Lower Tucked Context Bar

Narrower container inset horizontally directly underneath the upper capsule, sharing its top seam with rounded bottom corners. All displayed telemetry is strictly read-only. The only interactive element is the expand/collapse chevron button in the corner.

- **Collapsed state (single compact row):**
  - Left: engine status (`initializing`, `ready`, `running`, `blocked`, `error`, plus `Execution Stale` badge when `core.engine.isDirty()`).
  - Middle: active-pane context metric:
    - In `Code`: cursor position `line:column` (and `(selectionLines l, selectionLength c)` when selection length > 0).
    - In `Output`: compact entry summary (`N entries` and `- M dropped` when `evictedEntries > 0`).
  - Right corner: chevron toggle button (`aria-expanded`, `aria-controls`) to expand or collapse the tray.
- **Expanded state:**
  - Expands upward while keeping the bottom edge of the dock anchored above `safe-area-inset-bottom`, with a vertical max-height cap (`max-h-[55dvh]`) and internal scrolling on short viewports.
  - Collapses when the user taps the chevron, taps outside the dock, or presses `Escape`.
  - Renders structured read-only session telemetry:
    - **Session:** project display name (`core.session.displayName()`), active language, and active engine ID.
    - **Execution & Output:** engine status, `In memory`, `Dropped`, `Total emitted`, and `Memory` (`used / limit MB`) matching `OutputUsageIndicator.tsx` and `GLOSSARY.md` vocabulary.
    - **Active Engine Configuration:** read-only parameter list derived dynamically from `core.engineRegistry.getDefinition(engineId).paramDescriptors` and `core.engine.activeInitParams()` (formatted via `desc.toView` when defined).
    - **Editor Cursor:** line, column, and selection dimensions.

### 3. Execution Flow and Auto-Run Coordination

- Manual `Run` from `MobileActionBar` invokes `core.commands.runCode()` and switches `activePane` to `"console"` when `!core.session.isTrustRequired()`.
- Debounced `Auto-Run` in `core.commands.updateBuffer` never modifies `activePane`.
- Unread and error tracking observes `core.output.version()` and `core.output.rowCount()` inside `MobileActionBar` (or a small helper):
  - When `activePane() === "console"`, record the latest observed `output.version()` and `output.getGeneration()` and clear unread flags.
  - When `activePane() === "editor"` and `output.version()` advances with `rowCount() > 0`, mark unread output as present and scan newly appended rows since the last seen index for `OutputTypeCode.Error` or `OutputTypeCode.Stderr` to promote the dot to error red.

### 4. `ConsolePane` Header Removal, Empty State, and Desktop `Clear` Relocation

- Remove the top header bar (`Output` heading and `Clear` button) from `apps/editor/src/components/organisms/ConsolePane.tsx` across both mobile and desktop viewports.
- Display a minimal centered empty state (for example `No output entries yet.` with a subtle secondary hint such as `Run your code to see results here.`) inside `ConsolePane` whenever `projection.visibleCount() === 0`, so new users understand the empty Output pane without re-adding a permanent header bar. Account for the mobile bottom dock clearance so the empty state stays visually centered above `MobileActionBar` below `768px`.
- Rely on `createConsoleProjection`'s arena generation tracking (`output.getGeneration()`), which automatically resets toggled groups and cached rows whenever `core.output.clearEntries()` runs from any caller.
- In `apps/editor/src/components/organisms/StatusBar.tsx` (desktop `>= md`), add a compact `StatusBar.ActionButton` directly next to `OutputUsageIndicator` inside `StatusBarOutputUsage`:
  - Visible only when `hasOutput()` is true (`retainedEntries + evictedEntries > 0`).
  - Uses the `Trash` icon with `ActionTooltip` (`text="Clear Output"`, `aria-label="Clear output"`).
  - Calls `core.output.clearEntries()`.

### 5. Virtual Keyboard Suppression, Toasts, and Gestures

- Add a reusable reactive helper (for example `createVirtualKeyboardOpen` in `apps/editor/src/helpers/`) that listens to `window.visualViewport` `resize` events and returns `true` when `window.innerHeight - window.visualViewport.height > 150`.
- When `isVirtualKeyboardOpen()` is `true` on `< md`:
  - Hide `MobileActionBar` and collapse its expanded context tray.
  - Restore `MobileActionBar` immediately once the virtual keyboard closes.
- Update `apps/editor/src/components/organisms/Toaster.tsx`:
  - Align toasts to the top on `< md` (`justify-start pt-[calc(env(safe-area-inset-top)+1rem)]`) so notifications never collide with `MobileActionBar` or the soft keyboard.
  - Keep bottom-right alignment on desktop (`md:items-end md:justify-end md:pt-6 md:pb-14`).
- Do not add horizontal swipe gestures to switch panes. Because `isWordWrapEnabled` defaults to `false`, horizontal scrolling is common in code buffers and console tables, and edge swipes conflict with mobile browser back/forward navigation.

### 6. Design System Updates (`DESIGN.md`)

- Extend `DESIGN.md` under `Elevation & Depth` and `Components` to formalize the _Bit-Perfect Noir_ floating dock pattern (tonal surface separation + `1px` borders, `rounded-lg`, no soft shadows, tucked secondary context strip).
- Update `Components` entries for `Status Bar` (desktop-only with conditional output clear action) and `Console Logs` (edge-to-edge without an internal top bar).

---

## Testing Decisions

### Principles

- Verify responsive contracts at component and browser boundaries without mocking away SolidJS reactivity or `EditorCore` models.
- Keep all existing desktop tests (`Header.test.tsx`, `StatusBar.test.tsx`, `WorkspaceLayout.test.tsx`, `EditorPage.test.tsx`) passing with zero regressions on `>= 768px`.

### Seams

1. **Workspace Layout Seam (`WorkspaceLayout.test.tsx`).**
   - Verify `activePane` defaults to `"editor"`, switches to `"console"` and back via `useWorkspaceLayout()`, and keeps both `Editor` and `Console` children mounted while toggling `data-active` / visibility classes.
2. **Mobile Action Bar Seam (`MobileActionBar.test.tsx`).**
   - Verify primary button priority (`Trust` > `Retry` > `Stop` > `Run`).
   - Verify manual `Run` switches `activePane` to `"console"` when trusted, and opens `trust-required` without switching when untrusted.
   - Verify unread Acid Lime dot and error red dot appear when output arrives while on `"editor"`, and clear on switching to `"console"` or clearing output.
   - Verify contextual slot priority (`Clear` in `"console"` with entries, and `Reload` in `"editor"` when `pwa.updateAvailable()`).
   - Verify overflow `Dropdown` exposes all workspace actions and shows the PWA indicator dot on `More`.
   - Verify lower context bar collapsed snippet switches between cursor (`L:C`) and compact entry count, expands to show full read-only metadata (`In memory`, `Dropped`, `Total emitted`, `Memory`, engine `paramDescriptors`), and collapses on chevron click, outside click, or `Escape`.
   - Verify `WorkspaceLayout.Root` and `SafeAreaContainer` unlock document scrolling and remove bottom safe-area clipping below `md` while keeping desktop locked.
   - Verify `CodeField` applies mobile bottom padding inside `EditorView.theme`, registers `EditorView.scrollMargins`, and saves and restores `window.scrollY` across pane switches.
   - Verify `VirtualList` integrates `bottomPadding` into spacer height, `scrollMapping`, and `autoTail`, and operates cleanly in `scrollMode="window"`.
   - Verify `MobileActionBar` applies `bottom`, `left`, and `right` safe-area insets with explicit `0px` fallbacks.
   - Verify `MobileActionBar` hides and collapses when `visualViewport` height drops by more than `150px`.
3. **Console and Desktop Status Bar Seam (`ConsolePane.test.tsx`, `StatusBar.test.tsx`, `Toaster.test.tsx`).**
   - Verify `ConsolePane` renders without its legacy header bar and clears projection state when `core.output.clearEntries()` runs externally.
   - Verify `ConsolePane` displays the empty state message when no Output Entries are visible and hides it as soon as output arrives.
   - Verify `StatusBar` shows the `Clear Output` button next to `OutputUsageIndicator` only when output exists and clears entries on click.
   - Verify `Toaster` applies top-aligned mobile classes and bottom-right desktop classes.
4. **End-to-End & Performance Seam (`apps/editor/e2e/`).**
   - Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm eval:size`, `pnpm eval:perf`, and `pnpm eval:diff` to confirm zero runtime errors, passing Brotli budgets, and no desktop performance regressions.
   - Verify mobile viewport (`390x844`) smoke coverage for single-pane toggling, running code, expanding context telemetry, clearing output, real document scrolling (`window.scrollY > 0`) in both panes, and checking that the last `Code` line and last `Output` row bounding rects clear the top edge of `MobileActionBar` with zero overlap.

---

## Out of Scope

- Desktop single-pane maximize or focus mode toggle.
- Horizontal swipe gestures between `Code` and `Output`.
- An above-keyboard syntax symbol accessory bar while typing.
- Persisting `activePane` in `localStorage` or URL state.
- User customization or reordering of buttons inside `MobileActionBar`.

---

## Further Notes

- Output telemetry labels (`In memory`, `Dropped`, `Total emitted`, `Memory`) follow `GLOSSARY.md` (`Output Entry`, `Retained Entry`, `Dropped Entry`, `Output Memory Limit`).
- Because `activePane` lives in `WorkspaceLayout`, adding an optional desktop focus mode later requires only exposing a toggle trigger on `>= md` without changing `EditorCore`.
