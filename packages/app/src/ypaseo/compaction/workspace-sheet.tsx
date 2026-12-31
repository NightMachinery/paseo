// YPaseo fork: see YPASEO.md (compaction limits). Where a workspace's chats compact: one number for
// all of them, and one per program where that should differ.
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  type CompactionChoice,
  type CompactionField,
  COMPACTION_FIELDS,
  COMPACTION_PROGRAM_NAMES,
  COMPACTION_PROGRAMS,
  type CompactionProgram,
  type WorkspaceCompaction,
  workspaceCompaction,
  workspaceCompactionPatch,
} from "@getpaseo/protocol/ypaseo/compaction";
import {
  DEFAULT_HEAR_LAST,
  formatMinutes,
  type HearLastChoice,
  readHearLast,
  WORKSPACE_HEAR_LAST_KEY,
  workspaceHearLastPatch,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { AdaptiveModalSheet, FULL_SHEET_SNAP_POINTS } from "@/components/adaptive-modal-sheet";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import { agentSheetStyles, useAgentSheetSave } from "../agent-sheet-choice";
import { CompactionNumberChoice } from "./number-choice";
import { RecordingsChoice } from "./recordings-choice";
import { allProgramsHelp } from "./view";
import {
  closeWorkspaceCompaction,
  useWorkspaceCompactionTarget,
  type WorkspaceCompactionTarget,
} from "./workspace-target";

type Scope = "all" | CompactionProgram;

const FOLLOW_ALL = { label: "Same as all programs" };
const NO_NUMBER: Record<CompactionField, { label: string; help: string }> = {
  compactAt: { label: "No limit", help: "Each program's own settings decide." },
  afterReply: { label: "Off", help: "No chat compacts because a reply ended." },
};

function scopeRows(field: CompactionField, scope: Scope, numbers: WorkspaceCompaction) {
  if (scope === "all") return { followRow: NO_NUMBER[field] };
  return {
    followRow: { ...FOLLOW_ALL, help: allProgramsHelp(field, numbers) },
    noneRow:
      field === "afterReply"
        ? { label: "Off", help: "Ignores the number for all programs." }
        : {
            label: `${COMPACTION_PROGRAM_NAMES[scope]}'s own settings`,
            help: "Ignores the number for all programs.",
          },
  };
}

function WorkspaceCompactionSheet({ serverId, workspaceId }: WorkspaceCompactionTarget) {
  const client = useSessionStore((s) => s.sessions[serverId]?.client);
  const limits = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.compactionLimits,
  );
  const programs = limits?.programs;
  const workspace = useWorkspaceFields(serverId, workspaceId, (fields) => ({
    id: fields.id,
    name: fields.title ?? fields.name,
    metadata: fields.metadata,
  }));
  const [scope, setScope] = useState<Scope>("all");
  const { saving, error, save } = useAgentSheetSave("Could not save the compaction limit.");
  const change = useCallback(
    async (field: CompactionField, choice: CompactionChoice) => {
      if (!client || !workspace) return;
      const program = scope === "all" ? undefined : scope;
      await client.setWorkspaceMetadata(
        workspace.id,
        workspaceCompactionPatch(workspace.metadata, { [field]: choice }, program),
      );
    },
    [client, scope, workspace],
  );
  const changeHearLast = useCallback(
    async (choice: HearLastChoice) => {
      if (client && workspace)
        await client.setWorkspaceMetadata(workspace.id, workspaceHearLastPatch(choice));
    },
    [client, workspace],
  );
  const header = useMemo(
    () => ({
      title: "Workspace compaction",
      subtitle: workspace?.name ? (
        <Text style={agentSheetStyles.help} numberOfLines={1}>
          {workspace.name}
        </Text>
      ) : undefined,
    }),
    [workspace?.name],
  );
  const scopes = useMemo(() => {
    const known = new Set(Object.values(programs ?? {}));
    const option = (value: Scope, label: string) => ({
      value,
      label,
      testID: `workspace-compaction-scope-${value}`,
    });
    return [
      option("all", "All programs"),
      ...COMPACTION_PROGRAMS.filter((program) => known.has(program)).map((program) =>
        option(program, COMPACTION_PROGRAM_NAMES[program]),
      ),
    ];
  }, [programs]);
  if (!client || !workspace || !limits) return null;
  const numbers = workspaceCompaction(workspace.metadata);
  const shown = scope === "all" ? numbers : (numbers.programs?.[scope] ?? {});
  return (
    <AdaptiveModalSheet
      visible
      onClose={closeWorkspaceCompaction}
      testID="workspace-compaction"
      header={header}
      snapPoints={FULL_SHEET_SNAP_POINTS}
    >
      <View style={agentSheetStyles.body}>
        <Text style={agentSheetStyles.note}>
          Every chat here follows this from its next message, also the ones agents start. An agent
          can have its own number.
        </Text>
        {scopes.length > 1 ? (
          <View style={styles.scope}>
            <SegmentedControl
              fill
              size="sm"
              options={scopes}
              value={scope}
              onValueChange={setScope}
              testID="workspace-compaction-scope"
            />
          </View>
        ) : null}
        {COMPACTION_FIELDS.map((field) => (
          <CompactionNumberChoice
            key={`${scope}-${field}`}
            field={field}
            program={scope === "all" ? undefined : scope}
            value={shown[field]}
            {...scopeRows(field, scope, numbers)}
            testID={`workspace-compaction-${field}`}
            saving={saving}
            save={save}
            change={change}
          />
        ))}
        {scope === "codex" && limits.hearLast ? (
          <RecordingsChoice
            value={readHearLast(workspace.metadata?.[WORKSPACE_HEAR_LAST_KEY])}
            followLabel={`The last ${formatMinutes(DEFAULT_HEAR_LAST)}`}
            followHelp="The default."
            testID="workspace-compaction-hearLast"
            saving={saving}
            save={save}
            change={changeHearLast}
          />
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={agentSheetStyles.note}>
            {error}
          </Text>
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}

/** One sheet for the app: the sidebar row, the header menu and the command center all open it. */
export function WorkspaceCompactionHost() {
  const target = useWorkspaceCompactionTarget((s) => s.target);
  return target ? (
    <WorkspaceCompactionSheet key={`${target.serverId}:${target.workspaceId}`} {...target} />
  ) : null;
}

const styles = StyleSheet.create((theme) => ({
  scope: { marginHorizontal: theme.spacing[3], marginVertical: theme.spacing[1] },
}));
