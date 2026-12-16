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

  it("handles typing in a 50 KB buffer without runtime errors", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForEngineReady(page);

    const largeBuffer = Array.from(
      { length: 1000 },
      (_, index) => `// line ${index} padding-for-50kb-buffer-evaluation`
    ).join("\n");
    await replaceEditorCode(page, largeBuffer);
    await page.keyboard.type("\nconst typingProbe = 42;", { delay: 10 });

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
      getOutputSection(page).getByText('"flood-0"', { exact: true })
    ).toBeVisible();

    await clickClearOutput(page);
    await expect(
      getOutputSection(page).getByText('"flood-0"', { exact: true })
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
});
