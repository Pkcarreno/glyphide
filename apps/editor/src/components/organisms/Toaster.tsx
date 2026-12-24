import type { VoidProps } from "solid-js";
import { For } from "solid-js";
import { useEditor } from "../../core/context.tsx";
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

  return (
    <div
      aria-live="assertive"
      class="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-start px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-6 md:items-end md:justify-end md:px-6 md:pt-6 md:pb-14"
    >
      <div class="flex w-full flex-col items-center justify-start md:items-end md:justify-end">
        <For each={activeNotifications()}>
          {(notification) => (
            <Toast notification={notification} onClose={handleClose} />
          )}
        </For>
      </div>
    </div>
  );
}
