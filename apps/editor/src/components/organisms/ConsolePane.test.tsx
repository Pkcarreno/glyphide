import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsoleVariant } from "../../core/engine/output-formatter.ts";
import { ConsolePane } from "./ConsolePane.tsx";

const clearEntriesMock = vi.fn();
const [entries, setEntries] = createSignal<
  { id: string; type: string; data: unknown }[]
>([]);
const [stats, setStats] = createSignal({
  evictedEntries: 0,
  maxMemoryBytes: 64 * 1024 * 1024,
  retainedEntries: 0,
  usedBytes: 0,
});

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
    output: { clearEntries: clearEntriesMock, entries, stats },
  }),
}));

const OMITTED_LOGS_PATTERN = /omitted/iu;

describe("ConsolePane", () => {
  beforeEach(() => {
    clearEntriesMock.mockClear();
    setStats({
      evictedEntries: 0,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 0,
      usedBytes: 0,
    });
  });

  it("when rendered, displays the Output header", () => {
    setEntries([]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("Output")).toBeTruthy();
  });

  it("when evictedEntries is 0, does not render omitted count indicator", () => {
    setEntries([]);
    const { queryByText } = render(() => <ConsolePane />);
    expect(queryByText(OMITTED_LOGS_PATTERN)).toBeNull();
  });

  it("when evictedEntries > 0, renders omitted counter in header", () => {
    setEntries([]);
    setStats({
      evictedEntries: 1200,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 500,
      usedBytes: 1024 * 1024,
    });
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("(1.2k omitted)")).toBeTruthy();
  });

  it("renders a Clear button and calls clearEntries on click", () => {
    setEntries([]);
    const { getByText } = render(() => <ConsolePane />);
    const clearButton = getByText("Clear");
    expect(clearButton).toBeTruthy();
    fireEvent.click(clearButton);
    expect(clearEntriesMock).toHaveBeenCalledTimes(1);
  });

  it("when custom class is provided, merges it", () => {
    setEntries([]);
    const { container } = render(() => <ConsolePane class="w-1/2" />);
    expect(container.firstElementChild?.className).toContain("w-1/2");
    expect(container.firstElementChild?.className).toContain("bg-surface");
  });

  it("renders a plain string entry as text", () => {
    setEntries([
      { data: "Server running at http://localhost:3000", id: "1", type: "log" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("Server running at http://localhost:3000")).toBeTruthy();
  });

  it("system entry renders with system styling (bypasses engine formatter)", () => {
    setEntries([{ data: "Engine ready.", id: "2", type: "system" }]);
    const { getByText } = render(() => <ConsolePane />);
    const messageElement = getByText("Engine ready.");
    // system variant adds italic class via CVA
    expect(messageElement.className).toContain("italic");
  });

  it("system error entry renders with error styling (bypasses engine formatter)", () => {
    setEntries([
      { data: "ReferenceError: x is not defined", id: "3", type: "error" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    const messageElement = getByText("ReferenceError: x is not defined");
    expect(messageElement.className).toContain("text-error");
  });

  it("engine error entry renders via ConsoleTokenView using formatter", () => {
    setEntries([
      {
        data: [{ message: "Engine error", name: "TypeError", type: "error" }],
        id: "3.5",
        type: "error",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    // ConsoleTokenView should render the Error token
    expect(container.textContent).toContain("TypeError");
    expect(container.textContent).toContain("Engine error");
  });

  it("token entry (ConsoleToken array) renders via ConsoleTokenView", () => {
    setEntries([
      {
        data: [{ type: "number", value: 42 }],
        id: "4",
        type: "log",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    // ConsoleTokenView renders the number as its string value
    expect(container.textContent).toContain("42");
  });

  it("unknown output type falls back to log variant (no crash)", () => {
    setEntries([{ data: "some debug info", id: "5", type: "unknown-type" }]);
    // QuickJS formatter falls through to defaultFormat for unknown types
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("some debug info")).toBeTruthy();
  });

  it("table entry renders via ConsoleTableView", () => {
    setEntries([
      {
        data: [{ elements: [], length: 0, type: "array" }],
        id: "5.5",
        type: "table",
      },
    ]);
    const { container } = render(() => <ConsolePane />);
    // ConsoleTableView renders a table element
    expect(container.querySelector("table")).toBeDefined();
  });

  it("renders multiple entries", () => {
    setEntries([
      { data: "first", id: "6", type: "log" },
      { data: "second", id: "7", type: "warn" },
    ]);
    const { getByText } = render(() => <ConsolePane />);
    expect(getByText("first")).toBeTruthy();
    expect(getByText("second")).toBeTruthy();
  });

  it("renders group and groupCollapsed nodes correctly", () => {
    setEntries([
      { data: [{ type: "string", value: "My Group" }], id: "8", type: "group" },
      { data: "Inside group", id: "9", type: "log" },
      { data: undefined, id: "10", type: "groupEnd" },
      {
        data: [{ type: "string", value: "Hidden Group" }],
        id: "11",
        type: "groupCollapsed",
      },
      { data: "Inside collapsed", id: "12", type: "log" },
    ]);
    const { container, getByText } = render(() => <ConsolePane />);

    // Group label visible
    expect(getByText("My Group")).toBeTruthy();

    // Inside group log visible because defaultExpanded is true for "group"
    expect(getByText("Inside group")).toBeTruthy();

    // Collapsed group label visible
    expect(getByText("Hidden Group")).toBeTruthy();

    // Inside collapsed log NOT visible because defaultExpanded is false for "groupCollapsed"
    expect(container.textContent).not.toContain("Inside collapsed");
  });

  it("preserves group and sibling row DOM nodes and expansion state when toggling a group", () => {
    setEntries([
      {
        data: [{ type: "string", value: "Toggle Group" }],
        id: "20",
        type: "group",
      },
      { data: "Child inside group", id: "21", type: "log" },
      { data: undefined, id: "22", type: "groupEnd" },
      {
        data: [
          {
            className: "Object",
            properties: { answer: { type: "number", value: 42 } },
            type: "object",
          },
        ],
        id: "23",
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

  it("resets group toggle state when Clear is clicked", () => {
    setEntries([
      {
        data: [{ type: "string", value: "Reset Group" }],
        id: "30",
        type: "group",
      },
      { data: "Child inside reset group", id: "31", type: "log" },
    ]);
    const { container, getByText } = render(() => <ConsolePane />);

    const groupButton = getByText("Reset Group").closest("button");
    if (!groupButton) {
      throw new Error("Expected group toggle button");
    }

    fireEvent.click(groupButton);
    expect(container.textContent).not.toContain("Child inside reset group");

    fireEvent.click(getByText("Clear"));
    expect(clearEntriesMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Child inside reset group");
  });

  it("protects message render items with an error boundary falling back to raw string rendering", () => {
    // Suppress console.error in test runner for expected error boundary test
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
        id: "13",
        type: "log",
      },
      {
        data: [corruptToken],
        id: "14",
        type: "log",
      },
      {
        data: "Normal next message",
        id: "15",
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
        id: "scope-group",
        type: "group",
      },
      {
        data: [sharedObjectToken],
        id: "scope-test-1",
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

    // Collapse and re-expand the parent group in paneOne to unmount and remount the token row.
    const groupOneButton = paneOne.getByText("Scoped Group").closest("button");
    if (!groupOneButton) {
      throw new Error("Expected group toggle button in paneOne");
    }
    fireEvent.click(groupOneButton);
    expect(getObjectExpander(paneOne.container)).toBeUndefined();

    fireEvent.click(groupOneButton);
    const remountedButtonOne = getObjectExpander(paneOne.container);
    expect(remountedButtonOne?.getAttribute("aria-expanded")).toBe("true");

    // paneTwo remains collapsed even though it renders the same token reference.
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
        id: "aria-group-1",
        type: "group",
      },
      { data: "Inside accessible group", id: "aria-group-2", type: "log" },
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
});
