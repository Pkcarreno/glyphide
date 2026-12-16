import type {
  CDPSession,
  ConsoleMessage,
  Page,
  Request,
  Response,
} from "@playwright/test";

export const RUN_BUTTON_NAME = /^Run$/iu;
export const STOP_BUTTON_NAME = /^Stop$/iu;

interface BrowserErrorLog {
  consoleErrors: string[];
  failedRequests: string[];
  httpErrors: string[];
  pageErrors: string[];
}

export interface PerfSnapshot {
  cls: number;
  lcpMs: number;
  loafCount: number;
  loafTotalBlockingMs: number;
  maxEventDurationMs: number;
}

export interface GlyphideMeasure {
  duration: number;
  name: string;
}

interface GlyphidePerfWindow {
  getSnapshot: () => PerfSnapshot;
  reset: () => void;
}

declare global {
  interface Window {
    __glyphidePerf?: GlyphidePerfWindow;
  }
}

export interface ErrorGuardHandle {
  detach: () => void;
  getSnapshot: () => BrowserErrorLog;
  reset: () => void;
}

export function attachStrictErrorGuards(page: Page): ErrorGuardHandle {
  const errors: BrowserErrorLog = {
    consoleErrors: [],
    failedRequests: [],
    httpErrors: [],
    pageErrors: [],
  };

  const onPageError = (error: Error) => {
    errors.pageErrors.push(error.stack ?? error.message);
  };

  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === "error") {
      errors.consoleErrors.push(message.text());
    }
  };

  const onRequestFailed = (request: Request) => {
    const failure = request.failure()?.errorText ?? "unknown failure";
    errors.failedRequests.push(
      `${request.method()} ${request.url()} (${failure})`
    );
  };

  const onResponse = (response: Response) => {
    if (response.status() >= 400) {
      errors.httpErrors.push(`${response.status()} ${response.url()}`);
    }
  };

  page.on("pageerror", onPageError);
  page.on("console", onConsole);
  page.on("requestfailed", onRequestFailed);
  page.on("response", onResponse);

  return {
    detach: () => {
      page.off("pageerror", onPageError);
      page.off("console", onConsole);
      page.off("requestfailed", onRequestFailed);
      page.off("response", onResponse);
    },
    getSnapshot: () => ({
      consoleErrors: [...errors.consoleErrors],
      failedRequests: [...errors.failedRequests],
      httpErrors: [...errors.httpErrors],
      pageErrors: [...errors.pageErrors],
    }),
    reset: () => {
      errors.consoleErrors.length = 0;
      errors.failedRequests.length = 0;
      errors.httpErrors.length = 0;
      errors.pageErrors.length = 0;
    },
  };
}

export async function disableAutoRun(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window.location.origin !== "null") {
      localStorage.setItem(
        "glyphide:settings",
        JSON.stringify({ isAutoRunEnabled: false })
      );
    }
  });
}

export async function installPerfObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state: PerfSnapshot = {
      cls: 0,
      lcpMs: 0,
      loafCount: 0,
      loafTotalBlockingMs: 0,
      maxEventDurationMs: 0,
    };

    if (typeof PerformanceObserver !== "undefined") {
      const supported = PerformanceObserver.supportedEntryTypes ?? [];

      if (supported.includes("largest-contentful-paint")) {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries.at(-1);
          if (last) {
            state.lcpMs = last.startTime;
          }
        }).observe({ buffered: true, type: "largest-contentful-paint" });
      }

      if (supported.includes("layout-shift")) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & {
              hadRecentInput?: boolean;
              value?: number;
            };
            if (!shift.hadRecentInput && typeof shift.value === "number") {
              state.cls += shift.value;
            }
          }
        }).observe({ buffered: true, type: "layout-shift" });
      }

      if (supported.includes("event")) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const eventEntry = entry as PerformanceEntry & {
              interactionId?: number;
            };
            const isInput =
              eventEntry.name === "keydown" ||
              eventEntry.name === "keyup" ||
              eventEntry.name === "input" ||
              eventEntry.name === "beforeinput" ||
              (typeof eventEntry.interactionId === "number" &&
                eventEntry.interactionId > 0);
            if (isInput && eventEntry.duration > state.maxEventDurationMs) {
              state.maxEventDurationMs = eventEntry.duration;
            }
          }
        }).observe({
          buffered: true,
          durationThreshold: 16,
          type: "event",
        } as PerformanceObserverInit);
      }

      if (supported.includes("long-animation-frame")) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const loaf = entry as PerformanceEntry & {
              blockingDuration?: number;
            };
            state.loafCount += 1;
            state.loafTotalBlockingMs += loaf.blockingDuration ?? 0;
          }
        }).observe({ buffered: true, type: "long-animation-frame" });
      }
    }

    window.__glyphidePerf = {
      getSnapshot: () => ({ ...state }),
      reset: () => {
        state.cls = 0;
        state.loafCount = 0;
        state.loafTotalBlockingMs = 0;
        state.maxEventDurationMs = 0;
      },
    };
  });
}

