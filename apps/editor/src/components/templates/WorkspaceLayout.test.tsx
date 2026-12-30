import { cleanup, render } from "@solidjs/testing-library";
import { createSignal, flush, resetErrorHalt } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useOptionalConsoleScroll,
  useWorkspaceLayout,
  WorkspaceLayout,
} from "./WorkspaceLayout.tsx";

const DEFAULT_INNER_WIDTH = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
    writable: true,
  });
}

function dragSeparator(separator: HTMLElement, movementX: number) {
  separator.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
    })
  );
  separator.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      movementX,
      pointerId: 1,
    })
  );
  separator.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
    })
  );
}

describe("WorkspaceLayout", () => {
  beforeEach(() => {
    setViewportWidth(1024);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn().mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    resetErrorHalt();
    setViewportWidth(DEFAULT_INNER_WIDTH);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  });

  it("sets default --editor-size CSS variable to 50% and supports defaultEditorSize", () => {
    const { container: defaultContainer } = render(() => (
      <WorkspaceLayout.Root>
        <WorkspaceLayout.Main>
          <WorkspaceLayout.Editor>
            <div />
          </WorkspaceLayout.Editor>
        </WorkspaceLayout.Main>
      </WorkspaceLayout.Root>
    ));

    expect(
      (
        defaultContainer.firstElementChild as HTMLElement
      ).style.getPropertyValue("--editor-size")
    ).toBe("50%");

    cleanup();

    const { container: customContainer } = render(() => (
      <WorkspaceLayout.Root defaultEditorSize={65}>
        <WorkspaceLayout.Main>
          <WorkspaceLayout.Editor>
            <div />
          </WorkspaceLayout.Editor>
        </WorkspaceLayout.Main>
      </WorkspaceLayout.Root>
    ));

    expect(
      (customContainer.firstElementChild as HTMLElement).style.getPropertyValue(
        "--editor-size"
      )
    ).toBe("65%");
  });

  it("resizes editor pane and clamps between 10% and 90% when dragging Resizer on desktop", () => {
    const onResizeDelta = vi.fn();
    const onResizeEnd = vi.fn();
    let mainRef: HTMLElement | undefined;

    const { container, getByRole } = render(() => (
      <WorkspaceLayout.Root>
        <WorkspaceLayout.Main
          ref={(el) => {
            mainRef = el;
          }}
        >
          <WorkspaceLayout.Editor>
            <div />
          </WorkspaceLayout.Editor>
          <WorkspaceLayout.Resizer
            onResizeDelta={onResizeDelta}
            onResizeEnd={onResizeEnd}
          />
          <WorkspaceLayout.Console>
            <div />
          </WorkspaceLayout.Console>
        </WorkspaceLayout.Main>
      </WorkspaceLayout.Root>
    ));

    const root = container.firstElementChild as HTMLElement;
    const main = getByRole("main");
    expect(mainRef).toBe(main);

    Object.defineProperty(main, "clientWidth", {
      configurable: true,
      value: 1000,
    });

    const separator = getByRole("separator");
    dragSeparator(separator, 150);
    flush();

    expect(root.style.getPropertyValue("--editor-size")).toBe("65%");
    expect(onResizeDelta).toHaveBeenCalledWith(150);
    expect(onResizeEnd).toHaveBeenCalledOnce();

    dragSeparator(separator, 500);
    flush();
    expect(root.style.getPropertyValue("--editor-size")).toBe("90%");

    dragSeparator(separator, -1000);
    flush();
    expect(root.style.getPropertyValue("--editor-size")).toBe("10%");
  });

  it("ignores resize deltas on mobile viewports or zero-width containers", () => {
    const { container, getByRole } = render(() => (
      <WorkspaceLayout.Root>
        <WorkspaceLayout.Main>
          <WorkspaceLayout.Editor>
            <div />
          </WorkspaceLayout.Editor>
          <WorkspaceLayout.Resizer />
          <WorkspaceLayout.Console>
            <div />
          </WorkspaceLayout.Console>
        </WorkspaceLayout.Main>
      </WorkspaceLayout.Root>
    ));

    const root = container.firstElementChild as HTMLElement;
    const main = getByRole("main");
    const separator = getByRole("separator");

    Object.defineProperty(main, "clientWidth", {
      configurable: true,
      value: 0,
    });
    dragSeparator(separator, 100);
    flush();
    expect(root.style.getPropertyValue("--editor-size")).toBe("50%");

    Object.defineProperty(main, "clientWidth", {
      configurable: true,
      value: 500,
    });
    setViewportWidth(640);
    dragSeparator(separator, 100);
    flush();
    expect(root.style.getPropertyValue("--editor-size")).toBe("50%");
  });

  it("defaults activePane to editor, switches panes, and keeps both panes mounted with preserved state", () => {
    const editorMounts = vi.fn();
    const consoleMounts = vi.fn();

    function StatefulChild(props: { label: string; onMount: () => void }) {
      props.onMount();
      const [count, setCount] = createSignal(0);
      return (
        <button
          data-testid={`counter-${props.label}`}
          onClick={() => setCount((prev) => prev + 1)}
          type="button"
        >
          {props.label}:{count()}
        </button>
      );
    }

    function PaneControls() {
      const { activePane, setActivePane } = useWorkspaceLayout();
      return (
        <div>
          <span data-testid="active-pane">{activePane()}</span>
          <button onClick={() => setActivePane("console")} type="button">
            Show console
          </button>
          <button onClick={() => setActivePane("editor")} type="button">
            Show editor
          </button>
        </div>
      );
    }

    const { getByRole, getByTestId } = render(() => (
      <WorkspaceLayout.Root>
        <WorkspaceLayout.Main>
          <WorkspaceLayout.Editor data-testid="editor-pane">
            <StatefulChild label="editor" onMount={editorMounts} />
          </WorkspaceLayout.Editor>
          <WorkspaceLayout.Console data-testid="console-pane">
            <StatefulChild label="console" onMount={consoleMounts} />
          </WorkspaceLayout.Console>
        </WorkspaceLayout.Main>
        <WorkspaceLayout.MobileBar>
          <PaneControls />
        </WorkspaceLayout.MobileBar>
      </WorkspaceLayout.Root>
    ));

    const editorPane = getByTestId("editor-pane");
    const consolePane = getByTestId("console-pane");
    const editorCounter = getByTestId("counter-editor");
    const consoleCounter = getByTestId("counter-console");

    expect(getByTestId("active-pane").textContent).toBe("editor");
    expect(editorPane.getAttribute("data-active")).toBe("true");
    expect(consolePane.getAttribute("data-active")).toBe("false");
    expect(editorPane.className.split(" ")).toContain("flex");
    expect(editorPane.className.split(" ")).not.toContain("hidden");
    expect(editorPane.className.split(" ")).not.toContain("border-b");
    expect(consolePane.className.split(" ")).toContain("hidden");
    expect(consolePane.className.split(" ")).toContain("md:flex");
    expect(consolePane.className.split(" ")).not.toContain("h-dvh");
    expect(consolePane.className.split(" ")).not.toContain("overflow-hidden");
    expect(consolePane.className.split(" ")).toContain("flex-1");
    expect(consolePane.className.split(" ")).toContain("md:h-auto");
    expect(consolePane.className.split(" ")).toContain("md:overflow-hidden");
    expect(consolePane.className.split(" ")).not.toContain("h-1/3");
    expect(consolePane.className.split(" ")).not.toContain("min-h-[200px]");

    editorCounter.click();
    flush();
    expect(editorCounter.textContent).toBe("editor:1");

    getByRole("button", { name: "Show console" }).click();
    flush();

    expect(getByTestId("active-pane").textContent).toBe("console");
    expect(editorPane.getAttribute("data-active")).toBe("false");
    expect(consolePane.getAttribute("data-active")).toBe("true");
    expect(editorPane.className.split(" ")).toContain("hidden");
    expect(editorPane.className.split(" ")).toContain("md:flex");
    expect(consolePane.className.split(" ")).toContain("flex");
    expect(consolePane.className.split(" ")).not.toContain("hidden");

    consoleCounter.click();
    flush();
    expect(consoleCounter.textContent).toBe("console:1");

    getByRole("button", { name: "Show editor" }).click();
    flush();

    expect(getByTestId("active-pane").textContent).toBe("editor");
    expect(getByTestId("counter-editor")).toBe(editorCounter);
    expect(getByTestId("counter-console")).toBe(consoleCounter);
    expect(editorCounter.textContent).toBe("editor:1");
    expect(consoleCounter.textContent).toBe("console:1");
    expect(editorMounts).toHaveBeenCalledOnce();
    expect(consoleMounts).toHaveBeenCalledOnce();
  });

  it("saves and restores window.scrollY per pane when switching below 768px", async () => {
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const scrollToSpy = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => undefined);

    let currentScrollY = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => currentScrollY,
    });

    function PaneControls() {
      const { setActivePane } = useWorkspaceLayout();
      return (
        <div>
          <button onClick={() => setActivePane("console")} type="button">
            Show console
          </button>
          <button onClick={() => setActivePane("editor")} type="button">
            Show editor
          </button>
        </div>
      );
    }

    try {
      setViewportWidth(390);
      const { getByRole } = render(() => (
        <WorkspaceLayout.Root>
          <WorkspaceLayout.Main>
            <WorkspaceLayout.Editor>
              <div />
            </WorkspaceLayout.Editor>
            <WorkspaceLayout.Console>
              <div />
            </WorkspaceLayout.Console>
          </WorkspaceLayout.Main>
          <WorkspaceLayout.MobileBar>
            <PaneControls />
          </WorkspaceLayout.MobileBar>
        </WorkspaceLayout.Root>
      ));

      // Scroll inside Code pane, then switch to Output.
      currentScrollY = 320;
      getByRole("button", { name: "Show console" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);

      // Scroll inside Output pane, then switch back to Code.
      currentScrollY = 140;
      getByRole("button", { name: "Show editor" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 320);

      // Switching back to the same pane is a no-op.
      scrollToSpy.mockClear();
      getByRole("button", { name: "Show editor" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).not.toHaveBeenCalled();

      // Switch to Output again and verify saved Output offset restores.
      currentScrollY = 500;
      getByRole("button", { name: "Show console" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 140);

      // Switching on desktop (>= 768px) does not touch window scroll.
      scrollToSpy.mockClear();
      setViewportWidth(1024);
      getByRole("button", { name: "Show editor" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).not.toHaveBeenCalled();
    } finally {
      scrollToSpy.mockRestore();
      if (originalScrollY) {
        Object.defineProperty(window, "scrollY", originalScrollY);
      } else {
        Object.defineProperty(window, "scrollY", {
          configurable: true,
          value: 0,
        });
      }
    }
  });

  it("skips saved window.scrollY restore when returning to Output with console auto-tail pinned", async () => {
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const scrollToSpy = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => undefined);

    let currentScrollY = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => currentScrollY,
    });

    function MockAutoTailConsole() {
      const consoleScroll = useOptionalConsoleScroll();
      return (
        <div>
          <button
            onClick={() => consoleScroll?.setAutoTailPinned(true)}
            type="button"
          >
            Pin console
          </button>
          <button
            onClick={() => consoleScroll?.setAutoTailPinned(false)}
            type="button"
          >
            Detach console
          </button>
        </div>
      );
    }

    function PaneControls() {
      const { setActivePane } = useWorkspaceLayout();
      return (
        <div>
          <button onClick={() => setActivePane("console")} type="button">
            Show console
          </button>
          <button onClick={() => setActivePane("editor")} type="button">
            Show editor
          </button>
        </div>
      );
    }

    try {
      setViewportWidth(390);
      const { getByRole } = render(() => (
        <WorkspaceLayout.Root>
          <WorkspaceLayout.Main>
            <WorkspaceLayout.Editor>
              <div />
            </WorkspaceLayout.Editor>
            <WorkspaceLayout.Console>
              <MockAutoTailConsole />
            </WorkspaceLayout.Console>
          </WorkspaceLayout.Main>
          <WorkspaceLayout.MobileBar>
            <PaneControls />
          </WorkspaceLayout.MobileBar>
        </WorkspaceLayout.Root>
      ));

      getByRole("button", { name: "Pin console" }).click();
      currentScrollY = 420;
      getByRole("button", { name: "Show console" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).not.toHaveBeenCalled();

      getByRole("button", { name: "Detach console" }).click();
      currentScrollY = 260;
      getByRole("button", { name: "Show editor" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 420);

      getByRole("button", { name: "Show console" }).click();
      flush();
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenLastCalledWith(0, 260);
    } finally {
      scrollToSpy.mockRestore();
      if (originalScrollY) {
        Object.defineProperty(window, "scrollY", originalScrollY);
      } else {
        Object.defineProperty(window, "scrollY", {
          configurable: true,
          value: 0,
        });
      }
    }
  });
});

describe("WorkspaceLayout context contract", () => {
  it("throws native ContextNotFoundError when useWorkspaceLayout is called outside WorkspaceLayout.Root", () => {
    function OrphanConsumer() {
      useWorkspaceLayout();
      return null;
    }

    let caught: unknown;
    try {
      render(() => <OrphanConsumer />);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor.name).toBe("ContextNotFoundError");
    expect((caught as Error).message).toContain(
      "has no provider above this read"
    );
  });

  it("throws native ContextNotFoundError when a subcomponent is rendered outside WorkspaceLayout.Root", () => {
    let caught: unknown;
    try {
      render(() => (
        <WorkspaceLayout.Editor>
          <div>Orphan</div>
        </WorkspaceLayout.Editor>
      ));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor.name).toBe("ContextNotFoundError");
  });

  it("throws native ContextNotFoundError when MobileBar is rendered outside WorkspaceLayout.Root", () => {
    let caught: unknown;
    try {
      render(() => (
        <WorkspaceLayout.MobileBar>
          <div>Orphan</div>
        </WorkspaceLayout.MobileBar>
      ));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor.name).toBe("ContextNotFoundError");
  });
});
