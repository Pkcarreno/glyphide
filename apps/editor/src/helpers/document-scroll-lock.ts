let activeLockCount = 0;
let previousHtmlOverflow = "";
let previousBodyOverflow = "";

/**
 * Acquires a reference-counted scroll lock on the document root and body
 * without applying fixed positioning or mutating `window.scrollY`.
 * Returns an idempotent release function.
 */
export function acquireDocumentScrollLock(): () => void {
  if (typeof document === "undefined") {
    return () => {
      // No-op in non-DOM environments.
    };
  }

  if (activeLockCount === 0) {
    previousHtmlOverflow = document.documentElement.style.overflow;
    previousBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
  }

  activeLockCount += 1;
  let isReleased = false;

  return () => {
    if (isReleased) {
      return;
    }
    isReleased = true;
    activeLockCount = Math.max(0, activeLockCount - 1);

    if (activeLockCount === 0) {
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
      previousHtmlOverflow = "";
      previousBodyOverflow = "";
    }
  };
}
