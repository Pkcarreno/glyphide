import Play from "lucide-solid/icons/play";
import type { Ref, VoidProps } from "solid-js";
import { createUniqueId } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import { NUMERIC_SETTING_CONSTRAINTS } from "../../core/models/settings.ts";
import { StepperInput } from "../atoms/StepperInput.tsx";
import { Switch } from "../atoms/Switch.tsx";
import { SettingRow } from "../molecules/SettingRow.tsx";
import { SettingsSection } from "../molecules/SettingsSection.tsx";

interface ExecutionSettingsSectionProps {
  headingRef?: Ref<HTMLHeadingElement>;
  id: string;
  sectionRef?: Ref<HTMLElement>;
}

/**
 * Execution Editor Settings section.
 */
function ExecutionSettingsSection(
  props: VoidProps<ExecutionSettingsSectionProps>
) {
  const core = useEditor();
  const autoRunId = createUniqueId();
  const autoRunDelayId = createUniqueId();
  const clearOnRunId = createUniqueId();

  return (
    <SettingsSection
      headingRef={props.headingRef}
      icon={Play}
      id={props.id}
      sectionRef={props.sectionRef}
      title="Execution"
    >
      <SettingRow
        description="Execute code automatically after a short delay."
        forId={autoRunId}
        isModified={core.settings.isModified("isAutoRunEnabled")}
        label="Auto-run on type"
        onReset={() => core.settings.resetSetting("isAutoRunEnabled")}
      >
        <Switch
          aria-label="Auto-run on type"
          checked={core.settings.settings.isAutoRunEnabled}
          id={autoRunId}
          onCheckedChange={(checked) =>
            core.settings.updateSettings({ isAutoRunEnabled: checked })
          }
        />
      </SettingRow>

      <SettingRow
        description="Delay in milliseconds before executing auto-run."
        forId={autoRunDelayId}
        isDisabled={!core.settings.settings.isAutoRunEnabled}
        isModified={core.settings.isModified("autoRunDelay")}
        label="Auto-run delay (ms)"
        onReset={() => core.settings.resetSetting("autoRunDelay")}
      >
        <StepperInput
          class="w-full sm:w-40"
          disabled={!core.settings.settings.isAutoRunEnabled}
          id={autoRunDelayId}
          inputAriaLabel="Auto-run delay (ms)"
          max={NUMERIC_SETTING_CONSTRAINTS.autoRunDelay.max}
          min={NUMERIC_SETTING_CONSTRAINTS.autoRunDelay.min}
          onValueChange={(value) =>
            core.settings.updateSettings({ autoRunDelay: value })
          }
          step={NUMERIC_SETTING_CONSTRAINTS.autoRunDelay.step}
          value={core.settings.settings.autoRunDelay}
        />
      </SettingRow>

      <SettingRow
        description="Wipe previous output before executing."
        forId={clearOnRunId}
        isModified={core.settings.isModified("isClearOnRunEnabled")}
        label="Clear console on run"
        onReset={() => core.settings.resetSetting("isClearOnRunEnabled")}
      >
        <Switch
          aria-label="Clear console on run"
          checked={core.settings.settings.isClearOnRunEnabled}
          id={clearOnRunId}
          onCheckedChange={(checked) =>
            core.settings.updateSettings({ isClearOnRunEnabled: checked })
          }
        />
      </SettingRow>
    </SettingsSection>
  );
}

export { ExecutionSettingsSection };
