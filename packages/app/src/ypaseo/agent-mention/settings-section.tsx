// YPaseo fork: see YPASEO.md ("@@"). The switch on the "Chat and panes" page of Settings.
import { SettingsCard, SettingsRow, SettingsSection } from "@/components/settings";
import { Switch } from "@/components/ui/switch";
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
      <SettingsCard>
        <SettingsRow label={TEXT.title} hint={TEXT.hint}>
          <Switch
            value={deskNodes}
            onValueChange={setDeskNodes}
            accessibilityLabel={TEXT.title}
            testID="ypaseo-mention-desk-nodes"
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
