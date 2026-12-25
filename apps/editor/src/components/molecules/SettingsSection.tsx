import type { ParentProps, Ref } from "solid-js";
import { createUniqueId } from "solid-js";
import { cn } from "../../helpers/cn.ts";

interface SettingsSectionProps {
  class?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  id: string;
  sectionRef?: Ref<HTMLElement>;
  title: string;
}

/**
 * Flat configuration section with an uppercase focusable heading and 1px row dividers.
 */
function SettingsSection(props: ParentProps<SettingsSectionProps>) {
  const headingId = createUniqueId();

  return (
    <section
      aria-labelledby={headingId}
      class={cn("w-full scroll-mt-6", props.class)}
      id={props.id}
      ref={[props.sectionRef]}
    >
      <h3
        class="border-outline-variant/60 text-on-surface-variant focus-visible:ring-ring/50 focus-visible:text-on-surface mb-1 rounded-sm border-b pb-2.5 text-xs font-semibold tracking-widest uppercase outline-none focus-visible:ring-2"
        id={headingId}
        ref={[props.headingRef]}
        tabindex={-1}
      >
        {props.title}
      </h3>
      <div class="divide-outline-variant/50 flex w-full flex-col divide-y">
        {props.children}
      </div>
    </section>
  );
}

export { SettingsSection };
