import ChevronUp from "lucide-solid/icons/chevron-up";
import type { FlowProps, VoidProps } from "solid-js";
import {
  createEffect,
  createSignal,
  createUniqueId,
  Errored,
  For,
  Loading,
  latest,
  Show,
  untrack,
} from "solid-js";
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

const EXIT_DURATION_MS = 150;

/**
 * Thin read-only context strip tucked directly beneath the upper action
 * capsule in `MobileActionBar`. The whole strip is one toggle that shows live
 * engine status and one active-pane metric, and opens session telemetry upward.
 */
function MobileContextBar(props: VoidProps<MobileContextBarProps>) {
  const core = useEditor();
  const layout = useWorkspaceLayout();
  const panelId = createUniqueId();
  const [isPanelMounted, setIsPanelMounted] = createSignal(
    untrack(() => props.isExpanded)
  );
  const shouldRenderPanel = () => props.isExpanded || isPanelMounted();

  createEffect(
    () => props.isExpanded,
    (isExpanded) => {
      if (isExpanded) {
        setIsPanelMounted(true);
        return;
      }
      if (!untrack(isPanelMounted)) {
        return;
      }
      // Fallback timer unmounts the panel when reduced motion suppresses transitionend.
      const timer = setTimeout(
        () => setIsPanelMounted(false),
        EXIT_DURATION_MS + 30
      );
      return () => clearTimeout(timer);
    }
  );

  const activePaneMetric = () => {
    if (layout.activePane() === "console") {
      return formatCompactOutputSummary(core.output.stats());
    }
    return formatCursorSummary(core.session.cursorPosition());
  };

  return (
    <div class="border-outline-variant bg-surface-variant text-on-surface-variant pointer-events-auto -mt-px w-11/12 max-w-104 rounded-b-xl border border-t-0 font-sans text-xs select-none">
      {/* Animating grid rows from 0fr to 1fr reveals the panel at its natural height without measuring it. */}
      <div
        aria-hidden={props.isExpanded ? undefined : "true"}
        class={cn(
          "ease-out-strong grid transition-[grid-template-rows,opacity] motion-reduce:transition-none",
          props.isExpanded
            ? "grid-rows-[1fr] opacity-100 duration-250"
            : "grid-rows-[0fr] opacity-0 duration-150"
        )}
        data-state={props.isExpanded ? "expanded" : "collapsed"}
        inert={props.isExpanded ? undefined : true}
        onTransitionEnd={(event) => {
          if (
            event.target === event.currentTarget &&
            event.propertyName === "grid-template-rows" &&
            !props.isExpanded
          ) {
            setIsPanelMounted(false);
          }
        }}
      >
        <div
          class={cn(
            "ease-out-strong min-h-0 overflow-hidden transition-transform motion-reduce:transition-none",
            props.isExpanded
              ? "translate-y-0 duration-250"
              : "translate-y-2 duration-150"
          )}
        >
          <Show when={shouldRenderPanel()}>
            <TelemetryPanel id={panelId} />
          </Show>
        </div>
      </div>
      <button
        aria-controls={panelId}
        aria-expanded={props.isExpanded ? "true" : "false"}
        aria-label={
          props.isExpanded
            ? "Collapse session telemetry"
            : "Expand session telemetry"
        }
        // The after element extends the touch area into the empty margin below the dock.
        class="focus-visible:ring-ring/50 hover:text-on-surface active:bg-surface relative flex min-h-6 w-full cursor-pointer items-center justify-between gap-2 rounded-b-xl px-2.5 py-0.5 text-left transition-colors duration-150 outline-none after:absolute after:inset-x-0 after:top-full after:h-3 focus-visible:ring-3 motion-reduce:transition-none"
        onClick={() => props.onToggle()}
        ref={props.toggleRef}
        type="button"
      >
        <span class="min-w-0 shrink-0 lowercase">
          <EngineStatusIndicator />
        </span>
        <span class="flex min-w-0 items-center gap-1.5">
          <span
            aria-live="off"
            class="text-on-surface min-w-0 truncate tabular-nums"
          >
            {activePaneMetric()}
          </span>
          <Icon
            class={cn(
              "ease-out-strong transition-transform motion-reduce:transition-none",
              props.isExpanded ? "rotate-180 duration-250" : "duration-150"
            )}
            icon={ChevronUp}
            size={12}
          />
        </span>
      </button>
    </div>
  );
}

export { MobileContextBar };
