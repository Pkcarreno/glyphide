# iOS Safari Edge-to-Edge Research Report

**Research Date:** 2026-12-27
**Scope:** Diagnose why iOS 26 Safari clipped mobile Glyphide inside top and bottom solid bands while Android Chrome rendered edge-to-edge, verify platform behavior on a physical iPhone, and document the production fix.

---

## Executive Summary

**Verdict:** `SafeAreaContainer` did not cause the clipping in iOS Safari, and Android Chrome did not report `0px` for `env(safe-area-inset-bottom)`.

Four verified facts explain the behavior:

1. **Android Chrome 135+ reports a non-zero bottom inset.** On the Android capture, `MobileActionBar` sat `34.4 CSS px` above the physical bottom edge (`12px` margin plus about `22.4px` safe-area inset). Code lines extended behind the gesture pill to the last pixel.
2. **A permanently mounted `fixed inset-0` wrapper caused the clipping.** [Toaster.tsx](../../apps/editor/src/components/organisms/Toaster.tsx) kept an empty `fixed inset-0` container with a permanent child `<div>` in the DOM. That box triggered WebKit's `LocalFrameView::fixedContainerEdges` heuristic on both top and bottom edges and locked iOS 26 Safari into solid `#0c0f07` scroll pockets.
3. **`MobileContextBar` also extended a hit target to `bottom: 0`.** [MobileContextBar.tsx](../../apps/editor/src/components/molecules/MobileContextBar.tsx) rendered `after:absolute after:inset-x-0 after:top-full after:h-3`, which reached into WebKit's bottom edge-sampling zone inside `MobileActionBar`.
4. **Real-device testing confirmed the fix.** Removing `fixed` from the idle `Toaster` live region, offsetting active toasts directly with `env(safe-area-inset-*)`, removing `after:h-3`, and raising `MobileActionBar` to `bottom + 1rem` restored full top and bottom Liquid Glass edge-to-edge rendering on iOS 26 Safari.

---

## 1. Initial Hypothesis vs Pixel Measurements

The initial hypothesis made two claims: `SafeAreaContainer` locked the mobile layout inside a safe-area box on iOS, and Android Chrome did not clip because its safe-area insets equaled `0px`.

Pixel measurements on both screenshots refuted both claims. In both images, the `Run` button (`min-h-11`, `44 CSS px`) measured `96` physical pixels tall, giving a scale of `2.182 px/CSS px`.

| Metric                             | Android Chrome (`android-chrome-capture.png`)  | iOS 26 Safari (`ios-safari-capture.png`)                              |
| ---------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- |
| Screenshot size (physical px)      | `891 × 2000`                                   | `864 × 1939`                                                          |
| Active screen bounds (physical y)  | `0..1999` (`916.7 CSS px`)                     | `33..1905` (`858.5 CSS px`)                                           |
| Scale (`Run` button = `44 CSS px`) | `2.182 px/CSS px`                              | `2.182 px/CSS px`                                                     |
| Top solid `#0c0f07` band           | Android status bar (separate OS bar)           | `y=33..142` (`~50 CSS px`), soft fade `y=134..145`                    |
| Visible code lines                 | Lines 20 to 63 (reaches `y=1999`)              | Lines 20 to 57 (line 57 ends at `y=1790`)                             |
| Bottom of `MobileActionBar`        | `y=1924` (`34.4 CSS px` above `y=1999`)        | `y=1760` (`14.6 CSS px` above `y=1792`, `66.5 CSS px` above `y=1905`) |
| Bottom solid `#0c0f07` band        | None (lines 62–63 visible behind gesture pill) | `y=1792..1905` (`~53 CSS px`), soft fade `y=1764..1800`               |

### Why Android Chrome Proved Non-Zero Safe Areas

- `MobileActionBar` uses `bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]`, where `0.75rem` equals `12 CSS px`.
- Measuring `34.4 CSS px` from the bottom edge leaves about `22.4 CSS px` for `env(safe-area-inset-bottom)`.
- Starting in Chrome 135 on Android, scrolling the root document with `viewport-fit=cover` retracts the bottom bar ("The Chin") and extends page content behind the gesture pill.

### Why `SafeAreaContainer` Could Not Cause the iOS Clipping

1. [WorkspaceLayout.tsx](../../apps/editor/src/components/templates/WorkspaceLayout.tsx) already passes `pb-0 md:pb-safearea-b` and omits `overflow-hidden` below `md`. [cn.ts](../../apps/editor/src/helpers/cn.ts) registers `safearea-{t,r,b,l}` in Tailwind's spacing group, so `pb-0` overrides `pb-safearea-b` (covered by `WorkspaceLayout.test.tsx`).
2. [CodeField/theme.ts](../../apps/editor/src/components/atoms/CodeField/theme.ts) sets `height: auto` and `overflow-y: visible` below `768px`, so scrolling runs on `window`.
3. The iOS capture was mid-document, showing lines 20 to 57 of the 203-line default snippet in [quickjs-default-buffer-code.ts](../../apps/editor/src/core/data/quickjs-default-buffer-code.ts). Padding above line 1 or below line 203 cannot hide line 19 or line 58.
4. The gutter border faded smoothly across `11` pixels at the top (`y=134..145`) and `36` pixels at the bottom (`y=1764..1800`). That soft fade is a browser scroll-pocket mask, not CSS `overflow: hidden`.

