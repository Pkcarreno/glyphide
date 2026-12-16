let markSequence = 0;

const noopEndSpan = (): void => {
  // No-op when User Timing API is unavailable.
};

/**
 * Starts a named User Timing span and returns an idempotent callback
 * that records the matching `PerformanceMeasure`.
 */
export function startPerfSpan(name: string): () => void {
  if (
    typeof performance === "undefined" ||
    typeof performance.mark !== "function" ||
    typeof performance.measure !== "function"
  ) {
    return noopEndSpan;
  }

  markSequence += 1;
  const startMark = `${name}:start:${markSequence}`;
  let isEnded = false;

  try {
    performance.mark(startMark);
  } catch {
    return noopEndSpan;
  }

  return () => {
    if (isEnded) {
      return;
    }
    isEnded = true;
    try {
      performance.measure(name, startMark);
      if (typeof performance.clearMarks === "function") {
        performance.clearMarks(startMark);
      }
    } catch {
      // Ignore errors if timing buffers were cleared while the span was active.
    }
  };
}
