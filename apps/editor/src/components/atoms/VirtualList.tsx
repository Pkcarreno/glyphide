import type { JSX } from "@solidjs/web";
import type { Accessor, FlowProps, VoidProps } from "solid-js";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  untrack,
} from "solid-js";
import {
  computeScrollMapping,
  MAX_PHYSICAL_SCROLL_HEIGHT,
  reanchorScaledScroll,
  SparseHeightIndex,
} from "../../helpers/virtual-list-layout.ts";

const DIRECT_SCROLL_RECENCY_MS = 300;

type ItemKey<T> = T | string | number;

interface VirtualListBaseProps<T> {
  /** Keeps the viewport pinned to the bottom during streaming appends. */
  autoTail?: boolean;
  /** CSS classes for the scroll container. */
  class?: string;
  /** Estimated height in pixels for unmeasured items. */
  itemHeight?: number;
  /** Number of items to render outside the visible window. */
  overscan?: number;
  /** Extra bottom padding in pixels included in spacer height, scroll mapping, and auto-tail math. */
  paddingBottom?: number;
  /** Render callback for each visible item. */
  renderItem: (item: T, index: Accessor<number>) => JSX.Element;
}

interface VirtualListArrayProps<T> extends VirtualListBaseProps<T> {
  count?: never;
  getItem?: never;
  /** Optional key resolver for stable item identity across reference changes. */
  getKey?: (item: NoInfer<T>) => string | number;
  /** Full array of items for legacy array-backed lists. */
  items: readonly T[];
}

interface VirtualListIndexedProps<T> extends VirtualListBaseProps<T> {
  /** Total item count in the indexed data source. */
  count: number;
  /** Lazy accessor returning the item at `index`. */
  getItem: (index: number) => T;
  /** Optional key resolver returning a stable row key at `index`. */
  getKey?: (index: number) => string | number;
  items?: never;
}

/**
 * Configuration props for the `VirtualList` component.
 * Supports either indexed lazy access (`count`, `getItem`, `getKey`) or a raw
 * `items` array.
 */
type VirtualListProps<T> =
  VirtualListIndexedProps<T> | VirtualListArrayProps<T>;

interface RowElementMetadata<T> {
  getIndex: Accessor<number>;
  key: ItemKey<T>;
}

interface VirtualRowProps<T> {
  elementMetadataMap: WeakMap<Element, RowElementMetadata<T>>;
  index: Accessor<number>;
  itemKey: ItemKey<T>;
  observer?: ResizeObserver;
  offset: number;
}

function areKeyArraysEqual<T>(
  previous: readonly ItemKey<T>[],
  next: readonly ItemKey<T>[]
): boolean {
  if (previous.length !== next.length) {
    return false;
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index] !== next[index]) {
      return false;
    }
  }
  return true;
}

function VirtualRow<T>(props: FlowProps<VirtualRowProps<T>>) {
  let element: HTMLDivElement | undefined;

  onSettled(() => {
    if (element) {
      props.elementMetadataMap.set(element, {
        getIndex: props.index,
        key: props.itemKey,
      });
    }
    return () => {
      if (element) {
        props.elementMetadataMap.delete(element);
      }
    };
  });

  createEffect(
    () => props.observer,
    (observer) => {
      const observedElement = element;
      if (!(observedElement && observer)) {
        return;
      }
      observer.observe(observedElement);
      return () => {
        observer.unobserve(observedElement);
      };
    }
  );

  return (
    <div
      class="absolute top-0 left-0 w-full"
      ref={(el) => {
        element = el;
      }}
      style={{
        transform: `translateY(${props.offset}px)`,
      }}
    >
      {props.children}
    </div>
  );
}

/**
 * Dependency-free virtual list with O(1) appends via a sparse index of
 * measured height deltas, O(log M) scroll lookup (where M is the number of
 * rows whose height differs from `itemHeight`), scroll scaling capped at
 * 10,000,000 px, and optional sticky `autoTail`.
 */
