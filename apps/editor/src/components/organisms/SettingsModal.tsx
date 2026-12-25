import X from "lucide-solid/icons/x";
import type { VoidProps } from "solid-js";
import {
  createSignal,
  createUniqueId,
  For,
  omit,
  onCleanup,
  onSettled,
} from "solid-js";
import { cn } from "../../helpers/cn.ts";
import { Icon } from "../atoms/Icon.tsx";
import { OverlayDialog } from "../molecules/OverlayDialog.tsx";
import { AppearanceSettingsSection } from "./AppearanceSettingsSection.tsx";
import { EditorSettingsSection } from "./EditorSettingsSection.tsx";
import { ExecutionSettingsSection } from "./ExecutionSettingsSection.tsx";

type SettingsSectionId = "appearance" | "editor" | "execution";

interface SettingsSectionItem {
  readonly id: SettingsSectionId;
  readonly label: string;
}

const SETTINGS_SECTIONS: readonly SettingsSectionItem[] = [
  { id: "appearance", label: "Appearance" },
  { id: "editor", label: "Editor" },
  { id: "execution", label: "Execution" },
];

const BOTTOM_BOUNDARY_THRESHOLD_PX = 2;
const ACTIVE_SECTION_OFFSET_PX = 48;
const SMOOTH_SCROLL_LOCK_FALLBACK_MS = 600;
const SMOOTH_SCROLL_SETTLE_DEBOUNCE_MS = 150;
const REDUCED_MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";

function isReducedMotionPreferred(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION_MEDIA_QUERY).matches
  );
}

interface SettingsModalBodyProps {
  titleId: string;
}

