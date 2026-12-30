import type { Accessor } from "solid-js";
import { createSignal, onCleanup } from "solid-js";

const VIRTUAL_KEYBOARD_HEIGHT_THRESHOLD_PX = 150;

function readVirtualKeyboardOpen(): boolean {
  if (typeof window === "undefined" || !window.visualViewport) {
    return false;
  }
  const rawScale = window.visualViewport.scale;
  const scale =
    typeof rawScale === "number" && Number.isFinite(rawScale) && rawScale > 0
      ? rawScale
      : 1;
  const unzoomedHeight = window.visualViewport.height * scale;
  return (
    window.innerHeight - unzoomedHeight > VIRTUAL_KEYBOARD_HEIGHT_THRESHOLD_PX
  );
}

/**
 * Tracks whether the virtual keyboard is open by comparing `window.innerHeight`
 * with `window.visualViewport.height` normalized by `window.visualViewport.scale`
 * so pinch-to-zoom does not report as an open keyboard. Returns `true` when the
 * unzoomed visual viewport shrinks by more than 150px below the layout viewport height.
 */
export function createVirtualKeyboardOpen(): Accessor<boolean> {
  const [isOpen, setIsOpen] = createSignal(readVirtualKeyboardOpen());

  if (typeof window !== "undefined") {
    const viewport = window.visualViewport;
    if (viewport) {
      const handleResize = () => {
        setIsOpen(readVirtualKeyboardOpen());
      };

      viewport.addEventListener("resize", handleResize);
      window.addEventListener("resize", handleResize);
      onCleanup(() => {
        viewport.removeEventListener("resize", handleResize);
        window.removeEventListener("resize", handleResize);
      });
    }
  }

  return isOpen;
}
