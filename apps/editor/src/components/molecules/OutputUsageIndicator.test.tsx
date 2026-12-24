import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import type { OutputStats } from "../../core/models/output.ts";
import { OutputUsageIndicator } from "./OutputUsageIndicator.tsx";

const MEGABYTE = 1024 * 1024;
const EVICTION_NOTE =
  "Oldest entries are dropped when output memory reaches the limit.";

function createStats(overrides: Partial<OutputStats> = {}): OutputStats {
  return {
    evictedEntries: 0,
    maxMemoryBytes: 64 * MEGABYTE,
    retainedEntries: 1200,
    usedBytes: 3 * MEGABYTE,
    ...overrides,
  };
}

function openBreakdown(): HTMLElement {
  fireEvent.mouseEnter(screen.getByRole("status"));
  const popup = screen.queryByRole("tooltip");
  if (!popup) {
    throw new Error("Expected the usage breakdown tooltip");
  }
  return popup;
}

afterEach(() => cleanup());

describe("OutputUsageIndicator", () => {
  it("when no entries are dropped, shows only the compact retained count", () => {
    render(() => <OutputUsageIndicator stats={createStats()} />);
    expect(screen.getByRole("status").textContent).toBe("1.2k entries");
  });

  it("when entries are dropped, shows the compact retained and dropped counts", () => {
    render(() => (
      <OutputUsageIndicator
        stats={createStats({
          evictedEntries: 612_000,
          retainedEntries: 1_834_221,
        })}
      />
    ));
    expect(screen.getByRole("status").textContent).toBe(
      "1.8m entries - 612k dropped"
    );
  });

  it("when exactly one entry is retained, uses the singular noun", () => {
    render(() => (
      <OutputUsageIndicator stats={createStats({ retainedEntries: 1 })} />
    ));
    expect(screen.getByRole("status").textContent).toBe("1 entry");
  });

  it("when no entries are dropped, the breakdown shows memory rows without dropped, total, or eviction note", () => {
    render(() => <OutputUsageIndicator stats={createStats()} />);
    const popup = openBreakdown();

    expect(popup.textContent).toContain("Output");
    expect(popup.textContent).toContain("In memory");
    expect(popup.textContent).toContain("1,200 entries");
    expect(popup.textContent).toContain("Memory");
    expect(popup.textContent).toContain("3.0 MB / 64.0 MB");
    expect(popup.textContent).not.toContain(EVICTION_NOTE);
    expect(popup.textContent).not.toContain("Dropped");
    expect(popup.textContent).not.toContain("Total emitted");
  });

  it("when entries are dropped, the breakdown shows retained, dropped, total emitted entries, and the eviction note", () => {
    render(() => (
      <OutputUsageIndicator
        stats={createStats({
          evictedEntries: 612_000,
          retainedEntries: 1_834_221,
          usedBytes: 61.8 * MEGABYTE,
        })}
      />
    ));
    const popup = openBreakdown();

    expect(popup.textContent).toContain("1,834,221 entries");
    expect(popup.textContent).toContain("Dropped");
    expect(popup.textContent).toContain("612,000 entries");
    expect(popup.textContent).toContain("Total emitted");
    expect(popup.textContent).toContain("2,446,221 entries");
    expect(popup.textContent).toContain("61.8 MB / 64.0 MB");
    expect(popup.textContent).toContain(EVICTION_NOTE);
  });

  it("when the trigger receives focus, opens the breakdown and closes it on blur", () => {
    render(() => <OutputUsageIndicator stats={createStats()} />);
    const trigger = screen.getByRole("status");

    fireEvent.focus(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeNull();

    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("when the pointer leaves the trigger, closes the breakdown", () => {
    render(() => <OutputUsageIndicator stats={createStats()} />);
    openBreakdown();
    fireEvent.mouseLeave(screen.getByRole("status"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("exposes the full state through a keyboard-focusable trigger without live announcements", () => {
    render(() => (
      <OutputUsageIndicator
        stats={createStats({
          evictedEntries: 612_000,
          retainedEntries: 1_834_221,
          usedBytes: 61.8 * MEGABYTE,
        })}
      />
    ));
    const trigger = screen.getByRole("status");

    expect(trigger.getAttribute("tabindex")).toBe("0");
    expect(trigger.getAttribute("aria-live")).toBe("off");
    expect(trigger.getAttribute("aria-label")).toBe(
      "1,834,221 entries in memory, 612,000 dropped, 61.8 MB of 64.0 MB used"
    );
  });

  it("when no entries are dropped, omits the dropped count from the accessible label", () => {
    render(() => <OutputUsageIndicator stats={createStats()} />);
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe(
      "1,200 entries in memory, 3.0 MB of 64.0 MB used"
    );
  });

  it("when stats change, updates the compact text reactively", () => {
    const [stats, setStats] = createSignal(createStats());
    render(() => <OutputUsageIndicator stats={stats()} />);
    expect(screen.getByRole("status").textContent).toBe("1.2k entries");

    setStats(createStats({ evictedEntries: 5000, retainedEntries: 9000 }));
    flush();

    expect(screen.getByRole("status").textContent).toBe(
      "9k entries - 5k dropped"
    );
  });

  it("when custom class is provided, merges it into the trigger", () => {
    render(() => (
      <OutputUsageIndicator class="text-primary" stats={createStats()} />
    ));
    const trigger = screen.getByRole("status");
    expect(trigger.className).toContain("text-primary");
    expect(trigger.className).toContain("tabular-nums");
  });
});
