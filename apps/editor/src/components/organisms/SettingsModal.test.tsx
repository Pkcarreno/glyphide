import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsModel } from "../../core/models/settings.ts";
import { createSettingsModel } from "../../core/models/settings.ts";
import type { PersistencePort } from "../../core/ports/persistence.ts";
import { SettingsModal } from "./SettingsModal.tsx";

function createMemoryPersistence(): PersistencePort {
  const store = new Map<string, string>();
  return {
    get: (key) => store.get(key) ?? null,
    remove: (key) => {
      store.delete(key);
    },
    set: (key, value) => {
      store.set(key, value);
    },
  };
}

const mockCloseOverlay = vi.fn();
const mockOpenOverlay = vi.fn();
const [mockIsOpen, setMockIsOpen] = createSignal(false);
let mockSettingsModel: SettingsModel;

vi.mock("../../core/context.tsx", () => ({
  useEditor: () => ({
    overlays: {
      close: mockCloseOverlay,
      isOpen: (id: string) => id === "settings" && mockIsOpen(),
      open: mockOpenOverlay,
    },
    settings: mockSettingsModel,
  }),
}));

const originalMatchMedia = window.matchMedia;
const RESET_ALL_REGEX = /reset all/iu;

function mockReducedMotion(matches: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      addEventListener: vi.fn(),
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      removeEventListener: vi.fn(),
    })),
    writable: true,
  });
}

function setRectTop(element: Element, top: number): void {
  Object.defineProperty(element, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      bottom: top + 200,
      height: 200,
      left: 0,
      right: 400,
      toJSON: () => ({}),
      top,
      width: 400,
      x: 0,
      y: top,
    }),
  });
}

function setScrollMetrics(
  element: HTMLElement,
  metrics: { clientHeight: number; scrollHeight: number; scrollTop: number }
): void {
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: metrics.clientHeight,
  });
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    value: metrics.scrollHeight,
  });
  element.scrollTop = metrics.scrollTop;
}

function setupScrollGeometry(
  getByRole: ReturnType<typeof render>["getByRole"],
  options: {
    appearanceTop?: number;
    clientHeight?: number;
    containerTop: number;
    editorTop: number;
    executionTop: number;
    headingName: "Editor" | "Execution";
    scrollHeight?: number;
    scrollTop?: number;
  }
) {
  const dialog = getByRole("dialog");
  const scrollContainer = dialog.querySelector(
    "[data-settings-scroll-container]"
  ) as HTMLDivElement;
  const appearanceSection = getByRole("region", { name: "Appearance" });
  const editorSection = getByRole("region", { name: "Editor" });
  const executionSection = getByRole("region", { name: "Execution" });
  const targetSection =
    options.headingName === "Editor" ? editorSection : executionSection;
  const targetHeading = within(targetSection).getByRole("heading", {
    level: 3,
    name: options.headingName,
  });

  const scrollToMock = vi.fn();
  Object.defineProperty(scrollContainer, "scrollTo", {
    configurable: true,
    value: scrollToMock,
  });
  const focusSpy = vi.spyOn(targetHeading, "focus");

  setRectTop(scrollContainer, options.containerTop);
  setScrollMetrics(scrollContainer, {
    clientHeight: options.clientHeight ?? 400,
    scrollHeight: options.scrollHeight ?? 1000,
    scrollTop: options.scrollTop ?? 0,
  });
  if (options.appearanceTop !== undefined) {
    setRectTop(appearanceSection, options.appearanceTop);
  }
  setRectTop(editorSection, options.editorTop);
  setRectTop(executionSection, options.executionTop);

  return {
    appearanceSection,
    editorSection,
    executionSection,
    focusSpy,
    scrollContainer,
    scrollToMock,
    targetHeading,
  };
}

