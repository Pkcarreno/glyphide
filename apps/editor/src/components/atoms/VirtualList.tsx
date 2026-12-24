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

/** Scroll driving mode for `VirtualList`. */
type VirtualListScrollMode = "container" | "window";

interface VirtualListBaseProps<T> {
  /** Keeps the viewport pinned to the bottom during streaming appends. */
  autoTail?: boolean;
  /** CSS classes for the scroll container. */
  class?: string;
  /** Whether the list is actively visible in window-scroll mode. Defaults to true. */
  isActive?: boolean;
  /** Estimated height in pixels for unmeasured items. */
  itemHeight?: number;
  /** Called whenever sticky auto-tail pin state changes. */
  onAutoTailPinChange?: (isPinned: boolean) => void;
  /** Number of items to render outside the visible window. */
  overscan?: number;
  /** Extra bottom padding in pixels included in spacer height, scroll mapping, and auto-tail math. */
  paddingBottom?: number;
  /** Render callback for each visible item. */
  renderItem: (item: T, index: Accessor<number>) => JSX.Element;
  /** Controls whether scrolling is driven by the element container or the window document. Defaults to `"container"`. */
  scrollMode?: VirtualListScrollMode;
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

function getWindowContainerTop(element: HTMLElement): number {
  let top = 0;
  let current: HTMLElement | null = element;
  while (current) {
    top += current.offsetTop;
    current = current.offsetParent as HTMLElement | null;
  }
  return top;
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
  const scrollMode = (): VirtualListScrollMode =>
    rawProps.scrollMode ?? "container";
  const isWindowMode = () => scrollMode() === "window";
  const isActive = () => rawProps.isActive ?? true;
  const containerClass = () => rawProps.class ?? "";

  function setPinnedToBottom(nextPinned: boolean): void {
    const previous = untrack(isPinnedToBottom);
    if (previous === nextPinned) {
      return;
    }
    setIsPinnedToBottom(nextPinned);
    rawProps.onAutoTailPinChange?.(nextPinned);
  }

  function readScrollTop(container: HTMLDivElement): number {
    if (untrack(isWindowMode)) {
      const containerTop = getWindowContainerTop(container);
      return Math.max(0, window.scrollY - containerTop);
    }
    return container.scrollTop;
  }

  function writeScrollTop(container: HTMLDivElement, targetTop: number): void {
    if (untrack(isWindowMode)) {
      const containerTop = getWindowContainerTop(container);
      window.scrollTo(0, containerTop + targetTop);
      return;
    }
    container.scrollTop = targetTop;
  }

  function readViewportHeight(container: HTMLDivElement): number {
    if (untrack(isWindowMode)) {
      return typeof window === "undefined" ? 0 : window.innerHeight;
    }
    return container.clientHeight;
  }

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
        !(
          scrollContainerElement &&
          isAutoTail() &&
          untrack(isPinnedToBottom) &&
          untrack(isActive)
        )
      ) {
        return;
      }
      const contentHeight = Math.max(
        untrack(physicalScrollHeight),
        scrollContainerElement.scrollHeight
      );
      const targetTop = Math.max(0, contentHeight - untrack(clientHeight));
      const currentScrollTop = readScrollTop(scrollContainerElement);
      // Skip redundant DOM writes at the ceiling so compositor scroll animations are not aborted.
      if (Math.abs(currentScrollTop - targetTop) <= 0.5) {
        lastScrollTop = currentScrollTop;
        lastMaxPhysicalScrollTop = targetTop;
        if (Math.abs(untrack(scrollTop) - targetTop) > 0.5) {
          setScrollTop(targetTop);
        }
        return;
      }
      programmaticScrollTarget = targetTop;
      lastScrollTop = targetTop;
      lastMaxPhysicalScrollTop = targetTop;
      writeScrollTop(scrollContainerElement, targetTop);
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
    setPinnedToBottom(false);
    cancelAutoTailFrame();
    programmaticScrollTarget = null;
  }

  function bumpHeightsVersion(): void {
    setItemHeightsVersion((version) => version + 1);
  }

  createEffect(
    () => ({
      active: isActive(),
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
        setPinnedToBottom(true);
        if (state.active) {
          writeScrollTop(scrollContainerElement, 0);
        }
        setScrollTop(0);
        return;
      }

      if (state.active && state.autoTail && untrack(isPinnedToBottom)) {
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
      setPinnedToBottom(true);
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
      writeScrollTop(scrollContainerElement, reanchored.physicalScrollTop);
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

    return () => {
      cancelAutoTailFrame();
      observer.disconnect();
    };
  });

  createEffect(
    () => ({ windowMode: isWindowMode() }),
    ({ windowMode }) => {
      const container = scrollContainerElement;
      if (!container) {
        return;
      }

      const eventTarget: EventTarget = windowMode ? window : container;
      const shouldIgnoreInteraction = () => windowMode && !untrack(isActive);

      const handleWheel = (event: Event) => {
        if (shouldIgnoreInteraction()) {
          return;
        }
        const wheelEvent = event as WheelEvent;
        lastDirectScrollTimestamp = performance.now();
        isDraggingScrollbar = false;
        if (wheelEvent.deltaY !== 0) {
          anchorCurrentOffset();
        }
        if (isAutoTail() && wheelEvent.deltaY < 0) {
          detachAutoTailNow();
        }
      };

      const handleTouchStart = (event: Event) => {
        if (shouldIgnoreInteraction()) {
          return;
        }
        const touchEvent = event as TouchEvent;
        lastTouchY = touchEvent.touches[0]?.clientY ?? null;
      };

      const handleTouchMove = (event: Event) => {
        if (shouldIgnoreInteraction()) {
          return;
        }
        const touchEvent = event as TouchEvent;
        const currentTouchY = touchEvent.touches[0]?.clientY;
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

      const handleKeyDown = (event: Event) => {
        if (shouldIgnoreInteraction()) {
          return;
        }
        const keyEvent = event as KeyboardEvent;
        switch (keyEvent.key) {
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

      const handlePointerDown = (event: Event) => {
        if (shouldIgnoreInteraction()) {
          return;
        }
        const pointerEvent = event as PointerEvent;
        if (
          pointerEvent.target === container ||
          (windowMode && pointerEvent.target === document.documentElement)
        ) {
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
        if (shouldIgnoreInteraction()) {
          return;
        }
        // Ignore synthetic scrollTop resets emitted while collapsing to display: none.
        if (
          !windowMode &&
          container.clientHeight === 0 &&
          hasHadNonZeroHeight
        ) {
          return;
        }
        const nextScrollTop = readScrollTop(container);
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
        const nextHeight = readViewportHeight(container);
        if (nextHeight > 0) {
          hasHadNonZeroHeight = true;
        }
        if (
          !windowMode &&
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

      eventTarget.addEventListener("scroll", handleScroll, { passive: true });
      eventTarget.addEventListener("wheel", handleWheel, { passive: true });
      eventTarget.addEventListener("touchstart", handleTouchStart, {
        passive: true,
      });
      eventTarget.addEventListener("touchmove", handleTouchMove, {
        passive: true,
      });
      eventTarget.addEventListener("keydown", handleKeyDown);
      eventTarget.addEventListener("pointerdown", handlePointerDown);
      window.addEventListener("pointerup", handlePointerEnd);
      window.addEventListener("pointercancel", handlePointerEnd);

      handleResize();

      let containerResizeObserver: ResizeObserver | undefined;
      if (windowMode) {
        window.addEventListener("resize", handleResize);
      } else {
        containerResizeObserver = new ResizeObserver(handleResize);
        containerResizeObserver.observe(container);
      }

      return () => {
        eventTarget.removeEventListener("scroll", handleScroll);
        eventTarget.removeEventListener("wheel", handleWheel);
        eventTarget.removeEventListener("touchstart", handleTouchStart);
        eventTarget.removeEventListener("touchmove", handleTouchMove);
        eventTarget.removeEventListener("keydown", handleKeyDown);
        eventTarget.removeEventListener("pointerdown", handlePointerDown);
        window.removeEventListener("pointerup", handlePointerEnd);
        window.removeEventListener("pointercancel", handlePointerEnd);
        if (windowMode) {
          window.removeEventListener("resize", handleResize);
        } else {
          containerResizeObserver?.disconnect();
        }
      };
    }
  );

  return (
    <div
      class={
        isWindowMode()
          ? `relative overflow-x-hidden ${containerClass()}`
          : `relative overflow-x-hidden overflow-y-auto ${containerClass()}`
      }
      data-scroll-mode={scrollMode()}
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
