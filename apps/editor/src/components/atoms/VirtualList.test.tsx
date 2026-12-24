import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { ConsoleTokenView } from "../molecules/ConsoleTokenView/ConsoleTokenView.tsx";
import { VirtualList } from "./VirtualList.tsx";

interface RecordedObserver {
  callback: ResizeObserverCallback;
  targets: Set<Element>;
}

function createMockResizeObserver() {
  const observers: RecordedObserver[] = [];

  class MockResizeObserver implements ResizeObserver {
    private readonly record: RecordedObserver;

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

  function triggerRowResize(target: Element, height: number) {
    for (const observer of observers) {
      if (observer.targets.has(target)) {
        observer.callback(
          [
            {
              borderBoxSize: [
                { blockSize: height, inlineSize: 100 } as ResizeObserverSize,
              ],
              contentRect: { height } as DOMRectReadOnly,
              target,
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver
        );
      }
    }
    flush();
  }

  return { MockResizeObserver, triggerRowResize };
}

function getRowWrapper(container: HTMLElement, testId: string): HTMLDivElement {
  const wrapper = container.querySelector(`[data-testid="${testId}"]`)
    ?.parentElement as HTMLDivElement | null;
  if (!wrapper) {
    throw new Error(`Expected wrapper for test id "${testId}"`);
  }
  return wrapper;
}

describe("VirtualList", () => {
  it("renders correctly with an empty array", () => {
    const { container } = render(() => (
      <VirtualList
        items={[]}
        renderItem={(item) => <div>{item as string}</div>}
      />
    ));

    expect(container.textContent).toBe("");
  });

  it("renders the initial items based on container height", () => {
    const items = Array.from({ length: 100 }, (_, i) => `Item ${i}`);

    const { container } = render(() => (
      <VirtualList
        itemHeight={24}
        items={items}
        overscan={0} // To strictly test visible items
        renderItem={(item, index) => (
          <div>
            {index()}: {item}
          </div>
        )}
      />
    ));

    expect(container.textContent).not.toContain("Item 50");
  });

  it("slices the items based on scroll position", () => {
    const items = Array.from({ length: 100 }, (_, i) => `Item ${i}`);

    const { container } = render(() => (
      <VirtualList
        class="virtual-list"
        itemHeight={24}
        items={items}
        overscan={0}
        renderItem={(item, index) => (
          <div data-testid="item">
            {index()}: {item}
          </div>
        )}
      />
    ));

    const scrollContainer = container.querySelector(
      ".virtual-list"
    ) as HTMLDivElement;

    fireEvent.scroll(scrollContainer, { target: { scrollTop: 300 } });

    expect(scrollContainer).not.toBeNull();
  });

  it("persists expandable state of complex items when scrolled out and back into view", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      className: "Object",
      id: `item-${i}`,
      properties: { val: { type: "number" as const, value: i } },
      type: "object" as const,
    }));

    // Mock clientHeight on HTMLDivElement prototype so VirtualList measures it during mount
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 100, // 100px height container
    });

    try {
      const { container } = render(() => (
        <VirtualList
          class="virtual-list"
          itemHeight={50} // 2 items visible
          items={items}
          overscan={0}
          renderItem={(item) => (
            <div data-testid={`row-${item.id}`}>
              <ConsoleTokenView tokens={[item]} />
            </div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;

      const row0 = container.querySelector('[data-testid="row-item-0"]');
      expect(row0).not.toBeNull();
      const expander = row0?.querySelector("button");
      if (!expander) {
        throw new Error("Expander not found");
      }

      fireEvent.click(expander);
      expect(row0?.textContent).toContain("val:");

      fireEvent.scroll(scrollContainer, { target: { scrollTop: 5000 } });
      expect(container.querySelector('[data-testid="row-item-0"]')).toBeNull();

      fireEvent.scroll(scrollContainer, { target: { scrollTop: 0 } });

      const row0Again = container.querySelector('[data-testid="row-item-0"]');
      expect(row0Again).not.toBeNull();
      expect(row0Again?.textContent).toContain("val:");
    } finally {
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

  it("preserves DOM nodes and expansion state across object replacement when getKey matches", () => {
    const createToken = (val: number) => ({
      className: "Object",
      properties: { val: { type: "number" as const, value: val } },
      type: "object" as const,
    });

    const [items, setItems] = createSignal([
      { id: "row-a", token: createToken(1) },
      { id: "row-b", token: createToken(2) },
    ]);

    const { container } = render(() => (
      <VirtualList
        getKey={(item) => item.id}
        itemHeight={24}
        items={items()}
        renderItem={(item) => (
          <div data-testid={`item-${item.id}`}>
            <ConsoleTokenView tokens={[item.token]} />
          </div>
        )}
      />
    ));

    const rowABefore = container.querySelector('[data-testid="item-row-a"]');
    const expanderBefore = rowABefore?.querySelector("button");
    if (!(rowABefore && expanderBefore)) {
      throw new Error("Row or expander not found");
    }

    fireEvent.click(expanderBefore);
    expect(rowABefore.textContent).toContain("val:");

    // Replace items with new object and token instances sharing the same keys.
    setItems([
      { id: "row-a", token: createToken(10) },
      { id: "row-b", token: createToken(20) },
    ]);
    flush();

    const rowAAfter = container.querySelector('[data-testid="item-row-a"]');
    expect(rowAAfter).toBe(rowABefore);
    expect(rowAAfter?.querySelector("button")).toBe(expanderBefore);
    expect(rowAAfter?.textContent).toContain("val:");
  });

  it("updates index reactively in renderItem when preceding items change", () => {
    const [items, setItems] = createSignal([
      { id: "a", label: "Alpha" },
      { id: "b", label: "Beta" },
      { id: "c", label: "Gamma" },
    ]);

    const { container } = render(() => (
      <VirtualList
        getKey={(item) => item.id}
        itemHeight={24}
        items={items()}
        renderItem={(item, index) => (
          <div data-testid={`item-${item.id}`}>
            {index()}:{item.label}
          </div>
        )}
      />
    ));

    const betaEl = container.querySelector('[data-testid="item-b"]');
    const gammaEl = container.querySelector('[data-testid="item-c"]');
    expect(betaEl?.textContent).toBe("1:Beta");
    expect(gammaEl?.textContent).toBe("2:Gamma");

    setItems([
      { id: "b", label: "Beta" },
      { id: "c", label: "Gamma" },
    ]);
    flush();

    expect(container.querySelector('[data-testid="item-b"]')).toBe(betaEl);
    expect(container.querySelector('[data-testid="item-c"]')).toBe(gammaEl);
    expect(betaEl?.textContent).toBe("0:Beta");
    expect(gammaEl?.textContent).toBe("1:Gamma");

    setItems([
      { id: "z", label: "Zeta" },
      { id: "b", label: "Beta" },
      { id: "c", label: "Gamma" },
    ]);
    flush();

    expect(container.querySelector('[data-testid="item-b"]')).toBe(betaEl);
    expect(betaEl?.textContent).toBe("1:Beta");
    expect(gammaEl?.textContent).toBe("2:Gamma");
  });

  it("caches heights by resolved key and prunes stale keys when items shrink or clear", () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const { MockResizeObserver, triggerRowResize } = createMockResizeObserver();
    globalThis.ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const [items, setItems] = createSignal([
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta" },
      ]);

      const { container } = render(() => (
        <VirtualList
          class="virtual-list"
          getKey={(item) => item.id}
          itemHeight={24}
          items={items()}
          renderItem={(item) => (
            <div data-testid={`item-${item.id}`}>{item.label}</div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;
      expect(spacer.style.height).toBe("48px");

      const rowAWrapper = container.querySelector('[data-testid="item-a"]')
        ?.parentElement as HTMLDivElement;
      triggerRowResize(rowAWrapper, 80);
      expect(spacer.style.height).toBe("104px");

      const rowBWrapper = container.querySelector('[data-testid="item-b"]')
        ?.parentElement as HTMLDivElement;
      expect(rowBWrapper.style.transform).toBe("translateY(80px)");

      // Object replacement with the same key reuses the cached height.
      setItems([
        { id: "a", label: "Alpha v2" },
        { id: "b", label: "Beta" },
      ]);
      flush();
      expect(spacer.style.height).toBe("104px");

      // Shrinking removes "a" and prunes its cached height.
      setItems([{ id: "b", label: "Beta" }]);
      flush();
      expect(spacer.style.height).toBe("24px");

      setItems([
        { id: "a", label: "Alpha re-added" },
        { id: "b", label: "Beta" },
      ]);
      flush();
      expect(spacer.style.height).toBe("48px");

      // Clearing removes all cached heights.
      triggerRowResize(
        container.querySelector('[data-testid="item-b"]')
          ?.parentElement as HTMLDivElement,
        60
      );
      expect(spacer.style.height).toBe("84px");

      setItems([]);
      flush();
      expect(spacer.style.height).toBe("0px");

      setItems([{ id: "b", label: "Beta re-added" }]);
      flush();
      expect(spacer.style.height).toBe("24px");
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  it("supports indexed access and fetches only visible plus overscan items across 100,000 rows", () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 240,
    });

    try {
      const getItemSpy = vi.fn((index: number) => `row-${index}`);
      const getKeySpy = vi.fn((index: number) => index);

      const { container } = render(() => (
        <VirtualList
          class="virtual-list"
          count={100_000}
          getItem={getItemSpy}
          getKey={getKeySpy}
          itemHeight={24}
          overscan={2}
          renderItem={(item) => <div data-testid="indexed-row">{item}</div>}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;
      expect(spacer.style.height).toBe("2400000px");
      expect(getItemSpy.mock.calls.length).toBeLessThanOrEqual(20);
      expect(container.textContent).toContain("row-0");
      expect(container.textContent).not.toContain("row-50000");
    } finally {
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

  it("tracks taller and shorter row heights sparsely and prunes entries on front eviction", () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const { MockResizeObserver, triggerRowResize } = createMockResizeObserver();
    globalThis.ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const [rows, setRows] = createSignal([
        { id: 10, label: "r10" },
        { id: 11, label: "r11" },
        { id: 12, label: "r12" },
        { id: 13, label: "r13" },
      ]);

      const { container } = render(() => (
        <VirtualList
          class="virtual-list"
          count={rows().length}
          getItem={(index) => rows()[index]}
          getKey={(index) => rows()[index].id}
          itemHeight={24}
          renderItem={(item) => (
            <div data-testid={`sparse-${item.id}`}>{item.label}</div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;
      expect(spacer.style.height).toBe("96px");

      const row10 = container.querySelector('[data-testid="sparse-10"]')
        ?.parentElement as HTMLDivElement;
      const row11 = container.querySelector('[data-testid="sparse-11"]')
        ?.parentElement as HTMLDivElement;
      const row12 = container.querySelector('[data-testid="sparse-12"]')
        ?.parentElement as HTMLDivElement;
      const row13 = container.querySelector('[data-testid="sparse-13"]')
        ?.parentElement as HTMLDivElement;

      // Taller row 10 (+26) and shorter row 12 (-10) => net delta +16 => 112px.
      triggerRowResize(row10, 50);
      triggerRowResize(row12, 14);
      expect(spacer.style.height).toBe("112px");
      expect(row11.style.transform).toBe("translateY(50px)");
      expect(row12.style.transform).toBe("translateY(74px)");
      expect(row13.style.transform).toBe("translateY(88px)");

      // Front-evict row 10; row 12's shorter delta (-10) shifts cleanly to index 1.
      setRows([
        { id: 11, label: "r11" },
        { id: 12, label: "r12" },
        { id: 13, label: "r13" },
      ]);
      flush();
      expect(spacer.style.height).toBe("62px");
      expect(getRowWrapper(container, "sparse-11").style.transform).toBe(
        "translateY(0px)"
      );
      expect(getRowWrapper(container, "sparse-13").style.transform).toBe(
        "translateY(38px)"
      );
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  it("scales physical scroll height to 10,000,000 px so row #2,000,000 is reachable without CSS clipping", () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 480,
    });

    try {
      const { container } = render(() => (
        <VirtualList
          class="virtual-list"
          count={2_000_000}
          getItem={(index) => `Line ${index + 1}`}
          getKey={(index) => index}
          itemHeight={24}
          overscan={0}
          renderItem={(item, index) => (
            <div data-testid={`scaled-${index()}`}>{item}</div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;
      expect(spacer.style.height).toBe("10000000px");

      const firstRow = container.querySelector('[data-testid="scaled-0"]')
        ?.parentElement as HTMLDivElement;
      expect(firstRow.style.transform).toBe("translateY(0px)");

      // Jump to midpoint.
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 5_000_000 } });
      flush();
      const midRow = container.querySelector('[data-testid^="scaled-"]')
        ?.parentElement as HTMLDivElement;
      const midIndex = Number(
        midRow.firstElementChild
          ?.getAttribute("data-testid")
          ?.replace("scaled-", "")
      );
      expect(midIndex).toBeGreaterThan(990_000);
      expect(midIndex).toBeLessThan(1_010_000);
      const midTop = Number.parseFloat(
        midRow.style.transform.replace("translateY(", "")
      );
      expect(Math.abs(midTop - 5_000_000)).toBeLessThan(100);

      // Jump to bottom and verify row #2,000,000 (0-based index 1,999,999) renders cleanly inside 10,000,000 px.
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 9_999_520 } });
      flush();
      const lastRow = container.querySelector('[data-testid="scaled-1999999"]')
        ?.parentElement as HTMLDivElement;
      expect(lastRow).not.toBeNull();
      expect(lastRow.textContent).toBe("Line 2000000");
      expect(lastRow.style.transform).toBe("translateY(9999976px)");
    } finally {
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

  it("supports sticky autoTail: tracks appends, pauses on upward scroll, resumes at bottom, stays pinned on shrink, and resets on clear", () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 240,
    });

    vi.useFakeTimers();
    const rafCallbacks: FrameRequestCallback[] = [];
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;
    let nextRafId = 1;
    const rafMap = new Map<number, FrameRequestCallback>();
    globalThis.requestAnimationFrame = (callback) => {
      const id = nextRafId;
      nextRafId += 1;
      rafMap.set(id, callback);
      rafCallbacks.push(callback);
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
      const [count, setCount] = createSignal(20);
      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list"
          count={count()}
          getItem={(index) => `tail-${index}`}
          getKey={(index) => index}
          itemHeight={24}
          overscan={0}
          renderItem={(item) => <div>{item}</div>}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;

      // Initial 20 * 24 = 480; max scrollTop = 480 - 240 = 240.
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(240);

      // Appending keeps autoTail pinned to bottom.
      setCount(50);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(960);

      // Scrolling up pauses autoTail.
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 500 } });
      flush();
      setCount(60);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(500);

      // Scrolling within 1 row (24px) of bottom (1440 - 240 = 1200) resumes autoTail.
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 1180 } });
      flush();
      setCount(70);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(1440);

      // Browser shrink-clamp while pinned at bottom (e.g. eviction) keeps autoTail pinned.
      setCount(40);
      flush();
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 720 } });
      flush();
      setCount(80);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(1680);

      // Clearing to 0 resets scrollTop and re-pins for subsequent appends.
      setCount(0);
      flush();
      expect(scrollContainer.scrollTop).toBe(0);
      setCount(30);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(480);
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancelRaf;
      vi.useRealTimers();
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

  it("scrolls 1:1 on wheel above 10,000,000 px without row translateY churn or drift on append", () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLDivElement.prototype,
      "clientHeight"
    );
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 480,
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
      const [count, setCount] = createSignal(2_000_000);
      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list"
          count={count()}
          getItem={(index) => `Line ${index}`}
          getKey={(index) => index}
          itemHeight={24}
          overscan={0}
          renderItem={(item, index) => (
            <div data-testid={`wheel-row-${index()}`}>{item}</div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(9_999_520);

      const getFirstVisibleIndex = () => {
        const node = container.querySelector('[data-testid^="wheel-row-"]');
        return Number(
          node?.getAttribute("data-testid")?.replace("wheel-row-", "")
        );
      };

      expect(getFirstVisibleIndex()).toBe(1_999_980);
      const anchoredTransformBefore = getRowWrapper(
        container,
        "wheel-row-1999990"
      ).style.transform;

      // Wheel up 120 px (5 rows at 24 px each).
      fireEvent.wheel(scrollContainer, { deltaY: -120 });
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 9_999_400 } });
      flush();

      expect(getFirstVisibleIndex()).toBe(1_999_975);
      expect(
        getRowWrapper(container, "wheel-row-1999990").style.transform
      ).toBe(anchoredTransformBefore);

      // Streaming more rows while paused must not drift the viewport.
      setCount(2_100_000);
      flush();
      flushRaf();
      expect(getFirstVisibleIndex()).toBe(1_999_975);
      expect(
        getRowWrapper(container, "wheel-row-1999990").style.transform
      ).toBe(anchoredTransformBefore);

      // Scrollbar drag restores proportional scrubbing to row #0 and the new last row.
      fireEvent.pointerDown(scrollContainer);
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 0 } });
      flush();
      expect(getFirstVisibleIndex()).toBe(0);

      fireEvent.scroll(scrollContainer, { target: { scrollTop: 9_999_520 } });
      flush();
      expect(
        container.querySelector('[data-testid="wheel-row-2099999"]')
      ).not.toBeNull();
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

  it("detaches autoTail immediately on gentle upward wheel, avoids redundant ceiling writes, and does not snap back within 24 px", () => {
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
      const [count, setCount] = createSignal(20);
      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list"
          count={count()}
          getItem={(index) => `tail-${index}`}
          getKey={(index) => index}
          itemHeight={24}
          overscan={0}
          renderItem={(item) => <div>{item}</div>}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(240);

      // Gentle upward wheel while an autoTail rAF is pending detaches before rAF runs.
      setCount(30);
      flush();
      fireEvent.wheel(scrollContainer, { deltaY: -10 });
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(240);

      // Gentle upward scroll staying within 24 px of bottom must not snap back on append.
      setCount(20);
      flush();
      fireEvent.pointerDown(scrollContainer);
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 240 } });
      flush();
      fireEvent.wheel(scrollContainer, { deltaY: -10 });
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 230 } });
      flush();
      setCount(30);
      flush();
      flushRaf();
      expect(scrollContainer.scrollTop).toBe(230);

      // At the 10,000,000 px ceiling, streaming appends perform zero redundant scrollTop DOM writes.
      setCount(2_000_000);
      flush();
      fireEvent.pointerDown(scrollContainer);
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 9_999_760 } });
      flush();
      flushRaf();

      let scrollTopValue = scrollContainer.scrollTop;
      const scrollTopSetter = vi.fn((nextValue: number) => {
        scrollTopValue = nextValue;
      });
      Object.defineProperty(scrollContainer, "scrollTop", {
        configurable: true,
        get: () => scrollTopValue,
        set: scrollTopSetter,
      });

      setCount(2_000_100);
      flush();
      flushRaf();
      setCount(2_000_200);
      flush();
      flushRaf();
      expect(scrollTopSetter).not.toHaveBeenCalled();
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

  it("preserves non-tail scroll position and recalculates visible items across hidden-to-visible transitions", () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    const { MockResizeObserver, triggerRowResize } = createMockResizeObserver();

    globalThis.ResizeObserver = MockResizeObserver;
    try {
      const items = Array.from({ length: 100 }, (_, i) => `Row ${i}`);
      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list"
          itemHeight={24}
          items={items}
          overscan={0}
          renderItem={(item) => <div>{item}</div>}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;

      let height = 240;
      Object.defineProperty(scrollContainer, "clientHeight", {
        configurable: true,
        get: () => height,
      });

      triggerRowResize(scrollContainer, height);

      // Scroll away from the bottom to detach autoTail.
      fireEvent.wheel(scrollContainer, { deltaY: -100 });
      fireEvent.scroll(scrollContainer, { target: { scrollTop: 480 } });
      flush();
      expect(container.textContent).toContain("Row 20");

      // Collapse before the synthetic scroll reset fires to verify order independence.
      height = 0;
      triggerRowResize(scrollContainer, height);
      scrollContainer.scrollTop = 0;
      fireEvent.scroll(scrollContainer);

      height = 240;
      triggerRowResize(scrollContainer, height);

      expect(scrollContainer.scrollTop).toBe(480);
      expect(container.textContent).toContain("Row 20");
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  it("includes paddingBottom in spacer height, scroll mapping, and autoTail bottom targeting", () => {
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
      const [count, setCount] = createSignal(0);
      const [paddingBottom, setPaddingBottom] = createSignal(120);

      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list"
          count={count()}
          getItem={(index) => `padded-${index}`}
          getKey={(index) => index}
          itemHeight={24}
          overscan={0}
          paddingBottom={paddingBottom()}
          renderItem={(item, index) => (
            <div data-testid={`padded-${index()}`}>{item}</div>
          )}
        />
      ));

      const scrollContainer = container.querySelector(
        ".virtual-list"
      ) as HTMLDivElement;
      const spacer = scrollContainer.firstElementChild as HTMLDivElement;

      // Empty list keeps spacer height at 0px regardless of paddingBottom.
      expect(spacer.style.height).toBe("0px");

      // 20 * 24 = 480 + 120 paddingBottom = 600; autoTail target = 600 - 240 = 360.
      setCount(20);
      flush();
      flushRaf();
      expect(spacer.style.height).toBe("600px");
      expect(scrollContainer.scrollTop).toBe(360);

      // Removing paddingBottom (e.g. desktop viewport) collapses spacer and autoTail target.
      setPaddingBottom(0);
      flush();
      flushRaf();
      expect(spacer.style.height).toBe("480px");
      expect(scrollContainer.scrollTop).toBe(240);

      // Scaled list (2,000,000 rows) keeps the final row clearing paddingBottom above the bottom edge.
      setPaddingBottom(120);
      setCount(2_000_000);
      flush();
      flushRaf();
      expect(spacer.style.height).toBe("10000000px");
      expect(scrollContainer.scrollTop).toBe(9_999_760);

      const lastRow = container.querySelector('[data-testid="padded-1999999"]')
        ?.parentElement as HTMLDivElement;
      expect(lastRow).not.toBeNull();
      // Last row bottom (translateY + 24) sits at 10,000,000 - 120 = 9,999,880.
      expect(lastRow.style.transform).toBe("translateY(9999856px)");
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

  it("supports scrollMode='window' with bottom padding clearance, sticky autoTail, detach/re-pin, and 10,000,000 px scaling", () => {
    const originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight"
    );
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const originalScrollTo = window.scrollTo;

    let currentScrollY = 0;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 480,
    });
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => currentScrollY,
    });
    window.scrollTo = vi.fn((_x: number, y: number) => {
      currentScrollY = y;
    }) as unknown as typeof window.scrollTo;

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

    const onAutoTailPinChange = vi.fn();

    try {
      const [count, setCount] = createSignal(40);
      const { container } = render(() => (
        <VirtualList
          autoTail
          class="virtual-list-window"
          count={count()}
          getItem={(index) => `win-row-${index}`}
          getKey={(index) => index}
          itemHeight={24}
          onAutoTailPinChange={onAutoTailPinChange}
          overscan={0}
          paddingBottom={120}
          renderItem={(item, index) => (
            <div data-testid={`win-${index()}`}>{item}</div>
          )}
          scrollMode="window"
        />
      ));

      const root = container.querySelector(
        ".virtual-list-window"
      ) as HTMLDivElement;
      const spacer = root.firstElementChild as HTMLDivElement;

      expect(root.getAttribute("data-scroll-mode")).toBe("window");
      expect(root.className.split(" ")).not.toContain("overflow-y-auto");
      // 40 * 24 = 960 + 120 paddingBottom = 1080; target window.scrollY = 1080 - 480 = 600.
      expect(spacer.style.height).toBe("1080px");
      flushRaf();
      expect(currentScrollY).toBe(600);

      // Scrolling up on window detaches auto-tail and reports false.
      currentScrollY = 200;
      window.dispatchEvent(new Event("scroll"));
      flush();
      expect(onAutoTailPinChange).toHaveBeenLastCalledWith(false);

      // Appending while detached does not yank window.scrollY back down.
      setCount(60);
      flush();
      flushRaf();
      expect(currentScrollY).toBe(200);

      // Scrolling down to the bottom (60 * 24 + 120 - 480 = 1080) re-pins auto-tail.
      currentScrollY = 1080;
      window.dispatchEvent(new Event("scroll"));
      flush();
      expect(onAutoTailPinChange).toHaveBeenLastCalledWith(true);

      // Scaled 2,000,000-row list caps physical spacer at 10,000,000 px and keeps final row above paddingBottom.
      setCount(2_000_000);
      flush();
      flushRaf();
      expect(spacer.style.height).toBe("10000000px");
      expect(currentScrollY).toBe(9_999_520);
      const lastRow = container.querySelector('[data-testid="win-1999999"]')
        ?.parentElement as HTMLDivElement;
      expect(lastRow).not.toBeNull();
      expect(lastRow.style.transform).toBe("translateY(9999856px)");
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancelRaf;
      window.scrollTo = originalScrollTo;
      if (originalInnerHeight) {
        Object.defineProperty(window, "innerHeight", originalInnerHeight);
      }
      if (originalScrollY) {
        Object.defineProperty(window, "scrollY", originalScrollY);
      }
    }
  });

  it("ignores window scroll events while isActive is false and re-pins when reactivated", () => {
    const originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight"
    );
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const originalScrollTo = window.scrollTo;

    let currentScrollY = 0;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 480,
    });
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => currentScrollY,
    });
    window.scrollTo = vi.fn((_x: number, y: number) => {
      currentScrollY = y;
    }) as unknown as typeof window.scrollTo;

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

    const onAutoTailPinChange = vi.fn();

    try {
      const [isActive, setIsActive] = createSignal(false);
      render(() => (
        <VirtualList
          autoTail
          count={50}
          getItem={(index) => `inactive-${index}`}
          getKey={(index) => index}
          isActive={isActive()}
          itemHeight={24}
          onAutoTailPinChange={onAutoTailPinChange}
          overscan={0}
          renderItem={(item) => <div>{item}</div>}
          scrollMode="window"
        />
      ));

      // Scrolling another pane while inactive must not detach auto-tail or move window.
      currentScrollY = 300;
      window.dispatchEvent(new Event("scroll"));
      flush();
      flushRaf();
      expect(onAutoTailPinChange).not.toHaveBeenCalled();
      expect(currentScrollY).toBe(300);

      // Activating while pinned scrolls window to bottom (50 * 24 - 480 = 720).
      setIsActive(true);
      flush();
      flushRaf();
      expect(currentScrollY).toBe(720);
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancelRaf;
      window.scrollTo = originalScrollTo;
      if (originalInnerHeight) {
        Object.defineProperty(window, "innerHeight", originalInnerHeight);
      }
      if (originalScrollY) {
        Object.defineProperty(window, "scrollY", originalScrollY);
      }
    }
  });
});
