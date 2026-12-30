import { language as cmLanguage } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorState, Text } from "@codemirror/state";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { EditorView } from "codemirror";
import { createSignal, flush } from "solid-js";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { CodeField } from "./CodeField.tsx";
import * as languageModule from "./language.ts";
import { getEditorAppearance } from "./theme.ts";

vi.mock("./language.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./language.ts")>();
  return {
    actualLoadLanguageExtension: actual.loadLanguageExtension,
    loadLanguageExtension: vi.fn((requestedLanguage?: string) =>
      actual.loadLanguageExtension(requestedLanguage)
    ),
  };
});

function getActualLoader() {
  return (
    languageModule as unknown as {
      actualLoadLanguageExtension: typeof languageModule.loadLanguageExtension;
    }
  ).actualLoadLanguageExtension;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function getEditorView(container: HTMLElement): EditorView {
  const cmElement = container.querySelector(".cm-editor");
  if (!cmElement) {
    throw new Error("Expected .cm-editor element to be rendered");
  }
  const view = EditorView.findFromDOM(cmElement as HTMLElement);
  if (!view) {
    throw new Error("Expected CodeMirror EditorView instance");
  }
  return view;
}

async function flushAsyncImports() {
  await Promise.resolve();
  await Promise.resolve();
  flush();
}

function mockLanguagePromises(
  resolvers: Partial<Record<string, () => Promise<Extension>>>
) {
  vi.mocked(languageModule.loadLanguageExtension).mockImplementation(
    (requestedLanguage?: string) => {
      const resolver = requestedLanguage
        ? resolvers[requestedLanguage]
        : undefined;
      return resolver ? resolver() : Promise.resolve([]);
    }
  );
}

async function withMutedConsoleError(
  runTest: (errorSpy: ReturnType<typeof vi.spyOn>) => Promise<void>
) {
  const errorSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);
  try {
    await runTest(errorSpy);
  } finally {
    errorSpy.mockRestore();
  }
}

beforeAll(() => {
  if (typeof window !== "undefined" && typeof window.Range !== "undefined") {
    window.Range.prototype.getBoundingClientRect = () => ({
      bottom: 0,
      height: 0,
      left: 0,
      right: 0,
      toJSON: () => {
        /* mock */
      },
      top: 0,
      width: 0,
      x: 0,
      y: 0,
    });
    window.Range.prototype.getClientRects = () =>
      ({
        item: () => null,
        length: 0,
        *[Symbol.iterator]() {
          /* mock */
        },
      }) as unknown as DOMRectList;
  }
});

