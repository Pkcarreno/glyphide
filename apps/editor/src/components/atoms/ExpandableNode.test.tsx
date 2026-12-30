import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { ExpandableNode, ExpandableScope } from "./ExpandableNode.tsx";

describe("ExpandableNode", () => {
  it("persists expanded state and content id across remounts inside ExpandableScope", () => {
    const key = { some: "reference" };
    const [isVisible, setIsVisible] = createSignal(true);
    const { container } = render(() => (
      <ExpandableScope>
        <Show when={isVisible()}>
          <ExpandableNode preview={<span>Preview</span>} stateKey={key}>
            <div>Expanded Content</div>
          </ExpandableNode>
        </Show>
      </ExpandableScope>
    ));

    const toggleButton = container.querySelector("button");
    if (!toggleButton) {
      throw new Error("Button not found");
    }
    const firstContentId = toggleButton.getAttribute("aria-controls");

    fireEvent.click(toggleButton);
    expect(container.textContent).toContain("Expanded Content");

    setIsVisible(false);
    flush();
    expect(container.textContent).not.toContain("Preview");

    setIsVisible(true);
    flush();
    const remountedButton = container.querySelector("button");
    expect(container.textContent).toContain("Expanded Content");
    expect(remountedButton?.getAttribute("aria-expanded")).toBe("true");
    expect(remountedButton?.getAttribute("aria-controls")).toBe(firstContentId);
  });

  it("isolates stateKey expansion state across separate ExpandableScope instances", () => {
    const sharedKey = { shared: "reference" };
    const scopeOne = render(() => (
      <ExpandableScope>
        <ExpandableNode preview={<span>Scope 1</span>} stateKey={sharedKey}>
          <div>Expanded 1</div>
        </ExpandableNode>
      </ExpandableScope>
    ));
    const scopeTwo = render(() => (
      <ExpandableScope>
        <ExpandableNode preview={<span>Scope 2</span>} stateKey={sharedKey}>
          <div>Expanded 2</div>
        </ExpandableNode>
      </ExpandableScope>
    ));

    const buttonOne = scopeOne.container.querySelector("button");
    const buttonTwo = scopeTwo.container.querySelector("button");
    if (!(buttonOne && buttonTwo)) {
      throw new Error("Expected buttons in both scopes");
    }

    fireEvent.click(buttonOne);
    expect(scopeOne.container.textContent).toContain("Expanded 1");
    expect(buttonOne.getAttribute("aria-expanded")).toBe("true");
    expect(scopeTwo.container.textContent).not.toContain("Expanded 2");
    expect(buttonTwo.getAttribute("aria-expanded")).toBe("false");
  });

  it("falls back to per-instance state when rendered outside ExpandableScope", () => {
    const key = { isolated: "reference" };
    const { container, unmount } = render(() => (
      <ExpandableNode preview={<span>Preview</span>} stateKey={key}>
        <div>Expanded Content</div>
      </ExpandableNode>
    ));

    const toggleButton = container.querySelector("button");
    if (!toggleButton) {
      throw new Error("Button not found");
    }

    fireEvent.click(toggleButton);
    expect(container.textContent).toContain("Expanded Content");

    unmount();

    const { container: container2 } = render(() => (
      <ExpandableNode preview={<span>Preview</span>} stateKey={key}>
        <div>Expanded Content</div>
      </ExpandableNode>
    ));

    expect(container2.textContent).not.toContain("Expanded Content");
  });
});
