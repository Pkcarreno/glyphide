# Developer-Tool UI

Layout, control selection, and UI audit rules for developer tools treated as **non-linear** creative workspaces used for hours daily. Organizes decisions across macro workspace splits, three layers of user context (immediate, intermediate, and broad), and chrome/scrollbar polish.

## When to Use

- **Laying out workspaces or panels**: Choosing between a primary-dominant or balanced-split top-level structure.
- **Choosing dense panel controls and switching patterns**: Selecting low-friction inputs, compact spacing, panel footers, and vertical pinning/switching lists.
- **Adapting layouts for split-screen or docked windows**: Ensuring panels stay usable at narrow widths and limited docked heights.
- **Auditing a devtool interface**: Identifying workflow friction across controls, property editors, chrome, and scrollbars.

## Core Principles

1. **Macro Layout** — Choose a **primary-dominant** split when one focal area holds most work, or a **balanced split** when work alternates equally across two or more mediums.
2. **Immediate Context** — Pack small-task controls inside one panel; use toggles/radio buttons for `<= 3` choices, dropdowns for `> 3`, and sliders paired with synchronized text inputs; keep density compact with dock-safe panel footers.
3. **Intermediate Context** — Support simultaneous multi-context viewing, non-occluding adjacent property editors (or persisted scroll/tab state when a popover/modal is unavoidable), customizable panels, and vertical pinning/switching over custom horizontal tab bars.
4. **Broad Context** — Design windowed-first for narrow side-by-side splits, support short docked viewport heights, and offer a pinned card mode when the workflow suits ambient utility monitoring.
5. **Chrome, Scrollbars & Portability** — Omit standalone workspace logos, define explicit scrollbar styling and visibility policies, and keep window chrome and edges portable to desktop wrappers.

## Structure

- `SKILL.md` — Skill entry point and actionable workflow, rules, and completion bar
- `metadata.json` — Skill metadata and source reference
- `README.md` — Human-readable overview, usage guide, and attribution

## Installation

```bash
npx skills add Pkcarreno/skills --skill devtool-ui
```

## Attribution & Origin

The conceptual framework in this skill (non-linear developer workflows, the three-context model, and practical devtool UI heuristics) originates from the article:

- [**"Devs in mind: how to design interfaces for developer tools"**](https://evilmartians.com/chronicles/devs-in-mind-how-to-design-interfaces-for-developer-tools)
- By **Anton Lovchikov** and **Travis Turner**, published by **Evil Martians** (*Martian Chronicles*).

That material has been distilled and adapted here into a structured agent skill format.
