import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StepperInput } from "./StepperInput.tsx";

describe("StepperInput", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders with InputGroup structure and data-slot", () => {
    const { container } = render(() => (
      <StepperInput onValueChange={() => undefined} value={42} />
    ));

    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("data-slot")).toBe("input-group");
  });

  it("renders with initial value in the input", () => {
    const { getByRole } = render(() => (
      <StepperInput onValueChange={() => undefined} value={42} />
    ));
    const input = getByRole("spinbutton") as HTMLInputElement;
    expect(input.value).toBe("42");
  });

  it("renders decrement and increment buttons with correct labels", () => {
    const { getByLabelText } = render(() => (
      <StepperInput onValueChange={() => undefined} value={10} />
    ));
    expect(getByLabelText("Decrease")).toBeDefined();
    expect(getByLabelText("Increase")).toBeDefined();
  });

  it("increments value by step when clicking increment button", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput onValueChange={handleChange} value={10} />
    ));

    fireEvent.click(getByLabelText("Increase"));
    expect(handleChange).toHaveBeenCalledWith(11);
  });

  it("decrements value by step when clicking decrement button", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput onValueChange={handleChange} value={10} />
    ));

    fireEvent.click(getByLabelText("Decrease"));
    expect(handleChange).toHaveBeenCalledWith(9);
  });

  it("respects custom step value", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput onValueChange={handleChange} step={5} value={10} />
    ));

    fireEvent.click(getByLabelText("Increase"));
    expect(handleChange).toHaveBeenCalledWith(15);

    fireEvent.click(getByLabelText("Decrease"));
    expect(handleChange).toHaveBeenCalledWith(5);
  });

  it("disables decrement button at min boundary", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput min={0} onValueChange={handleChange} value={0} />
    ));

    const decrementBtn = getByLabelText("Decrease") as HTMLButtonElement;
    expect(decrementBtn.disabled).toBe(true);

    fireEvent.click(decrementBtn);
    expect(handleChange).not.toHaveBeenCalled();
  });

  it("disables increment button at max boundary", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput max={10} onValueChange={handleChange} value={10} />
    ));

    const incrementBtn = getByLabelText("Increase") as HTMLButtonElement;
    expect(incrementBtn.disabled).toBe(true);

    fireEvent.click(incrementBtn);
    expect(handleChange).not.toHaveBeenCalled();
  });

  it("calls onValueChange when input value changes directly", () => {
    const handleChange = vi.fn();
    const { getByRole } = render(() => (
      <StepperInput onValueChange={handleChange} value={10} />
    ));

    const input = getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "15" } });

    expect(handleChange).toHaveBeenCalledWith(15);
  });

  it("applies disabled state to all interactive elements", () => {
    const { container, getByRole, getByLabelText } = render(() => (
      <StepperInput disabled={true} onValueChange={() => undefined} value={5} />
    ));

    const root = container.firstElementChild as HTMLElement;
    const input = getByRole("spinbutton") as HTMLInputElement;
    const decrementBtn = getByLabelText("Decrease") as HTMLButtonElement;
    const incrementBtn = getByLabelText("Increase") as HTMLButtonElement;

    expect(root.className).toContain("opacity-50");
    expect(input.disabled).toBe(true);
    expect(decrementBtn.disabled).toBe(true);
    expect(incrementBtn.disabled).toBe(true);
  });

  it("handles decimal step values correctly", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput onValueChange={handleChange} step={0.1} value={1.0} />
    ));

    fireEvent.click(getByLabelText("Increase"));
    expect(handleChange).toHaveBeenCalledWith(1.1);

    fireEvent.click(getByLabelText("Decrease"));
    expect(handleChange).toHaveBeenCalledWith(0.9);
  });

  it("applies default inputAriaLabel and tracks reactive step changes", () => {
    const handleChange = vi.fn();
    const [step, setStep] = createSignal(2);
    const { getByLabelText, getByRole } = render(() => (
      <StepperInput onValueChange={handleChange} step={step()} value={10} />
    ));

    const input = getByRole("spinbutton") as HTMLInputElement;
    expect(input.getAttribute("aria-label")).toBe("Numeric input");

    fireEvent.click(getByLabelText("Increase"));
    expect(handleChange).toHaveBeenCalledWith(12);

    setStep(5);
    flush();

    fireEvent.click(getByLabelText("Increase"));
    expect(handleChange).toHaveBeenCalledWith(15);
  });

  it("applies compact width, touch-safe sizing, and monospace input styling", () => {
    const { container, getByRole } = render(() => (
      <StepperInput onValueChange={() => undefined} value={64} />
    ));

    const root = container.firstElementChild as HTMLElement;
    const input = getByRole("spinbutton") as HTMLInputElement;

    expect(root.className).toContain("w-28");
    expect(root.className).toContain("min-w-28");
    expect(root.className).toContain("shrink-0");
    expect(root.className).toContain("pointer-coarse:min-h-11");
    expect(root.className).toContain("pointer-coarse:min-w-36");
    expect(input.className).toContain("font-mono");
    expect(input.className).toContain("text-xs");
  });

  it("clamps stepper button clicks to min and max bounds", () => {
    const handleMinChange = vi.fn();
    const { getByLabelText, unmount } = render(() => (
      <StepperInput
        max={4096}
        min={16}
        onValueChange={handleMinChange}
        step={64}
        value={64}
      />
    ));

    fireEvent.click(getByLabelText("Decrease"));
    expect(handleMinChange).toHaveBeenCalledWith(16);
    unmount();

    const handleMaxChange = vi.fn();
    const maxRender = render(() => (
      <StepperInput
        max={512}
        min={16}
        onValueChange={handleMaxChange}
        step={16}
        value={500}
      />
    ));

    fireEvent.click(maxRender.getByLabelText("Increase"));
    expect(handleMaxChange).toHaveBeenCalledWith(512);
  });

  it("pulls an out-of-range external value back inside bounds on step click", () => {
    const handleChange = vi.fn();
    const { getByLabelText } = render(() => (
      <StepperInput
        max={512}
        min={16}
        onValueChange={handleChange}
        step={16}
        value={1000}
      />
    ));

    expect((getByLabelText("Increase") as HTMLButtonElement).disabled).toBe(
      true
    );
    fireEvent.click(getByLabelText("Decrease"));
    expect(handleChange).toHaveBeenCalledWith(512);
  });

  it("clamps manual edits on change, blur, and Enter and resyncs the DOM", () => {
    const [value, setValue] = createSignal(64);
    const handleChange = vi.fn((next: number) => {
      setValue(next);
    });
    const { getByRole } = render(() => (
      <StepperInput
        max={512}
        min={16}
        onValueChange={handleChange}
        step={16}
        value={value()}
      />
    ));

    const input = getByRole("spinbutton") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "9999" } });
    flush();
    expect(handleChange).toHaveBeenLastCalledWith(512);
    expect(input.value).toBe("512");

    // Re-entering an out-of-range value that clamps to current value must still resync DOM.
    handleChange.mockClear();
    input.value = "9999";
    fireEvent.blur(input);
    expect(handleChange).not.toHaveBeenCalled();
    expect(input.value).toBe("512");

    input.value = "2";
    fireEvent.keyDown(input, { key: "Enter" });
    flush();
    expect(handleChange).toHaveBeenLastCalledWith(16);
    expect(input.value).toBe("16");
  });

  it("restores the current value when input is empty or non-finite", () => {
    const handleChange = vi.fn();
    const { getByRole } = render(() => (
      <StepperInput
        max={512}
        min={16}
        onValueChange={handleChange}
        step={16}
        value={64}
      />
    ));

    const input = getByRole("spinbutton") as HTMLInputElement;

    input.value = "";
    fireEvent.blur(input);
    expect(input.value).toBe("64");
    expect(handleChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "abc" } });
    expect(input.value).toBe("64");
    expect(handleChange).not.toHaveBeenCalled();

    input.value = "Infinity";
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("64");
    expect(handleChange).not.toHaveBeenCalled();
  });

  it("rounds to step decimal precision without snapping to multiples of step", () => {
    const handleIntStep = vi.fn();
    const { getByRole, unmount } = render(() => (
      <StepperInput
        max={4096}
        min={16}
        onValueChange={handleIntStep}
        step={64}
        value={1024}
      />
    ));

    const intInput = getByRole("spinbutton") as HTMLInputElement;
    fireEvent.change(intInput, { target: { value: "50" } });
    expect(handleIntStep).toHaveBeenLastCalledWith(50);

    fireEvent.change(intInput, { target: { value: "100.5" } });
    expect(handleIntStep).toHaveBeenLastCalledWith(101);
    expect(intInput.value).toBe("101");
    unmount();

    const handleDecimalStep = vi.fn();
    const decimalRender = render(() => (
      <StepperInput
        max={2.5}
        min={1}
        onValueChange={handleDecimalStep}
        step={0.1}
        value={1.1}
      />
    ));
    const decimalInput = decimalRender.getByRole(
      "spinbutton"
    ) as HTMLInputElement;
    fireEvent.change(decimalInput, { target: { value: "1.26" } });
    expect(handleDecimalStep).toHaveBeenCalledWith(1.3);
    expect(decimalInput.value).toBe("1.3");
    decimalRender.unmount();

    const handleFineStep = vi.fn();
    const fineRender = render(() => (
      <StepperInput
        max={1}
        min={0}
        onValueChange={handleFineStep}
        step={0.001}
        value={0.1}
      />
    ));
    const fineInput = fineRender.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.change(fineInput, { target: { value: "0.1234" } });
    expect(handleFineStep).toHaveBeenCalledWith(0.123);
  });

  it("handles ArrowUp and ArrowDown with the same clamping logic", () => {
    const [value, setValue] = createSignal(64);
    const handleChange = vi.fn((next: number) => {
      setValue(next);
    });
    const { getByRole } = render(() => (
      <StepperInput
        max={128}
        min={16}
        onValueChange={handleChange}
        step={64}
        value={value()}
      />
    ));

    const input = getByRole("spinbutton") as HTMLInputElement;

    fireEvent.keyDown(input, { key: "ArrowDown" });
    flush();
    expect(handleChange).toHaveBeenLastCalledWith(16);
    expect(input.value).toBe("16");

    // At min boundary, ArrowDown restores uncommitted text without emitting.
    handleChange.mockClear();
    input.value = "1";
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(handleChange).not.toHaveBeenCalled();
    expect(input.value).toBe("16");

    fireEvent.keyDown(input, { key: "ArrowUp" });
    flush();
    expect(handleChange).toHaveBeenLastCalledWith(80);
    expect(input.value).toBe("80");

    fireEvent.keyDown(input, { key: "ArrowUp" });
    flush();
    expect(handleChange).toHaveBeenLastCalledWith(128);
    expect(input.value).toBe("128");
  });
});
