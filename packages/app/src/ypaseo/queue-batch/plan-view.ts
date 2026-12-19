/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). The composer's queue in delivery order: the turns
 * of the delivery plan, a batch of two or more as one group, with the moves each row and batch
 * can make.
 */
import type { PaseoAgentQueueItem } from "@getpaseo/client";
import {
  planEntryOfQueueItem,
  planQueueDelivery,
} from "@getpaseo/protocol/ypaseo/agent-queue-plan";

/** The batch controls of one row. */
export interface QueueRowBatchControls {
  messageId: string;
  batchable: boolean;
  /** Inside a batch, these reorder the batch; alone, they pass the turn above or below. */
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface QueueGroupView<Row> {
  key: string;
  /** Two or more messages that go in one turn. */
  together: boolean;
  /** The message the group's moves name: its first. */
  leadId: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  rows: { row: Row; controls: QueueRowBatchControls | null }[];
}

/**
 * `rows` are the presented queue items, by id. Without `editable` (a host that cannot edit the
 * queue) every row is a group of its own, in queue order, with no controls.
 */
export function groupQueueRows<Row extends { id: string; disabled: boolean }>(input: {
  items: readonly PaseoAgentQueueItem[];
  rows: readonly Row[];
  editable: boolean;
}): QueueGroupView<Row>[] {
  const rowOf = new Map(input.rows.map((row) => [row.id, row]));
  if (!input.editable) {
    return input.rows.map((row) => ({
      key: row.id,
      together: false,
      leadId: row.id,
      canMoveUp: false,
      canMoveDown: false,
      rows: [{ row, controls: null }],
    }));
  }
  const turns = planQueueDelivery(input.items, planEntryOfQueueItem);
  const movable = (turn: readonly PaseoAgentQueueItem[]) =>
    turn.every((item) => item.state !== "dispatching");
  return turns.flatMap((turn, index) => {
    const rows = turn.flatMap((item) => {
      const row = rowOf.get(item.id);
      return row ? [{ item, row }] : [];
    });
    if (!rows.length) return [];
    const canMove = movable(turn);
    const above = turns[index - 1];
    const below = turns[index + 1];
    const canMoveUp = canMove && above !== undefined && movable(above);
    const canMoveDown = canMove && below !== undefined;
    const together = rows.length > 1;
    return [
      {
        key: rows[0]!.item.id,
        together,
        leadId: rows[0]!.item.id,
        canMoveUp: together && canMoveUp,
        canMoveDown: together && canMoveDown,
        rows: rows.map(({ item, row }, position) => ({
          row,
          controls: canMove
            ? {
                messageId: item.id,
                batchable: item.batchable ?? false,
                canMoveUp: together ? position > 0 : canMoveUp,
                canMoveDown: together ? position < rows.length - 1 : canMoveDown,
              }
            : null,
        })),
      },
    ];
  });
}
