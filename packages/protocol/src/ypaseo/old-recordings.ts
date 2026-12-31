// YPaseo fork: see YPASEO.md (old recordings). How much of a chat's recordings its model keeps as
// sound. Codex allows about 23 minutes in one chat, then drops the oldest at nearly every message.
// An agent keeps its choice as a label, a workspace as metadata.
import type { JsonValue } from "../agent-types.js";

export const HEAR_LAST_LABEL = "ypaseo.hear-last";
export const WORKSPACE_HEAR_LAST_KEY = "ypaseo.hear-last";

/** Minutes, or "all": leave the recordings to the program. */
export type HearLast = number | "all";
export const DEFAULT_HEAR_LAST = 7;
/** More would leave no room between two swaps. */
export const MAX_HEAR_LAST = 15;

export function readHearLast(value: unknown): HearLast | undefined {
  if (value === "all") return "all";
  const minutes = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof minutes === "number" && minutes >= 0 && minutes <= MAX_HEAR_LAST
    ? minutes
    : undefined;
}

/** What a person or an agent asks for; "default" leaves it to the next wider level. */
export type HearLastChoice = HearLast | "default";
export const HEAR_LAST_PROBLEM = `Use 0 to ${MAX_HEAR_LAST} minutes.`;

/** "10" or "7.5"; null when it is no number of minutes that can be used. */
export function parseMinutes(text: string): number | null {
  const minutes = readHearLast(text.trim().replace(",", "."));
  return typeof minutes === "number" ? minutes : null;
}

export function formatMinutes(minutes: number): string {
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function hearLastLabels(choice: HearLastChoice | undefined): Record<string, string> {
  return choice === undefined ? {} : { [HEAR_LAST_LABEL]: String(choice) };
}

/** The metadata patch that makes this change to a workspace. */
export function workspaceHearLastPatch(
  choice: HearLastChoice | undefined,
): Record<string, JsonValue> {
  if (choice === undefined) return {};
  return { [WORKSPACE_HEAR_LAST_KEY]: choice === "default" ? null : choice };
}

type Bag = Record<string, unknown> | null | undefined;

/** The agent's own choice, else its workspace's, else seven minutes. */
export function resolveHearLast(labels: Bag, workspaceMetadata: Bag): HearLast {
  return (
    readHearLast(labels?.[HEAR_LAST_LABEL]) ??
    readHearLast(workspaceMetadata?.[WORKSPACE_HEAR_LAST_KEY]) ??
    DEFAULT_HEAR_LAST
  );
}