describe("CodeField", () => {
  beforeEach(() => {
    const mockLoader = vi.mocked(languageModule.loadLanguageExtension);
    const actualLoader = getActualLoader();
    mockLoader.mockReset();
    mockLoader.mockImplementation((requestedLanguage?: string) =>
      actualLoader(requestedLanguage)
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders without crashing", () => {
    const { container } = render(() => <CodeField />);
    expect(container.querySelector(".cm-editor")).not.toBeNull();
  });

  it("initializes with default value", () => {
    const { container } = render(() => <CodeField value="const a = 1;" />);
    expect(container.textContent).toContain("const a = 1;");
  });

  it("updates when the value prop changes", () => {
    const onValueChange = vi.fn();
    render(() => <CodeField onValueChange={onValueChange} value="test" />);
    expect(screen.queryByText("test")).not.toBeNull();
  });

  it("fires onCursorChange when editor updates", async () => {
    const onCursorChange = vi.fn();
    const [val, setVal] = createSignal("test");
    render(() => <CodeField onCursorChange={onCursorChange} value={val()} />);

    setVal("new test");
    await waitFor(() => {
      expect(onCursorChange).toHaveBeenCalled();
      const [callArgs] = onCursorChange.mock.calls;
      // Expected to be called with at least line and column
      expect(callArgs[0]).toBe(1);
    });
  });

  it("applies syntax highlighting correctly", async () => {
    const { container } = render(() => (
      <CodeField language="javascript" value="const a = 1;" />
    ));

    await waitFor(() => {
      const highlightSpans = container.querySelectorAll(
        ".cm-content span[class^='ͼ']"
      );
      expect(highlightSpans.length).toBeGreaterThan(0);
    });
  });

  it("enables word wrap when isWordWrapEnabled is true", async () => {
    const { container } = render(() => (
      <CodeField isWordWrapEnabled={true} value="long text" />
    ));
    await waitFor(() => {
      expect(container.querySelector(".cm-lineWrapping")).not.toBeNull();
    });
  });

  it("disables word wrap when isWordWrapEnabled is false", async () => {
    const { container } = render(() => (
      <CodeField isWordWrapEnabled={false} value="long text" />
    ));
    await waitFor(() => {
      expect(container.querySelector(".cm-lineWrapping")).toBeNull();
    });
  });

  it("reconfigures appearance, word wrap, and read-only compartments dynamically", async () => {
    const [isDark, setIsDark] = createSignal(false);
    const [isWordWrapEnabled, setIsWordWrapEnabled] = createSignal(false);
    const [isReadOnly, setIsReadOnly] = createSignal(false);

    const { container } = render(() => (
      <CodeField
        isDark={isDark()}
        isReadOnly={isReadOnly()}
        isWordWrapEnabled={isWordWrapEnabled()}
        value="const x = 1;"
      />
    ));
    const view = getEditorView(container);

    expect(view.state.facet(EditorView.darkTheme)).toBe(false);
    expect(container.querySelector(".cm-lineWrapping")).toBeNull();
    expect(view.state.facet(EditorState.readOnly)).toBe(false);
    expect(view.state.facet(EditorView.editable)).toBe(true);

    setIsDark(true);
    setIsWordWrapEnabled(true);
    setIsReadOnly(true);
    flush();

    await waitFor(() => {
      expect(view.state.facet(EditorView.darkTheme)).toBe(true);
      expect(container.querySelector(".cm-lineWrapping")).not.toBeNull();
      expect(view.state.facet(EditorState.readOnly)).toBe(true);
      expect(view.state.facet(EditorView.editable)).toBe(false);
    });

    setIsDark(false);
    setIsWordWrapEnabled(false);
    setIsReadOnly(false);
    flush();

    await waitFor(() => {
      expect(view.state.facet(EditorView.darkTheme)).toBe(false);
      expect(container.querySelector(".cm-lineWrapping")).toBeNull();
      expect(view.state.facet(EditorState.readOnly)).toBe(false);
      expect(view.state.facet(EditorView.editable)).toBe(true);
    });
  });

  it("does not call onValueChange when value prop is updated programmatically", async () => {
    const onValueChange = vi.fn();
    const [val, setVal] = createSignal("initial");
    render(() => <CodeField onValueChange={onValueChange} value={val()} />);

    setVal("updated programmatically");
    await waitFor(() => {
      expect(screen.queryByText("updated programmatically")).not.toBeNull();
    });

    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("calls onValueChange when user edits document directly in CodeMirror", () => {
    const onValueChange = vi.fn();
    const { container } = render(() => (
      <CodeField onValueChange={onValueChange} value="hello" />
    ));

    const cmElement = container.querySelector(".cm-editor");
    expect(cmElement).not.toBeNull();

    const view = EditorView.findFromDOM(cmElement as HTMLElement);
    expect(view).toBeDefined();

    view?.dispatch({
      changes: { from: 5, insert: " world" },
      userEvent: "input",
    });

    expect(onValueChange).toHaveBeenCalledWith("hello world");
  });

  it("stringifies doc only once on controlled round-trip without re-dispatching to CodeMirror", () => {
    const [value, setValue] = createSignal("hello");
    const { container } = render(() => (
      <CodeField onValueChange={setValue} value={value()} />
    ));
    const view = getEditorView(container);
    const toStringSpy = vi.spyOn(Text.prototype, "toString");
    const dispatchSpy = vi.spyOn(view, "dispatch");

    view.dispatch({
      changes: { from: 5, insert: "!" },
      userEvent: "input",
    });
    flush();

    expect(value()).toBe("hello!");
    expect(toStringSpy).toHaveBeenCalledTimes(1);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
  });

  it("updates CodeMirror content on programmatic value change after a user edit without calling onValueChange", async () => {
    const [value, setValue] = createSignal("initial");
    const onValueChange = vi.fn((next: string) => setValue(next));
    const { container } = render(() => (
      <CodeField onValueChange={onValueChange} value={value()} />
    ));
    const view = getEditorView(container);

    view.dispatch({
      changes: { from: 7, insert: " edited" },
      userEvent: "input",
    });
    flush();
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(view.state.doc.toString()).toBe("initial edited");

    setValue("reset content");
    flush();

    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("reset content");
    });
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it("syncs programmatic value change accurately after an uncontrolled user edit", async () => {
    const [value, setValue] = createSignal("initial");
    const { container } = render(() => <CodeField value={value()} />);
    const view = getEditorView(container);

    view.dispatch({
      changes: { from: 7, insert: " local" },
      userEvent: "input",
    });
    flush();
    expect(view.state.doc.toString()).toBe("initial local");

    setValue("programmatic override");
    flush();

    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("programmatic override");
    });
  });

  it("invokes onBlur when CodeMirror content loses focus", () => {
    const onBlur = vi.fn();
    const { container } = render(() => (
      <CodeField onBlur={onBlur} value="hello" />
    ));

    const content = container.querySelector(".cm-content") as HTMLElement;
    expect(content).not.toBeNull();
    fireEvent.blur(content);

    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("ignores stale language import that resolves after a newer language selection", async () => {
    const actualLoader = getActualLoader();
    const javascriptDeferred = createDeferred<Extension>();
    const pythonDeferred = createDeferred<Extension>();

    mockLanguagePromises({
      javascript: () => javascriptDeferred.promise,
      python: () => pythonDeferred.promise,
    });

    const [selectedLanguage, setSelectedLanguage] =
      createSignal<string>("javascript");
    const { container } = render(() => (
      <CodeField language={selectedLanguage()} value="def run(): pass" />
    ));
    const view = getEditorView(container);

    setSelectedLanguage("python");
    flush();

    pythonDeferred.resolve(await actualLoader("python"));
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)?.name).toBe("python");
    });

    javascriptDeferred.resolve(await actualLoader("javascript"));
    await flushAsyncImports();

    expect(view.state.facet(cmLanguage)?.name).toBe("python");
  });

  it("switches languages dynamically and falls back to plaintext for unsupported languages", async () => {
    const [selectedLanguage, setSelectedLanguage] = createSignal<
      string | undefined
    >("javascript");
    const { container } = render(() => (
      <CodeField language={selectedLanguage()} value="const x = 1;" />
    ));
    const view = getEditorView(container);

    await waitFor(() => {
      expect(view.state.facet(cmLanguage)?.name).toBe("javascript");
    });

    setSelectedLanguage("python");
    flush();
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)?.name).toBe("python");
    });

    setSelectedLanguage("plaintext");
    flush();
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)).toBeNull();
    });

    setSelectedLanguage("javascript");
    flush();
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)?.name).toBe("javascript");
    });

    setSelectedLanguage("unknown-language");
    flush();
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)).toBeNull();
    });
  });

  it("handles rapid multi-switch chains and only applies the final language", async () => {
    const actualLoader = getActualLoader();
    const firstJavascriptDeferred = createDeferred<Extension>();
    const secondPythonDeferred = createDeferred<Extension>();
    const thirdJavascriptDeferred = createDeferred<Extension>();
    let javascriptLoadCount = 0;

    mockLanguagePromises({
      javascript: () => {
        javascriptLoadCount += 1;
        return javascriptLoadCount === 1
          ? firstJavascriptDeferred.promise
          : thirdJavascriptDeferred.promise;
      },
      python: () => secondPythonDeferred.promise,
    });

    const [selectedLanguage, setSelectedLanguage] =
      createSignal<string>("javascript");
    const { container } = render(() => (
      <CodeField language={selectedLanguage()} value="const x = 1;" />
    ));
    const view = getEditorView(container);

    setSelectedLanguage("python");
    flush();
    setSelectedLanguage("javascript");
    flush();

    thirdJavascriptDeferred.resolve(await actualLoader("javascript"));
    await waitFor(() => {
      expect(view.state.facet(cmLanguage)?.name).toBe("javascript");
    });

    secondPythonDeferred.resolve(await actualLoader("python"));
    firstJavascriptDeferred.resolve(await actualLoader("javascript"));
    await flushAsyncImports();

    expect(view.state.facet(cmLanguage)?.name).toBe("javascript");
  });

  it("falls back to plaintext and logs an error when active language import fails", async () => {
    await withMutedConsoleError(async (errorSpy) => {
      const [selectedLanguage, setSelectedLanguage] =
        createSignal<string>("python");
      const { container } = render(() => (
        <CodeField language={selectedLanguage()} value="def run(): pass" />
      ));
      const view = getEditorView(container);

      await waitFor(() => {
        expect(view.state.facet(cmLanguage)?.name).toBe("python");
      });

      vi.mocked(languageModule.loadLanguageExtension).mockRejectedValueOnce(
        new Error("Chunk load failed")
      );

      setSelectedLanguage("javascript");
      flush();

      await waitFor(() => {
        expect(view.state.facet(cmLanguage)).toBeNull();
      });

      expect(errorSpy).toHaveBeenCalledWith(
        "Error loading language engine for javascript:",
        expect.any(Error)
      );
    });
  });

  it("does not log or reconfigure when a superseded language import rejects", async () => {
    const actualLoader = getActualLoader();
    const javascriptDeferred = createDeferred<Extension>();
    const pythonDeferred = createDeferred<Extension>();

    await withMutedConsoleError(async (errorSpy) => {
      mockLanguagePromises({
        javascript: () => javascriptDeferred.promise,
        python: () => pythonDeferred.promise,
      });

      const [selectedLanguage, setSelectedLanguage] =
        createSignal<string>("javascript");
      const { container } = render(() => (
        <CodeField language={selectedLanguage()} value="def run(): pass" />
      ));
      const view = getEditorView(container);

      setSelectedLanguage("python");
      flush();

      pythonDeferred.resolve(await actualLoader("python"));
      await waitFor(() => {
        expect(view.state.facet(cmLanguage)?.name).toBe("python");
      });

      javascriptDeferred.reject(new Error("Stale chunk error"));
      await flushAsyncImports();

      expect(view.state.facet(cmLanguage)?.name).toBe("python");
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  it("cancels in-flight language import on unmount without dispatching to destroyed view", async () => {
    const actualLoader = getActualLoader();
    const javascriptDeferred = createDeferred<Extension>();

    await withMutedConsoleError(async (errorSpy) => {
      mockLanguagePromises({
        javascript: () => javascriptDeferred.promise,
      });

      const { container, unmount } = render(() => (
        <CodeField language="javascript" value="const a = 1;" />
      ));
      const view = getEditorView(container);
      const dispatchSpy = vi.spyOn(view, "dispatch");

      unmount();
      expect(dispatchSpy).not.toHaveBeenCalled();

      javascriptDeferred.resolve(await actualLoader("javascript"));
      await flushAsyncImports();

      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  it("defines unlayered theme bottom padding and mobile auto-height rules with visible vertical overflow", () => {
    const { container } = render(() => <CodeField value="const a = 1;" />);
    const wrapperClasses = (container.firstElementChild?.className ?? "").split(
      " "
    );
    expect(wrapperClasses).not.toContain("[&_.cm-content]:pb-32");
    expect(wrapperClasses).not.toContain("md:[&_.cm-content]:pb-1");
    expect(wrapperClasses).toContain("min-h-dvh");
    expect(wrapperClasses).toContain("md:h-full");
    expect(wrapperClasses).toContain("md:overflow-hidden");
    expect(wrapperClasses).not.toContain("h-full");
    expect(wrapperClasses).not.toContain("overflow-hidden");

    const themeExtension = getEditorAppearance(false) as unknown as Array<{
      value?: { getRules?: () => string };
    }>;
    const rules = themeExtension[1]?.value?.getRules?.() ?? "";
    expect(rules).toContain("padding-bottom: 4px");
    expect(rules).toContain("@media (max-width: 767px)");
    expect(rules).toContain("height: auto");
    expect(rules).toContain("min-height: 100dvh");
    expect(rules).toContain("overflow-x: auto");
    expect(rules).toContain("overflow-y: visible");
    expect(rules).toContain("padding-bottom: var(--mobile-dock-clearance)");
    expect(rules).toContain("@media (pointer: coarse)");
    expect(rules).toContain("font-size: max(var(--text-code), 16px)");
    expect(rules).toContain("font-size: var(--text-touch-input)");
  });

  it("reserves scrollMargins bottom clearance below 768px and returns 0 on desktop or with virtual keyboard open", () => {
    const originalInnerWidth = window.innerWidth;
    const originalInnerHeight = window.innerHeight;
    const originalVisualViewport = window.visualViewport;

    let viewportHeight = 800;
    const listeners = new Set<() => void>();
    const mockVisualViewport = {
      addEventListener: (type: string, listener: () => void) => {
        if (type === "resize") {
          listeners.add(listener);
        }
      },
      get height() {
        return viewportHeight;
      },
      removeEventListener: (type: string, listener: () => void) => {
        if (type === "resize") {
          listeners.delete(listener);
        }
      },
    };

    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: mockVisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 390,
    });

    const readBottomScrollMargin = (view: EditorView): number => {
      let bottom = 0;
      for (const provider of view.state.facet(EditorView.scrollMargins)) {
        const margin = provider(view)?.bottom ?? 0;
        if (margin > bottom) {
          bottom = margin;
        }
      }
      return bottom;
    };

    try {
      const { container } = render(() => <CodeField value="const a = 1;" />);
      const view = getEditorView(container);

      // Mobile (< 768px) with keyboard closed reserves dock clearance.
      expect(readBottomScrollMargin(view)).toBe(120);

      // Mobile with virtual keyboard open hides dock so margin returns 0.
      viewportHeight = 500;
      for (const listener of listeners) {
        listener();
      }
      flush();
      expect(readBottomScrollMargin(view)).toBe(0);

      // Closing keyboard restores mobile dock clearance.
      viewportHeight = 800;
      for (const listener of listeners) {
        listener();
      }
      flush();
      expect(readBottomScrollMargin(view)).toBe(120);

      // Desktop (>= 768px) returns 0 bottom margin.
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1024,
      });
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(readBottomScrollMargin(view)).toBe(0);
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalInnerWidth,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: originalVisualViewport,
      });
    }
  });

  it("requests measure and restores scroll offset after hidden-to-visible transition", () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const observers: Array<{
      callback: ResizeObserverCallback;
      targets: Set<Element>;
    }> = [];

    class MockResizeObserver implements ResizeObserver {
      private readonly record: {
        callback: ResizeObserverCallback;
        targets: Set<Element>;
      };

      constructor(callback: ResizeObserverCallback) {
        this.record = { callback, targets: new Set() };
        observers.push(this.record);
      }

      observe(target: Element) {
        this.record.targets.add(target);
      }

      unobserve(target: Element) {
        this.record.targets.delete(target);
      }

      disconnect() {
        this.record.targets.clear();
      }
    }

    globalThis.ResizeObserver = MockResizeObserver;
    try {
      const { container } = render(() => <CodeField value="const a = 1;" />);
      const wrapper = container.firstElementChild as HTMLDivElement;
      const view = getEditorView(container);
      const requestMeasureSpy = vi.spyOn(view, "requestMeasure");

      let wrapperHeight = 400;
      Object.defineProperty(wrapper, "clientHeight", {
        configurable: true,
        get: () => wrapperHeight,
      });
      Object.defineProperty(view.scrollDOM, "clientHeight", {
        configurable: true,
        get: () => wrapperHeight,
      });

      const notifyResize = () => {
        for (const observer of observers) {
          if (observer.targets.has(wrapper)) {
            observer.callback([], {} as ResizeObserver);
          }
        }
      };

      view.scrollDOM.scrollTop = 180;
      view.scrollDOM.scrollLeft = 40;
      fireEvent.scroll(view.scrollDOM);

      // Simulate display: none collapse resetting scroll offsets.
      wrapperHeight = 0;
      view.scrollDOM.scrollTop = 0;
      view.scrollDOM.scrollLeft = 0;
      notifyResize();

      expect(requestMeasureSpy).not.toHaveBeenCalled();

      // Simulate returning to visible layout.
      wrapperHeight = 400;
      notifyResize();

      expect(requestMeasureSpy).toHaveBeenCalledTimes(1);
      expect(view.scrollDOM.scrollTop).toBe(180);
      expect(view.scrollDOM.scrollLeft).toBe(40);
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});
