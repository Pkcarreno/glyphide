import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush, resetErrorHalt } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Popover, usePopover } from "./Popover.tsx";

afterEach(() => {
  cleanup();
  resetErrorHalt();
});

describe("Popover", () => {
  it("renders trigger and ignores content when closed", () => {
    render(() => (
      <Popover.Root>
        <Popover.Trigger>Open Popover</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner>
            <Popover.Popup>Hidden Content</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    expect(screen.queryByText("Open Popover")).not.toBeNull();
    expect(screen.queryByText("Hidden Content")).toBeNull();
  });

  it("opens popup on trigger click", async () => {
    render(() => (
      <Popover.Root>
        <Popover.Trigger>Open Popover</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner>
            <Popover.Popup>Hidden Content</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    expect(screen.queryByText("Hidden Content")).toBeNull();

    fireEvent.click(screen.getByText("Open Popover"));

    // Allow portal to render
    await Promise.resolve();

    expect(screen.queryByText("Hidden Content")).not.toBeNull();
  });

  it("when open, popup uses shadow-md, ring-1, text-xs, and p-2.5", async () => {
    render(() => (
      <Popover.Root>
        <Popover.Trigger>Open</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner>
            <Popover.Popup data-testid="popup">Content</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    fireEvent.click(screen.getByText("Open"));
    await Promise.resolve();

    const popup = screen.getByTestId("popup");
    expect(popup.className).toContain("shadow-md");
    expect(popup.className).toContain("ring-1");
    expect(popup.className).toContain("ring-on-surface/10");
    expect(popup.className).toContain("text-xs");
    expect(popup.className).toContain("p-2.5");
  });

  it("composes trigger and positioner refs and chains trigger onClick without breaking outside-click dismissal", async () => {
    const callerClick = vi.fn();
    let triggerEl: HTMLButtonElement | undefined;
    let positionerEl: HTMLDivElement | undefined;

    render(() => (
      <Popover.Root>
        <Popover.Trigger
          onClick={callerClick}
          ref={(el) => {
            triggerEl = el;
          }}
        >
          Open
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            data-testid="positioner"
            ref={(el) => {
              positionerEl = el;
            }}
          >
            <Popover.Popup>Popup Body</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    const trigger = screen.getByText("Open");
    expect(triggerEl).toBe(trigger);

    fireEvent.click(trigger);
    await Promise.resolve();

    expect(callerClick).toHaveBeenCalledOnce();
    const positioner = screen.getByTestId("positioner");
    expect(positionerEl).toBe(positioner);

    // Clicking inside positioner keeps popover open (proves internal positionerRef is intact)
    fireEvent.mouseDown(positioner);
    await Promise.resolve();
    expect(screen.queryByText("Popup Body")).not.toBeNull();

    // Clicking outside closes popover (proves both internal triggerRef and positionerRef are intact)
    fireEvent.mouseDown(document.body);
    await Promise.resolve();
    expect(screen.queryByText("Popup Body")).toBeNull();
  });

  it("throws native ContextNotFoundError when usePopover is called outside Popover.Root", () => {
    function OrphanConsumer() {
      usePopover();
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

  it("resets isPositioned when controlled isOpen changes to false", async () => {
    const [isOpen, setIsOpen] = createSignal(true);
    let capturedCtx!: ReturnType<typeof usePopover>;

    function Probe() {
      capturedCtx = usePopover();
      return null;
    }

    render(() => (
      <Popover.Root isOpen={isOpen()}>
        <Probe />
        <Popover.Trigger>Open</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner>
            <Popover.Popup>Body</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    flush();
    await vi.waitFor(() => {
      expect(capturedCtx.isPositioned()).toBe(true);
    });

    setIsOpen(false);
    flush();
    expect(capturedCtx.isPositioned()).toBe(false);
  });

  it("keeps pointer-events-auto on default positioner so popup actions stay clickable", async () => {
    const handleAction = vi.fn();

    render(() => (
      <Popover.Root>
        <Popover.Trigger>Open</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner data-testid="positioner">
            <Popover.Popup>
              <button onClick={handleAction} type="button">
                Apply
              </button>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    fireEvent.click(screen.getByText("Open"));
    await Promise.resolve();

    const positioner = screen.getByTestId("positioner");
    expect(positioner.classList.contains("pointer-events-auto")).toBe(true);
    expect(positioner.classList.contains("pointer-events-none")).toBe(false);

    fireEvent.click(screen.getByText("Apply"));
    expect(handleAction).toHaveBeenCalledOnce();
  });

  it("replaces pointer-events-auto when positioner class sets pointer-events-none", async () => {
    render(() => (
      <Popover.Root>
        <Popover.Trigger>Open</Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            class="pointer-events-none"
            data-testid="positioner"
          >
            <Popover.Popup>Body</Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ));

    fireEvent.click(screen.getByText("Open"));
    await Promise.resolve();

    const positioner = screen.getByTestId("positioner");
    expect(positioner.classList.contains("pointer-events-none")).toBe(true);
    expect(positioner.classList.contains("pointer-events-auto")).toBe(false);
  });
});
