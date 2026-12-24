import Palette from "lucide-solid/icons/palette";
import type { Ref, VoidProps } from "solid-js";
import { createUniqueId } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import type { ThemePreference } from "../../core/models/settings.ts";
import { NUMERIC_SETTING_CONSTRAINTS } from "../../core/models/settings.ts";
import { Select } from "../atoms/Select.tsx";
import { StepperInput } from "../atoms/StepperInput.tsx";
import { SettingRow } from "../molecules/SettingRow.tsx";
import { SettingsSection } from "../molecules/SettingsSection.tsx";

interface AppearanceSettingsSectionProps {
  headingRef?: Ref<HTMLHeadingElement>;
  id: string;
  sectionRef?: Ref<HTMLElement>;
}

/**
 * Appearance Editor Settings section.
 */
function AppearanceSettingsSection(
  props: VoidProps<AppearanceSettingsSectionProps>
) {
  const core = useEditor();
  const themeId = createUniqueId();
  const uiFontSizeId = createUniqueId();

  return (
    <SettingsSection
      headingRef={props.headingRef}
      icon={Palette}
      id={props.id}
      sectionRef={props.sectionRef}
      title="Appearance"
    >
      <SettingRow
        description="Select the color theme for the editor interface."
        forId={themeId}
        isModified={core.settings.isModified("theme")}
        label="Theme Preference"
        onReset={() => core.settings.resetSetting("theme")}
      >
        <div class="w-full sm:w-40">
          <Select
            id={themeId}
            onChange={(event) =>
              core.settings.updateSettings({
                theme: event.currentTarget.value as ThemePreference,
              })
            }
            value={core.settings.settings.theme}
          >
            <option value="system">Auto (System)</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        </div>
      </SettingRow>

      <SettingRow
        description="Base font size for the editor interface (px)."
        forId={uiFontSizeId}
        isModified={core.settings.isModified("uiFontSize")}
        label="Interface Font Size"
        onReset={() => core.settings.resetSetting("uiFontSize")}
      >
        <StepperInput
          class="w-full sm:w-40"
          id={uiFontSizeId}
          inputAriaLabel="Interface Font Size"
          max={NUMERIC_SETTING_CONSTRAINTS.uiFontSize.max}
          min={NUMERIC_SETTING_CONSTRAINTS.uiFontSize.min}
          onValueChange={(value) =>
            core.settings.updateSettings({ uiFontSize: value })
          }
          step={NUMERIC_SETTING_CONSTRAINTS.uiFontSize.step}
          value={core.settings.settings.uiFontSize}
        />
      </SettingRow>
    </SettingsSection>
  );
}

export { AppearanceSettingsSection };
