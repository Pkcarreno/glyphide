import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { ErrorGuardHandle } from "./helpers.ts";
import {
  attachStrictErrorGuards,
  disableAutoRun,
  getOutputSection,
  RUN_BUTTON_NAME,
} from "./helpers.ts";

const it = test;

test.use({ viewport: { height: 844, width: 390 } });

function expectZeroBrowserErrors(errors: ErrorGuardHandle): void {
  const snapshot = errors.getSnapshot();
  errors.detach();
  expect(snapshot).toEqual({
    consoleErrors: [],
    failedRequests: [],
    httpErrors: [],
    pageErrors: [],
  });
}

function getMobileActionBar(page: Page) {
  return page.getByRole("navigation", { name: "Workspace actions" });
}

async function waitForMobileEngineReady(page: Page): Promise<void> {
  const mobileBar = getMobileActionBar(page);
  await mobileBar
    .getByText("ready", { exact: true })
    .waitFor({ state: "visible", timeout: 25_000 });
  await mobileBar
    .getByRole("button", { name: RUN_BUTTON_NAME })
    .waitFor({ state: "visible", timeout: 25_000 });
}

async function replaceMobileEditorCode(
  page: Page,
  code: string
): Promise<void> {
  // Click the top line so the target never lands behind the bottom action bar.
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText(code);
}

test.describe("Glyphide mobile workspace smoke tests (390x844)", () => {
  it("supports single-pane toggling, auto-switching Run, expandable session telemetry, and clearing output on 390x844 with zero errors", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForMobileEngineReady(page);

    const mobileBar = getMobileActionBar(page);
    const editorContent = page.locator(".cm-content").first();
    const outputSection = getOutputSection(page);

    await expect(page.locator("header")).toBeHidden();
    await expect(page.locator("footer")).toBeHidden();
    await expect(mobileBar).toBeVisible();
    await expect(editorContent).toBeVisible();
    await expect(outputSection).toBeHidden();

    await mobileBar.getByRole("button", { name: "Switch to Output" }).click();
    await expect(outputSection).toBeVisible();
    await expect(outputSection.getByText("Engine ready.")).toBeVisible();
    await expect(editorContent).toBeHidden();

    await mobileBar.getByRole("button", { name: "Switch to Code" }).click();
    await expect(editorContent).toBeVisible();
    await expect(outputSection).toBeHidden();

    await replaceMobileEditorCode(page, 'console.log("MOBILE_E2E_OK");');
    await mobileBar.getByRole("button", { name: RUN_BUTTON_NAME }).click();
    await expect(outputSection).toBeVisible();
    await expect(editorContent).toBeHidden();
    await expect(outputSection.getByText("MOBILE_E2E_OK")).toBeVisible();
    await waitForMobileEngineReady(page);

    const expandButton = mobileBar.getByRole("button", {
      name: "Expand session telemetry",
    });
    await expect(expandButton).toHaveAttribute("aria-expanded", "false");
    await expandButton.click();

    const collapseButton = mobileBar.getByRole("button", {
      name: "Collapse session telemetry",
    });
    await expect(collapseButton).toHaveAttribute("aria-expanded", "true");
    const telemetryRegion = mobileBar.getByRole("region", {
      name: "Session telemetry",
    });
    await expect(telemetryRegion).toBeVisible();
    await expect(telemetryRegion.getByText("In memory")).toBeVisible();
    await expect(telemetryRegion.getByText("quickjs")).toBeVisible();

    await collapseButton.click();
    await expect(telemetryRegion).toBeHidden();
    await expect(expandButton).toHaveAttribute("aria-expanded", "false");

    const clearButton = mobileBar.getByRole("button", { name: "Clear output" });
    await clearButton.click();
    await expect(outputSection.getByText("MOBILE_E2E_OK")).toBeHidden();
    await expect(clearButton).toBeHidden();

    expectZeroBrowserErrors(errors);
  });

  it("keeps MobileActionBar visible when focusing and selecting editor text without a virtual keyboard shrink", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForMobileEngineReady(page);

    const mobileBar = getMobileActionBar(page);
    await page.locator(".cm-line").first().click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("const stillVisible = true;");

    await expect(mobileBar).toBeVisible();

    expectZeroBrowserErrors(errors);
  });

  it("scrolls the document in both Code and Output and clears the floating dock with zero overlap on 390x844", async ({
    page,
  }) => {
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto("/");
    await waitForMobileEngineReady(page);

    const mobileBar = getMobileActionBar(page);
    const outputSection = getOutputSection(page);

    const longScript = Array.from(
      { length: 80 },
      (_, index) => `console.log("MOBILE_LINE_${index + 1}");`
    ).join("\n");
    await replaceMobileEditorCode(page, longScript);

    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);

    const dockBoxInCode = await mobileBar.boundingBox();
    const lastCodeLineBox = await page.locator(".cm-line").last().boundingBox();
    expect(dockBoxInCode).not.toBeNull();
    expect(lastCodeLineBox).not.toBeNull();
    if (!(dockBoxInCode && lastCodeLineBox)) {
      throw new Error("Expected bounding boxes for dock and final code line");
    }
    expect(lastCodeLineBox.y + lastCodeLineBox.height).toBeLessThanOrEqual(
      dockBoxInCode.y
    );

    await mobileBar.getByRole("button", { name: RUN_BUTTON_NAME }).click();
    await expect(outputSection).toBeVisible();
    await expect(
      outputSection.locator('[data-scroll-mode="window"]')
    ).toBeVisible();
    const lastOutputRow = outputSection.getByText('"MOBILE_LINE_80"', {
      exact: true,
    });
    await expect(lastOutputRow).toBeVisible();
    await waitForMobileEngineReady(page);

    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);

    const dockBoxInOutput = await mobileBar.boundingBox();
    const lastOutputRowBox = await lastOutputRow.boundingBox();
    expect(dockBoxInOutput).not.toBeNull();
    expect(lastOutputRowBox).not.toBeNull();
    if (!(dockBoxInOutput && lastOutputRowBox)) {
      throw new Error("Expected bounding boxes for dock and final output row");
    }
    expect(lastOutputRowBox.y + lastOutputRowBox.height).toBeLessThanOrEqual(
      dockBoxInOutput.y
    );

    expectZeroBrowserErrors(errors);
  });
});
