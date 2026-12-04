// YPaseo fork: see YPASEO.md. The Settings switch for evil, the modal key layer, on the "Chat
// and panes" page (screens/settings-screen.tsx) beside the file editor's vim switch. Web and
// desktop only: settings-row.tsx is the native no-op.
import { Text, View } from "react-native";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Switch } from "@/components/ui/switch";
import { settingsStyles } from "@/styles/settings";
import { EVIL_SETTINGS_TEXT, setEvilEnabled, useYpaseoEvilEnabled } from "./settings";

export function YpaseoEvilSettingsSection() {
  const enabled = useYpaseoEvilEnabled();
  return (
    <SettingsSection title={EVIL_SETTINGS_TEXT.title}>
      <View style={settingsStyles.card}>
        <View style={settingsStyles.row}>
          <View style={settingsStyles.rowContent}>
            <Text style={settingsStyles.rowTitle}>{EVIL_SETTINGS_TEXT.title}</Text>
            <Text style={settingsStyles.rowHint}>{EVIL_SETTINGS_TEXT.description}</Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={setEvilEnabled}
            accessibilityLabel={EVIL_SETTINGS_TEXT.title}
            testID="ypaseo-evil-toggle"
          />
        </View>
      </View>
    </SettingsSection>
  );
}