export function VirtualList<T>(rawProps: VoidProps<VirtualListProps<T>>) {
  let scrollContainerElement: HTMLDivElement | undefined;
  const [scrollTop, setScrollTop] = createSignal(0);
  const [scrollOffset, setScrollOffset] = createSignal(0);
  const [isScrollAnchored, setIsScrollAnchored] = createSignal(false);
  const [clientHeight, setClientHeight] = createSignal(0);
  const [itemHeightsVersion, setItemHeightsVersion] = createSignal(0);
  const [isPinnedToBottom, setIsPinnedToBottom] = createSignal(true);
  const [itemHeightObserver, setItemHeightObserver] =
    createSignal<ResizeObserver>();

  const heightIndex = new SparseHeightIndex<ItemKey<T>>();
  const elementMetadataMap = new WeakMap<Element, RowElementMetadata<T>>();

  let lastScrollTop = 0;
  let lastMaxPhysicalScrollTop = 0;
  let programmaticScrollTarget: number | null = null;
  let autoTailFrameId: number | null = null;
  let lastDirectScrollTimestamp = 0;
  let isDraggingScrollbar = false;
  let lastTouchY: number | null = null;

  const isIndexed = () => typeof rawProps.count === "number";
  const defaultItemHeight = () => rawProps.itemHeight ?? 24;
  const overscan = () => rawProps.overscan ?? 10;
  const bottomPadding = () => Math.max(0, rawProps.paddingBottom ?? 0);
  const isAutoTail = () => rawProps.autoTail ?? false;
  const containerClass = () => rawProps.class ?? "";

  const totalCount = () => {
    if (isIndexed()) {
      return rawProps.count ?? 0;
    }
    return rawProps.items?.length ?? 0;
  };

  function getKeyAt(index: number): ItemKey<T> {
    if (isIndexed()) {
      const keyResolver = rawProps.getKey as
        | ((rowIndex: number) => string | number)
        | undefined;
      return keyResolver ? keyResolver(index) : index;
    }
    const item = rawProps.items?.[index] as T;
    const keyResolver = rawProps.getKey as
      | ((value: T) => string | number)
      | undefined;
    return keyResolver ? keyResolver(item) : item;
  }

  function getItemAt(index: number): T {
    if (isIndexed()) {
      return (rawProps.getItem as (rowIndex: number) => T)(index);
    }
    return rawProps.items?.[index] as T;
  }

  const layoutState = createMemo(() => {
    const version = itemHeightsVersion();
    const count = totalCount();
    const rowDefaultHeight = defaultItemHeight();

    heightIndex.reconcile(count, getKeyAt, rowDefaultHeight);
    const rowsLogicalHeight = heightIndex.getTotalLogicalHeight(
      count,
      rowDefaultHeight
    );
    const totalLogicalHeight =
      count > 0 ? rowsLogicalHeight + bottomPadding() : 0;

    return { count, rowDefaultHeight, totalLogicalHeight, version };
  });

  const scrollMapping = createMemo(() => {
    const { totalLogicalHeight } = layoutState();
    const viewportHeight = clientHeight();
    if (isAutoTail() && isPinnedToBottom()) {
      const effectivePhysicalScrollTop = Math.max(
        0,
        Math.min(totalLogicalHeight, MAX_PHYSICAL_SCROLL_HEIGHT) -
          viewportHeight
      );
      return computeScrollMapping(
        totalLogicalHeight,
        viewportHeight,
        effectivePhysicalScrollTop
      );
    }
    return computeScrollMapping(
      totalLogicalHeight,
      viewportHeight,
      scrollTop(),
      isScrollAnchored() ? scrollOffset() : undefined
    );
  });

  const physicalScrollHeight = () => scrollMapping().physicalScrollHeight;
  const logicalScrollOffset = createMemo(() => scrollMapping().scrollOffset);

  const visibleRange = createMemo(() => {
    const { count, rowDefaultHeight } = layoutState();
    const { logicalScrollTop } = scrollMapping();
    return heightIndex.findVisibleRange(
      count,
      logicalScrollTop,
      clientHeight(),
      rowDefaultHeight,
      overscan()
    );
  });

  const visibleKeys = createMemo(
    () => {
      const { start, end } = visibleRange();
      layoutState();
      const keys: ItemKey<T>[] = [];
      for (let index = start; index < end; index += 1) {
        keys.push(getKeyAt(index));
      }
      return keys;
    },
    { equals: areKeyArraysEqual }
  );

  function cancelAutoTailFrame(): void {
    if (autoTailFrameId !== null) {
      cancelAnimationFrame(autoTailFrameId);
      autoTailFrameId = null;
    }
  }

  function scheduleAutoTailScroll(): void {
    if (autoTailFrameId !== null) {
      return;
    }
    autoTailFrameId = requestAnimationFrame(() => {
      autoTailFrameId = null;
      if (
        !(scrollContainerElement && isAutoTail() && untrack(isPinnedToBottom))
      ) {
        return;
      }
      const contentHeight = Math.max(
        untrack(physicalScrollHeight),
        scrollContainerElement.scrollHeight
      );
      const targetTop = Math.max(0, contentHeight - untrack(clientHeight));
      // Skip redundant DOM writes at the ceiling so compositor scroll animations are not aborted.
      if (Math.abs(scrollContainerElement.scrollTop - targetTop) <= 0.5) {
        lastScrollTop = scrollContainerElement.scrollTop;
        lastMaxPhysicalScrollTop = targetTop;
        if (Math.abs(untrack(scrollTop) - targetTop) > 0.5) {
          setScrollTop(targetTop);
        }
        return;
      }
      programmaticScrollTarget = targetTop;
      lastScrollTop = targetTop;
      lastMaxPhysicalScrollTop = targetTop;
      scrollContainerElement.scrollTop = targetTop;
      setScrollTop(targetTop);
    });
  }

  function anchorCurrentOffset(): void {
    if (!untrack(isScrollAnchored)) {
      setScrollOffset(untrack(logicalScrollOffset));
      setIsScrollAnchored(true);
    }
  }

  function detachAutoTailNow(): void {
    if (!untrack(isPinnedToBottom)) {
      return;
    }
    setScrollOffset(untrack(logicalScrollOffset));
    setIsScrollAnchored(true);
    setIsPinnedToBottom(false);
    cancelAutoTailFrame();
    programmaticScrollTarget = null;
  }

  function bumpHeightsVersion(): void {
    setItemHeightsVersion((version) => version + 1);
  }

  createEffect(
    () => ({
      autoTail: isAutoTail(),
      clientHeight: clientHeight(),
      count: totalCount(),
      physicalHeight: physicalScrollHeight(),
    }),
    (state) => {
      if (!scrollContainerElement) {
        return;
      }

      if (state.count === 0) {
        cancelAutoTailFrame();
        programmaticScrollTarget = null;
        lastScrollTop = 0;
        lastMaxPhysicalScrollTop = 0;
        setScrollOffset(0);
        setIsScrollAnchored(false);
        setIsPinnedToBottom(true);
        scrollContainerElement.scrollTop = 0;
        setScrollTop(0);
        return;
      }

      if (state.autoTail && untrack(isPinnedToBottom)) {
        scheduleAutoTailScroll();
      }
    }
  );

  function updateAutoTailPinState(
    nextScrollTop: number,
    currentMax: number,
    nextLogicalScrollTop: number,
    maxLogicalScrollTop: number
  ): void {
    if (
      programmaticScrollTarget !== null &&
      Math.abs(nextScrollTop - programmaticScrollTarget) <= 1
    ) {
      programmaticScrollTarget = null;
      return;
    }

    programmaticScrollTarget = null;
    // Keep autoTail pinned when the browser clamps scrollTop downward after eviction shrinks the spacer.
    const isShrinkClampedAtBottom =
      untrack(isPinnedToBottom) &&
      currentMax < lastMaxPhysicalScrollTop &&
      currentMax - nextScrollTop <= 1;

    if (nextScrollTop < lastScrollTop && !isShrinkClampedAtBottom) {
      detachAutoTailNow();
      return;
    }

    // Require explicit downward scroll to re-pin so gentle upward scrolls near the bottom do not snap back.
    if (
      nextScrollTop > lastScrollTop &&
      maxLogicalScrollTop - nextLogicalScrollTop <= untrack(defaultItemHeight)
    ) {
      setIsScrollAnchored(false);
      setIsPinnedToBottom(true);
    }
  }

  function resolveScaledScrollState(
    nextScrollTop: number,
    isDirectViewportScroll: boolean
  ): {
    effectiveScrollTop: number;
    nextLogicalScrollTop: number;
    didReanchor: boolean;
  } {
    const mappingBefore = untrack(scrollMapping);
    if (!mappingBefore.isScaled) {
      return {
        didReanchor: false,
        effectiveScrollTop: nextScrollTop,
        nextLogicalScrollTop: nextScrollTop,
      };
    }

    if (!isDirectViewportScroll) {
      setIsScrollAnchored(false);
      const nextMapping = computeScrollMapping(
        untrack(layoutState).totalLogicalHeight,
        untrack(clientHeight),
        nextScrollTop
      );
      return {
        didReanchor: false,
        effectiveScrollTop: nextScrollTop,
        nextLogicalScrollTop: nextMapping.logicalScrollTop,
      };
    }

    const currentOffset = untrack(isScrollAnchored)
      ? untrack(scrollOffset)
      : mappingBefore.scrollOffset;
    let direction: "down" | "up" | null = null;
    if (nextScrollTop < lastScrollTop) {
      direction = "up";
    } else if (nextScrollTop > lastScrollTop) {
      direction = "down";
    }

    const reanchored = direction
      ? reanchorScaledScroll(
          nextScrollTop,
          currentOffset,
          mappingBefore.maxPhysicalScrollTop,
          mappingBefore.maxLogicalScrollTop,
          direction
        )
      : null;

    if (reanchored && scrollContainerElement) {
      setScrollOffset(reanchored.scrollOffset);
      setIsScrollAnchored(true);
      programmaticScrollTarget = reanchored.physicalScrollTop;
      scrollContainerElement.scrollTop = reanchored.physicalScrollTop;
      return {
        didReanchor: true,
        effectiveScrollTop: reanchored.physicalScrollTop,
        nextLogicalScrollTop: Math.min(
          mappingBefore.maxLogicalScrollTop,
          Math.max(0, reanchored.physicalScrollTop + reanchored.scrollOffset)
        ),
      };
    }

    setScrollOffset(currentOffset);
    setIsScrollAnchored(true);
    return {
      didReanchor: false,
      effectiveScrollTop: nextScrollTop,
      nextLogicalScrollTop: Math.min(
        mappingBefore.maxLogicalScrollTop,
        Math.max(0, nextScrollTop + currentOffset)
      ),
    };
  }

  onSettled(() => {
    const container = scrollContainerElement;
    if (!container) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      let hasHeightChanged = false;
      const rowDefaultHeight = untrack(defaultItemHeight);
      for (const entry of entries) {
        const metadata = elementMetadataMap.get(entry.target);
        if (metadata !== undefined) {
          const height =
            entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
          if (
            heightIndex.recordHeight(
              metadata.key,
              untrack(metadata.getIndex),
              height,
              rowDefaultHeight
            )
          ) {
            hasHeightChanged = true;
          }
        }
      }
      if (hasHeightChanged) {
        bumpHeightsVersion();
      }
    });
    setItemHeightObserver(observer);

    const handleWheel = (event: WheelEvent) => {
      lastDirectScrollTimestamp = performance.now();
      isDraggingScrollbar = false;
      if (event.deltaY !== 0) {
        anchorCurrentOffset();
      }
      if (isAutoTail() && event.deltaY < 0) {
        detachAutoTailNow();
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      lastTouchY = event.touches[0]?.clientY ?? null;
    };

    const handleTouchMove = (event: TouchEvent) => {
      const currentTouchY = event.touches[0]?.clientY;
      if (currentTouchY === undefined || lastTouchY === null) {
        lastTouchY = currentTouchY ?? null;
        return;
      }
      const delta = currentTouchY - lastTouchY;
      lastTouchY = currentTouchY;
      if (delta === 0) {
        return;
      }
      lastDirectScrollTimestamp = performance.now();
      isDraggingScrollbar = false;
      anchorCurrentOffset();
      // Dragging finger downward scrolls content upward.
      if (isAutoTail() && delta > 0) {
        detachAutoTailNow();
      }
    };

    const markDirectScroll = (shouldDetach: boolean) => {
      lastDirectScrollTimestamp = performance.now();
      isDraggingScrollbar = false;
      anchorCurrentOffset();
      if (shouldDetach && isAutoTail()) {
        detachAutoTailNow();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      switch (event.key) {
        case "ArrowUp":
        case "PageUp":
          markDirectScroll(true);
          break;
        case "ArrowDown":
        case "PageDown":
          markDirectScroll(false);
          break;
        case "Home":
          lastDirectScrollTimestamp = 0;
          isDraggingScrollbar = false;
          setIsScrollAnchored(false);
          if (isAutoTail()) {
            detachAutoTailNow();
          }
          break;
        case "End":
          lastDirectScrollTimestamp = 0;
          isDraggingScrollbar = false;
          setIsScrollAnchored(false);
          break;
        default:
          break;
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target === container) {
        isDraggingScrollbar = true;
        lastDirectScrollTimestamp = 0;
        setIsScrollAnchored(false);
      }
    };

    const handlePointerEnd = () => {
      isDraggingScrollbar = false;
    };

    let hasHadNonZeroHeight = false;

    const handleScroll = () => {
      // Ignore synthetic scrollTop resets emitted while collapsing to display: none.
      if (container.clientHeight === 0 && hasHadNonZeroHeight) {
        return;
      }
      const nextScrollTop = container.scrollTop;
      const mappingBefore = untrack(scrollMapping);
      const currentMax = mappingBefore.maxPhysicalScrollTop;
      const isDirectViewportScroll =
        !isDraggingScrollbar &&
        performance.now() - lastDirectScrollTimestamp <
          DIRECT_SCROLL_RECENCY_MS;

      const resolved = resolveScaledScrollState(
        nextScrollTop,
        isDirectViewportScroll
      );

      if (isAutoTail() && !resolved.didReanchor) {
        updateAutoTailPinState(
          nextScrollTop,
          currentMax,
          resolved.nextLogicalScrollTop,
          mappingBefore.maxLogicalScrollTop
        );
      }

      lastScrollTop = resolved.effectiveScrollTop;
      lastMaxPhysicalScrollTop = currentMax;
      setScrollTop(resolved.effectiveScrollTop);
    };

    let previousClientHeight = 0;

    const handleResize = () => {
      const nextHeight = container.clientHeight;
      if (nextHeight > 0) {
        hasHadNonZeroHeight = true;
      }
      if (
        previousClientHeight === 0 &&
        nextHeight > 0 &&
        !untrack(isPinnedToBottom)
      ) {
        const savedScrollTop = untrack(scrollTop);
        if (savedScrollTop > 0 && container.scrollTop !== savedScrollTop) {
          programmaticScrollTarget = savedScrollTop;
          container.scrollTop = savedScrollTop;
        }
      }
      previousClientHeight = nextHeight;
      setClientHeight(nextHeight);
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    container.addEventListener("wheel", handleWheel, { passive: true });
    container.addEventListener("touchstart", handleTouchStart, {
      passive: true,
    });
    container.addEventListener("touchmove", handleTouchMove, { passive: true });
    container.addEventListener("keydown", handleKeyDown);
    container.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);

    handleResize();

    const containerResizeObserver = new ResizeObserver(handleResize);
    containerResizeObserver.observe(container);

    return () => {
      cancelAutoTailFrame();
      container.removeEventListener("scroll", handleScroll);
      container.removeEventListener("wheel", handleWheel);
      container.removeEventListener("touchstart", handleTouchStart);
      container.removeEventListener("touchmove", handleTouchMove);
      container.removeEventListener("keydown", handleKeyDown);
      container.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      containerResizeObserver.disconnect();
      observer.disconnect();
    };
  });

  return (
    <div
      class={`relative overflow-x-hidden overflow-y-auto ${containerClass()}`}
      ref={(containerElement) => {
        scrollContainerElement = containerElement;
      }}
    >
      <div
        class="relative w-full"
        style={{ height: `${physicalScrollHeight()}px` }}
      >
        <For each={visibleKeys()}>
          {(itemKey, reactiveVisibleIndex) => {
            const absoluteItemIndex = createMemo(
              () => visibleRange().start + reactiveVisibleIndex()
            );
            // Read once on mount so object replacement with the same key preserves row state.
            const initialItem = untrack(() =>
              getItemAt(untrack(absoluteItemIndex))
            );
            const rowOffset = () => {
              const { rowDefaultHeight } = layoutState();
              return (
                heightIndex.getLogicalOffset(
                  absoluteItemIndex(),
                  rowDefaultHeight
                ) - logicalScrollOffset()
              );
            };

            return (
              <VirtualRow
                elementMetadataMap={elementMetadataMap}
                index={absoluteItemIndex}
                itemKey={itemKey}
                observer={itemHeightObserver()}
                offset={rowOffset()}
              >
                {rawProps.renderItem(initialItem, absoluteItemIndex)}
              </VirtualRow>
            );
          }}
        </For>
      </div>
    </div>
  );
}
