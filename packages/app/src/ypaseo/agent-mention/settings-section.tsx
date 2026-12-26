// YPaseo fork: see YPASEO.md ("@@"). The switch on the "Chat and panes" page of Settings.
import { Text, View } from "react-native";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Switch } from "@/components/ui/switch";
import { settingsStyles } from "@/styles/settings";
import { useMentionSettings } from "./settings";

const TEXT = {
  section: "Agent IDs",
  title: "Desk nodes in the @@ list",
  hint: "Typing @@ in a message lists your agents. With this on, it also shows and finds the unfinished nodes of agent-desk.",
} as const;

function setDeskNodes(deskNodes: boolean): void {
  useMentionSettings.setState({ deskNodes });
}

export function AgentMentionSettingsSection() {
  const deskNodes = useMentionSettings((state) => state.deskNodes);
  return (
    <SettingsSection title={TEXT.section}>
      <View style={settingsStyles.card}>
        <View style={settingsStyles.row}>
          <View style={settingsStyles.rowContent}>
            <Text style={settingsStyles.rowTitle}>{TEXT.title}</Text>
            <Text style={settingsStyles.rowHint}>{TEXT.hint}</Text>
          </View>
          <Switch
            value={deskNodes}
            onValueChange={setDeskNodes}
            accessibilityLabel={TEXT.title}
            testID="ypaseo-mention-desk-nodes"
          />
        </View>
      </View>
    </SettingsSection>
  );
}
