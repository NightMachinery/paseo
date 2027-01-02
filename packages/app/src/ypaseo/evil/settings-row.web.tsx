// YPaseo fork: see YPASEO.md. The Settings switch for evil, the modal key layer, on the "Chat
// and panes" page (screens/settings-screen.tsx) beside the file editor's vim switch. Web and
// desktop only: settings-row.tsx is the native no-op.
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { Switch } from "@/components/ui/switch";
import { EVIL_SETTINGS_TEXT, setEvilEnabled, useYpaseoEvilEnabled } from "./settings";

export function YpaseoEvilSettingsSection() {
  const enabled = useYpaseoEvilEnabled();
  return (
    <SettingsSection title={EVIL_SETTINGS_TEXT.title}>
      <SettingsCard>
        <SettingsRow label={EVIL_SETTINGS_TEXT.title} hint={EVIL_SETTINGS_TEXT.description}>
          <Switch
            value={enabled}
            onValueChange={setEvilEnabled}
            accessibilityLabel={EVIL_SETTINGS_TEXT.title}
            testID="ypaseo-evil-toggle"
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
