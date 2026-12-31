// YPaseo fork: see YPASEO.md (old recordings). How much of a Codex chat's recordings stays sound.
import { useCallback } from "react";
import { Text, View } from "react-native";
import {
  formatMinutes,
  HEAR_LAST_PROBLEM,
  type HearLast,
  type HearLastChoice,
  parseMinutes,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { AgentSheetChoice, agentSheetStyles } from "../agent-sheet-choice";
import { OwnNumberRow, type ReadNumber } from "./own-number-row";

const read = (text: string): ReadNumber => {
  const value = parseMinutes(text);
  return value === null ? { problem: HEAR_LAST_PROBLEM } : { value };
};

export const hearLastHelp = (value: HearLast) =>
  value === "all" ? "Left to Codex there." : `The last ${formatMinutes(value)} there.`;

export function RecordingsChoice({
  value,
  followLabel,
  followHelp,
  testID,
  saving,
  save,
  change,
}: {
  /** This level's own choice; absent when it follows the wider one. */
  value: HearLast | undefined;
  followLabel: string;
  followHelp: string;
  testID: string;
  saving: boolean;
  save: (change: () => Promise<unknown>) => Promise<void>;
  change: (choice: HearLastChoice) => Promise<unknown>;
}) {
  const follow = useCallback(() => change("default"), [change]);
  const all = useCallback(() => change("all"), [change]);
  return (
    <View testID={testID}>
      <Text style={agentSheetStyles.heading}>Recordings kept as sound</Text>
      <Text style={agentSheetStyles.note}>
        Codex keeps about 23 minutes of recordings per chat and then drops the oldest at nearly
        every message, which is slow. Before that, YPaseo replaces the older ones with their text,
        many at once. Your last message always stays sound.
      </Text>
      <AgentSheetChoice
        testID={`${testID}-default`}
        label={followLabel}
        help={followHelp}
        checked={value === undefined}
        change={follow}
        saving={saving}
        save={save}
      />
      <OwnNumberRow
        key={String(value)}
        label="Newest minutes"
        accessibilityLabel="Minutes of the newest recordings kept as sound"
        placeholder="7"
        current={typeof value === "number" ? String(value) : undefined}
        read={read}
        set={change}
        testID={testID}
        saving={saving}
        save={save}
      />
      <AgentSheetChoice
        testID={`${testID}-all`}
        label="Leave it to Codex"
        help="It drops the oldest recordings, and nothing takes their place."
        checked={value === "all"}
        change={all}
        saving={saving}
        save={save}
      />
    </View>
  );
}
