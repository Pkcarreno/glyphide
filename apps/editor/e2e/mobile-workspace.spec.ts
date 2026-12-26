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

    const codeTab = mobileBar.getByRole("tab", { name: "Code" });
    const outputTab = mobileBar.getByRole("tab", { name: "Output" });

    await outputTab.click();
    await expect(outputTab).toHaveAttribute("aria-selected", "true");
    await expect(codeTab).toHaveAttribute("aria-selected", "false");
    await expect(outputSection).toBeVisible();
    await expect(outputSection.getByText("Engine ready.")).toBeVisible();
    await expect(editorContent).toBeHidden();

    await codeTab.click();
    await expect(codeTab).toHaveAttribute("aria-selected", "true");
    await expect(outputTab).toHaveAttribute("aria-selected", "false");
    await expect(editorContent).toBeVisible();
    await expect(outputSection).toBeHidden();

    await replaceMobileEditorCode(page, 'console.log("MOBILE_E2E_OK");');
    await mobileBar.getByRole("button", { name: RUN_BUTTON_NAME }).click();
    await expect(outputTab).toHaveAttribute("aria-selected", "true");
    await expect(codeTab).toHaveAttribute("aria-selected", "false");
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

interface BoxBounds {
  height: number;
  width: number;
  x: number;
  y: number;
}

function isBoxInsideContainer(inner: BoxBounds, outer: BoxBounds): boolean {
  return (
    inner.y >= outer.y &&
    inner.y + inner.height <= outer.y + outer.height &&
    inner.x >= outer.x &&
    inner.x + inner.width <= outer.x + outer.width
  );
}

async function isLocatorInsideBounds(
  locator: ReturnType<Page["locator"]>,
  containerBox: BoxBounds,
  dialogBox: BoxBounds
): Promise<boolean> {
  const box = await locator.boundingBox();
  return (
    box !== null &&
    isBoxInsideContainer(box, containerBox) &&
    isBoxInsideContainer(box, dialogBox)
  );
}

const MOBILE_SETTINGS_VIEWPORTS = [
  { height: 600, label: "390x600", width: 390 },
  { height: 844, label: "390x844", width: 390 },
] as const;

