import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import { OutputTypeCode } from "@glyphide/rpc-protocol/output-batch";
import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsoleVariant } from "../../core/engine/output-formatter.ts";
import type { OutputRowResult } from "../../core/models/output.ts";
import { ConsolePane } from "./ConsolePane.tsx";

interface MockEntryInput {
  data: unknown;
  id: number | string;
  repeatCount?: number;
  status?: "loading" | "ready";
  type: string;
}

const clearEntriesMock = vi.fn();
let mockRows: MockEntryInput[] = [];
let mockGeneration = 0;
const [mockRowCount, setMockRowCount] = createSignal(0);
const [mockVersion, setMockVersion] = createSignal(0);
const [mockPageReadyVersion, setMockPageReadyVersion] = createSignal(0);
const [stats, setStats] = createSignal({
  evictedEntries: 0,
  maxMemoryBytes: 64 * 1024 * 1024,
  retainedEntries: 0,
  usedBytes: 0,
});

function resolveTypeCode(type: string): number {
  switch (type) {
    case "log":
      return OutputTypeCode.Log;
    case "warn":
      return OutputTypeCode.Warn;
    case "error":
      return OutputTypeCode.Error;
    case "info":
      return OutputTypeCode.Info;
    case "debug":
      return OutputTypeCode.Debug;
    case "table":
      return OutputTypeCode.Table;
    case "group":
      return OutputTypeCode.Group;
    case "groupCollapsed":
      return OutputTypeCode.GroupCollapsed;
    case "groupEnd":
      return OutputTypeCode.GroupEnd;
    case "system":
      return OutputTypeCode.System;
    default:
      return OutputTypeCode.Custom;
  }
}

function getNumericRowId(index: number): number {
  const row = mockRows[index];
  if (!row) {
    return -1;
  }
  return typeof row.id === "number" ? row.id : index;
}

function setEntries(nextEntries: MockEntryInput[]): void {
  if (nextEntries.length === 0 && mockRows.length > 0) {
    mockGeneration += 1;
  }
  mockRows = nextEntries.map((entry, index) => ({
    ...entry,
    id: typeof entry.id === "number" ? entry.id : index,
  }));
  setMockRowCount(mockRows.length);
  setMockVersion((prev) => prev + 1);
}

/** Minimal formatter mock for QuickJS-style engines. */
const quickjsFormatter = {
  format(entry: {
    id: number;
    timestamp: number;
    type: string;
    data: unknown;
  }) {
    if (Array.isArray(entry.data)) {
      return {
        tokens: entry.data as ConsoleToken[],
        variant: entry.type as ConsoleVariant,
      };
    }
    return {
      text: String(entry.data ?? ""),
      variant: entry.type as ConsoleVariant,
    };
  },
};

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    engine: { activeEngineId: () => "quickjs" },
    engineRegistry: {
      getDefinition: (id: string) => ({
        id,
        outputFormatter: id === "quickjs" ? quickjsFormatter : undefined,
      }),
    },
    output: {
      clearEntries: clearEntriesMock,
      getGeneration: () => mockGeneration,
      getRowId: getNumericRowId,
      getRowRepeatCount: (index: number) => mockRows[index]?.repeatCount ?? 0,
      getRowTypeCode: (index: number) => {
        const row = mockRows[index];
        return row ? resolveTypeCode(row.type) : -1;
      },
      pageReadyVersion: mockPageReadyVersion,
      readRow: (index: number): OutputRowResult | undefined => {
        const row = mockRows[index];
        if (!row) {
          return undefined;
        }
        const id = getNumericRowId(index);
        if (row.status === "loading") {
          return { id, status: "loading" };
        }
        return {
          data: row.data,
          id,
          repeatCount: row.repeatCount ?? 1,
          status: "ready",
          timestamp: id * 10,
          type: row.type,
        };
      },
      rowCount: mockRowCount,
      stats,
      version: mockVersion,
    },
  }),
}));

const OUTPUT_TELEMETRY_PATTERN = /omitted|dropped|entries|\bMB\b/iu;

