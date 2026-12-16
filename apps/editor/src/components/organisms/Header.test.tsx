import { render, screen, waitFor } from "@solidjs/testing-library";
import { action, createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Header } from "./Header.tsx";

vi.spyOn(console, "info").mockImplementation(() => {
  /* Suppress info logs in test */
});

let runActionDeferred: {
  reject: (reason?: unknown) => void;
  resolve: () => void;
} | null = null;
const [mockRunState, setMockRunState] = createSignal(0);
const [mockExecutionState, setMockExecutionState] = createSignal(0);

const runCodeImpl = action(function* () {
  if (!runActionDeferred) {
    return;
  }
  setMockRunState((state) => state + 1);
  setMockExecutionState((state) => state + 1);
  const deferred = runActionDeferred;
  try {
    yield new Promise<void>((resolve, reject) => {
      deferred.resolve = resolve;
      deferred.reject = reject;
    });
  } catch {
    // Allow error rollback tests to settle cleanly
  }
});

const runCodeMock = vi.fn(() => runCodeImpl());
const interruptExecutionMock = vi.fn(() => {
  runActionDeferred?.reject(new Error("Interrupted"));
});
const openOverlayMock = vi.fn();
const toggleOverlayMock = vi.fn();
const openShareMock = vi.fn();
const applyUpdateMock = vi.fn();
const [mockIsRunning, setMockIsRunning] = createSignal(false);
const [mockIsTrustRequired, setMockIsTrustRequired] = createSignal(false);
const [mockUpdateAvailable, setMockUpdateAvailable] = createSignal(false);

vi.mock("../../core/pwa-registration", () => ({
  usePwaUpdate: () => ({
    applyUpdate: applyUpdateMock,
    updateAvailable: () => mockUpdateAvailable(),
  }),
}));

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    commands: {
      interruptExecution: interruptExecutionMock,
      openShare: openShareMock,
      runCode: runCodeMock,
      runState: () => mockRunState(),
    },
    engine: {
      executionState: () => mockExecutionState(),
      isRunning: () => mockIsRunning(),
    },
    overlays: {
      open: openOverlayMock,
      toggle: toggleOverlayMock,
    },
    session: {
      displayName: () => "TEST_PROJECT",
      isTrustRequired: () => mockIsTrustRequired(),
      projectName: () => "TEST_PROJECT",
    },
    shortcuts: {
      getBinding: () => undefined,
    },
  }),
}));

const TEST_PROJECT_REGEX = /TEST_PROJECT/u;
const RUN_REGEX = /Run/u;
const STOP_REGEX = /stop/iu;
const TRUST_REGEX = /trust/iu;
const RELOAD_REGEX = /reload/iu;
const VERSION_LABELS_REGEX = /Glyphide v/u;

