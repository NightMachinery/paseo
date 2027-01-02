import type { KeepChoice } from "./rewind-keep";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { TFunction } from "i18next";
import type { RewindMode } from "@/components/rewind/use-rewind-capabilities";

export type Preview = Awaited<ReturnType<DaemonClient["previewRewind"]>>;
export function rewindSummary(t: TFunction, preview: Preview, undo = false) {
  return t(undo ? "rewind.restores" : "rewind.removes", {
    messages: t("rewind.message", { count: preview.messages }),
    minutes: preview.minutes ? t("rewind.minute", { count: preview.minutes }) : t("rewind.short"),
  });
}
export function rewindConfirmation(t: TFunction, mode: RewindMode, preview: Preview | null) {
  if (mode === "files" || preview?.earlier === false) return null;
  return [
    preview ? t("rewind.earlier") : t("rewind.unavailable"),
    preview ? rewindSummary(t, preview) : "",
    mode === "both" ? t("rewind.filesWarning") : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function showUndo(preview: Preview | undefined) {
  return !!preview?.undoable && preview.later === 0;
}
export function clearRewoundText(current: string, inserted: string | null, rewound: string | null) {
  return inserted !== null && current === inserted && inserted === rewound;
}

function commandConfirmation(
  t: TFunction,
  mode: RewindMode,
  preview: Preview | null,
  fromMenu: boolean,
  keep?: KeepChoice,
) {
  if (fromMenu || !keep || !preview) return null;
  return [rewindSummary(t, preview), mode === "both" ? t("rewind.filesWarning") : ""]
    .filter(Boolean)
    .join(" ");
}

export async function requestConversationRewind(input: {
  client: Pick<DaemonClient, "previewRewind" | "rewindAgent">;
  agentId: string;
  messageId: string;
  mode: Exclude<RewindMode, "files">;
  preview?: Preview | null;
  t: TFunction;
  supportsKeep?: boolean;
  keepMessages?: boolean;
  confirm: (message: string, keep?: KeepChoice) => Promise<boolean>;
}) {
  const { client, agentId, messageId, mode, t, confirm } = input;
  const read = () => client.previewRewind(agentId, messageId).catch(() => null);
  const preview = input.preview === undefined ? await read() : input.preview;
  // Keep the default even for a zero count. A notice may arrive after preview.
  let keepMessages = input.supportsKeep ? (input.keepMessages ?? true) : undefined;
  const choice = (value: Preview | null): KeepChoice | undefined =>
    keepMessages !== undefined && value?.keepCount
      ? {
          count: value.keepCount,
          checked: keepMessages,
          onChange: (checked) => {
            keepMessages = checked;
          },
        }
      : undefined;
  const keep = choice(preview);
  const message =
    rewindConfirmation(t, mode, preview) ??
    commandConfirmation(t, mode, preview, input.preview !== undefined, keep);
  if (message && !(await confirm(message, keep))) return false;
  try {
    await client.rewindAgent(agentId, messageId, mode, {
      confirmation: preview?.token,
      keepMessages,
    });
  } catch (error) {
    // A provider can discover at execution time that only a wider cut works.
    // Retry once, only on definite non-application and fresh user consent.
    if (!(error instanceof Error) || error.name !== "RewindWiderCutError") throw error;
    const updated = await read();
    if (!updated?.earlier || updated.token === preview?.token) throw error;
    const question = rewindConfirmation(t, mode, updated) ?? rewindSummary(t, updated);
    const stopped = "turnStopped" in error && error.turnStopped === true;
    if (
      !(await confirm(
        stopped ? [t("rewind.turnStopped"), question].join(" ") : question,
        choice(updated),
      ))
    )
      return false;
    await client.rewindAgent(agentId, messageId, mode, {
      confirmation: updated.token,
      keepMessages,
    });
  }
  return true;
}