it.describe("Glyphide mobile Settings dialog scroll and navigation", () => {
  for (const viewportConfig of MOBILE_SETTINGS_VIEWPORTS) {
    it.describe(`viewport ${viewportConfig.label}`, () => {
      it.use({
        viewport: {
          height: viewportConfig.height,
          width: viewportConfig.width,
        },
      });

      it(`scrolls to the last option, jumps via dropdown, locks background scroll, and restores scrolling on ${viewportConfig.label} with zero errors`, async ({
        page,
      }) => {
        await disableAutoRun(page);
        const errors = attachStrictErrorGuards(page);

        await page.goto("/");
        await waitForMobileEngineReady(page);

        const longScript = Array.from(
          { length: 80 },
          (_, index) => `console.log("SETTINGS_BG_LINE_${index + 1}");`
        ).join("\n");
        await replaceMobileEditorCode(page, longScript);

        await page.evaluate(() => {
          window.scrollTo(0, 260);
        });
        await expect
          .poll(() => page.evaluate(() => window.scrollY))
          .toBeGreaterThan(0);
        const scrollYBeforeOpen = await page.evaluate(() => window.scrollY);

        const mobileBar = getMobileActionBar(page);
        await mobileBar.getByRole("button", { name: "More" }).click();
        await page
          .getByRole("menuitem", { exact: true, name: "Settings" })
          .click();

        const dialog = page.getByRole("dialog", { name: "Settings" });
        await expect(dialog).toBeVisible();
        await expect(
          dialog.getByRole("navigation", { name: "Settings sections" })
        ).toBeHidden();

        const title = dialog.getByRole("heading", {
          level: 2,
          name: "Settings",
        });
        const sectionTrigger = dialog.getByRole("button", {
          name: "Settings section: Appearance",
        });
        const closeButton = dialog.getByRole("button", {
          name: "Close settings",
        });

        await expect(sectionTrigger).toBeVisible();
        const titleBox = await title.boundingBox();
        const triggerBox = await sectionTrigger.boundingBox();
        const closeBox = await closeButton.boundingBox();
        expect(titleBox).not.toBeNull();
        expect(triggerBox).not.toBeNull();
        expect(closeBox).not.toBeNull();
        if (!(titleBox && triggerBox && closeBox)) {
          throw new Error(
            "Expected bounding boxes for Settings header controls"
          );
        }
        expect(triggerBox.height).toBeGreaterThanOrEqual(44);
        expect(triggerBox.width).toBeGreaterThanOrEqual(44);
        expect(closeBox.height).toBeGreaterThanOrEqual(44);
        expect(closeBox.width).toBeGreaterThanOrEqual(44);
        expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(triggerBox.x);
        expect(triggerBox.x + triggerBox.width).toBeLessThanOrEqual(closeBox.x);

        const scrollContainer = dialog.locator(
          "[data-settings-scroll-container]"
        );
        const scrollMetrics = await scrollContainer.evaluate((element) => ({
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
        }));
        expect(scrollMetrics.scrollHeight).toBeGreaterThan(
          scrollMetrics.clientHeight
        );

        const containerBox = await scrollContainer.boundingBox();
        const dialogBox = await dialog.boundingBox();
        expect(containerBox).not.toBeNull();
        expect(dialogBox).not.toBeNull();
        if (!(containerBox && dialogBox)) {
          throw new Error(
            "Expected bounding boxes for Settings scroll container and dialog"
          );
        }

        await page.mouse.move(
          containerBox.x + containerBox.width / 2,
          containerBox.y + containerBox.height / 2
        );
        const clearOnRunSwitch = dialog.getByRole("switch", {
          name: "Clear console on run",
        });
        await expect
          .poll(async () => {
            if (
              await isLocatorInsideBounds(
                clearOnRunSwitch,
                containerBox,
                dialogBox
              )
            ) {
              return true;
            }
            await page.mouse.wheel(0, 240);
            return false;
          })
          .toBe(true);
        await expect(clearOnRunSwitch).toBeVisible();

        const executionTrigger = dialog.getByRole("button", {
          name: "Settings section: Execution",
        });
        await expect(executionTrigger).toBeVisible();
        await expect(executionTrigger).toHaveText("Execution");

        // Scrolling past the end and on the backdrop must keep window.scrollY locked.
        await page.mouse.wheel(0, 400);
        await page.mouse.move(195, 10);
        await page.mouse.wheel(0, 400);
        expect(await page.evaluate(() => window.scrollY)).toBe(
          scrollYBeforeOpen
        );

        // Return to the top before testing the dropdown jump to Execution.
        await scrollContainer.evaluate((element) => {
          element.scrollTop = 0;
        });
        await expect(sectionTrigger).toBeVisible();

        await sectionTrigger.click();
        const menu = page.getByRole("menu", { name: "Settings sections" });
        await expect(menu).toBeVisible();

        const menuItems = menu.getByRole("menuitem");
        await expect(menuItems).toHaveCount(3);
        const appearanceMenuItem = menu.getByRole("menuitem", {
          name: "Appearance",
        });
        const editorMenuItem = menu.getByRole("menuitem", { name: "Editor" });
        const executionMenuItem = menu.getByRole("menuitem", {
          name: "Execution",
        });
        await expect(appearanceMenuItem).toBeVisible();
        await expect(editorMenuItem).toBeVisible();
        await expect(executionMenuItem).toBeVisible();
        await expect(appearanceMenuItem).toHaveAttribute(
          "aria-current",
          "location"
        );
        await expect(menu.locator('[role="menuitem"] svg')).toHaveCount(0);

        await executionMenuItem.click();
        await expect(menu).toBeHidden();
        await expect(executionTrigger).toBeVisible();
        await expect(executionTrigger).toHaveText("Execution");
        await expect(
          dialog.getByRole("heading", { level: 3, name: "Execution" })
        ).toBeFocused();
        await expect
          .poll(() => scrollContainer.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        await expect
          .poll(() =>
            isLocatorInsideBounds(clearOnRunSwitch, containerBox, dialogBox)
          )
          .toBe(true);
        expect(await page.evaluate(() => window.scrollY)).toBe(
          scrollYBeforeOpen
        );

        await closeButton.click();
        await expect(dialog).toBeHidden();
        expect(await page.evaluate(() => window.scrollY)).toBe(
          scrollYBeforeOpen
        );

        await page.mouse.move(195, 120);
        await page.mouse.wheel(0, 300);
        await expect
          .poll(() => page.evaluate(() => window.scrollY))
          .not.toBe(scrollYBeforeOpen);

        expectZeroBrowserErrors(errors);
      });
    });
  }
});
