// YPaseo fork: see YPASEO.md (compaction limits). Where one agent's chat compacts.
import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import {
  agentCompaction,
  type CompactionChoice,
  type CompactionField,
  COMPACTION_FIELDS,
  COMPACTION_PROGRAM_NAMES,
  type CompactionProgram,
  compactionLabels,
  formatTokens,
} from "@getpaseo/protocol/ypaseo/compaction";
import {
  HEAR_LAST_LABEL,
  type HearLastChoice,
  hearLastLabels,
  readHearLast,
  resolveHearLast,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { AdaptiveModalSheet, FULL_SHEET_SNAP_POINTS } from "@/components/adaptive-modal-sheet";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import { agentSheetStyles as styles, useAgentSheetSave } from "../agent-sheet-choice";
import { CompactionNumberChoice } from "./number-choice";
import { hearLastHelp, RecordingsChoice } from "./recordings-choice";
import {
  chatCompaction,
  type ChatCompaction,
  compactAtNotice,
  compactAtSummary,
  compactionProgram,
  workspaceHelp,
} from "./view";

function followRow(...input: Parameters<typeof workspaceHelp>) {
  return { label: "Follow the workspace", help: workspaceHelp(...input) };
}

function noneRow(field: CompactionField, program: CompactionProgram, chat: ChatCompaction | null) {
  if (field === "afterReply") return { label: "Off", help: "Ignores the workspace's number." };
  return {
    label: `${COMPACTION_PROGRAM_NAMES[program]}'s own settings`,
    help:
      chat?.own === undefined
        ? "Ignores the workspace's number."
        : `${formatTokens(chat.own)}, whatever the workspace says.`,
  };
}

export function CompactionSheet({
  serverId,
  agentId,
  onClose,
}: {
  serverId: string;
  agentId: string;
  onClose: () => void;
}) {
  const agent = useSessionStore((s) => s.sessions[serverId]?.agents.get(agentId));
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const limits = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.compactionLimits,
  );
  const workspace = useWorkspaceFields(serverId, agent?.workspaceId ?? null, (fields) => ({
    metadata: fields.metadata,
  }));
  const { saving, error, save } = useAgentSheetSave("Could not save the compaction limit.");
  const change = useCallback(
    async (field: CompactionField, choice: CompactionChoice) =>
      client?.updateAgent(agentId, { labels: compactionLabels({ [field]: choice }) }),
    [agentId, client],
  );
  const changeHearLast = useCallback(
    async (choice: HearLastChoice) =>
      client?.updateAgent(agentId, { labels: hearLastLabels(choice) }),
    [agentId, client],
  );
  const header = useMemo(
    () => ({
      title: "Compaction",
      subtitle: agent?.title ? (
        <Text style={styles.help} numberOfLines={1}>
          {agent.title}
        </Text>
      ) : undefined,
    }),
    [agent?.title],
  );
  if (!agent || !client || !limits) return null;
  const program = compactionProgram(limits.programs, agent.provider);
  const workspaceMetadata = workspace?.metadata;
  const chat = chatCompaction(agent.runtimeInfo?.extra);
  const numbers = agentCompaction(agent.labels);

  function group(field: CompactionField, agentProgram: CompactionProgram) {
    const input = { labels: agent?.labels, workspaceMetadata, program: agentProgram, chat };
    const status =
      field === "compactAt"
        ? [compactAtSummary(input), compactAtNotice(input)].filter(Boolean)
        : [];
    return (
      <CompactionNumberChoice
        key={field}
        field={field}
        program={agentProgram}
        value={numbers[field]}
        status={status}
        followRow={followRow(field, workspaceMetadata, agentProgram)}
        noneRow={noneRow(field, agentProgram, chat)}
        testID={`compaction-${field}`}
        saving={saving}
        save={save}
        change={change}
      />
    );
  }
  return (
    <AdaptiveModalSheet
      visible
      onClose={onClose}
      testID="compaction"
      header={header}
      snapPoints={program ? FULL_SHEET_SNAP_POINTS : undefined}
    >
      <View style={styles.body}>
        {program ? (
          COMPACTION_FIELDS.map((field) => group(field, program))
        ) : (
          <Text style={styles.note} testID="compaction-unsupported">
            This agent&apos;s program takes no compaction limit from YPaseo. It works for Claude and
            Codex.
          </Text>
        )}
        {program === "codex" && limits.hearLast ? (
          <RecordingsChoice
            value={readHearLast(agent.labels[HEAR_LAST_LABEL])}
            followLabel="Follow the workspace"
            followHelp={hearLastHelp(resolveHearLast(null, workspaceMetadata))}
            testID="compaction-hearLast"
            saving={saving}
            save={save}
            change={changeHearLast}
          />
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.note}>
            {error}
          </Text>
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}
