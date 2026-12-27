import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationItem } from "../../core/models/notifications.ts";
import { Toaster } from "./Toaster.tsx";

const [mockActiveToasts, setMockActiveToasts] = createSignal<
  NotificationItem[]
>([]);
const mockDismissToast = vi.fn();

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    notifications: {
      activeToasts: mockActiveToasts,
      dismissToast: mockDismissToast,
    },
  }),
}));

describe("Toaster", () => {
  beforeEach(() => {
    setMockActiveToasts([]);
    mockDismissToast.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders empty when no active toasts", () => {
    const { container } = render(() => <Toaster />);
    expect(container.querySelector(".max-w-sm")).toBeNull();
    const outer = container.firstElementChild as HTMLElement;
    const outerClasses = outer.className.split(" ");
    expect(outer.getAttribute("aria-live")).toBe("assertive");
    expect(outer.children.length).toBe(0);
    expect(outerClasses).toContain("sr-only");
    expect(outerClasses).not.toContain("fixed");
    expect(outerClasses).not.toContain("inset-0");
  });

  it("renders active toasts", () => {
    setMockActiveToasts([
      {
        id: "1",
        timestamp: Date.now(),
        title: "Toast 1",
        type: "info",
      },
      {
        id: "2",
        timestamp: Date.now(),
        title: "Toast 2",
        type: "success",
      },
    ]);

    const { getByText } = render(() => <Toaster />);

    expect(getByText("Toast 1")).toBeTruthy();
    expect(getByText("Toast 2")).toBeTruthy();
  });

  it("calls notifications.dismissToast when a toast is closed", () => {
    setMockActiveToasts([
      {
        id: "toast-to-dismiss",
        timestamp: Date.now(),
        title: "Toast to dismiss",
        type: "info",
      },
    ]);

    const { getByRole } = render(() => <Toaster />);

    const closeButton = getByRole("button", { name: "Close" });
    fireEvent.click(closeButton);

    expect(mockDismissToast).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);

    expect(mockDismissToast).toHaveBeenCalledWith("toast-to-dismiss");
  });

  it("aligns toasts to the top edge below safe area on mobile and bottom-right on desktop", () => {
    setMockActiveToasts([
      {
        id: "1",
        timestamp: Date.now(),
        title: "Toast 1",
        type: "info",
      },
    ]);
    const { container } = render(() => <Toaster />);
    const outer = container.firstElementChild as HTMLElement;
    const inner = outer.firstElementChild as HTMLElement;
    const outerClasses = outer.className.split(" ");
    const innerClasses = inner.className.split(" ");

    expect(outerClasses).toContain("fixed");
    expect(outerClasses).toContain(
      "top-[calc(env(safe-area-inset-top,0px)+1rem)]"
    );
    expect(outerClasses).toContain(
      "right-[calc(env(safe-area-inset-right,0px)+1rem)]"
    );
    expect(outerClasses).toContain(
      "left-[calc(env(safe-area-inset-left,0px)+1rem)]"
    );
    expect(outerClasses).toContain("justify-start");
    expect(outerClasses).toContain("items-center");
    expect(outerClasses).toContain("md:top-auto");
    expect(outerClasses).toContain("md:right-6");
    expect(outerClasses).toContain("md:bottom-14");
    expect(outerClasses).toContain("md:left-auto");
    expect(outerClasses).toContain("md:w-full");
    expect(outerClasses).toContain("md:max-w-sm");
    expect(outerClasses).toContain("md:items-end");
    expect(outerClasses).toContain("md:justify-end");
    expect(outerClasses).not.toContain("inset-0");
    expect(outerClasses).not.toContain("top-0");
    expect(outerClasses).not.toContain("bottom-0");
    expect(outerClasses.some((cls) => cls.startsWith("sm:"))).toBe(false);

    expect(innerClasses).toContain("justify-start");
    expect(innerClasses).toContain("md:items-end");
    expect(innerClasses).toContain("md:justify-end");
    expect(innerClasses.some((cls) => cls.startsWith("sm:"))).toBe(false);
  });
});
