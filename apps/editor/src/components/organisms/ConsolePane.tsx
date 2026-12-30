import type { JSX } from "@solidjs/web";
import type { Accessor, VoidProps } from "solid-js";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  omit,
  Show,
  untrack,
} from "solid-js";
import { useEditor } from "../../core/context.tsx";
import type {
  ConsoleVariant,
  RenderedOutput,
} from "../../core/engine/output-formatter.ts";
import { cn } from "../../helpers/cn.ts";
import type {
  ConsoleProjection,
  ConsoleProjectionItem,
  ReadyConsoleItem,
} from "../../helpers/console-projection.ts";
import { createConsoleProjection } from "../../helpers/console-projection.ts";
import { createVirtualKeyboardOpen } from "../../helpers/create-virtual-keyboard-open.ts";
import {
  createIsMobileViewport,
  readMobileDockClearancePx,
} from "../../helpers/mobile-dock-clearance.ts";
import { ConsoleTableView } from "../atoms/ConsoleTableView.tsx";
import { ExpandableScope } from "../atoms/ExpandableNode.tsx";
import { VirtualList } from "../atoms/VirtualList.tsx";
import { ConsoleGroupView } from "../molecules/ConsoleGroupView.tsx";
import { ConsoleMessage } from "../molecules/ConsoleMessage.tsx";
import { ConsoleTokenView } from "../molecules/ConsoleTokenView/ConsoleTokenView.tsx";
import { useOptionalConsoleScroll } from "../templates/WorkspaceLayout.tsx";

type MessageVariant = Exclude<
  ConsoleVariant,
  "group" | "groupCollapsed" | "groupEnd"
>;

interface ConsolePaneProps
  extends Omit<JSX.HTMLAttributes<HTMLElement>, "children"> {
  class?: string;
}

interface ConsoleRowProps {
  index: Accessor<number>;
  initialItem: ConsoleProjectionItem | undefined;
  projection: ConsoleProjection;
}