describe("Header", () => {
  beforeEach(() => {
    runActionDeferred = null;
    runCodeMock.mockClear();
    interruptExecutionMock.mockClear();
    openOverlayMock.mockClear();
    toggleOverlayMock.mockClear();
    openShareMock.mockClear();
    applyUpdateMock.mockClear();
    setMockIsRunning(false);
    setMockIsTrustRequired(false);
    flush();
  });

  it("when rendered, displays the app title", () => {
    const { getByText } = render(() => <Header />);
    expect(getByText(TEST_PROJECT_REGEX)).toBeTruthy();
  });

  it("when settings button clicked, toggles settings overlay", () => {
    const { getByRole } = render(() => <Header />);
    getByRole("button", { name: "Settings" }).click();
    expect(toggleOverlayMock).toHaveBeenCalledWith("settings");
  });

  it("when share button clicked, calls core.commands.openShare()", () => {
    const { getByRole } = render(() => <Header />);
    getByRole("button", { name: "Share workspace" }).click();
    expect(openShareMock).toHaveBeenCalledOnce();
  });

  it("when run button clicked, calls core.commands.runCode()", () => {
    const { getAllByRole } = render(() => <Header />);
    const buttons = getAllByRole("button", { name: RUN_REGEX });
    buttons[0].click();
    expect(runCodeMock).toHaveBeenCalledOnce();
  });

  it("when stop button clicked while running, calls core.commands.interruptExecution()", () => {
    setMockIsRunning(true);
    flush();
    const { getByRole } = render(() => <Header />);
    const stopButton = getByRole("button", { name: STOP_REGEX });
    stopButton.click();
    expect(interruptExecutionMock).toHaveBeenCalledOnce();
  });

  it("binds Run button spinner and disabled state to isPending while action is in flight", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };
    const { getAllByRole, queryByRole } = render(() => <Header />);

    const runButton = getAllByRole("button", {
      name: RUN_REGEX,
    })[0] as HTMLButtonElement;
    expect(runButton.disabled).toBe(false);
    expect(runButton.querySelector("svg.animate-spin")).toBeNull();
    expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();

    runButton.click();
    flush();

    expect(runButton.disabled).toBe(true);
    expect(runButton.querySelector("svg.animate-spin")).toBeTruthy();
    const stopButton = queryByRole("button", {
      name: STOP_REGEX,
    }) as HTMLButtonElement | null;
    expect(stopButton).toBeTruthy();
    expect(stopButton?.disabled).toBe(false);

    runActionDeferred.resolve();

    await waitFor(() => {
      expect(runButton.disabled).toBe(false);
      expect(runButton.querySelector("svg.animate-spin")).toBeNull();
      expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();
    });
  });

  it("reverts Run button pending state cleanly when execution is interrupted via Stop button", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };
    const { getAllByRole, getByRole, queryByRole } = render(() => <Header />);

    const runButton = getAllByRole("button", {
      name: RUN_REGEX,
    })[0] as HTMLButtonElement;
    runButton.click();
    flush();

    expect(runButton.disabled).toBe(true);
    const stopButton = getByRole("button", { name: STOP_REGEX });
    stopButton.click();

    await waitFor(() => {
      expect(interruptExecutionMock).toHaveBeenCalledOnce();
      expect(runButton.disabled).toBe(false);
      expect(runButton.querySelector("svg.animate-spin")).toBeNull();
      expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();
    });
  });

  it("when rename project button clicked, opens project-rename overlay", () => {
    const { getByRole } = render(() => <Header />);
    getByRole("button", { name: "Rename Project" }).click();
    expect(openOverlayMock).toHaveBeenCalledWith("project-rename");
  });

  it("when custom class is provided, merges it", () => {
    const { container } = render(() => <Header class="mb-4" />);
    expect(container.firstElementChild?.className).toContain("mb-4");
  });

  describe("Trust indicator", () => {
    it("when trust is not required, indicator is not visible", () => {
      const { queryByRole } = render(() => <Header />);
      expect(queryByRole("button", { name: TRUST_REGEX })).toBeNull();
    });

    it("when trust is required, indicator is visible", () => {
      setMockIsTrustRequired(true);
      const { getByRole } = render(() => <Header />);
      expect(getByRole("button", { name: TRUST_REGEX })).toBeTruthy();
    });

    it("when trust indicator clicked, opens trust-required overlay", () => {
      setMockIsTrustRequired(true);
      const { getByRole } = render(() => <Header />);
      const indicator = getByRole("button", { name: TRUST_REGEX });
      indicator.click();
      expect(openOverlayMock).toHaveBeenCalledWith("trust-required");
    });

    it("when trust required, run button still calls runCode (gate is in core)", () => {
      setMockIsTrustRequired(true);
      const { getAllByRole } = render(() => <Header />);
      const buttons = getAllByRole("button", { name: RUN_REGEX });
      buttons[0].click();
      expect(runCodeMock).toHaveBeenCalledOnce();
    });
  });
});

