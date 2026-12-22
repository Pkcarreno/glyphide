import type { JSX } from "@solidjs/web";
import Trash from "lucide-solid/icons/trash";
import type { Accessor, VoidProps } from "solid-js";
import { createMemo, Errored, omit, Show, untrack } from "solid-js";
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
import { formatCompactCount } from "../../helpers/format-compact-count.ts";
import { ConsoleTableView } from "../atoms/ConsoleTableView.tsx";
import { ExpandableScope } from "../atoms/ExpandableNode.tsx";
import { Icon } from "../atoms/Icon.tsx";
import { Tooltip } from "../atoms/Tooltip.tsx";
import { VirtualList } from "../atoms/VirtualList.tsx";
import { ConsoleGroupView } from "../molecules/ConsoleGroupView.tsx";
import { ConsoleMessage } from "../molecules/ConsoleMessage.tsx";
import { ConsoleTokenView } from "../molecules/ConsoleTokenView/ConsoleTokenView.tsx";

const BYTES_PER_MEGABYTE = 1024 * 1024;

function formatMegabytes(bytes: number): string {
  return `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MB`;
}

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
  const outputStats = core.output.stats;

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

  function handleClear() {
    core.output.clearEntries();
    projection.reset();
  }

  return (
    <section
      class={cn(
        "bg-surface flex h-full w-full flex-col overflow-hidden",
        props.class
      )}
      {...rest}
    >
      <div class="border-outline-variant flex shrink-0 items-center justify-between border-b px-4 py-1.5">
        <div class="flex items-baseline gap-1.5">
          <h2 class="text-on-surface-variant text-section-header font-sans font-bold tracking-widest uppercase select-none">
            Output
          </h2>
          <Show when={outputStats().evictedEntries > 0}>
            <Tooltip
              as="span"
              class="inline-flex items-baseline"
              meta={`${outputStats().retainedEntries.toLocaleString()} lines · ${formatMegabytes(outputStats().usedBytes)} / ${formatMegabytes(outputStats().maxMemoryBytes)}`}
              position="bottom"
              tabindex={0}
              text={`${outputStats().evictedEntries.toLocaleString()} omitted entries`}
            >
              <span class="text-on-surface-variant/70 text-section-header hover:text-on-surface cursor-help font-mono font-normal tracking-normal lowercase tabular-nums transition-colors select-none">
                ({formatCompactCount(outputStats().evictedEntries)} omitted)
              </span>
            </Tooltip>
          </Show>
        </div>
        <div class="flex items-center gap-1">
          <button
            class="text-on-surface-variant text-status-bar hover:border-outline-variant hover:bg-surface-variant hover:text-on-surface focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 flex cursor-pointer items-center gap-1 rounded-sm border border-transparent px-1.5 py-0.5 font-medium tracking-wider uppercase transition-colors outline-none focus-visible:ring-3 aria-invalid:ring-3 pointer-coarse:min-h-11 pointer-coarse:gap-1.5 pointer-coarse:px-3"
            onClick={handleClear}
            type="button"
          >
            <Icon icon={Trash} size={10} />
            Clear
          </button>
        </div>
      </div>

      <div class="relative flex flex-1 flex-col overflow-hidden py-2">
        <ExpandableScope>
          <VirtualList
            autoTail
            class="h-full w-full"
            count={projection.visibleCount()}
            getItem={(index) => projection.getVisibleItem(index)}
            getKey={(index) => projection.getVisibleKey(index)}
            itemHeight={24}
            renderItem={(item, index) => (
              <ConsoleRow
                index={index}
                initialItem={item}
                projection={projection}
              />
            )}
          />
        </ExpandableScope>
      </div>
    </section>
  );
}

/** @public */
export { ConsolePane, type ConsolePaneProps };
