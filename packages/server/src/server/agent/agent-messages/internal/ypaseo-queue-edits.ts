/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). A person edits a queued message in place: whether
 * it may share a turn (`batchable`), and where it waits (its `seq`). Neither touches a message
 * that is already dispatching.
 */
import type { WriteSql } from "../../../database/index.js";
import type { PersistedQueuedMessage, QueueEditStoreResult } from "../store.js";
import {
  cloneQueuedMessage,
  type RecipientQueueState,
  type TransitionOutcome,
} from "./queue-state.js";

/** The messages `ids` names, or why the edit cannot apply to them. */
function findEditable<Item extends { id: string; state: string }>(
  items: readonly Item[],
  ids: readonly string[],
): { found: Item[] } | { status: "not_found" | "already_dispatching" } {
  const found: Item[] = [];
  for (const id of ids) {
    const item = items.find((entry) => entry.id === id);
    if (!item) return { status: "not_found" };
    if (item.state === "dispatching") return { status: "already_dispatching" };
    found.push(item);
  }
  return { found };
}

/** The positions `ids` hold now, handed out again in the order `ids` gives. */
function reassignedSeqs<Item extends { id: string; seq: number }>(
  found: readonly Item[],
  ids: readonly string[],
): Map<string, number> {
  const seqs = found.map((item) => item.seq).sort((left, right) => left - right);
  return new Map(ids.map((id, index) => [id, seqs[index]!]));
}

export function setBatchableInQueue(
  current: RecipientQueueState,
  id: string,
  batchable: boolean,
): TransitionOutcome<QueueEditStoreResult> {
  const lookup = findEditable(current.items, [id]);
  if ("status" in lookup) return { nextState: current, changed: false, result: lookup };
  const items = current.items.map((item) => {
    const copy = cloneQueuedMessage(item);
    if (copy.id === id) copy.batchable = batchable;
    return copy;
  });
  return {
    nextState: { nextSeq: current.nextSeq, items },
    changed: true,
    result: { status: "edited", items: items.map(cloneQueuedMessage) },
  };
}

export function reorderInQueue(
  current: RecipientQueueState,
  ids: readonly string[],
): TransitionOutcome<QueueEditStoreResult> {
  const lookup = findEditable(current.items, ids);
  if ("status" in lookup) return { nextState: current, changed: false, result: lookup };
  const seqs = reassignedSeqs(lookup.found, ids);
  const items = current.items
    .map((item) => {
      const copy = cloneQueuedMessage(item);
      copy.seq = seqs.get(copy.id) ?? copy.seq;
      return copy;
    })
    .sort((left, right) => left.seq - right.seq);
  return {
    nextState: { nextSeq: current.nextSeq, items },
    changed: true,
    result: { status: "edited", items: items.map(cloneQueuedMessage) },
  };
}

interface EditRow {
  id_json: string;
  seq: number;
  state: string;
}

function readEditRows(sql: WriteSql, recipientId: string): (EditRow & { id: string })[] {
  return sql
    .all<EditRow>(
      "SELECT id_json, seq, state FROM agent_message_queue_items WHERE recipient_id = ? ORDER BY seq ASC",
      recipientId,
    )
    .map((row) => Object.assign(row, { id: JSON.parse(row.id_json) as string }));
}

/** Both edits for the SQLite store; `list` reads the queue back inside the same transaction. */
export function sqliteQueueEdits(
  write: <Result>(operation: (sql: WriteSql) => Result) => Result,
  list: (sql: WriteSql, recipientId: string) => PersistedQueuedMessage[],
) {
  return {
    async setBatchable(
      recipientId: string,
      id: string,
      batchable: boolean,
    ): Promise<QueueEditStoreResult> {
      return write((sql) => {
        const lookup = findEditable(readEditRows(sql, recipientId), [id]);
        if ("status" in lookup) return lookup;
        sql.run(
          "UPDATE agent_message_queue_items SET batchable = ? WHERE recipient_id = ? AND id_json = ?",
          batchable ? 1 : 0,
          recipientId,
          lookup.found[0]!.id_json,
        );
        return { status: "edited", items: list(sql, recipientId) };
      });
    },

    async reorder(recipientId: string, ids: readonly string[]): Promise<QueueEditStoreResult> {
      return write((sql) => {
        const rows = readEditRows(sql, recipientId);
        const lookup = findEditable(rows, ids);
        if ("status" in lookup) return lookup;
        const seqs = reassignedSeqs(lookup.found, ids);
        // Park the moving rows above every seq in use first, so UNIQUE (recipient_id, seq) holds.
        const parked = Math.max(...rows.map((row) => row.seq)) + 1;
        const idJsonOf = new Map(lookup.found.map((row) => [row.id, row.id_json]));
        ids.forEach((id, index) =>
          sql.run(
            "UPDATE agent_message_queue_items SET seq = ? WHERE recipient_id = ? AND id_json = ?",
            parked + index,
            recipientId,
            idJsonOf.get(id)!,
          ),
        );
        for (const id of ids) {
          sql.run(
            "UPDATE agent_message_queue_items SET seq = ? WHERE recipient_id = ? AND id_json = ?",
            seqs.get(id)!,
            recipientId,
            idJsonOf.get(id)!,
          );
        }
        return { status: "edited", items: list(sql, recipientId) };
      });
    },
  };
}