function SettingsModalBody(props: VoidProps<SettingsModalBodyProps>) {
  const idPrefix = createUniqueId();
  const [activeSectionId, setActiveSectionId] =
    createSignal<SettingsSectionId>("appearance");

  const sectionAnchorIds: Record<SettingsSectionId, string> = {
    appearance: `${idPrefix}-appearance`,
    editor: `${idPrefix}-editor`,
    execution: `${idPrefix}-execution`,
  };

  let scrollContainerElement: HTMLDivElement | undefined;
  const sectionElements: Partial<Record<SettingsSectionId, HTMLElement>> = {};
  const headingElements: Partial<
    Record<SettingsSectionId, HTMLHeadingElement>
  > = {};
  let lockedSectionId: SettingsSectionId | null = null;
  let lockTimerId: ReturnType<typeof setTimeout> | undefined;

  function clearLockTimer(): void {
    if (lockTimerId !== undefined) {
      clearTimeout(lockTimerId);
      lockTimerId = undefined;
    }
  }

  function releaseScrollLock(): void {
    lockedSectionId = null;
    clearLockTimer();
  }

  function scheduleScrollLockRelease(delayMs: number): void {
    clearLockTimer();
    lockTimerId = setTimeout(releaseScrollLock, delayMs);
  }

  function resolveActiveSection(container: HTMLDivElement): SettingsSectionId {
    // Guard against zero-height containers so Execution never activates on initial load.
    if (
      container.scrollHeight > container.clientHeight &&
      container.scrollTop > 0 &&
      container.scrollTop + container.clientHeight >=
        container.scrollHeight - BOTTOM_BOUNDARY_THRESHOLD_PX
    ) {
      return "execution";
    }

    const containerTop = container.getBoundingClientRect().top;
    let resolved: SettingsSectionId = "appearance";
    for (const section of SETTINGS_SECTIONS) {
      const sectionElement = sectionElements[section.id];
      if (
        sectionElement &&
        sectionElement.getBoundingClientRect().top - containerTop <=
          ACTIVE_SECTION_OFFSET_PX
      ) {
        resolved = section.id;
      }
    }
    return resolved;
  }

  function handleScroll(): void {
    const container = scrollContainerElement;
    if (!container) {
      return;
    }
    // Hold the clicked target during smooth scroll so intermediate sections do not flicker.
    if (lockedSectionId !== null) {
      scheduleScrollLockRelease(SMOOTH_SCROLL_SETTLE_DEBOUNCE_MS);
      return;
    }
    setActiveSectionId(resolveActiveSection(container));
  }

  function handleSectionSelect(sectionId: SettingsSectionId): void {
    setActiveSectionId(sectionId);
    const container = scrollContainerElement;
    const sectionElement = sectionElements[sectionId];

    if (container && sectionElement) {
      const containerRect = container.getBoundingClientRect();
      const sectionRect = sectionElement.getBoundingClientRect();
      const paddingTop =
        typeof window === "undefined"
          ? 0
          : Number.parseFloat(window.getComputedStyle(container).paddingTop) ||
            0;
      const targetTop = Math.max(
        0,
        container.scrollTop + (sectionRect.top - containerRect.top) - paddingTop
      );
      const isReducedMotion = isReducedMotionPreferred();
      const behavior: ScrollBehavior = isReducedMotion ? "instant" : "smooth";

      if (isReducedMotion) {
        releaseScrollLock();
      } else {
        lockedSectionId = sectionId;
        scheduleScrollLockRelease(SMOOTH_SCROLL_LOCK_FALLBACK_MS);
      }

      if (typeof container.scrollTo === "function") {
        container.scrollTo({ behavior, top: targetTop });
      } else {
        container.scrollTop = targetTop;
      }
    }

    headingElements[sectionId]?.focus({ preventScroll: true });
  }

  onSettled(() => {
    const container = scrollContainerElement;
    if (!container) {
      return;
    }
    container.addEventListener("scrollend", releaseScrollLock);
    container.addEventListener("wheel", releaseScrollLock, { passive: true });
    container.addEventListener("touchstart", releaseScrollLock, {
      passive: true,
    });
    container.addEventListener("pointerdown", releaseScrollLock, {
      passive: true,
    });

    return () => {
      container.removeEventListener("scrollend", releaseScrollLock);
      container.removeEventListener("wheel", releaseScrollLock);
      container.removeEventListener("touchstart", releaseScrollLock);
      container.removeEventListener("pointerdown", releaseScrollLock);
    };
  });

  onCleanup(() => {
    releaseScrollLock();
  });

  return (
    <>
      <OverlayDialog.Header class="shrink-0">
        <OverlayDialog.Title id={props.titleId}>Settings</OverlayDialog.Title>
        <OverlayDialog.Close aria-label="Close settings">
          <Icon icon={X} size={16} />
        </OverlayDialog.Close>
      </OverlayDialog.Header>

      <div class="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <nav
          aria-label="Settings sections"
          class="border-outline-variant bg-surface-variant/30 hidden w-52 shrink-0 flex-col gap-1 overflow-y-auto border-r p-3 md:flex"
        >
          <For each={SETTINGS_SECTIONS}>
            {(section) => {
              const isActive = () => activeSectionId() === section.id;

              return (
                <button
                  aria-current={isActive() ? "location" : undefined}
                  class={cn(
                    "focus-visible:border-ring focus-visible:ring-ring/50 relative flex w-full cursor-pointer items-center rounded-sm border-l-2 px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-3",
                    isActive()
                      ? "border-primary bg-surface-variant/80 text-on-surface font-medium"
                      : "text-on-surface-variant hover:bg-surface-variant/40 hover:text-on-surface border-transparent"
                  )}
                  data-active={isActive() ? "true" : undefined}
                  onClick={() => handleSectionSelect(section.id)}
                  type="button"
                >
                  <span class="truncate">{section.label}</span>
                </button>
              );
            }}
          </For>
        </nav>

        <div
          class="bg-background min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-5 md:p-8"
          data-settings-scroll-container=""
          onScroll={handleScroll}
          ref={(element) => {
            scrollContainerElement = element;
          }}
        >
          <div class="flex flex-col gap-8">
            <AppearanceSettingsSection
              headingRef={(element) => {
                headingElements.appearance = element;
              }}
              id={sectionAnchorIds.appearance}
              sectionRef={(element) => {
                sectionElements.appearance = element;
              }}
            />
            <EditorSettingsSection
              headingRef={(element) => {
                headingElements.editor = element;
              }}
              id={sectionAnchorIds.editor}
              sectionRef={(element) => {
                sectionElements.editor = element;
              }}
            />
            <ExecutionSettingsSection
              headingRef={(element) => {
                headingElements.execution = element;
              }}
              id={sectionAnchorIds.execution}
              sectionRef={(element) => {
                sectionElements.execution = element;
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}

interface SettingsModalProps {
  class?: string;
}

/**
 * Settings modal organism.
 * Displays global Editor Settings in a continuous-scroll dialog with a desktop scroll-spy rail.
 */
function SettingsModal(props: VoidProps<SettingsModalProps>) {
  const rest = omit(props, "class");
  const titleId = createUniqueId();

  return (
    <OverlayDialog.Root overlayId="settings">
      <OverlayDialog.Content
        aria-labelledby={titleId}
        class={cn(
          "flex h-[min(85dvh,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden p-0 md:h-[min(640px,82dvh)]",
          props.class
        )}
        {...rest}
      >
        <SettingsModalBody titleId={titleId} />
      </OverlayDialog.Content>
    </OverlayDialog.Root>
  );
}

/** @public */
export { SettingsModal, type SettingsModalProps };
