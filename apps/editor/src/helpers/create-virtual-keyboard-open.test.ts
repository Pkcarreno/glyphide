import { createRoot, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVirtualKeyboardOpen } from "./create-virtual-keyboard-open.ts";

interface MockVisualViewport extends EventTarget {
  height: number;
  scale?: number;
  width: number;
}

function createMockVisualViewport(
  height: number,
  width = 390,
  scale = 1
): MockVisualViewport {
  const target = new EventTarget() as MockVisualViewport;
  target.height = height;
  target.scale = scale;
  target.width = width;
  return target;
}

function setInnerHeight(height: number) {
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: height,
    writable: true,
  });
}

function setVisualViewport(viewport: MockVisualViewport | null | undefined) {
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: viewport,
    writable: true,
  });
}

const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(
  window,
  "innerHeight"
);
const originalVisualViewportDescriptor = Object.getOwnPropertyDescriptor(
  window,
  "visualViewport"
);

function restoreViewportDescriptors() {
  if (originalInnerHeightDescriptor) {
    Object.defineProperty(window, "innerHeight", originalInnerHeightDescriptor);
  }
  if (originalVisualViewportDescriptor) {
    Object.defineProperty(
      window,
      "visualViewport",
      originalVisualViewportDescriptor
    );
  } else {
    Reflect.deleteProperty(window, "visualViewport");
  }
}

function setupVirtualKeyboardObserver() {
  let disposeRoot!: () => void;
  let isOpen!: () => boolean;
  createRoot((dispose) => {
    disposeRoot = dispose;
    isOpen = createVirtualKeyboardOpen();
  });
  return { dispose: disposeRoot, isOpen };
}

describe("createVirtualKeyboardOpen", () => {
  afterEach(() => {
    restoreViewportDescriptors();
    vi.restoreAllMocks();
  });

  it("returns false when window.visualViewport is null or undefined", () => {
    setInnerHeight(844);

    setVisualViewport(null);
    createRoot((dispose) => {
      const isOpen = createVirtualKeyboardOpen();
      expect(isOpen()).toBe(false);
      dispose();
    });

    setVisualViewport(undefined);
    createRoot((dispose) => {
      const isOpen = createVirtualKeyboardOpen();
      expect(isOpen()).toBe(false);
      dispose();
    });
  });

  it("initializes to true when visual viewport height is already more than 150px below innerHeight", () => {
    setInnerHeight(844);
    setVisualViewport(createMockVisualViewport(500));

    createRoot((dispose) => {
      const isOpen = createVirtualKeyboardOpen();
      expect(isOpen()).toBe(true);
      dispose();
    });
  });

  it("stays false at 150px drop, turns true at 151px drop, and resets to false when height recovers", () => {
    const viewport = createMockVisualViewport(844);
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      expect(isOpen()).toBe(false);

      viewport.height = 694;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);

      viewport.height = 693;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(true);

      viewport.height = 844;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);
    } finally {
      dispose();
    }
  });

  it("stays false when layout viewport and visual viewport shrink together", () => {
    const viewport = createMockVisualViewport(844);
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      expect(isOpen()).toBe(false);

      setInnerHeight(500);
      viewport.height = 500;
      window.dispatchEvent(new Event("resize"));
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);
    } finally {
      dispose();
    }
  });

  it("reacts to window resize when innerHeight changes relative to visualViewport height", () => {
    const viewport = createMockVisualViewport(500);
    setInnerHeight(500);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      expect(isOpen()).toBe(false);

      setInnerHeight(844);
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(true);

      setInnerHeight(650);
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);
    } finally {
      dispose();
    }
  });

  it("removes resize listeners from the original visualViewport and window on dispose", () => {
    const viewport = createMockVisualViewport(844);
    const removeViewportListenerSpy = vi.spyOn(viewport, "removeEventListener");
    const removeWindowListenerSpy = vi.spyOn(window, "removeEventListener");
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    // Replace window.visualViewport before cleanup to make sure the original reference is detached.
    setVisualViewport(createMockVisualViewport(844));
    dispose();

    expect(removeViewportListenerSpy).toHaveBeenCalledWith(
      "resize",
      expect.any(Function)
    );
    expect(removeWindowListenerSpy).toHaveBeenCalledWith(
      "resize",
      expect.any(Function)
    );

    viewport.height = 400;
    viewport.dispatchEvent(new Event("resize"));
    flush();
    expect(isOpen()).toBe(false);
  });

  it("stays false when pinch-to-zoom shrinks visualViewport height without an open keyboard", () => {
    const viewport = createMockVisualViewport(844, 390, 1);
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      viewport.scale = 2.5;
      viewport.height = 337.6;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);
    } finally {
      dispose();
    }
  });

  it("detects an open virtual keyboard while pinch-zoomed and resets when the keyboard closes", () => {
    const viewport = createMockVisualViewport(844, 390, 1);
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      viewport.scale = 2;
      viewport.height = 250;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(true);

      viewport.height = 422;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(false);
    } finally {
      dispose();
    }
  });

  it("falls back to scale 1 when visualViewport.scale is undefined, zero, or NaN", () => {
    const viewport = createMockVisualViewport(500, 390, undefined);
    setInnerHeight(844);
    setVisualViewport(viewport);

    const { dispose, isOpen } = setupVirtualKeyboardObserver();

    try {
      expect(isOpen()).toBe(true);

      viewport.scale = 0;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(true);

      viewport.scale = Number.NaN;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(isOpen()).toBe(true);
    } finally {
      dispose();
    }
  });
});
