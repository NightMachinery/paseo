/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). Edits a queued message: the row re-plans at once
 * (an optimistic overlay), and goes back if the host refuses or fails.
 */
import {
  AgentQueueCollection,
  type CollectionState,
  type PaseoAgentQueueItem,
} from "@getpaseo/client";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import {
  describeAgentQueueEditRefusal,
  type AgentQueueEdit,
} from "@getpaseo/protocol/ypaseo/agent-queue-edit";
import { moveInQueue, planEntryOfQueueItem } from "@getpaseo/protocol/ypaseo/agent-queue-plan";
import type { SyncClient } from "@/sync";

type QueueState = CollectionState<PaseoAgentQueueItem, { held: boolean }>;
type EditClient = Pick<SyncClient, "sync"> & Pick<DaemonClient, "editAgentQueueItem">;
export type QueueEditResult = Awaited<ReturnType<DaemonClient["editAgentQueueItem"]>>;

/** The queue as the edit leaves it, or null when it does not apply. */
export function applyQueueEdit(
  state: QueueState,
  messageId: string,
  edit: AgentQueueEdit,
): QueueState | null {
  const target = state.byId.get(messageId);
  if (!target || target.state === "dispatching") return null;
  if (edit.kind === "batchable") {
    if ((target.batchable ?? false) === edit.batchable) return null;
    return rebuild(
      state,
      state.items.map((item) =>
        item.id === messageId ? Object.assign({}, item, { batchable: edit.batchable }) : item,
      ),
    );
  }
  const moved = moveInQueue(
    state.items.map(planEntryOfQueueItem),
    messageId,
    edit.direction,
    edit.scope,
  );
  if ("refused" in moved) return null;
  const waiting = state.items.filter((item) => item.state !== "dispatching");
  const seqs = waiting.map((item) => item.seq).sort((left, right) => left - right);
  const seqOf = new Map(moved.order.map((id, index) => [id, seqs[index]!]));
  return rebuild(
    state,
    state.items.map((item) =>
      seqOf.has(item.id) ? Object.assign({}, item, { seq: seqOf.get(item.id)! }) : item,
    ),
  );
}

function rebuild(state: QueueState, items: PaseoAgentQueueItem[]): QueueState {
  if (AgentQueueCollection.compare) items.sort(AgentQueueCollection.compare);
  return { items, byId: new Map(items.map((item) => [item.id, item])), meta: state.meta };
}

/** True once the host's queue shows what the edit asked for. */
function shows(authoritative: QueueState, expected: QueueState | null): boolean {
  if (!expected) return true;
  const order = (state: QueueState) =>
    state.items.map((item) => `${item.id}:${item.batchable ?? false}`).join(",");
  return order(authoritative) === order(expected);
}

export async function editAgentQueueItem(
  client: EditClient,
  agentId: string,
  messageId: string,
  edit: AgentQueueEdit,
): Promise<QueueEditResult> {
  let expected: QueueState | null = null;
  const overlay = client.sync(AgentQueueCollection, { agentId }).optimistic({
    apply: (state) => {
      if (!state) return state;
      expected = applyQueueEdit(state, messageId, edit);
      return expected ?? state;
    },
    settled: (authoritative) => shows(authoritative, expected),
  });
  try {
    const result = await client.editAgentQueueItem(agentId, messageId, edit);
    if (result.edited) overlay.commit();
    else overlay.rollback();
    return result;
  } catch (error) {
    overlay.rollback();
    throw error;
  }
}

/** Runs an edit from the queue's controls; a refusal reaches the person as an error. */
export async function runQueueEdit(input: {
  edit: (messageId: string, edit: AgentQueueEdit) => Promise<QueueEditResult | null>;
  messageId: string;
  change: AgentQueueEdit;
}): Promise<void> {
  const result = await input.edit(input.messageId, input.change);
  if (result && !result.edited) throw new Error(describeAgentQueueEditRefusal(result.reason));
}