describe("ConsolePane", () => {
  beforeEach(() => {
    clearEntriesMock.mockClear();
    mockGeneration += 1;
    mockRows = [];
    setMockRowCount(0);
    setMockVersion((prev) => prev + 1);
    setMockPageReadyVersion(0);
    setStats({
      evictedEntries: 0,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 0,
      usedBytes: 0,
    });
  });

  it("renders edge to edge without a legacy heading or inline Clear button", () => {
    setEntries([]);
    const { container, getByRole, queryByRole } = render(() => <ConsolePane />);

    expect(getByRole("region", { name: "Output" })).toBeTruthy();
    expect(container.querySelector("h2")).toBeNull();
    expect(queryByRole("heading", { name: "Output" })).toBeNull();
    expect(queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("shows a centered empty state when empty, hides it on output arrival, and restores it after clearing", () => {
    setEntries([]);
    const { container, getByText, queryByText } = render(() => <ConsolePane />);

    expect(container.querySelector('[data-empty-state="true"]')).not.toBeNull();
    expect(getByText("No output yet.")).toBeTruthy();
    expect(getByText("Run your code to see results here.")).toBeTruthy();

    setEntries([{ data: "hello world", id: 1, type: "log" }]);
    flush();

    expect(container.querySelector('[data-empty-state="true"]')).toBeNull();
    expect(queryByText("No output yet.")).toBeNull();
    expect(getByText("hello world")).toBeTruthy();

    setEntries([]);
    flush();

    expect(container.querySelector('[data-empty-state="true"]')).not.toBeNull();
    expect(getByText("No output yet.")).toBeTruthy();
  });

  it("offsets the empty state by mobile dock clearance below 768px and removes the offset on desktop", () => {
    const originalInnerWidth = window.innerWidth;
    setEntries([]);

    try {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 390,
      });
      const { container } = render(() => <ConsolePane />);
      const emptyState = container.querySelector(
        '[data-empty-state="true"]'
      ) as HTMLDivElement;

      expect(emptyState.style.paddingBottom).toBe("120px");

      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1024,
      });
      window.dispatchEvent(new Event("resize"));
      flush();

      expect(emptyState.style.paddingBottom).toBe("");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalInnerWidth,
      });
    }
  });

  it("uses window scroll mode below 768px and container scroll mode on desktop with mobile bottom clearance", () => {
    const originalInnerWidth = window.innerWidth;
    setEntries([
      {
        data: { args: ["hello"] },
        id: 1,
        type: "log",
      },
    ]);

    try {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 390,
      });
      const { container } = render(() => <ConsolePane />);
      const scrollContainer = container.querySelector(
        "[data-scroll-mode]"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;
      const classes = (scrollContainer.className ?? "").split(" ");

      const section = container.querySelector("section");
      const innerWrapper = section?.firstElementChild as HTMLDivElement;
      expect((section?.className ?? "").split(" ")).toContain("flex-1");
      expect((innerWrapper.className ?? "").split(" ")).not.toContain("py-2");
      expect(scrollContainer.getAttribute("data-scroll-mode")).toBe("window");
      expect(classes).not.toContain("overflow-y-auto");
      expect(classes).not.toContain("pb-32");
      expect(classes).not.toContain("md:pb-0");
      // 1 row (24px) + 120px mobile dock clearance.
      expect(spacer.style.height).toBe("144px");

      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1024,
      });
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(scrollContainer.getAttribute("data-scroll-mode")).toBe(
        "container"
      );
      expect((scrollContainer.className ?? "").split(" ")).toContain(
        "overflow-y-auto"
      );
      expect(spacer.style.height).toBe("24px");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalInnerWidth,
      });
    }
  });

  it("when output stats report retained and dropped entries, keeps usage telemetry out of the console pane", () => {
    setEntries([]);
    setStats({
      evictedEntries: 1200,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 500,
      usedBytes: 1024 * 1024,
    });
    const { container, queryByRole } = render(() => <ConsolePane />);

    expect(container.textContent).not.toMatch(OUTPUT_TELEMETRY_PATTERN);
    expect(queryByRole("status")).toBeNull();
  });

  it("when custom class is provided, merges it and keeps bg-background on mobile and bg-surface on desktop", () => {
    setEntries([]);
    const { container } = render(() => <ConsolePane class="w-1/2" />);
    const classes = (container.firstElementChild?.className ?? "").split(" ");
    expect(classes).toContain("w-1/2");
    expect(classes).toContain("bg-background");
    expect(classes).toContain("md:bg-surface");
    expect(classes).not.toContain("bg-surface");
  });

  it("renders a plain string entry as text", () => {
    setEntries([
      { data: "Server running at http://localhost:3000", id: 1, type: "log" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("Server running at http://localhost:3000")).toBeTruthy();
  });

  it("system entry renders with system styling (bypasses engine formatter)", () => {
    setEntries([{ data: "Engine ready.", id: 2, type: "system" }]);
    const { getByText } = render(() => <ConsolePane />);
    const messageElement = getByText("Engine ready.");
    expect(messageElement.className).toContain("italic");
  });

  it("system error entry renders with error styling (bypasses engine formatter)", () => {
    setEntries([
      { data: "ReferenceError: x is not defined", id: 3, type: "error" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    const messageElement = getByText("ReferenceError: x is not defined");
    expect(messageElement.className).toContain("text-error");
  });

  it("engine error entry renders via ConsoleTokenView using formatter", () => {
    setEntries([
      {
        data: [{ message: "Engine error", name: "TypeError", type: "error" }],
        id: 4,
        type: "error",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    expect(container.textContent).toContain("TypeError");
    expect(container.textContent).toContain("Engine error");
  });

  it("token entry (ConsoleToken array) renders via ConsoleTokenView", () => {
    setEntries([
      {
        data: [{ type: "number", value: 42 }],
        id: 5,
        type: "log",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    expect(container.textContent).toContain("42");
  });

  it("unknown output type falls back to log variant (no crash)", () => {
    setEntries([{ data: "some debug info", id: 6, type: "unknown-type" }]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("some debug info")).toBeTruthy();
  });

  it("table entry renders via ConsoleTableView", () => {
    setEntries([
      {
        data: [{ elements: [], length: 0, type: "array" }],
        id: 7,
        type: "table",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    expect(container.querySelector("table")).toBeDefined();
  });

  it("renders multiple entries", () => {
    setEntries([
      { data: "first", id: 8, type: "log" },
      { data: "second", id: 9, type: "warn" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("first")).toBeTruthy();
    expect(getByText("second")).toBeTruthy();
  });

  it("renders (×N) repeat badges for folded rows and updates them reactively", () => {
    setEntries([
      { data: "single", id: 10, repeatCount: 1, type: "log" },
      { data: "ping", id: 11, repeatCount: 3, type: "log" },
    ]);
    const { getByText, queryByText } = render(() => <ConsolePane />);

    expect(queryByText("(×1)")).toBeNull();
    expect(getByText("(×3)")).toBeTruthy();

    mockRows[1] = { ...mockRows[1], repeatCount: 9 };
    setMockVersion((prev) => prev + 1);
    flush();

    expect(getByText("(×9)")).toBeTruthy();
    expect(queryByText("(×3)")).toBeNull();
  });

  it("renders a fixed 24 px placeholder for cold compressed rows and replaces it when decompressed", () => {
    setEntries([{ data: "warm-line", id: 12, status: "loading", type: "log" }]);
    const { container, getByText } = render(() => <ConsolePane />);

    const placeholder = container.querySelector('[data-row-status="loading"]');
    expect(placeholder).not.toBeNull();
    expect(placeholder?.getAttribute("aria-busy")).toBe("true");
    expect(placeholder?.className).toContain("h-6");

    mockRows[0] = { data: "warm-line", id: 12, status: "ready", type: "log" };
    setMockPageReadyVersion((prev) => prev + 1);
    flush();

    expect(container.querySelector('[data-row-status="loading"]')).toBeNull();
    expect(getByText("warm-line")).toBeTruthy();
  });

  it("renders group and groupCollapsed nodes correctly", () => {
    setEntries([
      { data: [{ type: "string", value: "My Group" }], id: 13, type: "group" },
      { data: "Inside group", id: 14, type: "log" },
      { data: undefined, id: 15, type: "groupEnd" },
      {
        data: [{ type: "string", value: "Hidden Group" }],
        id: 16,
        type: "groupCollapsed",
      },
      { data: "Inside collapsed", id: 17, type: "log" },
    ]);
    const { container, getByText } = render(() => <ConsolePane />);

    expect(getByText("My Group")).toBeTruthy();
    expect(getByText("Inside group")).toBeTruthy();
    expect(getByText("Hidden Group")).toBeTruthy();
    expect(container.textContent).not.toContain("Inside collapsed");
  });

  it("preserves group and sibling row DOM nodes and expansion state when toggling a group", () => {
    setEntries([
      {
        data: [{ type: "string", value: "Toggle Group" }],
        id: 20,
        type: "group",
      },
      { data: "Child inside group", id: 21, type: "log" },
      { data: undefined, id: 22, type: "groupEnd" },
      {
        data: [
          {
            className: "Object",
            properties: { answer: { type: "number", value: 42 } },
            type: "object",
          },
        ],
        id: 23,
        type: "log",
      },
    ]);
    const { container, getByText } = render(() => <ConsolePane />);

    const groupButton = getByText("Toggle Group").closest("button");
    const objectExpander = container
      .querySelector('[data-expanded="false"]')
      ?.closest("button") as HTMLButtonElement | undefined;
    if (!(groupButton && objectExpander)) {
      throw new Error("Expected group toggle and object expander buttons");
    }

    fireEvent.click(objectExpander);
    expect(container.textContent).toContain("answer:");
    expect(container.textContent).toContain("Child inside group");

    const siblingRowBefore = objectExpander.closest(".w-full")?.parentElement;

    fireEvent.click(groupButton);
    expect(container.textContent).not.toContain("Child inside group");
    expect(getByText("Toggle Group").closest("button")).toBe(groupButton);
    expect(
      container.querySelector('[data-expanded="true"]')?.closest(".w-full")
        ?.parentElement
    ).toBe(siblingRowBefore);
    expect(container.textContent).toContain("answer:");

    fireEvent.click(groupButton);
    expect(container.textContent).toContain("Child inside group");
  });

  it("resets group toggle state when output is cleared externally via generation change", () => {
    const groupEntries: MockEntryInput[] = [
      {
        data: [{ type: "string", value: "Reset Group" }],
        id: 30,
        type: "group",
      },
      { data: "Child inside reset group", id: 31, type: "log" },
    ];
    setEntries(groupEntries);
    const { container, getByText } = render(() => <ConsolePane />);

    const groupButton = getByText("Reset Group").closest("button");
    if (!groupButton) {
      throw new Error("Expected group toggle button");
    }

    fireEvent.click(groupButton);
    expect(container.textContent).not.toContain("Child inside reset group");

    setEntries([]);
    flush();
    expect(container.textContent).not.toContain("Reset Group");

    setEntries(groupEntries);
    flush();
    expect(container.textContent).toContain("Child inside reset group");
  });

  it("protects message render items with an error boundary falling back to raw string rendering", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {
        // Intentionally empty: suppress expected error boundary log
      });

    const corruptToken = {
      get type(): string {
        throw new Error("Simulated AST render explosion");
      },
    };

    setEntries([
      {
        data: "Normal previous message",
        id: 40,
        type: "log",
      },
      {
        data: [corruptToken],
        id: 41,
        type: "log",
      },
      {
        data: "Normal next message",
        id: 42,
        type: "log",
      },
    ]);

    expect(() => {
      const { container, getByText } = render(() => <ConsolePane />);
      expect(getByText("Normal previous message")).toBeTruthy();
      expect(getByText("Normal next message")).toBeTruthy();
      expect(container.textContent).toContain("Simulated AST render explosion");
    }).not.toThrow();

    consoleErrorSpy.mockRestore();
  });

  it("persists token expansion across row remounts within one ConsolePane while isolating across panes", () => {
    const sharedObjectToken: ConsoleToken = {
      properties: { scopedKey: { type: "number", value: 777 } },
      type: "object",
    };

    setEntries([
      {
        data: [{ type: "string", value: "Scoped Group" }],
        id: 50,
        type: "group",
      },
      {
        data: [sharedObjectToken],
        id: 51,
        type: "log",
      },
    ]);

    const paneOne = render(() => <ConsolePane />);
    const paneTwo = render(() => <ConsolePane />);

    const getObjectExpander = (root: HTMLElement) => {
      const buttons = Array.from(
        root.querySelectorAll("button[aria-expanded]")
      );
      return buttons.find((button) =>
        button.textContent?.includes("scopedKey")
      );
    };

    const buttonOne = getObjectExpander(paneOne.container);
    const buttonTwo = getObjectExpander(paneTwo.container);
    if (!(buttonOne && buttonTwo)) {
      throw new Error("Expected expandable buttons in both panes");
    }

    fireEvent.click(buttonOne);
    expect(buttonOne.getAttribute("aria-expanded")).toBe("true");
    const panelOneId = buttonOne.getAttribute("aria-controls");
    expect(
      paneOne.container.querySelector(`#${panelOneId}`)?.textContent
    ).toContain("scopedKey:");

    const groupOneButton = paneOne.getByText("Scoped Group").closest("button");
    if (!groupOneButton) {
      throw new Error("Expected group toggle button in paneOne");
    }
    fireEvent.click(groupOneButton);
    expect(getObjectExpander(paneOne.container)).toBeUndefined();

    fireEvent.click(groupOneButton);
    const remountedButtonOne = getObjectExpander(paneOne.container);
    expect(remountedButtonOne?.getAttribute("aria-expanded")).toBe("true");

    expect(buttonTwo.getAttribute("aria-expanded")).toBe("false");
    const panelTwoId = buttonTwo.getAttribute("aria-controls");
    expect(paneTwo.container.querySelector(`#${panelTwoId}`)?.textContent).toBe(
      ""
    );
  });

  it("sets aria-expanded on ConsoleGroupView toggles", () => {
    setEntries([
      {
        data: [{ type: "string", value: "Accessible Group" }],
        id: 60,
        type: "group",
      },
      { data: "Inside accessible group", id: 61, type: "log" },
    ]);

    const { getByText } = render(() => <ConsolePane />);
    const groupButton = getByText("Accessible Group").closest("button");
    if (!groupButton) {
      throw new Error("Expected group toggle button");
    }

    expect(groupButton.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(groupButton);
    expect(groupButton.getAttribute("aria-expanded")).toBe("false");
  });

  it("enables sticky autoTail that pauses on upward scroll and resumes at the bottom", () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 240,
    });

    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;
    let nextRafId = 1;
    const rafMap = new Map<number, FrameRequestCallback>();
    globalThis.requestAnimationFrame = (callback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafMap.set(id, callback);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      rafMap.delete(id);
    };

    const flushRaf = () => {
      const entries = [...rafMap.entries()];
      rafMap.clear();
      for (const [, cb] of entries) {
        cb(performance.now());
      }
      flush();
    };

    try {
      setEntries(
        Array.from({ length: 20 }, (_, index) => ({
          data: `line-${index}`,
          id: index,
          type: "log",
        }))
      );
      const { container } = render(() => <ConsolePane />);
      const scrollContainer = container.querySelector(
        ".overflow-y-auto"
      ) as HTMLDivElement;

      flushRaf();
      expect(scrollContainer.scrollTop).toBe(240);

      // Pause autoTail by scrolling up.
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 100 } });
      flush();
      setEntries(
        Array.from({ length: 30 }, (_, index) => ({
          data: `line-${index}`,
          id: index,
          type: "log",
        }))
      );
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(100);

      // Resume by scrolling back to bottom (30 * 24 - 240 = 480).
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 480 } });
      flush();
      setEntries(
        Array.from({ length: 40 }, (_, index) => ({
          data: `line-${index}`,
          id: index,
          type: "log",
        }))
      );
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(720);
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancelRaf;
      if (originalClientHeight) {
        Object.defineProperty(
          HTMLDivElement.prototype,
          "clientHeight",
          originalClientHeight
        );
      } else {
        Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
          configurable: true,
          get: () => 0,
        });
      }
    }
  });
});
