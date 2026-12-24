import ChevronUp from "lucide-solid/icons/chevron-up";
import type { FlowProps, VoidProps } from "solid-js";
import { createUniqueId, Errored, For, Loading, latest, Show } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import type { EngineDefinition } from "../../core/engine/registry.ts";
import { cn } from "../../helpers/cn.ts";
import {
  formatCompactOutputSummary,
  formatEntryCount,
  formatFullCount,
  formatOutputMemoryUsage,
  OUTPUT_EVICTION_NOTE,
} from "../../helpers/format-output-metrics.ts";
import { Icon } from "../atoms/Icon.tsx";
import { useWorkspaceLayout } from "../templates/WorkspaceLayout.tsx";
import { EngineStatusIndicator } from "./EngineStatusIndicator.tsx";

interface CursorPositionSnapshot {
  column: number;
  line: number;
  selectionLength: number;
  selectionLines: number;
}

function formatCursorSummary(position: CursorPositionSnapshot): string {
  const base = `${position.line}:${position.column}`;
  if (position.selectionLength > 0) {
    return `${base} (${position.selectionLines}l, ${position.selectionLength}c)`;
  }
  return base;
}

function formatParameterValue(
  value: unknown,
  toView?: (modelValue: unknown) => unknown
): string {
  if (value === undefined || value === null) {
    return "—";
  }
  const displayValue = toView ? toView(value) : value;
  return displayValue === undefined || displayValue === null
    ? "—"
    : String(displayValue);
}

function findEngineDefinition(
  getDefinition: (id: string) => EngineDefinition,
  engineId: string
): Partial<EngineDefinition> | undefined {
  try {
    return getDefinition(engineId);
  } catch {
    return undefined;
  }
}

function TelemetrySection(props: FlowProps<{ title: string }>) {
  return (
    <section class="py-2.5 first:pt-0 last:pb-0">
      <h3 class="text-section-header text-on-surface-variant mb-1.5 uppercase">
        {props.title}
      </h3>
      {props.children}
    </section>
  );
}

function TelemetryRow(props: FlowProps<{ label: string }>) {
  return (
    <div class="flex items-baseline justify-between gap-4">
      <dt class="text-token-comment shrink-0">{props.label}</dt>
      <dd class="text-on-surface min-w-0 truncate text-right tabular-nums">
        {props.children}
      </dd>
    </div>
  );
}

function EngineLanguageValue(_props: VoidProps) {
  const core = useEditor();
  return (
    <Loading
      fallback={
        <span class="capitalize">
          {latest(() => core.engine.activeLanguage())}
        </span>
      }
    >
      <Errored
        fallback={
          <span class="capitalize">{core.engine.activeLanguage()}</span>
        }
      >
        <span class="capitalize">
          {core.engine.engine()?.language ?? core.engine.activeLanguage()}
        </span>
      </Errored>
    </Loading>
  );
}

function EngineIdValue(_props: VoidProps) {
  const core = useEditor();
  return (
    <Loading
      fallback={<span>{latest(() => core.engine.activeEngineId())}</span>}
    >
      <Errored fallback={<span>{core.engine.activeEngineId()}</span>}>
        <span>
          {core.engine.engine()?.engineId ?? core.engine.activeEngineId()}
        </span>
      </Errored>
    </Loading>
  );
}

function EngineConfigRows(
  props: VoidProps<{
    engineId: string;
    params: Record<string, unknown> | null;
  }>
) {
  const core = useEditor();
  const definition = () =>
    findEngineDefinition(core.engineRegistry.getDefinition, props.engineId);
  const descriptors = () => definition()?.paramDescriptors ?? [];
  const defaultParams = () =>
    (definition()?.defaultInitParams ?? {}) as Record<string, unknown>;
  const isShowingDefaults = () => props.params === null;

  return (
    <Show
      fallback={<p class="text-token-comment">No configurable parameters.</p>}
      when={descriptors().length > 0}
    >
      <dl class="flex flex-col gap-1">
        <For each={descriptors()}>
          {(descriptor) => (
            <TelemetryRow label={descriptor.label}>
              {formatParameterValue(
                props.params?.[descriptor.key] ??
                  defaultParams()[descriptor.key],
                descriptor.toView
              )}
            </TelemetryRow>
          )}
        </For>
      </dl>
      <Show when={isShowingDefaults()}>
        <p class="text-token-comment pt-1 text-xs">
          Showing defaults while the engine is unavailable.
        </p>
      </Show>
    </Show>
  );
}

function EngineConfigurationTelemetry(_props: VoidProps) {
  const core = useEditor();

  return (
    <Errored
      fallback={
        <EngineConfigRows
          engineId={core.engine.activeEngineId()}
          params={null}
        />
      }
    >
      <Loading
        fallback={
          <EngineConfigRows
            engineId={latest(() => core.engine.activeEngineId())}
            params={null}
          />
        }
      >
        <EngineConfigRows
          engineId={
            core.engine.engine()?.engineId ?? core.engine.activeEngineId()
          }
          params={
            core.engine.activeInitParams() as Record<string, unknown> | null
          }
        />
      </Loading>
    </Errored>
  );
}

