// YPaseo fork: see YPASEO.md. Sees a word card as soon as an agent has written its last line, while
// the rest of the reply is still on its way.
import { parseGlossFence } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { hearablesOfCard, type Hearable } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import type { AgentManagerEvent } from "../server/agent/agent-manager.js";

const FENCE = /^\s*(`{3,}|~{3,})\s*(.*)$/;

interface Reply {
  messageId: string | undefined;
  /** The line that is still arriving. */
  line: string;
  /** The code block it is in: how it began, and its lines. */
  block: { mark: string; info: string; lines: string[] } | null;
}

/** Calls `onCard` with what can be heard on each card that ended in this piece of the reply. */
function read(reply: Reply, text: string, onCard: (card: Hearable[]) => void) {
  const lines = (reply.line + text).split("\n");
  reply.line = lines.pop()!;
  for (const line of lines) readLine(reply, line, onCard);
  // The last line of a reply has no end of its own.
  if (reply.block && closes(reply.block.mark, reply.line)) {
    readLine(reply, reply.line, onCard);
    reply.line = "";
  }
}

function closes(mark: string, line: string): boolean {
  const end = line.trim();
  return end.length >= mark.length && end === mark[0]!.repeat(end.length);
}

function readLine(reply: Reply, line: string, onCard: (card: Hearable[]) => void) {
  const { block } = reply;
  if (!block) {
    const [, mark, info] = FENCE.exec(line) ?? [];
    if (mark) reply.block = { mark, info: info!.trim(), lines: [] };
    return;
  }
  if (!closes(block.mark, line)) {
    block.lines.push(line);
    return;
  }
  reply.block = null;
  const fence = parseGlossFence(block.info.split(/\s+/)[0]);
  if (fence) onCard(hearablesOfCard(block.lines.join("\n"), fence));
}

/**
 * A listener for the agents' events. `wants` is asked when a reply begins, so that the text of
 * every other chat is left alone.
 */
export function createCardWatch({
  wants,
  onCard,
}: {
  wants: (agentId: string) => boolean;
  onCard: (card: Hearable[]) => void;
}) {
  const replies = new Map<string, Reply | { messageId: string | undefined; ignored: true }>();
  return (event: AgentManagerEvent) => {
    if (event.type === "agent_removed") replies.delete(event.agentId);
    if (event.type !== "agent_stream") return;
    const { agentId, event: news } = event;
    if (news.type !== "timeline" || news.item.type !== "assistant_message") {
      // Anything between two pieces of text ends a reply. Usage reports are not part of the chat.
      if (news.type === "timeline" || news.type.startsWith("turn_")) replies.delete(agentId);
      return;
    }
    const { messageId, text } = news.item;
    let reply = replies.get(agentId);
    if (!reply || reply.messageId !== messageId) {
      reply = wants(agentId) ? { messageId, line: "", block: null } : { messageId, ignored: true };
      replies.set(agentId, reply);
    }
    if (!("ignored" in reply)) read(reply, text, onCard);
  };
}