/** Safely resolves a raw string representation for fallback message rendering. */
function getRawFallback(rendered: RenderedOutput, err: unknown): string {
  if (rendered.text !== undefined) {
    return rendered.text;
  }
  if (rendered.tokens !== undefined) {
    try {
      return JSON.stringify(rendered.tokens);
    } catch {
      // Tokens could not be serialized
    }
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

/** Renders the inner content of a console message entry. */
function renderMessageContent(
  rendered: RenderedOutput,
  variant: MessageVariant,
  repeatCount: Accessor<number>
): JSX.Element {
  if (!rendered.tokens) {
    return (
      <ConsoleMessage
        class="whitespace-pre-wrap"
        message={rendered.text ?? ""}
        repeatCount={repeatCount()}
        type={variant}
      />
    );
  }

  if (variant === "table" && rendered.tokens.length > 0) {
    return (
      <ConsoleMessage repeatCount={repeatCount()} type={variant}>
        <ConsoleTableView token={rendered.tokens[0]} />
        <Show when={rendered.tokens.length > 1}>
          <ConsoleTokenView tokens={rendered.tokens.slice(1)} />
        </Show>
      </ConsoleMessage>
    );
  }

  return (
    <ConsoleMessage
      class="whitespace-pre-wrap"
      repeatCount={repeatCount()}
      type={variant}
    >
      <ConsoleTokenView tokens={rendered.tokens} />
    </ConsoleMessage>
  );
}

function ConsoleRow(props: VoidProps<ConsoleRowProps>) {
  const currentItem = createMemo(
    () => props.projection.getVisibleItem(props.index()) ?? props.initialItem
  );
  const depth = createMemo(() => currentItem()?.depth ?? 0);
  const depthStyle = () => ({
    "padding-left": `${depth() * 22}px`,
  });
  const readyItem = createMemo<ReadyConsoleItem | undefined>(() => {
    const item = currentItem();
    return item?.status === "ready" ? item : undefined;
  });
  const rendered = createMemo(() => readyItem()?.rendered);
  const repeatCount = createMemo(() => readyItem()?.repeatCount ?? 1);
  const rowKind = createMemo<"empty" | "group" | "loading" | "message">(() => {
    const item = currentItem();
    if (!item) {
      return "empty";
    }
    if (item.status === "loading") {
      return "loading";
    }
    return item.isGroup ? "group" : "message";
  });

  function renderRowBody(): JSX.Element {
    const kind = rowKind();
    if (kind === "loading") {
      return (
        <div
          aria-busy="true"
          class="flex h-6 w-full items-center px-2"
          data-row-status="loading"
          style={depthStyle()}
        >
          <div class="bg-surface-variant/60 h-2.5 w-32 animate-pulse rounded-sm motion-reduce:animate-none" />
        </div>
      );
    }

    if (kind === "group") {
      const initialGroup = untrack(readyItem);
      if (!initialGroup) {
        return null;
      }
      return (
        <div class="w-full" style={depthStyle()}>
          <ConsoleGroupView
            item={readyItem() ?? initialGroup}
            onToggle={() => props.projection.toggleGroup(initialGroup.id)}
          />
        </div>
      );
    }

    const currentRendered = rendered();
    if (!currentRendered) {
      return null;
    }
    const variant = currentRendered.variant as MessageVariant;
    return (
      <div class="w-full" style={depthStyle()}>
        <Errored
          fallback={(err) => (
            <ConsoleMessage
              class="whitespace-pre-wrap"
              message={getRawFallback(currentRendered, err())}
              repeatCount={repeatCount()}
              type={variant}
            />
          )}
        >
          {renderMessageContent(currentRendered, variant, repeatCount)}
        </Errored>
      </div>
    );
  }

  return <>{renderRowBody()}</>;
}

function ConsolePane(props: VoidProps<ConsolePaneProps>) {
  const rest = omit(props, "class");
  const core = useEditor();
  const consoleScroll = useOptionalConsoleScroll();
  const isMobileViewport = createIsMobileViewport();
  const isVirtualKeyboardOpen = createVirtualKeyboardOpen();
  const [isAutoTailPinned, setIsAutoTailPinned] = createSignal(true);
  const bottomPadding = createMemo(() =>
    isMobileViewport() && !isVirtualKeyboardOpen()
      ? readMobileDockClearancePx()
      : 0
  );

  createEffect(
    () => ({
      isMobile: isMobileViewport(),
      isPinned: isAutoTailPinned(),
    }),
    ({ isMobile, isPinned }) => {
      consoleScroll?.setAutoTailPinned(isMobile && isPinned);
      return () => {
        consoleScroll?.setAutoTailPinned(false);
      };
    }
  );

  const projection = createConsoleProjection({
    formatter: () => {
      try {
        return core.engineRegistry.getDefinition(core.engine.activeEngineId())
          .outputFormatter;
      } catch {
        // Fallback to default formatter when active engine is unavailable
      }
    },
    output: core.output,
  });

  return (
    <section
      aria-label="Output"
      class={cn(
        "bg-background md:bg-surface flex w-full flex-1 flex-col overflow-x-hidden md:h-full md:flex-none md:overflow-hidden",
        props.class
      )}
      {...rest}
    >
      <div class="relative flex flex-1 flex-col md:overflow-hidden">
        <Show when={projection.visibleCount() === 0}>
          <div
            class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center select-none"
            data-empty-state="true"
            style={
              bottomPadding() > 0
                ? { "padding-bottom": `${bottomPadding()}px` }
                : undefined
            }
          >
            <p class="text-on-surface-variant text-sm">No output yet.</p>
            <p class="text-on-surface-variant/70 text-xs">
              Run your code to see results here.
            </p>
          </div>
        </Show>
        <ExpandableScope>
          <VirtualList
            autoTail
            class={isMobileViewport() ? "w-full" : "h-full w-full"}
            count={projection.visibleCount()}
            getItem={(index) => projection.getVisibleItem(index)}
            getKey={(index) => projection.getVisibleKey(index)}
            isActive={
              isMobileViewport() && consoleScroll
                ? consoleScroll.isActive()
                : true
            }
            itemHeight={24}
            onAutoTailPinChange={setIsAutoTailPinned}
            paddingBottom={bottomPadding()}
            renderItem={(item, index) => (
              <ConsoleRow
                index={index}
                initialItem={item}
                projection={projection}
              />
            )}
            scrollMode={isMobileViewport() ? "window" : "container"}
          />
        </ExpandableScope>
      </div>
    </section>
  );
}

/** @public */
export { ConsolePane, type ConsolePaneProps };
