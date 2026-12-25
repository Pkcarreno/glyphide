---
name: devtool-ui
description: Developer-tool UI layout, control selection, and audit rules. Load when laying out workspaces or panels, choosing dense panel controls and switching patterns, adapting layouts for split-screen or docked windows, or auditing a devtool interface for workflow friction.
license: MIT
metadata:
  author: Pedro Carreño
  source: https://evilmartians.com/chronicles/devs-in-mind-how-to-design-interfaces-for-developer-tools
  sourceAuthors: Anton Lovchikov, Travis Turner (Evil Martians)
  version: '1.0.0'
---

# Developer-Tool UI

Treat developer tools as **non-linear** creative workspaces used for hours daily. Users bounce across panels with no terminal action, and apparent edge cases are primary workflows for parts of the user base.

## Workflow

1. **Classify the workspace split:** pick **primary-dominant** or **balanced split** before placing panels.
2. **Design or audit across all three context layers:** apply every applicable rule in the reference below for **immediate**, **intermediate**, and **broad** context, plus chrome and scrollbars.
3. **Pass the completion bar before finishing:** verify every item holds across every modified or reviewed view:
   - Every control group with `<= 3` options uses toggles or radio buttons, and every slider pairs with a bound text input.
   - Every property editor sits adjacent to its live target viewer (or explicitly persists scroll position and last active tab when a popover/modal is unavoidable).
   - Every panel stays usable at narrow split-screen widths and limited docked heights, with secondary statuses/actions in a footer clear of OS dock edges.
   - Workspace chrome omits standalone logos, and every scrollable container uses intentional scrollbar styling and visibility.

## Macro Layout

Choose the top-level split by where work actually happens:

- **Primary-dominant:** when most work occurs inside one focal area (node graph, canvas, code or text editor), place that editor front and center with dominant viewport share and subordinate side panels.
- **Balanced split:** when work alternates equally across two or more mediums (e.g., request builder and response viewer), divide space evenly so neither medium starves the other.

## Immediate Context (Single-Action Controls & Panels)

Scope: granular actions performed inside one panel or window.

- **Single-panel task packing:** keep all controls required for a small task inside one panel so simple adjustments stay in place.
- **Low-friction inputs:**
  - `<= 3` choices: use radio buttons or a toggle switch.
  - `> 3` choices: use a dropdown menu.
  - Range values: pair every slider with a synchronized text input for exact entry.
- **Compact density:** size and space panel elements tightly to minimize vertical back-and-forth scrolling during high-frequency use. Support independent per-panel zoom when panel content varies sharply in density.
- **Panel footers:** place secondary actions, status indicators, and warnings in panel footers so they stay reachable without crowding primary controls. Keep bottom footer controls clear of OS dock hit areas.

## Intermediate Context (Multi-Tasking Within the App)

Scope: multi-step tasks that require switching across several immediate contexts inside the tool.

- **Simultaneous multi-context viewing:** let users inspect or edit adjacent contexts together (split views, side-by-side files, or bird's-eye overviews).
- **Non-occluding property editing:** place property controls in a side panel adjacent to the viewer so changes show live without blocking the target. When a popover or modal is unavoidable, persist its scroll position and last active tab across closes so iterative adjustments resume in place.
- **Layout customization:** make panels resizable, reorderable, addable, and closable; micro-frictions repeated hundreds of times daily compound fast.
- **Quick switching and pinning:** provide item pinning for rapid context jumps. Prefer a **vertical list** (or native browser tab links with a clear open-in-new-tab affordance) over a custom browser-style horizontal tab bar, which adds high implementation and scaling cost.

## Broad Context (Windowed-First & Multi-App Fit)

Scope: how the tool sits beside browsers, IDEs, terminals, and other apps in daily work.

- **Windowed-first responsiveness:** implement responsive layouts even for desktop-only tools so the UI holds up in narrow side-by-side splits.
- **Short-height resilience:** test and support constrained viewport heights for users who dock the tool horizontally (e.g., below an IDE).
- **Pinned card mode:** when the workflow suits ambient or utility monitoring, provide a compact card-like layout suitable for pinning to a screen corner or top edge.

## Chrome, Scrollbars & Portability

- **Minimal workspace branding:** omit logos inside everyday work areas to preserve screen real estate. When branding is mandatory, fold a compact icon into the top-left main menu trigger.
- **Deliberate scrollbars:** devtools render many concurrent scroll regions; style scrollbar color, size, and shape explicitly, and pick an intentional visibility policy (always-visible vs. reveal-on-scroll) instead of leaving browser defaults.
- **Desktop portability:** structure window chrome, navigation, and bottom edges so the web interface ports cleanly to a desktop wrapper without rework.
