import type { Accessor } from "solid-js";
import { createSignal, onCleanup } from "solid-js";

const DESKTOP_BREAKPOINT_PX = 768;
const PLAIN_PX_PATTERN = /^\d+(?:\.\d+)?px$/u;

/**
 * Fallback base clearance in pixels for the mobile floating action dock when
 * `--mobile-dock-clearance` cannot be resolved to a computed pixel value.
 */
const MOBILE_DOCK_CLEARANCE_PX = 120;

function isBelowDesktopBreakpoint(): boolean {
  return (
    typeof window !== "undefined" && window.innerWidth < DESKTOP_BREAKPOINT_PX
  );
}

/**
 * Tracks whether the viewport width is below the desktop `768px` breakpoint.
 */
export function createIsMobileViewport(): Accessor<boolean> {
  const [isMobile, setIsMobile] = createSignal(isBelowDesktopBreakpoint());

  if (typeof window !== "undefined") {
    const handleResize = () => {
      setIsMobile(isBelowDesktopBreakpoint());
    };
    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`)
        : null;

    window.addEventListener("resize", handleResize);
    if (
      mediaQuery &&
      typeof mediaQuery.addEventListener === "function" &&
      typeof mediaQuery.removeEventListener === "function"
    ) {
      mediaQuery.addEventListener("change", handleResize);
    }

    onCleanup(() => {
      window.removeEventListener("resize", handleResize);
      if (mediaQuery && typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handleResize);
      }
    });
  }

  return isMobile;
}

/**
 * Resolves the active `--mobile-dock-clearance` CSS token to pixels.
 * Reads computed `paddingBottom` from `element` when available, then falls back
 * to the root custom property (resolving `calc()`/`env()` via a temporary probe
 * in real browsers), and finally to `MOBILE_DOCK_CLEARANCE_PX`.
 */
export function readMobileDockClearancePx(element?: Element | null): number {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return MOBILE_DOCK_CLEARANCE_PX;
  }

  if (element) {
    const paddingBottom = Number.parseFloat(
      getComputedStyle(element).paddingBottom
    );
    if (
      Number.isFinite(paddingBottom) &&
      paddingBottom >= MOBILE_DOCK_CLEARANCE_PX
    ) {
      return paddingBottom;
    }
  }

  const rootToken = getComputedStyle(document.documentElement)
    .getPropertyValue("--mobile-dock-clearance")
    .trim();

  if (PLAIN_PX_PATTERN.test(rootToken)) {
    const parsed = Number.parseFloat(rootToken);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  if (rootToken && document.body) {
    const probe = document.createElement("div");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.paddingBottom = "var(--mobile-dock-clearance)";
    document.body.appendChild(probe);
    try {
      const measured = Number.parseFloat(getComputedStyle(probe).paddingBottom);
      if (Number.isFinite(measured) && measured >= MOBILE_DOCK_CLEARANCE_PX) {
        return measured;
      }
    } finally {
      probe.remove();
    }
  }

  return MOBILE_DOCK_CLEARANCE_PX;
}
