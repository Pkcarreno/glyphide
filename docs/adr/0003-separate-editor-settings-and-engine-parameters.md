---
status: accepted
---

# Separate Editor Settings and Engine Parameters

Editor Settings and Engine Parameters stay in separate domain models (`SettingsModel` vs `EngineModel` and `EngineRegistry`) and separate modals (`SettingsModal` vs `EngineSettingsModal`). Both modals share reusable UI primitives, including the `SettingRow` row molecule (added in #388), `OverlayDialog`, and `StepperInput`.

## Context

Glyphide stores two kinds of configuration that behave differently at runtime. Editor Settings are global user preferences for the editor interface and behavior. The editor persists them locally and applies every change immediately without a Reset of the execution engine.

Engine Parameters are runtime initialization values scoped to one execution engine. The editor sends them inside `ENGINE.INIT` and gates edits on engine lifecycle states (`blocked`, `loading`, `running`, `uninitialized`, and `error`). Changes apply only after an explicit `Apply` action that re-initializes the execution engine.

## Decision

Keep Editor Settings and Engine Parameters in separate models and separate modals:

1. `SettingsModel` owns Editor Settings, range constraints, validation, clamping, and local persistence. `SettingsModal` reads and updates `SettingsModel` immediately with per-field reset.
2. `EngineModel` and `EngineRegistry` own Engine Parameters and engine lifecycle gating. `EngineSettingsModal` stages edits locally and submits them only when the user clicks `Apply`.
3. Both modals reuse presentation-only UI primitives (`SettingRow`, `OverlayDialog`, and `StepperInput`) for consistent layout, typography, and `44px` touch targets on coarse pointers.

## Considered Options

- **Merge Engine Parameters into `SettingsModal` and `SettingsModel`**: Rejected because one modal would mix immediate updates with explicit `Apply` commits. It would also couple global preferences to worker lifecycle states and force engine-specific schemas into `SettingsModel`.
- **Keep modals separate without shared UI row molecules**: Rejected because duplicate row markup drifts over time in spacing, typography, and mobile touch targets.

## Consequences

- Users can change Editor Settings immediately, even when an execution engine is in the `blocked`, `uninitialized`, `loading`, `running`, or `error` state.
- Contributors place global persisted preferences in `SettingsModel` and per-engine `ENGINE.INIT` values in `EngineRegistry` parameter descriptors.
- Visual updates to row spacing or mobile touch targets apply to both modals through `SettingRow` without coupling domain logic.
