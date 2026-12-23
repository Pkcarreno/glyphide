import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  attachStrictErrorGuards,
  clickClearOutput,
  clickRunAndWait,
  disableAutoRun,
  getOutputSection,
  RUN_BUTTON_NAME,
  replaceEditorCode,
  STOP_BUTTON_NAME,
  switchToMicroPython,
  waitForEngineReady,
} from "./helpers.ts";

const it = test;
const SHARE_CODE_PARAM_REGEX = /code=/u;

interface ReplaceStateTrackerWindow {
  __replaceStateCount?: number;
}

async function readReplaceStateCount(page: Page): Promise<number> {
  return await page.evaluate(
    () =>
      (window as unknown as ReplaceStateTrackerWindow).__replaceStateCount ?? 0
  );
}

test.describe("Glyphide real-browser smoke and error gates", () => {
  it("cold load, warm reload, and default QuickJS execution succeed with zero browser errors", async ({
    page,
  }) => {
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    await page.reload();
    await waitForEngineReady(page);

    await clickRunAndWait(page);
    await expect(
      getOutputSection(page).getByText("Circular Object:", { exact: false })
    ).toBeVisible();
    await expect(
      getOutputSection(page).getByText("setTimeout:", { exact: false })
    ).toBeVisible();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("interrupts QuickJS infinite loop and recovers for subsequent execution", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    await clickClearOutput(page);
    await replaceEditorCode(page, "while (true) {}");
    await page.getByRole("button", { name: RUN_BUTTON_NAME }).click();

    const stopButton = page.getByRole("button", { name: STOP_BUTTON_NAME });
    await expect(stopButton).toBeVisible({ timeout: 10_000 });
    await stopButton.click();

    await expect(
      getOutputSection(page).getByText("Execution interrupted")
    ).toBeVisible({ timeout: 15_000 });

    await clickClearOutput(page);
    await replaceEditorCode(page, 'console.log("RECOVERED_OK");');
    await clickRunAndWait(page);

    await expect(
      getOutputSection(page).getByText("RECOVERED_OK")
    ).toBeVisible();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("awaits setTimeout output and interrupts endless setInterval via Stop button", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    await clickClearOutput(page);
    await replaceEditorCode(
      page,
      'setTimeout(() => console.log("E2E_TIMER_OK"), 60);'
    );
    await clickRunAndWait(page);

    await expect(
      getOutputSection(page).getByText("E2E_TIMER_OK")
    ).toBeVisible();

    await clickClearOutput(page);
    await replaceEditorCode(
      page,
      'setInterval(() => console.log("E2E_INTERVAL_TICK"), 50);'
    );
    await page.getByRole("button", { name: RUN_BUTTON_NAME }).click();

    const stopButton = page.getByRole("button", { name: STOP_BUTTON_NAME });
    await expect(stopButton).toBeVisible({ timeout: 10_000 });
    await expect(
      getOutputSection(page).getByText("E2E_INTERVAL_TICK").first()
    ).toBeVisible({ timeout: 10_000 });
    await stopButton.click();

    await expect(
      getOutputSection(page).getByText("Execution interrupted")
    ).toBeVisible({ timeout: 15_000 });

    await clickClearOutput(page);
    await replaceEditorCode(page, 'console.log("E2E_AFTER_INTERVAL_OK");');
    await clickRunAndWait(page);

    await expect(
      getOutputSection(page).getByText("E2E_AFTER_INTERVAL_OK")
    ).toBeVisible();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("switches to MicroPython and executes Python code", async ({ page }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    await switchToMicroPython(page);
    await clickClearOutput(page);
    await replaceEditorCode(page, 'print("PY_E2E_OK")');
    await clickRunAndWait(page);

    await expect(getOutputSection(page).getByText("PY_E2E_OK")).toBeVisible();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("handles typing in a 50 KB buffer without runtime errors or history throttling and flushes on share and navigation", async ({
    page,
  }) => {
    await disableAutoRun(page);
    await page.addInitScript(() => {
      const replaceStateTracker =
        window as unknown as ReplaceStateTrackerWindow;
      replaceStateTracker.__replaceStateCount = 0;
      const originalReplaceState = window.history.replaceState;
      window.history.replaceState = function (...args) {
        replaceStateTracker.__replaceStateCount =
          (replaceStateTracker.__replaceStateCount ?? 0) + 1;
        return originalReplaceState.apply(this, args);
      };
    });
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    const largeBuffer = Array.from(
      { length: 1000 },
      (_, index) => `// line ${index} padding-for-50kb-buffer-evaluation`
    ).join("\n");
    await replaceEditorCode(page, largeBuffer);
    await page.waitForFunction(() => window.location.search.includes("code="));

    await page.evaluate(() => {
      (window as unknown as ReplaceStateTrackerWindow).__replaceStateCount = 0;
    });

    await page.keyboard.type("\nconst typingProbe = 42;", { delay: 10 });
    expect(await readReplaceStateCount(page)).toBe(0);

    // Blurring the editor immediately flushes pending URL persistence.
    await page.locator(".cm-content").first().blur();
    expect(await readReplaceStateCount(page)).toBe(1);

    // Clicking Share immediately flushes pending URL persistence before the debounce expires.
    await page.locator(".cm-line").last().click();
    await page.keyboard.press("End");
    await page.keyboard.type("\nconst flushOnShare = 1;", { delay: 10 });
    expect(await readReplaceStateCount(page)).toBe(1);

    await page.getByRole("button", { name: "Share workspace" }).click();
    const shareInput = page.locator("#share-link-input");
    await expect(shareInput).toBeVisible();
    await expect(shareInput).toHaveValue(SHARE_CODE_PARAM_REGEX);
    expect(await readReplaceStateCount(page)).toBe(2);

    await page.getByRole("button", { name: "Close share dialog" }).click();
    await expect(shareInput).toBeHidden();

    // Typing and immediately navigating away must flush the final edit before leaving.
    await page.locator(".cm-line").last().click();
    await page.keyboard.press("End");
    await page.keyboard.type("\nconst flushOnNav = 99;", { delay: 10 });
    await page.goto("about:blank", { waitUntil: "load" });
    await page.goBack({ waitUntil: "load" });

    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { exact: true, name: "Trust" })
      .click();
    await waitForEngineReady(page);
    await page.locator(".cm-scroller").evaluate((scroller) => {
      scroller.scrollTop = scroller.scrollHeight;
    });
    await expect(page.locator(".cm-content").first()).toContainText(
      "const flushOnNav = 99;"
    );

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("handles 2,000-line console flood and clears cleanly", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    await clickClearOutput(page);
    await replaceEditorCode(
      page,
      'for (let i = 0; i < 2000; i += 1) { console.log("flood-" + i); }'
    );
    await clickRunAndWait(page);

    await expect(
      getOutputSection(page).getByText('"flood-1999"', { exact: true })
    ).toBeVisible();

    await clickClearOutput(page);
    await expect(
      getOutputSection(page).getByText('"flood-1999"', { exact: true })
    ).toBeHidden();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });

  it("allows clicking Clear while Run tooltip is open on focus and keeps header dropdown interactive", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);
    await expect(
      getOutputSection(page).getByText("Engine ready.")
    ).toBeVisible();

    await page.getByRole("button", { name: RUN_BUTTON_NAME }).focus();
    await expect(page.getByRole("tooltip")).toBeVisible();

    await clickClearOutput(page);
    await expect(
      getOutputSection(page).getByText("Engine ready.")
    ).toBeHidden();

    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.getByRole("menuitem", { name: "Open File" }).click();
    await expect(
      page.getByRole("dialog").getByText("Load Project from File")
    ).toBeVisible();

    const snapshot = errors.getSnapshot();
    errors.detach();
    expect(snapshot).toEqual({
      consoleErrors: [],
      failedRequests: [],
      httpErrors: [],
      pageErrors: [],
    });
  });
});
