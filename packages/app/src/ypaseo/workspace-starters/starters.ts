// YPaseo fork: see YPASEO.md. The rows of the New workspace project picker that programs on the
// host register (docs/ypaseo-workspace-starters.md). Pure.
import type {
  StarterAgent,
  StarterItem,
  WorkspaceStarter,
} from "@getpaseo/protocol/ypaseo/workspace-starters";
import {
  CHAT_DISPLAY_LABEL,
  getChatDisplay,
  readFollowReply,
} from "@getpaseo/protocol/agent-labels";
import type { ComboboxOption } from "@/components/ui/combobox";
import type { ForkChoices } from "@/ypaseo/fork-delivery";
import { formatTimeAgo } from "@/utils/time";

/** An item somebody chose. Choosing it again makes a new one. */
export interface StarterChoice {
  serverId: string;
  starter: Pick<WorkspaceStarter, "id" | "title" | "icon">;
  item: StarterItem;
}

const STARTER_PREFIX = "ypaseo:starter:";
const ITEM_PREFIX = "ypaseo:starter-item:";

export function starterOptionId(id: string): string {
  return STARTER_PREFIX + id;
}

export function starterForOption(starters: readonly WorkspaceStarter[], optionId: string) {
  return starters.find(({ id }) => starterOptionId(id) === optionId);
}

export function starterRows(starters: readonly WorkspaceStarter[]): ComboboxOption[] {
  return starters.map(({ id, title, description }) => ({
    id: starterOptionId(id),
    label: title,
    description,
  }));
}

/** One starter's items. `named` also says whose they are, for a list with other things in it. */
export function starterItemRows(starter: WorkspaceStarter, { named = false } = {}) {
  return starter.items.map((item, index) => {
    const used = item.usedAt ? formatTimeAgo(new Date(item.usedAt)) : undefined;
    const details = [named ? starter.title : undefined, used, item.description];
    const option: ComboboxOption = {
      id: `${ITEM_PREFIX}${starter.id}:${index}`,
      label: item.title,
      description: details.filter(Boolean).join(" · ") || undefined,
    };
    return { option, starter, item };
  });
}

export function starterItemForOption(starters: readonly WorkspaceStarter[], optionId: string) {
  return starters
    .flatMap((starter) => starterItemRows(starter))
    .find(({ option }) => option.id === optionId);
}

/** What the form shows of the agent it would start. */
export interface AgentForm {
  provider: string;
  modelId: string;
  modeId: string;
  thinkingOptionId: string;
  systemPrompt: string;
  /** The numbers of the profile the form had, as labels. */
  compaction?: Record<string, string>;
}

/** The starter's settings laid over the form's. Another provider's settings do not carry over. */
export function withStarterAgent(form: AgentForm, agent: StarterAgent): AgentForm {
  const provider = agent.provider ?? form.provider;
  const kept: Partial<AgentForm> & Pick<AgentForm, "modelId" | "modeId" | "systemPrompt"> =
    provider === form.provider ? form : { modelId: "", modeId: "", systemPrompt: "" };
  const modelId = agent.model ?? kept.modelId;
  const sameModel = provider === form.provider && modelId === form.modelId;
  return {
    provider,
    modelId,
    modeId: agent.modeId ?? kept.modeId,
    thinkingOptionId: agent.thinkingOptionId ?? (sameModel ? form.thinkingOptionId : ""),
    systemPrompt: kept.systemPrompt,
    ...(kept.compaction ? { compaction: kept.compaction } : {}),
  };
}

/** The starter's own choices for the chat, as a fork's: the new agent begins with them. */
export function starterChoices(choice: StarterChoice | null): ForkChoices {
  const display = getChatDisplay({ [CHAT_DISPLAY_LABEL]: choice?.item.agent.chatDisplay });
  const follow = readFollowReply(choice?.item.agent.followReply);
  return {
    ...(display ? { forkChatDisplay: display } : {}),
    ...(follow ? { forkFollowReply: follow } : {}),
  };
}

/** `book-open` and `BookOpen` name the same icon. */
export function lucideName(icon: string): string {
  return icon
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}
