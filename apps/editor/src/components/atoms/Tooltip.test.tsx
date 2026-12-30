import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { Tooltip } from "./Tooltip.tsx";

afterEach(() => cleanup());

describe("Tooltip", () => {
  it("shows popup on mouseenter and hides on mouseleave", () => {
    const { getByTestId } = render(() => (
      <Tooltip data-testid="trigger" text="Tooltip content">
        Hover me
      </Tooltip>
    ));
    fireEvent.mouseEnter(getByTestId("trigger"));
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.mouseLeave(getByTestId("trigger"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("renders tooltip positioner and popup with pointer-events-none on hover and focus", () => {
    const { getByTestId } = render(() => (
      <Tooltip as="button" data-testid="trigger" text="Run Code">
        Run
      </Tooltip>
    ));

    const trigger = getByTestId("trigger");

    const expectNonInteractiveTooltip = () => {
      const popup = screen.getByRole("tooltip");
      const positioner = popup.parentElement;
      expect(positioner).not.toBeNull();

      for (const element of [popup, positioner]) {
        expect(element?.classList.contains("pointer-events-none")).toBe(true);
        expect(element?.classList.contains("pointer-events-auto")).toBe(false);
      }
    };

    fireEvent.mouseEnter(trigger);
    expectNonInteractiveTooltip();
    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.focus(trigger);
    expectNonInteractiveTooltip();
    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
