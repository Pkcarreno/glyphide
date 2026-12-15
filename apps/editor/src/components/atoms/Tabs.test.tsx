import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush, resetErrorHalt, Show } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabs, useTabs } from "./Tabs.tsx";

afterEach(() => {
  cleanup();
  resetErrorHalt();
});

/** Helper: dispatch a KeyboardEvent with the given key on the element. */
function pressKey(el: HTMLElement, key: string) {
  fireEvent.keyDown(el, { key });
}

describe("Tabs", () => {
  describe("Tab Selection", () => {
    it("activates the trigger matching defaultValue on mount", () => {
      render(() => (
        <Tabs.Root defaultValue="b">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      expect(triggerA.getAttribute("aria-selected")).toBe("false");
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
      expect(triggerC.getAttribute("aria-selected")).toBe("false");

      // All panels are mounted; non-active ones carry the `hidden` attribute.
      const panels = screen.getAllByRole("tabpanel", { hidden: true });
      const panelA = panels.find((p) => p.textContent === "Content A");
      const panelB = panels.find((p) => p.textContent === "Content B");
      const panelC = panels.find((p) => p.textContent === "Content C");

      expect(panelA).toBeDefined();
      expect(panelB).toBeDefined();
      expect(panelC).toBeDefined();
      expect(panelA?.hasAttribute("hidden")).toBe(true);
      expect(panelB?.hasAttribute("hidden")).toBe(false);
      expect(panelC?.hasAttribute("hidden")).toBe(true);
    });

    it("updates the active trigger and panel when clicked", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });

      expect(triggerA.getAttribute("aria-selected")).toBe("true");

      fireEvent.click(triggerB);

      expect(triggerA.getAttribute("aria-selected")).toBe("false");
      expect(triggerB.getAttribute("aria-selected")).toBe("true");

      const panels = screen.getAllByRole("tabpanel", { hidden: true });
      const panelA = panels.find((p) => p.textContent === "Content A");
      const panelB = panels.find((p) => p.textContent === "Content B");
      expect(panelA?.hasAttribute("hidden")).toBe(true);
      expect(panelB?.hasAttribute("hidden")).toBe(false);
    });

    it("supports controlled mode via value and onValueChange", () => {
      const onValueChange = vi.fn();

      render(() => (
        <Tabs.Root onValueChange={onValueChange} value="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      fireEvent.click(triggerB);

      // In controlled mode, the parent decides — visible tab stays at "a"
      expect(onValueChange).toHaveBeenCalledWith("b");
      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      expect(triggerA.getAttribute("aria-selected")).toBe("true");
      expect(triggerB.getAttribute("aria-selected")).toBe("false");
    });
  });

  describe("Keyboard Navigation", () => {
    it("ArrowRight moves focus and activates the next trigger", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      triggerA.focus();

      pressKey(triggerA, "ArrowRight");

      expect(document.activeElement).toBe(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
    });

    it("ArrowLeft from the first trigger wraps focus to the last", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });
      triggerA.focus();

      pressKey(triggerA, "ArrowLeft");

      expect(document.activeElement).toBe(triggerC);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");
    });

    it("ArrowDown navigates vertically when orientation is vertical", () => {
      render(() => (
        <Tabs.Root defaultValue="a" orientation="vertical">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      triggerA.focus();

      pressKey(triggerA, "ArrowDown");

      expect(document.activeElement).toBe(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
    });

    it("ArrowUp wraps from first to last trigger when orientation is vertical", () => {
      render(() => (
        <Tabs.Root defaultValue="a" orientation="vertical">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });
      triggerA.focus();

      pressKey(triggerA, "ArrowUp");

      expect(document.activeElement).toBe(triggerC);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");
    });

    it("ignores perpendicular ArrowUp and ArrowDown in horizontal orientation", () => {
      render(() => (
        <Tabs.Root defaultValue="a" orientation="horizontal">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      triggerA.focus();

      const downEvent = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowDown",
      });
      triggerA.dispatchEvent(downEvent);

      expect(downEvent.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");

      const upEvent = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowUp",
      });
      triggerA.dispatchEvent(upEvent);

      expect(upEvent.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");
    });

    it("ignores perpendicular ArrowLeft and ArrowRight in vertical orientation", () => {
      render(() => (
        <Tabs.Root defaultValue="a" orientation="vertical">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      triggerA.focus();

      const rightEvent = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowRight",
      });
      triggerA.dispatchEvent(rightEvent);

      expect(rightEvent.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");

      const leftEvent = new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowLeft",
      });
      triggerA.dispatchEvent(leftEvent);

      expect(leftEvent.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");
    });

    it("Home moves focus and activates the first trigger", () => {
      render(() => (
        <Tabs.Root defaultValue="c">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });
      triggerC.focus();

      pressKey(triggerC, "Home");

      expect(document.activeElement).toBe(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");
    });

    it("End moves focus and activates the last trigger", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });
      triggerA.focus();

      pressKey(triggerA, "End");

      expect(document.activeElement).toBe(triggerC);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");
    });

    it("skips disabled triggers during keyboard navigation", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger disabled value="b">
              Tab B
            </Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });
      triggerA.focus();

      // ArrowRight should jump from "a" straight to "c" since "b" is disabled
      pressKey(triggerA, "ArrowRight");

      expect(document.activeElement).toBe(triggerC);
    });
  });

  describe("Disabled Trigger", () => {
    it("does not change active state when a disabled trigger is clicked", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger disabled value="b">
              Tab B
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });

      fireEvent.click(triggerB);

      expect(triggerA.getAttribute("aria-selected")).toBe("true");
      expect(triggerB.getAttribute("aria-selected")).toBe("false");
    });

    it("applies disabled styling (opacity-50 + cursor-not-allowed)", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger disabled value="b">
              Tab B
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      expect(triggerB.classList.contains("opacity-50")).toBe(true);
      expect(triggerB.classList.contains("cursor-not-allowed")).toBe(true);
      expect(triggerB.hasAttribute("disabled")).toBe(true);
    });

    it("updates keyboard navigation and click selection when disabled toggles reactively", () => {
      const [isDisabled, setIsDisabled] = createSignal(false);

      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger disabled={isDisabled()} value="b">
              Tab B
            </Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      // Initially enabled: ArrowRight visits "b".
      triggerA.focus();
      pressKey(triggerA, "ArrowRight");
      expect(document.activeElement).toBe(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");

      // Move back to "a", then disable "b" reactively.
      pressKey(triggerB, "ArrowLeft");
      expect(triggerA.getAttribute("aria-selected")).toBe("true");

      setIsDisabled(true);
      flush();

      // ArrowRight skips "b" and lands on "c"; clicking "b" does not select it.
      pressKey(triggerA, "ArrowRight");
      expect(document.activeElement).toBe(triggerC);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");

      fireEvent.click(triggerB);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");
      expect(triggerB.getAttribute("aria-selected")).toBe("false");

      // Re-enable "b" reactively: ArrowLeft from "c" visits "b", and clicking "b" selects it.
      setIsDisabled(false);
      flush();

      pressKey(triggerC, "ArrowLeft");
      expect(document.activeElement).toBe(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");

      fireEvent.click(triggerA);
      expect(triggerA.getAttribute("aria-selected")).toBe("true");
      fireEvent.click(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
    });
  });

  describe("ARIA Roles and Attributes", () => {
    it("renders tablist, tab, and tabpanel roles", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      expect(screen.getByRole("tablist")).not.toBeNull();
      expect(screen.getAllByRole("tab")).toHaveLength(2);
      expect(screen.getAllByRole("tabpanel", { hidden: true })).toHaveLength(2);
    });

    it("links triggers to panels via aria-controls and aria-labelledby", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerAId = triggerA.id;
      const triggerBId = triggerB.id;
      const controlsA = triggerA.getAttribute("aria-controls");
      const controlsB = triggerB.getAttribute("aria-controls");
      expect(controlsA).toBeTruthy();
      expect(controlsB).toBeTruthy();
      expect(controlsA).not.toBe(controlsB);

      const panels = screen.getAllByRole("tabpanel", { hidden: true });
      const panelA = panels.find((p) => p.textContent === "Content A");
      const panelB = panels.find((p) => p.textContent === "Content B");
      expect(panelA?.id).toBe(controlsA);
      expect(panelB?.id).toBe(controlsB);
      expect(panelA?.getAttribute("aria-labelledby")).toBe(triggerAId);
      expect(panelB?.getAttribute("aria-labelledby")).toBe(triggerBId);
    });

    it("sets aria-orientation matching the orientation prop", () => {
      render(() => (
        <Tabs.Root defaultValue="a" orientation="vertical">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const list = screen.getByRole("tablist");
      expect(list.getAttribute("aria-orientation")).toBe("vertical");
    });

    it("sets roving tabindex: active trigger has tabIndex=0, others -1", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      expect(triggerA.tabIndex).toBe(0);
      expect(triggerB.tabIndex).toBe(-1);
      expect(triggerC.tabIndex).toBe(-1);
    });

    it("moves tabIndex to the newly active trigger after click", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      expect(triggerA.tabIndex).toBe(0);

      fireEvent.click(triggerB);

      expect(triggerA.tabIndex).toBe(-1);
      expect(triggerB.tabIndex).toBe(0);
    });

    it("falls back tabIndex=0 to the first enabled trigger when no active value matches", () => {
      render(() => (
        <Tabs.Root>
          <Tabs.List>
            <Tabs.Trigger disabled value="a">
              Tab A
            </Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      expect(triggerA.tabIndex).toBe(-1);
      expect(triggerB.tabIndex).toBe(0);
      expect(triggerC.tabIndex).toBe(-1);
    });

    it("falls back tabIndex=0 to the first enabled trigger when the active trigger becomes disabled", () => {
      const [isFirstDisabled, setIsFirstDisabled] = createSignal(false);

      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger disabled={isFirstDisabled()} value="a">
              Tab A
            </Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      expect(triggerA.tabIndex).toBe(0);
      expect(triggerB.tabIndex).toBe(-1);

      setIsFirstDisabled(true);
      flush();

      expect(triggerA.tabIndex).toBe(-1);
      expect(triggerB.tabIndex).toBe(0);
      expect(triggerC.tabIndex).toBe(-1);
    });

    it("does not set tabindex on tabpanels by default and forwards caller tabindex", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content tabindex={0} value="b">
            Content B
          </Tabs.Content>
        </Tabs.Root>
      ));

      const panels = screen.getAllByRole("tabpanel", { hidden: true });
      const panelA = panels.find((p) => p.textContent === "Content A");
      const panelB = panels.find((p) => p.textContent === "Content B");

      expect(panelA?.hasAttribute("tabindex")).toBe(false);
      expect(panelB?.tabIndex).toBe(0);
      expect(panelB?.classList.contains("focus-visible:ring-3")).toBe(true);
    });
  });

  describe("Visual States", () => {
    it("applies active trigger styling (border-outline-variant, bg-surface-variant)", () => {
      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger value="b">Tab B</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });

      expect(triggerA.classList.contains("bg-surface-variant")).toBe(true);
      expect(triggerA.classList.contains("text-on-surface")).toBe(true);

      // Inactive trigger has muted text color
      expect(triggerB.classList.contains("text-on-surface-variant")).toBe(true);
    });
  });

  describe("Instance Isolation", () => {
    it("maintains independent disabled trigger state across concurrent Tabs.Root trees", () => {
      const [showFirstDisabled, setShowFirstDisabled] = createSignal(false);

      render(() => (
        <div>
          <Tabs.Root defaultValue="a">
            <Tabs.List>
              <Tabs.Trigger value="a">First A</Tabs.Trigger>
              <Show when={showFirstDisabled()}>
                <Tabs.Trigger disabled value="b">
                  First B
                </Tabs.Trigger>
              </Show>
              <Tabs.Trigger value="c">First C</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="a">First Content A</Tabs.Content>
            <Tabs.Content value="b">First Content B</Tabs.Content>
            <Tabs.Content value="c">First Content C</Tabs.Content>
          </Tabs.Root>

          <Tabs.Root defaultValue="a">
            <Tabs.List>
              <Tabs.Trigger value="a">Second A</Tabs.Trigger>
              <Tabs.Trigger value="b">Second B</Tabs.Trigger>
              <Tabs.Trigger value="c">Second C</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="a">Second Content A</Tabs.Content>
            <Tabs.Content value="b">Second Content B</Tabs.Content>
            <Tabs.Content value="c">Second Content C</Tabs.Content>
          </Tabs.Root>
        </div>
      ));

      // Mount Tree 1's disabled "b" trigger AFTER Tree 2 has already mounted.
      setShowFirstDisabled(true);
      flush();

      const firstA = screen.getByRole("tab", { name: "First A" });
      const firstC = screen.getByRole("tab", { name: "First C" });
      const secondA = screen.getByRole("tab", { name: "Second A" });
      const secondB = screen.getByRole("tab", { name: "Second B" });

      // Tree 1's disabled "b" must be skipped in Tree 1.
      firstA.focus();
      pressKey(firstA, "ArrowRight");
      expect(document.activeElement).toBe(firstC);
      expect(firstC.getAttribute("aria-selected")).toBe("true");

      // Tree 2's enabled "b" must remain navigable and unaffected by Tree 1.
      secondA.focus();
      pressKey(secondA, "ArrowRight");
      expect(document.activeElement).toBe(secondB);
      expect(secondB.getAttribute("aria-selected")).toBe("true");
    });
  });

  describe("Trigger Composition and Cleanup", () => {
    it("composes caller ref without breaking internal trigger registration", () => {
      let capturedRef: HTMLButtonElement | undefined;

      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger
              ref={(el) => {
                capturedRef = el;
              }}
              value="b"
            >
              Tab B
            </Tabs.Trigger>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerB = screen.getByRole("tab", { name: "Tab B" });

      expect(capturedRef).toBe(triggerB);

      triggerA.focus();
      pressKey(triggerA, "ArrowRight");
      expect(document.activeElement).toBe(triggerB);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
    });

    it("composes caller onClick without breaking tab selection", () => {
      const onClick = vi.fn();

      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Tabs.Trigger onClick={onClick} value="b">
              Tab B
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
        </Tabs.Root>
      ));

      const triggerB = screen.getByRole("tab", { name: "Tab B" });
      fireEvent.click(triggerB);

      expect(onClick).toHaveBeenCalledTimes(1);
      expect(triggerB.getAttribute("aria-selected")).toBe("true");
    });

    it("unregisters its original value on cleanup even if value changes", () => {
      const [isMounted, setIsMounted] = createSignal(true);
      const [dynamicValue, setDynamicValue] = createSignal("b");

      render(() => (
        <Tabs.Root defaultValue="a">
          <Tabs.List>
            <Tabs.Trigger value="a">Tab A</Tabs.Trigger>
            <Show when={isMounted()}>
              <Tabs.Trigger value={dynamicValue()}>Tab B</Tabs.Trigger>
            </Show>
            <Tabs.Trigger value="c">Tab C</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="a">Content A</Tabs.Content>
          <Tabs.Content value="b">Content B</Tabs.Content>
          <Tabs.Content value="c">Content C</Tabs.Content>
        </Tabs.Root>
      ));

      setDynamicValue("d");
      flush();

      setIsMounted(false);
      flush();

      const triggerA = screen.getByRole("tab", { name: "Tab A" });
      const triggerC = screen.getByRole("tab", { name: "Tab C" });

      triggerA.focus();
      pressKey(triggerA, "ArrowRight");

      expect(document.activeElement).toBe(triggerC);
      expect(triggerC.getAttribute("aria-selected")).toBe("true");
    });
  });

  describe("Context contract", () => {
    it("throws native ContextNotFoundError when useTabs is called outside Tabs.Root", () => {
      function OrphanConsumer() {
        useTabs();
        return null;
      }

      let caught: unknown;
      try {
        render(() => <OrphanConsumer />);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).constructor.name).toBe("ContextNotFoundError");
      expect((caught as Error).message).toContain(
        "has no provider above this read"
      );
    });
  });
});
