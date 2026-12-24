import Code from "lucide-solid/icons/code";
import type { Ref, VoidProps } from "solid-js";
import { createUniqueId } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import { NUMERIC_SETTING_CONSTRAINTS } from "../../core/models/settings.ts";
import { StepperInput } from "../atoms/StepperInput.tsx";
import { Switch } from "../atoms/Switch.tsx";
import { SettingRow } from "../molecules/SettingRow.tsx";
import { SettingsSection } from "../molecules/SettingsSection.tsx";

interface EditorSettingsSectionProps {
  headingRef?: Ref<HTMLHeadingElement>;
  id: string;
  sectionRef?: Ref<HTMLElement>;
}

/**
 * Editor behavior and typography Editor Settings section.
 */
function EditorSettingsSection(props: VoidProps<EditorSettingsSectionProps>) {
  const core = useEditor();
  const bufferFontSizeId = createUniqueId();
  const bufferLineHeightId = createUniqueId();
  const wordWrapId = createUniqueId();
  const defaultCodeId = createUniqueId();

  return (
    <SettingsSection
      headingRef={props.headingRef}
      icon={Code}
      id={props.id}
      sectionRef={props.sectionRef}
      title="Editor"
    >
      <SettingRow
        description="Base font size for the code editor (px)."
        forId={bufferFontSizeId}
        isModified={core.settings.isModified("bufferFontSize")}
        label="Buffer Font Size"
        onReset={() => core.settings.resetSetting("bufferFontSize")}
      >
        <StepperInput
          class="w-full sm:w-40"
          id={bufferFontSizeId}
          inputAriaLabel="Buffer Font Size"
          max={NUMERIC_SETTING_CONSTRAINTS.bufferFontSize.max}
          min={NUMERIC_SETTING_CONSTRAINTS.bufferFontSize.min}
          onValueChange={(value) =>
            core.settings.updateSettings({ bufferFontSize: value })
          }
          step={NUMERIC_SETTING_CONSTRAINTS.bufferFontSize.step}
          value={core.settings.settings.bufferFontSize}
        />
      </SettingRow>

      <SettingRow
        description="Line height multiplier for the code editor."
        forId={bufferLineHeightId}
        isModified={core.settings.isModified("bufferLineHeight")}
        label="Buffer Line Height"
        onReset={() => core.settings.resetSetting("bufferLineHeight")}
      >
        <StepperInput
          class="w-full sm:w-40"
          id={bufferLineHeightId}
          inputAriaLabel="Buffer Line Height"
          max={NUMERIC_SETTING_CONSTRAINTS.bufferLineHeight.max}
          min={NUMERIC_SETTING_CONSTRAINTS.bufferLineHeight.min}
          onValueChange={(value) =>
            core.settings.updateSettings({ bufferLineHeight: value })
          }
          step={NUMERIC_SETTING_CONSTRAINTS.bufferLineHeight.step}
          value={core.settings.settings.bufferLineHeight}
        />
      </SettingRow>

      <SettingRow
        description="Wrap long lines to fit the editor width."
        forId={wordWrapId}
        isModified={core.settings.isModified("isWordWrapEnabled")}
        label="Word Wrap"
        onReset={() => core.settings.resetSetting("isWordWrapEnabled")}
      >
        <Switch
          aria-label="Word Wrap"
          checked={core.settings.settings.isWordWrapEnabled}
          id={wordWrapId}
          onCheckedChange={(checked) =>
            core.settings.updateSettings({ isWordWrapEnabled: checked })
          }
        />
      </SettingRow>

      <SettingRow
        description="Show a guided tour snippet in new projects so users can see how to print values."
        forId={defaultCodeId}
        isModified={core.settings.isModified("isDefaultCodeEnabled")}
        label="Default Code on New Project"
        onReset={() => core.settings.resetSetting("isDefaultCodeEnabled")}
      >
        <Switch
          aria-label="Default Code on New Project"
          checked={core.settings.settings.isDefaultCodeEnabled}
          id={defaultCodeId}
          onCheckedChange={(checked) =>
            core.settings.updateSettings({ isDefaultCodeEnabled: checked })
          }
        />
      </SettingRow>
    </SettingsSection>
  );
}

export { EditorSettingsSection };