describe("SettingsModal", () => {
  beforeEach(() => {
    mockSettingsModel = createSettingsModel(createMemoryPersistence());
    mockCloseOverlay.mockClear();
    mockOpenOverlay.mockClear();
    setMockIsOpen(false);
  });

  afterEach(() => {
    cleanup();
    mockSettingsModel.dispose();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
      writable: true,
    });
  });

  it("renders a unified header with Settings title and normal-flow close button", () => {
    setMockIsOpen(true);
    const { getAllByRole, getByRole } = render(() => <SettingsModal />);

    const dialog = getByRole("dialog");
    const heading = getByRole("heading", { level: 2, name: "Settings" });
    const closeButtons = getAllByRole("button", { name: "Close settings" });

    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(closeButtons).toHaveLength(1);

    const [closeButton] = closeButtons;
    expect(heading.parentElement).toBe(closeButton.parentElement);
    expect(closeButton.classList.contains("absolute")).toBe(false);
    expect(closeButton.classList.contains("top-3")).toBe(false);
    expect(closeButton.classList.contains("right-3")).toBe(false);
    expect(closeButton.classList.contains("z-10")).toBe(false);

    closeButton.click();
    expect(mockCloseOverlay).toHaveBeenCalledWith("settings");
  });

  it("renders all nine controls with domain numeric constraints and supports per-field inline reset without a global reset button", () => {
    setMockIsOpen(true);
    const { getByRole, queryByRole } = render(() => <SettingsModal />);

    expect(queryByRole("button", { name: RESET_ALL_REGEX })).toBeNull();
    expect(getByRole("combobox", { name: "Theme Preference" })).toBeTruthy();

    const expectedNumericBounds = [
      { label: "Interface Font Size", max: "24", min: "10", step: "1" },
      { label: "Buffer Font Size", max: "32", min: "8", step: "1" },
      { label: "Buffer Line Height", max: "2.5", min: "1", step: "0.1" },
      { label: "Auto-run delay (ms)", max: "5000", min: "100", step: "50" },
    ];
    for (const bound of expectedNumericBounds) {
      const input = getByRole("spinbutton", { name: bound.label });
      expect(input.getAttribute("min")).toBe(bound.min);
      expect(input.getAttribute("max")).toBe(bound.max);
      expect(input.getAttribute("step")).toBe(bound.step);
    }

    expect(getByRole("switch", { name: "Word Wrap" })).toBeTruthy();
    expect(
      getByRole("switch", { name: "Default Code on New Project" })
    ).toBeTruthy();
    expect(getByRole("switch", { name: "Auto-run on type" })).toBeTruthy();
    expect(getByRole("switch", { name: "Clear console on run" })).toBeTruthy();

    expect(
      queryByRole("button", { name: "Reset Theme Preference to default" })
    ).toBeNull();

    const themeSelect = getByRole("combobox", {
      name: "Theme Preference",
    }) as HTMLSelectElement;
    fireEvent.change(themeSelect, { target: { value: "dark" } });
    flush();

    expect(mockSettingsModel.settings.theme).toBe("dark");
    const themeResetButton = getByRole("button", {
      name: "Reset Theme Preference to default",
    });
    expect(
      queryByRole("button", { name: "Reset Interface Font Size to default" })
    ).toBeNull();

    themeResetButton.click();
    flush();
    expect(mockSettingsModel.settings.theme).toBe("system");
    expect(
      queryByRole("button", { name: "Reset Theme Preference to default" })
    ).toBeNull();

    const defaultCodeSwitch = getByRole("switch", {
      name: "Default Code on New Project",
    });
    defaultCodeSwitch.click();
    flush();
    expect(mockSettingsModel.settings.isDefaultCodeEnabled).toBe(false);
    getByRole("button", {
      name: "Reset Default Code on New Project to default",
    }).click();
    flush();
    expect(mockSettingsModel.settings.isDefaultCodeEnabled).toBe(true);
  });

  it("disables Auto-run delay row and stepper controls when Auto-run on type is off", () => {
    setMockIsOpen(true);
    const { getByRole } = render(() => <SettingsModal />);

    const autoRunSwitch = getByRole("switch", { name: "Auto-run on type" });
    const delayInput = getByRole("spinbutton", {
      name: "Auto-run delay (ms)",
    }) as HTMLInputElement;
    const delayRow = delayInput.closest("[data-disabled], .flex.min-w-0");
    const delayGroup = delayInput.parentElement;

    expect(delayInput.disabled).toBe(false);
    expect(delayRow?.getAttribute("data-disabled")).toBeNull();

    autoRunSwitch.click();
    flush();

    expect(mockSettingsModel.settings.isAutoRunEnabled).toBe(false);
    const disabledRow = delayInput.closest("[data-disabled]");
    expect(disabledRow?.getAttribute("data-disabled")).toBe("true");
    expect(delayInput.disabled).toBe(true);
    const stepperButtons = delayGroup
      ? Array.from(delayGroup.querySelectorAll("button"))
      : [];
    expect(stepperButtons).toHaveLength(2);
    for (const button of stepperButtons) {
      expect(button.disabled).toBe(true);
    }

    autoRunSwitch.click();
    flush();

    expect(mockSettingsModel.settings.isAutoRunEnabled).toBe(true);
    expect(delayInput.closest("[data-disabled]")).toBeNull();
    expect(delayInput.disabled).toBe(false);
    for (const button of stepperButtons) {
      expect(button.disabled).toBe(false);
    }
  });

  it("synchronizes active nav item on scroll and activates Execution at the bottom boundary", () => {
    setMockIsOpen(true);
    const { getByRole } = render(() => <SettingsModal />);

    const dialog = getByRole("dialog");
    const nav = getByRole("navigation", { name: "Settings sections" });
    const scrollContainer = dialog.querySelector(
      "[data-settings-scroll-container]"
    ) as HTMLDivElement;
    const appearanceSection = getByRole("region", { name: "Appearance" });
    const editorSection = getByRole("region", { name: "Editor" });
    const executionSection = getByRole("region", { name: "Execution" });

    const appearanceButton = within(nav).getByRole("button", {
      name: "Appearance",
    });
    const editorButton = within(nav).getByRole("button", { name: "Editor" });
    const executionButton = within(nav).getByRole("button", {
      name: "Execution",
    });

    setRectTop(scrollContainer, 0);
    setScrollMetrics(scrollContainer, {
      clientHeight: 400,
      scrollHeight: 1000,
      scrollTop: 220,
    });
    setRectTop(appearanceSection, -200);
    setRectTop(editorSection, 24);
    setRectTop(executionSection, 500);
    fireEvent.scroll(scrollContainer);
    flush();

    expect(appearanceButton.getAttribute("aria-current")).toBeNull();
    expect(editorButton.getAttribute("aria-current")).toBe("location");
    expect(executionButton.getAttribute("aria-current")).toBeNull();

    setScrollMetrics(scrollContainer, {
      clientHeight: 400,
      scrollHeight: 1000,
      scrollTop: 598,
    });
    setRectTop(editorSection, -100);
    setRectTop(executionSection, 260);
    fireEvent.scroll(scrollContainer);
    flush();

    expect(editorButton.getAttribute("aria-current")).toBeNull();
    expect(executionButton.getAttribute("aria-current")).toBe("location");
  });

  it("holds clicked target during smooth scroll, focuses heading without scroll, and releases lock on scrollend", () => {
    mockReducedMotion(false);
    setMockIsOpen(true);
    const { getByRole } = render(() => <SettingsModal />);

    const dialog = getByRole("dialog");
    const nav = getByRole("navigation", { name: "Settings sections" });
    const scrollContainer = dialog.querySelector(
      "[data-settings-scroll-container]"
    ) as HTMLDivElement;
    const appearanceSection = getByRole("region", { name: "Appearance" });
    const editorSection = getByRole("region", { name: "Editor" });
    const executionSection = getByRole("region", { name: "Execution" });
    const executionHeading = within(executionSection).getByRole("heading", {
      level: 3,
      name: "Execution",
    });

    const scrollToMock = vi.fn();
    Object.defineProperty(scrollContainer, "scrollTo", {
      configurable: true,
      value: scrollToMock,
    });
    const focusSpy = vi.spyOn(executionHeading, "focus");

    setRectTop(scrollContainer, 100);
    setScrollMetrics(scrollContainer, {
      clientHeight: 400,
      scrollHeight: 1000,
      scrollTop: 0,
    });
    setRectTop(appearanceSection, 132);
    setRectTop(editorSection, 350);
    setRectTop(executionSection, 700);

    const executionButton = within(nav).getByRole("button", {
      name: "Execution",
    });
    const editorButton = within(nav).getByRole("button", { name: "Editor" });
    executionButton.click();
    flush();

    expect(executionButton.getAttribute("aria-current")).toBe("location");
    expect(scrollToMock).toHaveBeenCalledWith({
      behavior: "smooth",
      top: 600,
    });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(executionHeading);

    // Intermediate scroll events during smooth scroll must not flicker back to Editor.
    setScrollMetrics(scrollContainer, {
      clientHeight: 400,
      scrollHeight: 1000,
      scrollTop: 250,
    });
    setRectTop(appearanceSection, -118);
    setRectTop(editorSection, 100);
    setRectTop(executionSection, 450);
    fireEvent.scroll(scrollContainer);
    flush();

    expect(executionButton.getAttribute("aria-current")).toBe("location");
    expect(editorButton.getAttribute("aria-current")).toBeNull();

    // After scrollend releases the lock, scrolling syncs active state again.
    fireEvent(scrollContainer, new Event("scrollend"));
    fireEvent.scroll(scrollContainer);
    flush();

    expect(editorButton.getAttribute("aria-current")).toBe("location");
    expect(executionButton.getAttribute("aria-current")).toBeNull();
  });

  it("uses instant scroll when prefers-reduced-motion matches and resets active section when reopened", () => {
    mockReducedMotion(true);
    setMockIsOpen(true);
    const { getByRole } = render(() => <SettingsModal />);

    const dialog = getByRole("dialog");
    const nav = getByRole("navigation", { name: "Settings sections" });
    const scrollContainer = dialog.querySelector(
      "[data-settings-scroll-container]"
    ) as HTMLDivElement;
    const editorSection = getByRole("region", { name: "Editor" });
    const editorHeading = within(editorSection).getByRole("heading", {
      level: 3,
      name: "Editor",
    });

    const scrollToMock = vi.fn();
    Object.defineProperty(scrollContainer, "scrollTo", {
      configurable: true,
      value: scrollToMock,
    });
    const focusSpy = vi.spyOn(editorHeading, "focus");

    setRectTop(scrollContainer, 50);
    setRectTop(editorSection, 300);

    const editorButton = within(nav).getByRole("button", { name: "Editor" });
    editorButton.click();
    flush();

    expect(scrollToMock).toHaveBeenCalledWith({
      behavior: "instant",
      top: 250,
    });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(editorHeading);
    expect(editorButton.getAttribute("aria-current")).toBe("location");

    setMockIsOpen(false);
    flush();
    setMockIsOpen(true);
    flush();

    const reopenedNav = getByRole("navigation", { name: "Settings sections" });
    expect(
      within(reopenedNav)
        .getByRole("button", { name: "Appearance" })
        .getAttribute("aria-current")
    ).toBe("location");
    expect(
      within(reopenedNav)
        .getByRole("button", { name: "Editor" })
        .getAttribute("aria-current")
    ).toBeNull();
  });

  it("uses instant scroll for mobile dropdown jumps under reduced motion, syncs at bottom boundary, and resets trigger on reopen", () => {
    mockReducedMotion(true);
    setMockIsOpen(true);
    const { getByRole } = render(() => <SettingsModal />);

    const {
      editorSection,
      executionSection,
      focusSpy,
      scrollContainer,
      scrollToMock,
      targetHeading: editorHeading,
    } = setupScrollGeometry(getByRole, {
      containerTop: 50,
      editorTop: 300,
      executionTop: 650,
      headingName: "Editor",
    });

    const trigger = getByRole("button", {
      name: "Settings section: Appearance",
    });
    trigger.click();
    flush();

    const menu = screen.getByRole("menu", { name: "Settings sections" });
    within(menu).getByRole("menuitem", { name: "Editor" }).click();
    flush();

    expect(scrollToMock).toHaveBeenCalledWith({
      behavior: "instant",
      top: 250,
    });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(editorHeading);
    expect(trigger.getAttribute("aria-label")).toBe("Settings section: Editor");
    expect(trigger.textContent?.trim()).toBe("Editor");

    setScrollMetrics(scrollContainer, {
      clientHeight: 400,
      scrollHeight: 1000,
      scrollTop: 598,
    });
    setRectTop(editorSection, -100);
    setRectTop(executionSection, 260);
    fireEvent.scroll(scrollContainer);
    flush();

    expect(trigger.getAttribute("aria-label")).toBe(
      "Settings section: Execution"
    );
    expect(trigger.textContent?.trim()).toBe("Execution");

    setMockIsOpen(false);
    flush();
    setMockIsOpen(true);
    flush();

    const reopenedTrigger = getByRole("button", {
      name: "Settings section: Appearance",
    });
    expect(reopenedTrigger.textContent?.trim()).toBe("Appearance");
  });
});
