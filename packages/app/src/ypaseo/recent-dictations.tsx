// YPaseo fork: see YPASEO.md. Recent dictations over whatever is open, from the command palettes, so
// that a recording can be copied and pasted without leaving the chat.
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import AudioLines from "lucide-react-native/icons/audio-lines";
import type { CommandCenterContribution } from "@/command-center/contributions";
import { getCommandCenterIcon } from "@/command-center/icon";
import { useCommandCenterActions } from "@/command-center/provider";
import { AdaptiveModalSheet, FULL_SHEET_SNAP_POINTS } from "@/components/adaptive-modal-sheet";
import { SettingsCard } from "@/components/settings";
import { useHosts } from "@/runtime/host-runtime";
import { RecentDictationsList } from "@/screens/settings/voice/recent-dictations-section";
import {
  useActiveWorkspaceSelection,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";

export function RecentDictationsHost() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const close = useCallback(() => setVisible(false), []);
  const active = useActiveWorkspaceSelection();
  const last = useLastWorkspaceSelection();
  const hosts = useHosts();
  // The recordings are this device's. The host only transcribes one again.
  const serverId = active?.serverId ?? last?.serverId ?? hosts[0]?.serverId ?? "";
  const title = t("settings.voice.recordings.title");
  const header = useMemo(() => ({ title }), [title]);
  const actions = useMemo<CommandCenterContribution[]>(
    () => [
      {
        id: "recent-dictations",
        group: "settings",
        groupRank: 5,
        rank: 6,
        visibility: "query",
        keywords: ["voice", "recording", "audio", "copy audio"],
        presentation: { kind: "action", title, icon: getCommandCenterIcon(AudioLines) },
        run: () => setVisible(true),
      },
    ],
    [title],
  );
  useCommandCenterActions({ sourceId: "recent-dictations", enabled: true, actions });
  if (!visible) return null;
  return (
    <AdaptiveModalSheet
      visible
      onClose={close}
      header={header}
      snapPoints={FULL_SHEET_SNAP_POINTS}
      testID="recent-dictations"
    >
      <SettingsCard>
        <RecentDictationsList serverId={serverId} />
      </SettingsCard>
    </AdaptiveModalSheet>
  );
}
