# Preview and undo a conversation rewind

Open Rewind on a user message to see how many messages and minutes would
leave the chat. The count includes the selected message. If the provider
would also remove earlier messages, review the total before confirming.
A batch delivered as one prompt must stay together. Rewind includes new
messages and replies that arrive while the menu is open. If the start of
the cut changes, open the menu again to review it. The daemon checks this
before stopping the turn. If the provider then refuses an exact rewind,
the turn stays stopped even if you decline a wider cut.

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
different commit boundaries. On resume, the persisted session ID decides
an interrupted undo. The fork keeps the retirement. The original conversation
restores the rows and changes the epoch so every client refetches. Keep the
retirement sequence covered even after undo, since later rows still use their
original numbers.
