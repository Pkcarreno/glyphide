import type { JSX } from "@solidjs/web";
import { cva } from "class-variance-authority";
import Undo2 from "lucide-solid/icons/undo-2";
import type { ParentProps, VoidProps } from "solid-js";
import { merge, omit, Show } from "solid-js";
import { cn } from "../../helpers/cn.ts";
import { Icon } from "../atoms/Icon.tsx";

const settingRowVariants = cva(
  "flex min-w-0 flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-4",
  {
    defaultVariants: {
      density: "default",
    },
    variants: {
      density: {
        compact: "gap-2 py-1 pointer-coarse:gap-2.5 pointer-coarse:py-2",
        default: "gap-3 py-4",
      },
    },
  }
);

const settingRowTextVariants = cva("flex min-w-0 flex-1 flex-col", {
  defaultVariants: {
    density: "default",
  },
  variants: {
    density: {
      compact: "gap-0.5",
      default: "gap-1",
    },
  },
});

const settingRowLabelVariants = cva(
  "text-on-surface min-w-0 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center",
  {
    compoundVariants: [
      {
        class: "cursor-pointer",
        isDisabled: false,
        isLinked: true,
      },
    ],
    defaultVariants: {
      density: "default",
      isDisabled: false,
      isLinked: false,
    },
    variants: {
      density: {
        compact: "text-xs",
        default: "text-sm font-medium",
      },
      isDisabled: {
        false: "",
        true: "cursor-not-allowed opacity-50",
      },
      isLinked: {
        false: "",
        true: "",
      },
    },
  }
);

const settingRowDescriptionVariants = cva(
  "text-on-surface-variant text-pretty",
  {
    defaultVariants: {
      density: "default",
      isDisabled: false,
    },
    variants: {
      density: {
        compact: "text-xs leading-snug",
        default: "text-xs leading-relaxed",
      },
      isDisabled: {
        false: "",
        true: "opacity-50",
      },
    },
  }
);

/**
 * Spacing and text density option for `SettingRow`.
 *
 * @public
 */
type SettingRowDensity = "compact" | "default";

/**
 * Props for the `SettingRow` molecule.
 *
 * @public
 */
interface SettingRowProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  /** Additional CSS classes for the row container. */
  class?: string;
  /** Vertical spacing and label scale for the row. Default is "default". */
  density?: SettingRowDensity;
  /** Optional helper text shown below the label. */
  description?: string;
  /** ID of the associated form control for label linking. */
  forId?: string;
  /** When true, applies disabled styling to the row text and reset action. */
  isDisabled?: boolean;
  /** When true and `onReset` is provided, shows an inline reset button. */
  isModified?: boolean;
  /** Primary label text for the setting or parameter. */
  label: string;
  /** Callback that restores this row's value to its default. */
  onReset?: () => void;
}

interface SettingRowResetButtonProps {
  isDisabled?: boolean;
  label: string;
  onReset: () => void;
}

function SettingRowResetButton(
  rawProps: VoidProps<SettingRowResetButtonProps>
) {
  const props = merge({ isDisabled: false }, rawProps);

  return (
    <button
      aria-label={`Reset ${props.label} to default`}
      class="text-on-surface-variant hover:bg-surface-variant hover:text-on-surface focus-visible:border-ring focus-visible:ring-ring/50 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
      disabled={Boolean(props.isDisabled)}
      onClick={() => props.onReset()}
      title="Reset to default"
      type="button"
    >
      <Icon icon={Undo2} size={12} />
    </button>
  );
}

/**
 * Shared configuration row for Editor Settings and Engine Parameters.
 * Links a label to its control, displays optional help text and an inline
 * reset button, and stacks vertically on narrow viewports with 44px touch
 * targets on coarse pointers.
 */
function SettingRow(rawProps: ParentProps<SettingRowProps>) {
  const props = merge(
    {
      density: "default" as SettingRowDensity,
      isDisabled: false,
      isModified: false,
    },
    rawProps
  );
  const rest = omit(
    props,
    "children",
    "class",
    "density",
    "description",
    "forId",
    "isDisabled",
    "isModified",
    "label",
    "onReset"
  );

  // Dim text and the reset button individually so child controls keep their own opacity.
  return (
    <div
      class={cn(settingRowVariants({ density: props.density }), props.class)}
      data-disabled={props.isDisabled ? "true" : undefined}
      {...rest}
    >
      <div class={settingRowTextVariants({ density: props.density })}>
        <div class="flex min-w-0 items-center gap-2">
          <label
            class={settingRowLabelVariants({
              density: props.density,
              isDisabled: Boolean(props.isDisabled),
              isLinked: Boolean(props.forId),
            })}
            for={props.forId}
          >
            {props.label}
          </label>
          <Show when={Boolean(props.isModified && props.onReset)}>
            <SettingRowResetButton
              isDisabled={props.isDisabled}
              label={props.label}
              onReset={() => props.onReset?.()}
            />
          </Show>
        </div>
        <Show when={props.description}>
          {(description) => (
            <p
              class={settingRowDescriptionVariants({
                density: props.density,
                isDisabled: Boolean(props.isDisabled),
              })}
            >
              {description()}
            </p>
          )}
        </Show>
      </div>
      <div class="flex w-full min-w-0 items-center sm:w-auto sm:shrink-0">
        {props.children}
      </div>
    </div>
  );
}

/** @public */
export { SettingRow, type SettingRowDensity, type SettingRowProps };