---

## 2. Platform Capabilities and WebKit Internals

Mobile browsers expose different edge-to-edge rules depending on the OS, browser version, and display mode.

| Environment                     | Bottom bleed behind OS or browser bar                 | Top bleed behind status bar                           | Portrait `env(safe-area-inset-bottom)`                 |
| ------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| **Android Chrome 135+**         | Yes (retractable chin, code reaches last pixel)       | No (separate opaque status bar)                       | Dynamic (`~22–24px`)                                   |
| **iOS 15–18 Safari (tab)**      | No (viewport ends above minimized bar)                | No (solid top chrome)                                 | `0px`                                                  |
| **iOS 26 Safari (Compact tab)** | Yes, unless `fixedContainerEdges` locks a hard pocket | Yes, unless `fixedContainerEdges` locks a hard pocket | `0px` (fixed layout inset via `obscuredContentInsets`) |
| **iOS Standalone PWA**          | Yes (code passes behind Home Indicator)               | Yes with `black-translucent` status bar meta tag      | `~34px`                                                |

### Relevant WebKit Mechanisms in iOS 26 Safari

- **`WKWebView.obscuredContentInsets` (WebKit Bug #294685):** Safari tracks the area covered by floating Liquid Glass bars and adjusts layout positioning for `fixed` elements so controls do not collide with the URL pill.
- **`UIScrollEdgeEffect` and scroll pockets (WebKit Bugs #295843 and #298002):** Safari attaches `_topScrollPocket` and `_bottomScrollPocket` overlays to the `UIScrollView`. A soft pocket blurs scrolling content behind translucent chrome. A hard pocket (`-_setPrefersSolidColorHardPocket:forEdge:`) replaces the blur with a solid color band painted from `WKColorExtensionView`.
- **`LocalFrameView::fixedContainerEdges` and `PageColorSampler`:** WebKit hit-tests points a few pixels inside each viewport edge to find `position: fixed` or `position: sticky` ancestors that span most of the viewport width. Its `isHiddenOrNearlyTransparent` filter skips a box only when opacity is below `0.1`, visibility is hidden, or `!box.hasBackground() && !box.hasBackdropFilter() && !box.firstChild() && !is<RenderReplaced>(box)`.
- **Standalone PWA note:** [vite.config.ts](../../apps/editor/vite.config.ts) already declares `display: "standalone"`, and [index.html](../../apps/editor/index.html) declares `viewport-fit=cover`. [index.html](../../apps/editor/index.html) omits `apple-mobile-web-app-status-bar-style="black-translucent"` intentionally for now because `black-translucent` forces white status-bar text on light-mode `#ffffff` pages.

---

## 3. Root Cause in Glyphide

Two components interacted with WebKit's edge sampling:

1. **[Toaster.tsx](../../apps/editor/src/components/organisms/Toaster.tsx) (Primary cause — top and bottom edges):**
   Before the fix, `Toaster` always mounted `<div class="pointer-events-none fixed inset-0 z-50 ...">` with an inner `<div>` wrapper inside it, even when `activeToasts()` was empty. Because the outer box touched `top: 0` and `bottom: 0` across `100%` width, stayed at `opacity: 1`, and contained a child element (`!box.firstChild()` was `false`), WebKit treated it as a viewport-edge fixed container on both edges. That matched the observation that the top band stayed solid `#0c0f07` even though `MobileActionBar` only sat at the bottom.
2. **[MobileContextBar.tsx](../../apps/editor/src/components/molecules/MobileContextBar.tsx) (Secondary risk — bottom edge):**
   The context-strip toggle button used `after:absolute after:inset-x-0 after:top-full after:h-3` to stretch its touch area across the `12px` margin beneath the dock. That pseudo-element reached down to `bottom: 0` inside the `fixed` `MobileActionBar` container.

---

## 4. Real-Device Verification Matrix (iOS 26 Safari)

Because no local iOS device was available, tests ran against production `vite preview` builds exposed over Cloudflare Quick Tunnels and captured by a tester on a physical iPhone running iOS 26 Safari (Compact tab bar mode).

| Run | URL / State                      | Changes active                                                                 | Observed result on iOS 26 Safari                                                                                                                                                            |
| --- | -------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `glyphide.com` (baseline)        | None                                                                           | Top (`~50 CSS px`) and bottom (`~53 CSS px`) clipped in solid `#0c0f07`.                                                                                                                    |
| 2   | Tunnel 1 `/`                     | `MobileContextBar` without `after:h-3`, dock at `bottom + 1rem`, old `Toaster` | Still solid `#0c0f07` top and bottom. Confirmed `MobileActionBar` overhang was not the sole trigger.                                                                                        |
| 3   | Tunnel 1 `/?ios-test=nodock`     | Both `MobileActionBar` and `Toaster` unmounted                                 | Full Liquid Glass edge-to-edge top and bottom at `scrollY = 0` and mid-scroll. Disproved `SafeAreaContainer` as the cause.                                                                  |
| 4   | Tunnel 1 `/` reloaded (stale SW) | Same closed tunnel hostname (`fed-parking-morning-they.trycloudflare.com`)     | URL pill showed the old hostname. `vite-plugin-pwa` (`registerType: "prompt"`) served cached Run 2 offline.                                                                                 |
| 5   | Tunnel 2 `/` (fresh origin)      | Idle `Toaster` switched to `sr-only`, `MobileActionBar` visible                | **Full edge-to-edge confirmed** at `scrollY = 0` (expanded toolbar) and mid-scroll (minimized `describe-train-collaborative-oliver.trycloudflare.com` pill) with `MobileActionBar` visible. |

---

## 5. Implemented Solution and Verification

All temporary test hooks (`?ios-test=nodock`) and Cloudflare `allowedHosts` entries in [vite.config.ts](../../apps/editor/vite.config.ts) were removed before final validation.

### Production Changes

- **[Toaster.tsx](../../apps/editor/src/components/organisms/Toaster.tsx):**
  - Renders `sr-only` when no toasts are active so `aria-live="assertive"` stays accessible without `position: fixed` or child elements.
  - When toasts are active, avoids `inset-0` and `top-0`. Offsets the container directly with `top-[calc(env(safe-area-inset-top,0px)+1rem)]`, `right-[calc(env(safe-area-inset-right,0px)+1rem)]`, and `left-[calc(env(safe-area-inset-left,0px)+1rem)]` on mobile.
  - Uses `md:top-auto md:right-6 md:bottom-14 md:left-auto md:w-full md:max-w-sm md:items-end md:justify-end` on desktop. Explicit `md:w-full md:max-w-sm` prevents shrink-to-fit collapse of `Toast`'s `w-0 flex-1` text column.
- **[MobileActionBar.tsx](../../apps/editor/src/components/organisms/MobileActionBar.tsx):**
  - Keeps `bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)]` so the dock stays clear of the bottom edge-sampling zone.
- **[MobileContextBar.tsx](../../apps/editor/src/components/molecules/MobileContextBar.tsx):**
  - Removes `after:absolute after:inset-x-0 after:top-full after:h-3` from the toggle button.
- **[Toaster.test.tsx](../../apps/editor/src/components/organisms/Toaster.test.tsx) and [MobileActionBar.test.tsx](../../apps/editor/src/components/organisms/MobileActionBar.test.tsx):**
  - Verify idle `sr-only` live region, non-`inset-0`/non-`top-0` active toast classes, desktop toast width utilities, `bottom + 1rem` dock offset, and removal of `after:top-full` / `after:h-3`.

### Validation Results

- `pnpm typecheck && pnpm test && pnpm lint && pnpm knip`: exit code `0`, zero Knip issues.
- `pnpm --filter @glyphide/editor run build`: succeeded (`dist/assets/index-0r9QpglZ.js`).
- `pnpm --filter @glyphide/editor run test:e2e e2e/mobile-workspace.spec.ts`: `5 passed (9.4s)` against the rebuilt bundle.

---

## 6. Guardrails for Future Mobile UI Work

1. Do not keep `position: fixed` `inset-0` wrappers mounted while idle, even when empty or `pointer-events: none`.
2. Offset transparent `fixed` overlays directly from viewport edges with `env(safe-area-inset-*)` instead of anchoring at `top: 0` or `bottom: 0` with padding.
3. Do not extend `::after` hit targets from bottom `fixed` controls down to `0px` from the viewport edge.
4. When testing iOS previews through `vite-plugin-pwa` with `registerType: "prompt"`, use a fresh origin per build or clear site data so the Service Worker does not serve an older test bundle.

---

## References

- [Chrome for Developers — Edge-to-edge on Android](https://developer.chrome.com/docs/css-ui/edge-to-edge)
- [WebKit Blog — Designing Websites for iPhone X](https://webkit.org/blog/7929/designing-websites-for-iphone-x/)
- [WebKit Bug #294685 — `[Liquid Glass] Introduce new API to specify obscured content insets on WKWebView`](https://bugs.webkit.org/show_bug.cgi?id=294685)
- [WebKit Bug #295843 — `[Liquid Glass] [iOS] Make it possible for clients to hide scroll edge effects without breaking fixed color extensions`](https://bugs.webkit.org/show_bug.cgi?id=295843)
- [WebKit Commit `298002@main` — `prefersSolidColorHardPocket` / `WKColorExtensionView` scroll pocket updates](https://commits.webkit.org/298002@main)
- WebKit source: `Source/WebCore/page/LocalFrameView.cpp` (`fixedContainerEdges`, `isHiddenOrNearlyTransparent`), `Source/WebCore/page/PageColorSampler.cpp`, and `Source/WebKit/UIProcess/API/Cocoa/WKWebView.mm`
- Apple Developer Documentation: `WKWebView.obscuredContentInsets` and `UIScrollEdgeEffect`
- [Pavel Larionov (`1ar.io`) — Safari 26 edge sampling notes](https://1ar.io)