export async function readPerfSnapshot(page: Page): Promise<PerfSnapshot> {
  return await page.evaluate(() => {
    if (!window.__glyphidePerf) {
      return {
        cls: 0,
        lcpMs: 0,
        loafCount: 0,
        loafTotalBlockingMs: 0,
        maxEventDurationMs: 0,
      };
    }
    return window.__glyphidePerf.getSnapshot();
  });
}

export async function resetPerfMetrics(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__glyphidePerf?.reset();
    performance.clearMarks();
    performance.clearMeasures();
  });
}

export async function readGlyphideMeasures(
  page: Page
): Promise<GlyphideMeasure[]> {
  return await page.evaluate(() =>
    performance
      .getEntriesByType("measure")
      .filter((entry) => entry.name.startsWith("glyphide:"))
      .map((entry) => ({ duration: entry.duration, name: entry.name }))
  );
}

export function getOutputSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Output" }),
  });
}

export async function waitForEngineReady(page: Page): Promise<void> {
  await page
    .locator("footer")
    .getByText("ready", { exact: true })
    .waitFor({ state: "visible", timeout: 25_000 });
  await page
    .locator('header button:has-text("Run"):not([disabled])')
    .waitFor({ state: "visible", timeout: 25_000 });
}

export async function replaceEditorCode(
  page: Page,
  code: string
): Promise<void> {
  const editorContent = page.locator(".cm-content").first();
  await editorContent.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText(code);
}

export async function clickRunAndWait(page: Page): Promise<void> {
  await page.getByRole("button", { name: RUN_BUTTON_NAME }).click();
  await waitForEngineReady(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolveFrame) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolveFrame())
        );
      })
  );
}

export async function clickClearOutput(page: Page): Promise<void> {
  // Dismiss header button focus/hover tooltips before clicking Clear underneath.
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  });
  await page.getByRole("button", { name: "Clear" }).click();
}

export async function switchToMicroPython(page: Page): Promise<void> {
  await page.locator("footer").getByRole("button", { name: "quickjs" }).click();
  await page
    .getByRole("dialog")
    .getByText("MicroPython Engine - Python")
    .click();
  await page
    .locator("footer")
    .getByRole("button", { name: "micropython" })
    .waitFor({ state: "visible", timeout: 25_000 });
  await waitForEngineReady(page);
  await getOutputSection(page)
    .getByText("Engine ready.")
    .waitFor({ state: "visible", timeout: 25_000 });
}

export interface CdpMemoryMetrics {
  domNodes: number;
  eventListeners: number;
  jsHeapUsedBytes: number;
}

export async function sampleCdpMemory(
  cdp: CDPSession
): Promise<CdpMemoryMetrics> {
  await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const byName = new Map(metrics.map((metric) => [metric.name, metric.value]));
  return {
    domNodes: byName.get("Nodes") ?? 0,
    eventListeners: byName.get("JSEventListeners") ?? 0,
    jsHeapUsedBytes: byName.get("JSHeapUsedSize") ?? 0,
  };
}
