import type { VoidProps } from "solid-js";
import {
  createEffect,
  createSignal,
  Errored,
  isPending,
  Loading,
  merge,
  Show,
} from "solid-js";
import { useEditor } from "../../core/context.tsx";

type EngineStatus = "blocked" | "error" | "initializing" | "ready" | "running";

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function StatusDisplay(
  rawProps: VoidProps<{
    isDirty?: boolean;
    isSpinning?: boolean;
    status: EngineStatus;
  }>
) {
  const props = merge({ isDirty: false, isSpinning: false }, rawProps);
  const [frame, setFrame] = createSignal(0);

  createEffect(
    () => props.isSpinning,
    (isActive) => {
      if (isActive) {
        const timer = setInterval(
          () => setFrame((current) => (current + 1) % BRAILLE_FRAMES.length),
          80
        );
        return () => clearInterval(timer);
      }
    }
  );

  return (
    <span class="inline-flex items-center gap-1.5">
      <span>{props.status}</span>
      <Show when={props.isSpinning}>
        <span aria-hidden="true" class="w-3 text-center">
          {BRAILLE_FRAMES[frame()]}
        </span>
      </Show>
      <Show when={props.isDirty}>
        <span class="bg-log-warn/20 text-tooltip-shortcut text-log-warn rounded-sm px-1 font-bold tracking-wider whitespace-nowrap uppercase">
          Execution Stale
        </span>
      </Show>
    </span>
  );
}

function EngineInitializingStatus(_props: VoidProps) {
  const core = useEditor();
  return (
    <StatusDisplay
      isDirty={core.engine.isDirty()}
      isSpinning={true}
      status="initializing"
    />
  );
}

function EngineResolvedStatus(_props: VoidProps) {
  const core = useEditor();
  const isEnginePending = () => isPending(() => core.engine.engine());
  const isRunPending = () =>
    isPending(() => core.commands.runState()) ||
    isPending(() => core.engine.executionState()) ||
    core.engine.isRunning();

  const status = (): EngineStatus => {
    if (isRunPending()) {
      return "running";
    }
    return core.engine.engine() === null ? "blocked" : "ready";
  };

  return (
    <Show
      fallback={<EngineInitializingStatus />}
      when={isRunPending() || !isEnginePending()}
    >
      <StatusDisplay
        isDirty={core.engine.isDirty()}
        isSpinning={isRunPending()}
        status={status()}
      />
    </Show>
  );
}

/**
 * Live status indicator for the active engine, shared between desktop
 * `StatusBar` and mobile `MobileContextBar`. Displays `initializing`, `ready`,
 * `running`, `blocked`, or `error`, plus an `Execution Stale` badge when dirty.
 */
function EngineStatusIndicator(_props: VoidProps) {
  const core = useEditor();
  return (
    <Loading fallback={<EngineInitializingStatus />}>
      <Errored
        fallback={
          <StatusDisplay
            isDirty={core.engine.isDirty()}
            isSpinning={false}
            status="error"
          />
        }
      >
        <EngineResolvedStatus />
      </Errored>
    </Loading>
  );
}

/** @public */
export { EngineStatusIndicator };
