# Preview and undo a conversation rewind

Open Rewind on a user message to see how many messages and minutes would
leave the chat. The count includes the selected message. If the provider
would also remove earlier messages, review the total before confirming.
A batch delivered as one prompt must stay together. Rewind includes new
messages and replies that arrive while the menu is open. If the start of
the cut changes, open the menu again to review it. The daemon checks this
before stopping the turn. If the provider then refuses an exact rewind,
the turn stays stopped even if you decline a wider cut.

## Keep messages from other agents and automations

Leave **Keep messages** checked to put copies at the front of the queue.
The removal count includes the originals that leave the chat. The checkbox
counts the copies, including only the newest fire of each schedule. Both
conversation actions use this choice. Rewinding files alone leaves the
chat and queue alone. The choice resets each time you open Rewind.

The copies wait until after your next prompt, so you can rewrite the
selected message first. Use **Send now**, remove or reorder them as usual.
If other messages are already due to run, the copies run first. A full
queue keeps the newest copies that fit and reports the shortfall in chat.
Undo removes copies still waiting and restores the originals. Copies that
already ran stay in the later conversation.

Paseo can resend marked agent messages, finish, error, permission and
closure notices, change request updates, schedules and heartbeats. An
unmarked prompt counts as yours. Provider events such as Claude's own
background task notices cannot be sent again. Older rows may retain only
a sender label or the rendered text of an attachment.

## Undo and timing

A message sent after you start the rewind, or an undo, waits for it to end.
It then goes to the conversation that is left. Stop also waits, because
interrupting a rewind halfway could lose the next message.

Choose **Undo rewind** above the composer before sending another prompt.
Later, use **Undo rewind** in the command center or run
`paseo agent undo-rewind <id>`. Confirm after reading the restored count.
Undo stops a running turn. Repeat to undo the previous rewind.

The later conversation stays visible. When it contains user messages, the
agent gets one new prompt quoting them and its final replies. With no later
messages, undo leaves the agent idle. If delivery fails, the chat warns you.
The restored conversation stays open so you can send the missing context yourself.
File changes cannot be undone here.

Codex and Claude keep the original conversation when they fork. Undo needs
that conversation and a saved handle tied to the retirement. A provider
switch ends the undo history. Older retirements without proof of the handle
cannot be restored safely.

## Recovery

The agent record and [timeline](timeline-sync.md#rewind-retires-rows) have
different commit boundaries. The open rewind records whether to keep
messages. The daemon reads the actual retired range and commits the queue
copies and any overflow warning in the same SQLite transaction as the
retirement. Undo withdraws the copies in the transaction that restores
the originals. Older clients omit the choice and keep nothing.

On resume, the persisted session ID decides
an interrupted undo. The fork keeps the retirement. The original conversation
restores the rows and changes the epoch so every client refetches. Keep the
retirement sequence covered even after undo, since later rows still use their
original numbers.
