import type { VoidProps } from "solid-js";
import { For, Show } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import { cn } from "../../helpers/cn.ts";
import { Toast } from "../molecules/Toast.tsx";

/**
 * Global container for active toast notifications.
 * Manages the layout and positioning of the toast stack.
 */
export function Toaster(_props: VoidProps) {
  const core = useEditor();

  function handleClose(id: string) {
    core.notifications.dismissToast(id);
  }

  const activeNotifications = () => core.notifications.activeToasts();
  const hasActiveToasts = () => activeNotifications().length > 0;

  return (
    // Keep the idle live region out of fixed positioning and offset active toasts
    // from viewport edges so iOS Safari fixedContainerEdges does not lock solid scroll pockets.
    <div
      aria-live="assertive"
      class={cn(
        hasActiveToasts()
          ? "pointer-events-none fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] right-[calc(env(safe-area-inset-right,0px)+1rem)] left-[calc(env(safe-area-inset-left,0px)+1rem)] z-50 flex flex-col items-center justify-start md:top-auto md:right-6 md:bottom-14 md:left-auto md:w-full md:max-w-sm md:items-end md:justify-end"
          : "sr-only"
      )}
    >
      <Show when={hasActiveToasts()}>
        <div class="flex w-full flex-col items-center justify-start md:items-end md:justify-end">
          <For each={activeNotifications()}>
            {(notification) => (
              <Toast notification={notification} onClose={handleClose} />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