describe("Header - Mobile Dropdown Items", () => {
  beforeEach(() => {
    openOverlayMock.mockClear();
    toggleOverlayMock.mockClear();
    openShareMock.mockClear();
    setMockIsTrustRequired(false);
  });

  it("when dropdown is opened, displays mobile-only dropdown items", () => {
    const { getByRole } = render(() => <Header />);

    // Open the dropdown by clicking the trigger (LogoSquare) - use aria-label to be specific
    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    // Query for all menu items in the dropdown using screen (finds in document.body portal)
    const menuItems = screen.getAllByRole("menuitem");

    // Find items by their text content
    const settingsItem = menuItems.find((el) =>
      el.textContent?.includes("Settings")
    );
    const shareItem = menuItems.find((el) => el.textContent?.includes("Share"));
    const selectEngineItem = menuItems.find((el) =>
      el.textContent?.includes("Select Engine")
    );
    const engineSettingsItem = menuItems.find((el) =>
      el.textContent?.includes("Engine Settings")
    );
    const openFileItem = menuItems.find((el) =>
      el.textContent?.includes("Open File")
    );

    // New Project should always be present
    expect(
      menuItems.find((el) => el.textContent?.includes("New Project"))
    ).toBeTruthy();

    // Mobile-only items should be present when dropdown opens
    expect(settingsItem).toBeTruthy();
    expect(shareItem).toBeTruthy();
    expect(selectEngineItem).toBeTruthy();
    expect(engineSettingsItem).toBeTruthy();
    expect(openFileItem).toBeTruthy();
    expect(settingsItem?.textContent).toContain("Settings");
    expect(shareItem?.textContent).toContain("Share");
    expect(selectEngineItem?.textContent).toContain("Select Engine");
    expect(engineSettingsItem?.textContent).toContain("Engine Settings");
    expect(openFileItem?.textContent).toContain("Open File");
  });

  it("when dropdown Open File item is clicked, opens load-file overlay", () => {
    const { getByRole } = render(() => <Header />);

    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    const menuItems = screen.getAllByRole("menuitem");
    const openFileItem = menuItems.find((el) =>
      el.textContent?.includes("Open File")
    );

    expect(openFileItem).toBeTruthy();
    openFileItem?.click();

    expect(openOverlayMock).toHaveBeenCalledWith("load-file");
  });

  it("when dropdown Settings item is clicked, toggles settings overlay", () => {
    const { getByRole } = render(() => <Header />);

    // Open the dropdown
    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    // Find and click Settings menu item
    const menuItems = screen.getAllByRole("menuitem");
    const settingsItem = menuItems.find((el) =>
      el.textContent?.includes("Settings")
    );

    expect(settingsItem).toBeTruthy();
    settingsItem?.click();

    expect(toggleOverlayMock).toHaveBeenCalledWith("settings");
  });

  it("when dropdown Share item is clicked, calls core.commands.openShare()", () => {
    const { getByRole } = render(() => <Header />);

    // Open the dropdown
    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    // Find and click Share menu item
    const menuItems = screen.getAllByRole("menuitem");
    const shareItem = menuItems.find((el) => el.textContent?.includes("Share"));

    expect(shareItem).toBeTruthy();
    shareItem?.click();

    expect(openShareMock).toHaveBeenCalledOnce();
  });

  it("when dropdown Select Engine item is clicked, opens engine-selector overlay", () => {
    const { getByRole } = render(() => <Header />);

    // Open the dropdown
    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    // Find and click Select Engine menu item
    const menuItems = screen.getAllByRole("menuitem");
    const selectEngineItem = menuItems.find((el) =>
      el.textContent?.includes("Select Engine")
    );

    expect(selectEngineItem).toBeTruthy();
    selectEngineItem?.click();

    expect(openOverlayMock).toHaveBeenCalledWith("engine-selector");
  });

  it("when dropdown Engine Settings item is clicked, opens engine-settings overlay", () => {
    const { getByRole } = render(() => <Header />);

    // Open the dropdown
    const triggerButton = getByRole("button", { name: "Menu" });
    triggerButton.click();

    // Find and click Engine Settings menu item
    const menuItems = screen.getAllByRole("menuitem");
    const engineSettingsItem = menuItems.find((el) =>
      el.textContent?.includes("Engine Settings")
    );

    expect(engineSettingsItem).toBeTruthy();
    engineSettingsItem?.click();

    expect(openOverlayMock).toHaveBeenCalledWith("engine-settings");
  });

  describe("PWA update button", () => {
    beforeEach(() => {
      applyUpdateMock.mockClear();
      setMockUpdateAvailable(false);
    });

    it("when updateAvailable is false, update button is not visible", () => {
      const { queryByRole } = render(() => <Header />);
      expect(queryByRole("button", { name: RELOAD_REGEX })).toBeNull();
    });

    it("when updateAvailable is true, update button is visible", () => {
      setMockUpdateAvailable(true);
      const { getByRole } = render(() => <Header />);
      expect(getByRole("button", { name: RELOAD_REGEX })).toBeTruthy();
    });

    it("when update button is clicked, calls pwa.applyUpdate() and disables the button", () => {
      setMockUpdateAvailable(true);
      const { getByRole } = render(() => <Header />);
      const updateButton = getByRole("button", {
        name: RELOAD_REGEX,
      }) as HTMLButtonElement;
      expect(updateButton.disabled).toBe(false);
      updateButton.click();
      expect(applyUpdateMock).toHaveBeenCalled();
      expect(updateButton.disabled).toBe(true);
    });

    it("when updateAvailable is true, update button has accessible touch classes and responsive text label", () => {
      setMockUpdateAvailable(true);
      const { container } = render(() => <Header />);
      const updateButton = container.querySelector(
        'button[aria-label="Reload application for new version"]'
      );
      expect(updateButton).toBeTruthy();
      expect(updateButton?.className).toContain("pointer-coarse:min-h-11");
      expect(updateButton?.className).toContain("pointer-coarse:min-w-11");

      const labelSpan = updateButton?.querySelector("span.hidden.md\\:inline");
      expect(labelSpan).toBeTruthy();
      expect(labelSpan?.textContent).toBe("Reload");
    });

    it("when updateAvailable is true, dropdown does not contain redundant Update App menuitem", () => {
      setMockUpdateAvailable(true);
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const menuItems = screen.getAllByRole("menuitem");
      const updateItem = menuItems.find((el) =>
        el.textContent?.includes("Update App")
      );
      expect(updateItem).toBeUndefined();
    });

    it("when updateAvailable is false, dropdown does not contain Update App menuitem", () => {
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const menuItems = screen.getAllByRole("menuitem");
      const updateItem = menuItems.find((el) =>
        el.textContent?.includes("Update App")
      );
      expect(updateItem).toBeUndefined();
    });
  });

  describe("About group", () => {
    it("when dropdown is opened, GitHub link menuitem is present", () => {
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const menuItems = screen.getAllByRole("menuitem");
      const githubItem = menuItems.find((el) =>
        el.textContent?.includes("GitHub")
      );
      expect(githubItem).toBeTruthy();
    });

    it("when GitHub link is clicked, navigates to repository URL", () => {
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const menuItems = screen.getAllByRole("menuitem");
      const githubItem = menuItems.find((el) =>
        el.textContent?.includes("GitHub")
      );
      expect(githubItem).toBeTruthy();
      expect(githubItem?.getAttribute("href")).toBe(
        "https://github.com/pkcarreno/glyphide"
      );
      expect(githubItem?.getAttribute("target")).toBe("_blank");
      expect(githubItem?.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("when dropdown is opened, version label is visible", () => {
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const versionLabels = screen.getAllByText(VERSION_LABELS_REGEX);
      expect(versionLabels.length).toBeGreaterThanOrEqual(1);
    });

    it("when dropdown is opened, separator precedes the About group", () => {
      const { getByRole } = render(() => <Header />);
      getByRole("button", { name: "Menu" }).click();
      const separators = document.querySelectorAll("hr[aria-orientation]");
      expect(separators.length).toBeGreaterThanOrEqual(1);
    });
  });

  it("when Settings/Share buttons exist, they have hidden md:block class for mobile visibility toggle", () => {
    const { container } = render(() => <Header />);

    // Find the wrapper spans with responsive classes
    const wrapperSpans = container.querySelectorAll("span.hidden.md\\:block");

    // Should have 2 wrappers: one for Settings, one for Share
    expect(wrapperSpans.length).toBe(2);

    // Verify the button elements exist
    const buttons = container.querySelectorAll("button");
    const settingsBtn = Array.from(buttons).find(
      (btn) => btn.getAttribute("aria-label") === "Settings"
    );
    const shareBtn = Array.from(buttons).find(
      (btn) => btn.getAttribute("aria-label") === "Share workspace"
    );
    expect(settingsBtn).toBeTruthy();
    expect(shareBtn).toBeTruthy();
  });
});

describe("Header - Menu Trigger", () => {
  it("when menu trigger renders, ChevronDown icon is present alongside LogoSquare", () => {
    const { getByRole } = render(() => <Header />);
    const menuButton = getByRole("button", { name: "Menu" });
    const icons = menuButton.querySelectorAll("svg");
    expect(icons.length).toBe(2);
  });

  it("when menu trigger renders, Button has correct dropdown trigger attributes", () => {
    const { getByRole } = render(() => <Header />);
    const menuButton = getByRole("button", { name: "Menu" });
    expect(menuButton.getAttribute("aria-haspopup")).toBe("true");
    expect(menuButton.getAttribute("aria-label")).toBe("Menu");
  });

  it("when menu trigger is clicked, aria-expanded toggles and dropdown opens", () => {
    const { getByRole } = render(() => <Header />);
    const menuButton = getByRole("button", { name: "Menu" });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    menuButton.click();
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
    const menuItems = screen.getAllByRole("menuitem");
    expect(menuItems.length).toBeGreaterThan(0);
  });

  it("when menu trigger is clicked twice, dropdown opens then closes", () => {
    const { getByRole } = render(() => <Header />);
    const menuButton = getByRole("button", { name: "Menu" });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    menuButton.click();
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
    menuButton.click();
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
  });
});