function TelemetryPanel(props: VoidProps<{ id: string }>) {
  const core = useEditor();
  const stats = () => core.output.stats();
  const totalEmitted = () => stats().retainedEntries + stats().evictedEntries;
  const hasDroppedEntries = () => stats().evictedEntries > 0;
  const cursor = () => core.session.cursorPosition();

  return (
    <section
      aria-label="Session telemetry"
      class="border-outline-variant max-h-[55dvh] overflow-y-auto overscroll-contain border-b px-3 py-2.5 text-xs select-text"
      id={props.id}
    >
      <div class="divide-outline-variant divide-y">
        <TelemetrySection title="Session">
          <dl class="flex flex-col gap-1">
            <TelemetryRow label="Project">
              {core.session.displayName()}
            </TelemetryRow>
            <TelemetryRow label="Language">
              <EngineLanguageValue />
            </TelemetryRow>
            <TelemetryRow label="Engine">
              <EngineIdValue />
            </TelemetryRow>
          </dl>
        </TelemetrySection>

        <TelemetrySection title="Execution & Output">
          <dl class="flex flex-col gap-1">
            <TelemetryRow label="Status">
              <span class="lowercase">
                <EngineStatusIndicator />
              </span>
            </TelemetryRow>
            <TelemetryRow label="In memory">
              {formatEntryCount(stats().retainedEntries, formatFullCount)}
            </TelemetryRow>
            <TelemetryRow label="Dropped">
              {formatEntryCount(stats().evictedEntries, formatFullCount)}
            </TelemetryRow>
            <TelemetryRow label="Total emitted">
              {formatEntryCount(totalEmitted(), formatFullCount)}
            </TelemetryRow>
            <TelemetryRow label="Memory">
              {formatOutputMemoryUsage(stats())}
            </TelemetryRow>
          </dl>
          <Show when={hasDroppedEntries()}>
            <p class="text-token-comment text-tooltip-meta pt-1">
              {OUTPUT_EVICTION_NOTE}
            </p>
          </Show>
        </TelemetrySection>

        <TelemetrySection title="Engine Configuration">
          <EngineConfigurationTelemetry />
        </TelemetrySection>

        <TelemetrySection title="Editor Cursor">
          <dl class="flex flex-col gap-1">
            <TelemetryRow label="Line">{cursor().line}</TelemetryRow>
            <TelemetryRow label="Column">{cursor().column}</TelemetryRow>
            <TelemetryRow label="Selection">
              {cursor().selectionLength > 0
                ? `${cursor().selectionLines}l, ${cursor().selectionLength}c`
                : "None"}
            </TelemetryRow>
          </dl>
        </TelemetrySection>
      </div>
    </section>
  );
}

interface MobileContextBarProps {
  isExpanded: boolean;
  onToggle: () => void;
  toggleRef?: (el: HTMLButtonElement) => void;
}

/**
 * Narrower read-only context strip tucked directly beneath the upper action
 * capsule in `MobileActionBar`. Displays live engine status, one active-pane
 * metric, and an expand/collapse chevron that opens full session telemetry upward.
 */
function MobileContextBar(props: VoidProps<MobileContextBarProps>) {
  const core = useEditor();
  const layout = useWorkspaceLayout();
  const panelId = createUniqueId();

  const activePaneMetric = () => {
    if (layout.activePane() === "console") {
      return formatCompactOutputSummary(core.output.stats());
    }
    return formatCursorSummary(core.session.cursorPosition());
  };

  return (
    <div class="border-outline-variant bg-surface-variant text-on-surface-variant pointer-events-auto -mt-px w-11/12 max-w-104 rounded-b-xl border border-t-0 font-sans text-xs select-none">
      <Show when={props.isExpanded}>
        <TelemetryPanel id={panelId} />
      </Show>
      <div class="flex min-h-8 items-center justify-between gap-2 px-2.5 py-1">
        <div class="min-w-0 shrink-0 lowercase">
          <EngineStatusIndicator />
        </div>
        <span
          aria-live="off"
          class="text-on-surface min-w-0 truncate tabular-nums"
        >
          {activePaneMetric()}
        </span>
        <button
          aria-controls={panelId}
          aria-expanded={props.isExpanded ? "true" : "false"}
          aria-label={
            props.isExpanded
              ? "Collapse session telemetry"
              : "Expand session telemetry"
          }
          class="focus-visible:border-ring focus-visible:ring-ring/50 text-on-surface-variant hover:bg-surface hover:text-on-surface flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-3"
          onClick={() => props.onToggle()}
          ref={props.toggleRef}
          type="button"
        >
          <Icon
            class={cn(
              "transition-transform duration-150",
              props.isExpanded && "rotate-180"
            )}
            icon={ChevronUp}
            size={14}
          />
        </button>
      </div>
    </div>
  );
}

export { MobileContextBar };
