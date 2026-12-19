/**
 * YPaseo fork: see YPASEO.md (Message queue and delivery: Gather, queue-batch-ui).
 *
 * The **delivery plan** of an agent's queue: the turns the queued messages will run in, in order,
 * each a list of messages that go in one prompt. The daemon dispatches the plan's first turn when
 * the recipient's turn ends, and clients render the same plan, so both read one rule.
 *
 * Gather: a batchable message takes every later batchable message waiting in the queue, up to the
 * next provider switch, whose session mode fits one prompt with it. They run at the position of the
 * first of them, in queue order. Anything else runs in a turn of its own. Steers and interrupts keep
 * their own rules (they jump ahead); the plan covers what waits for the turn to end.
 */

import type { QueuedAgentMessagePayload } from "../messages.js";

/** What the plan needs to know about one queued message. */
export interface QueuePlanEntry {
  id: string;
  batchable: boolean;
  sessionMode?: string;
  /** The message moves the recipient to another provider: a turn of its own and a boundary. */
  providerSwitch?: boolean;
  /** A person's slash command, which the provider reads from the start of the prompt. */
  command?: boolean;
  /** Already handed to the provider. It leads the plan and does not move. */
  dispatching?: boolean;
}

/** Providers read a command from the start of a prompt: a slash and a name with no second slash. */
export function isQueuedCommand(text: string): boolean {
  return /^\/[^\s/]+(\s|$)/.test(text.trim());
}

/**
 * A queue item as a client receives it. A host without `batchable` on its items does not gather
 * either, so each of its messages counts as a turn of its own.
 */
export function planEntryOfQueueItem(item: QueuedAgentMessagePayload): QueuePlanEntry {
  return {
    id: item.id,
    batchable: item.batchable ?? false,
    sessionMode: item.sessionMode,
    providerSwitch: Boolean(item.providerSwitch),
    command: item.sender.kind === "user" && isQueuedCommand(item.text),
    dispatching: item.state === "dispatching",
  };
}

function gathers(entry: QueuePlanEntry): boolean {
  return entry.batchable && !entry.providerSwitch && !entry.command;
}

/** A message with an explicit mode cannot share a prompt asking for another, or for none. */
function fitsMode(first: QueuePlanEntry, next: QueuePlanEntry): boolean {
  return next.sessionMode === undefined || next.sessionMode === first.sessionMode;
}

/**
 * The turns `items` run in, in order. `items` is the stored queue order; `describe` says what each
 * item is. Messages already dispatching form the first turn.
 */
export function planQueueDelivery<T>(
  items: readonly T[],
  describe: (item: T) => QueuePlanEntry,
): T[][] {
  const entries = items.map((item) => ({ item, entry: describe(item) }));
  const turns: T[][] = [];
  const dispatching = entries.filter(({ entry }) => entry.dispatching);
  if (dispatching.length) turns.push(dispatching.map(({ item }) => item));
  const waiting = entries.filter(({ entry }) => !entry.dispatching);
  const taken = new Set<number>();
  for (let index = 0; index < waiting.length; index += 1) {
    if (taken.has(index)) continue;
    taken.add(index);
    const first = waiting[index]!;
    const turn = [first.item];
    if (gathers(first.entry)) {
      for (let later = index + 1; later < waiting.length; later += 1) {
        const next = waiting[later]!.entry;
        if (next.providerSwitch) break;
        if (taken.has(later) || !gathers(next) || !fitsMode(first.entry, next)) continue;
        taken.add(later);
        turn.push(waiting[later]!.item);
      }
    }
    turns.push(turn);
  }
  return turns;
}

export type QueueMoveDirection = "up" | "down";
/** `message`: one message (inside its batch when it has one). `turn`: the whole turn it is in. */
export type QueueMoveScope = "message" | "turn";
export type QueueMoveRefusal = "not_found" | "already_dispatching" | "at_edge";

/**
 * The stored queue order after moving one plan item, or why it cannot move. `entries` is the
 * stored order; the result lists the ids of the messages not yet dispatching, in their new order.
 *
 * - A turn of one message moved up goes just before the earliest message of the turn above it;
 *   moved down, just after the last message of the turn below it.
 * - A batch (scope `turn`) moves the same way as a whole: its messages keep their order and are
 *   placed together.
 * - A message inside a batch (scope `message`) trades places with its neighbour in the batch, so
 *   the batch keeps its position in the plan.
 */
export function moveInQueue(
  entries: readonly QueuePlanEntry[],
  messageId: string,
  direction: QueueMoveDirection,
  scope: QueueMoveScope,
): { order: string[] } | { refused: QueueMoveRefusal } {
  const target = entries.find((entry) => entry.id === messageId);
  if (!target) return { refused: "not_found" };
  if (target.dispatching) return { refused: "already_dispatching" };
  const waiting = entries.filter((entry) => !entry.dispatching);
  const order = waiting.map((entry) => entry.id);
  const turns = planQueueDelivery(waiting, (entry) => entry).map((turn) =>
    turn.map((entry) => entry.id),
  );
  const index = turns.findIndex((turn) => turn.includes(messageId));
  const turn = turns[index]!;

  if (scope === "message" && turn.length > 1) {
    const position = turn.indexOf(messageId);
    const neighbour = turn[direction === "up" ? position - 1 : position + 1];
    if (neighbour === undefined) return { refused: "at_edge" };
    const from = order.indexOf(messageId);
    const to = order.indexOf(neighbour);
    order[from] = neighbour;
    order[to] = messageId;
    return { order };
  }

  const past = turns[direction === "up" ? index - 1 : index + 1];
  if (!past) return { refused: "at_edge" };
  const moving = new Set(turn);
  const rest = order.filter((id) => !moving.has(id));
  const pastIds = new Set(past);
  const anchor =
    direction === "up"
      ? rest.findIndex((id) => pastIds.has(id))
      : rest.findLastIndex((id) => pastIds.has(id)) + 1;
  const members = order.filter((id) => moving.has(id));
  rest.splice(anchor, 0, ...members);
  return { order: rest };
}
