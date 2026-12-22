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
  SparseHeightIndex,
} from "../../helpers/virtual-list-layout.ts";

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

interface RowElementMeta<T> {
  getIndex: Accessor<number>;
  key: ItemKey<T>;
}

interface VirtualRowProps<T> {
  elementToMetaMap: WeakMap<Element, RowElementMeta<T>>;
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
      props.elementToMetaMap.set(element, {
        getIndex: props.index,
        key: props.itemKey,
      });
    }
    return () => {
      if (element) {
        props.elementToMetaMap.delete(element);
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
 * Dependency-free virtual list with O(1) appends via a sparse measured-height
 * delta index, O(log M) scroll lookup, virtual scroll scaling capped at
 * 10,000,000 px, and optional sticky `autoTail`.
 */
export function VirtualList<T>(rawProps: VoidProps<VirtualListProps<T>>) {
  let scrollContainerElement: HTMLDivElement | undefined;
  const [scrollTop, setScrollTop] = createSignal(0);
  const [clientHeight, setClientHeight] = createSignal(0);
  const [itemHeightsVersion, setItemHeightsVersion] = createSignal(0);
  const [isPinnedToBottom, setIsPinnedToBottom] = createSignal(true);
  const [itemHeightObserver, setItemHeightObserver] =
    createSignal<ResizeObserver>();

  const heightIndex = new SparseHeightIndex<ItemKey<T>>();
  const elementToMetaMap = new WeakMap<Element, RowElementMeta<T>>();

  let lastScrollTop = 0;
  let lastMaxPhysicalScrollTop = 0;
  let programmaticScrollTarget: number | null = null;
  let autoTailRafId: number | null = null;

  const isIndexed = () => typeof rawProps.count === "number";
  const defaultItemHeight = () => rawProps.itemHeight ?? 24;
  const overscan = () => rawProps.overscan ?? 10;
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
    const itemSize = defaultItemHeight();

    heightIndex.reconcile(count, getKeyAt, itemSize);
    const totalLogicalHeight = heightIndex.getTotalLogicalHeight(
      count,
      itemSize
    );

    return { count, itemSize, totalLogicalHeight, version };
  });

  const scrollMapping = createMemo(() => {
    const { totalLogicalHeight } = layoutState();
    const viewportHeight = clientHeight();
    const effectivePhysicalScrollTop =
      isAutoTail() && isPinnedToBottom()
        ? Math.max(
            0,
            Math.min(totalLogicalHeight, MAX_PHYSICAL_SCROLL_HEIGHT) -
              viewportHeight
          )
        : scrollTop();
    return computeScrollMapping(
      totalLogicalHeight,
      viewportHeight,
      effectivePhysicalScrollTop
    );
  });

  const physicalScrollHeight = () => scrollMapping().physicalScrollHeight;

  const visibleRange = createMemo(() => {
    const { count, itemSize } = layoutState();
    const { logicalScrollTop } = scrollMapping();
    return heightIndex.findVisibleRange(
      count,
      logicalScrollTop,
      clientHeight(),
      itemSize,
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

  function cancelAutoTailRaf(): void {
    if (autoTailRafId !== null) {
      cancelAnimationFrame(autoTailRafId);
      autoTailRafId = null;
    }
  }

  function scheduleAutoTailScroll(): void {
    if (autoTailRafId !== null) {
      return;
    }
    autoTailRafId = requestAnimationFrame(() => {
      autoTailRafId = null;
      if (
        !(scrollContainerElement && isAutoTail() && untrack(isPinnedToBottom))
      ) {
        return;
      }
      const targetTop = Math.max(
        0,
        untrack(physicalScrollHeight) - untrack(clientHeight)
      );
      programmaticScrollTarget = targetTop;
      lastScrollTop = targetTop;
      lastMaxPhysicalScrollTop = targetTop;
      scrollContainerElement.scrollTop = targetTop;
      setScrollTop(targetTop);
    });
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
        cancelAutoTailRaf();
        programmaticScrollTarget = null;
        lastScrollTop = 0;
        lastMaxPhysicalScrollTop = 0;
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
    currentMax: number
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
      setIsPinnedToBottom(false);
      cancelAutoTailRaf();
      return;
    }

    if (currentMax - nextScrollTop <= untrack(defaultItemHeight)) {
      setIsPinnedToBottom(true);
    }
  }

  onSettled(() => {
    if (!scrollContainerElement) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      let hasHeightChanged = false;
      const itemSize = untrack(defaultItemHeight);
      for (const entry of entries) {
        const meta = elementToMetaMap.get(entry.target);
        if (meta !== undefined) {
          const height =
            entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
          if (
            heightIndex.recordHeight(
              meta.key,
              untrack(meta.getIndex),
              height,
              itemSize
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

    const handleScroll = () => {
      if (!scrollContainerElement) {
        return;
      }
      const nextScrollTop = scrollContainerElement.scrollTop;
      const currentMax = Math.max(
        0,
        untrack(physicalScrollHeight) - untrack(clientHeight)
      );

      if (isAutoTail()) {
        updateAutoTailPinState(nextScrollTop, currentMax);
      }

      lastScrollTop = nextScrollTop;
      lastMaxPhysicalScrollTop = currentMax;
      setScrollTop(nextScrollTop);
    };

    const handleResize = () => {
      if (scrollContainerElement) {
        setClientHeight(scrollContainerElement.clientHeight);
      }
    };

    scrollContainerElement.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    handleResize();

    const containerResizeObserver = new ResizeObserver(handleResize);
    containerResizeObserver.observe(scrollContainerElement);

    return () => {
      cancelAutoTailRaf();
      scrollContainerElement?.removeEventListener("scroll", handleScroll);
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
            const absoluteItemIndex = () =>
              visibleRange().start + reactiveVisibleIndex();
            // Read once on mount so object replacement with the same key preserves row state.
            const initialItem = untrack(() =>
              getItemAt(untrack(absoluteItemIndex))
            );
            const rowOffset = () => {
              const { itemSize } = layoutState();
              const logicalTop = heightIndex.getLogicalOffset(
                absoluteItemIndex(),
                itemSize
              );
              return scrollMapping().toPhysicalRowTop(logicalTop);
            };

            return (
              <VirtualRow
                elementToMetaMap={elementToMetaMap}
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
