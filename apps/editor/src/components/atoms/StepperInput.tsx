import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";
import type { VoidProps } from "solid-js";
import { merge } from "solid-js";
import { cn } from "../../helpers/cn.ts";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./InputGroup.tsx";

/** Properties for the StepperInput component. */
export interface StepperInputProps {
  /** Optional CSS classes to apply to the root element. */
  class?: string;
  /** When true, disables the input and stepper buttons. */
  disabled?: boolean;
  /** Optional ID for the input element (useful for label association). */
  id?: string;
  /** Accessible label for the input. Defaults to "Numeric input". */
  inputAriaLabel?: string;
  /** Maximum allowed value. */
  max?: number;
  /** Minimum allowed value. */
  min?: number;
  /** Callback fired when the numeric value changes. */
  onValueChange: (v: number) => void;
  /** The step increment/decrement amount. Default: 1. */
  step?: number;
  /** The current numeric value. */
  value: number;
}

const EXPONENT_SEPARATOR_REGEX = /[eE]/u;

function getDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return 0;
  }
  const [coefficient, exponentPart] = step
    .toString()
    .split(EXPONENT_SEPARATOR_REGEX);
  const fractionalLength = coefficient.split(".")[1]?.length ?? 0;
  const exponent = exponentPart ? Number.parseInt(exponentPart, 10) : 0;
  return Math.max(0, fractionalLength - exponent);
}

function normalizeStepperValue(
  value: number,
  step: number,
  min?: number,
  max?: number
): number {
  const decimals = Math.min(getDecimalPlaces(step), 100);
  // Round before clamping so floating-point step drift never pushes a value outside [min, max].
  const rounded = Number(value.toFixed(decimals));
  let clamped = rounded;
  if (min !== undefined && clamped < min) {
    clamped = min;
  }
  if (max !== undefined && clamped > max) {
    clamped = max;
  }
  return Object.is(clamped, -0) ? 0 : clamped;
}

/**
 * Numeric input with increment/decrement stepper buttons.
 * Built on top of InputGroup compound component for consistent
 * styling and reusability. Clamps committed values and stepper
 * actions within `[min, max]` using the decimal precision of `step`.
 */
export function StepperInput(rawProps: VoidProps<StepperInputProps>) {
  const props = merge(
    {
      disabled: false,
      inputAriaLabel: "Numeric input",
      step: 1,
    },
    rawProps
  );
  const isAtMin = () => props.min !== undefined && props.value <= props.min;
  const isAtMax = () => props.max !== undefined && props.value >= props.max;

  const stepBy = (direction: -1 | 1, input?: HTMLInputElement) => {
    if (props.disabled) {
      return;
    }
    const isAtBoundary = direction === -1 ? isAtMin() : isAtMax();
    if (isAtBoundary) {
      if (input) {
        input.value = String(props.value);
      }
      return;
    }
    const next = normalizeStepperValue(
      props.value + direction * props.step,
      props.step,
      props.min,
      props.max
    );
    if (input) {
      input.value = String(next);
    }
    if (next !== props.value) {
      props.onValueChange(next);
    }
  };

  const commitInput = (target: HTMLInputElement) => {
    const parsed = Number.parseFloat(target.value);
    if (!Number.isFinite(parsed)) {
      // Restore the DOM input when the user leaves it empty or invalid.
      target.value = String(props.value);
      return;
    }
    const next = normalizeStepperValue(
      parsed,
      props.step,
      props.min,
      props.max
    );
    // Sync DOM text explicitly because Solid skips updates when props.value does not change.
    target.value = String(next);
    if (next !== props.value) {
      props.onValueChange(next);
    }
  };

  const handleDecrement = () => {
    stepBy(-1);
  };

  const handleIncrement = () => {
    stepBy(1);
  };

  const handleChange = (e: Event) => {
    commitInput(e.currentTarget as HTMLInputElement);
  };

  const handleBlur = (e: FocusEvent) => {
    commitInput(e.currentTarget as HTMLInputElement);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      stepBy(1, e.currentTarget as HTMLInputElement);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      stepBy(-1, e.currentTarget as HTMLInputElement);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      commitInput(e.currentTarget as HTMLInputElement);
    }
  };

  return (
    <InputGroup
      class={cn(
        "w-28 min-w-28 shrink-0 pointer-coarse:h-auto pointer-coarse:min-h-11 pointer-coarse:min-w-36",
        props.disabled && "opacity-50",
        props.class
      )}
    >
      <InputGroupAddon align="inline-start">
        <InputGroupButton
          aria-label="Decrease"
          class="pointer-coarse:size-11 pointer-coarse:justify-center pointer-coarse:p-2"
          disabled={props.disabled || isAtMin()}
          onClick={handleDecrement}
        >
          <Minus />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        aria-label={props.inputAriaLabel}
        class="[appearance:textfield] text-center font-mono text-xs tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        disabled={props.disabled}
        id={props.id}
        max={props.max}
        min={props.min}
        onBlur={handleBlur}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        role="spinbutton"
        step={props.step}
        type="number"
        value={props.value}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          aria-label="Increase"
          class="pointer-coarse:size-11 pointer-coarse:justify-center pointer-coarse:p-2"
          disabled={props.disabled || isAtMax()}
          onClick={handleIncrement}
        >
          <Plus />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
