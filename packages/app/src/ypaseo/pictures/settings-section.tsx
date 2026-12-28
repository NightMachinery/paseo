// YPaseo fork: see YPASEO.md. The switch on the "Chat and panes" page of Settings.
import { Text, View } from "react-native";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Switch } from "@/components/ui/switch";
import { settingsStyles } from "@/styles/settings";
import { usePictureSettings } from "./settings";

const TEXT = {
  section: "Pictures",
  title: "Load pictures from the internet by themselves",
  hint: "With this off, a chat shows where such a picture comes from, and a tap loads it. The address of a picture can tell that site something from your chat. Pictures from your own hosts always appear.",
} as const;

function setLoadByThemselves(loadByThemselves: boolean): void {
  usePictureSettings.setState({ loadByThemselves });
}

export function PictureSettingsSection() {
  const loadByThemselves = usePictureSettings((state) => state.loadByThemselves);
  return (
    <SettingsSection title={TEXT.section}>
      <View style={settingsStyles.card}>
        <View style={settingsStyles.row}>
          <View style={settingsStyles.rowContent}>
            <Text style={settingsStyles.rowTitle}>{TEXT.title}</Text>
            <Text style={settingsStyles.rowHint}>{TEXT.hint}</Text>
          </View>
          <Switch
            value={loadByThemselves}
            onValueChange={setLoadByThemselves}
            accessibilityLabel={TEXT.title}
            testID="ypaseo-load-pictures"
          />
        </View>
      </View>
    </SettingsSection>
  );
}
