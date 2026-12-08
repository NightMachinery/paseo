# Message outbox

YPaseo fork change. Ledger entry in [YPASEO.md](../YPASEO.md).

Two bugs made chat messages unreliable on a flaky connection (a phone on mobile data, a laptop
waking up). This page describes them, the fix, and what the tests do and do not cover.

## The two bugs

**Message loss.** The composer cleared its input as soon as Enter was pressed, before the host
had confirmed anything. If the send then failed, the composer tried to put the text back, but
only when the input was still empty: anything typed in the meantime made it skip the restore,
and the message was gone. If the app was closed or the connection dropped mid-send, nothing ever
sent it again.

**Always queue.** A send stays "active" in the app from Enter until the host's confirmation,
and an active send makes the chat read as running, so the composer queues the next message
instead of sending it. Once the host accepted the send (`rpcSettled`), the record stayed active
until the provider echoed the user message back. When that echo never came (some providers do
not echo, or the echo arrives under another id), the chat read as running forever and plain
Enter queued every later message.

## Terms

- **Outbox entry:** a message the app has not yet seen delivered. It holds a message id made once
  when the message is created, the text, the attachments, the send mode (steer, interrupt or
  queue, plus the staged provider switch), the creation time and a state.
- **Proof of delivery:** either the host's accepted answer to the send, or a canonical user row
  with the entry's id in the chat's timeline (the echo). Whichever comes first removes the entry.
- **Runner:** the app-wide loop that sends entries again (`composer/outbox/runner.ts`).

## Design

### Entry states

- `sending`: an attempt is in flight.
- `pending`: waiting to be sent. An attempt that ended without an answer (connection lost,
  request timed out) returns here, as does an entry found `sending` when the app starts.
- `failed`: the host gave a definite answer that it will not take the message. The failure
  says why: `rejected` (any refusal), `uncertain` (the host cannot tell what became of an
  earlier attempt with this id), or `attachments_not_saved` (see below).

There is no expiry: a pending entry waits as long as it takes.

### Sending from the composer

1. The composer records the entry and issues its write to storage, then clears the input. The
   record is synchronous, so a second Enter cannot send the same text twice.
2. It waits for the write. If the write failed, it sends without the outbox, as before.
3. If an earlier entry of the same chat is still waiting, the new entry stays pending behind it
   and the runner sends it in order. Otherwise the composer sends it now, with the entry's id.
4. On the accepted answer the entry is removed. On an unknown outcome it stays pending. On a
   definite refusal of this first attempt, the entry is dropped and the message goes back into
   the composer, **appended** to anything typed since, with the error shown. Handing a refused
   message back keeps the stock behaviour the existing browser tests describe, and the user sees
   at once what was refused.

The composer's own restore-on-error is now the fallback for sends that never reached the outbox
(no host, a parent-managed composer, a storage failure), and it appends instead of skipping.

### Sending again

The runner watches the outbox, the host connections and the chats' timelines.

- It sends when an entry becomes due, when a host comes online and once after the app starts
  (the outbox is loaded from storage first).
- Per chat it sends the oldest waiting entry, one at a time, with the entry's own id and mode.
  A failed entry does not hold later ones back.
- While a host stays online, it tries a pending entry again every 15 s.
- A resend the host refuses becomes a failed row in the chat.
- It removes any entry whose id appears as a canonical user row in its chat's timeline.

### The host's side of the same id

The daemon already kept a durable receipt per message id (`agent-requests/` under the Paseo
home). A receipt is written as `pending` before dispatch and `completed` after it. A second
send with a completed receipt is answered as accepted without dispatching again; a queued
message is also deduplicated by id in the queue itself.

The gap: run start follows the socket's abort signal, so a client disconnect during run start,
or a daemon crash, left the receipt `pending`. The retry with the same id was then refused with
`agent_request_outcome_unknown`. Nothing ran twice, but a delivered message read as an error.

The fix: before refusing, the daemon loads the agent's history and checks whether a user row
carrying the id is there (rows the provider refused do not count). If so, it completes the
receipt and answers accepted. Otherwise it still refuses, and the app shows the entry as
`uncertain`. Retrying an uncertain entry sends it with a **new** id, because the host cannot
tell whether the old one ran; the user decides.

### In the chat

Waiting and failed entries show at the end of their chat as dashed bubbles, with the text, the
attachment count and a status line: "Waiting for connection", "Not confirmed by the host yet;
sending again", or why it failed. A failed or waiting entry offers:

- **Retry** (failed only, not for lost attachments): back to pending.
- **Edit:** appends the text and attachments to the composer, stages its provider switch again,
  and removes the entry.
- **Discard:** removes the entry.

An entry being sent shows as the composer's usual sending row instead. The rows are plain React
Native views, so web and Android share them.

### Attachments

Images are kept the way draft images are: the entry stores their metadata, the image files stay
in the attachment store, and the draft store's cleanup keeps any file an entry still names.
Images already uploaded to the host are remembered on the entry, so a resend does not upload
them again. Other attachments (text, pasted files) are stored inline in the entry. When the attachment
data of an entry passes 1 MB, the saved copy keeps only the text and the entry is marked; the
attachments stay in memory and the sends of this app run still carry them. If the app restarts
before the send succeeds, the entry becomes failed with `attachments_not_saved`, and Edit lets
the user add them again.

### The always-queue fix

An accepted send now keeps the chat active only until the agent's first status update after the
acceptance, or for 10 s, whichever comes first. The record remembers the agent's turn at
acceptance; when the turn changes, or the 10 s timer releases it, the send no longer counts as
active. The timer removes the record, so settled records do not pile up.

## Code

- Daemon: `packages/server/src/server/message-receipts/index.ts`, wired in `websocket-server.ts`.
- Outbox: `packages/app/src/composer/outbox/` (`model.ts` state machine, `store.ts` storage,
  `delivery.ts` composer side, `runner.ts` and `app-runner.ts` resends, `actions.ts` and
  `chat-rows.tsx` the chat rows).
- Composer: `composer/submit.ts`, `composer/actions.ts`, `composer/index.tsx`.
- Always queue: `composer/submission/model.ts`, `stores/session-store.ts`.
- Mounted once in `app/_layout.tsx` (`MessageOutboxRunner`); rows in `agent-stream/view.tsx`.

## Tests

- `message-receipts/index.test.ts`: a pending receipt whose message is in the history is
  completed and answered accepted; one whose message is not, or a refused row, is still refused.
- `outbox/model.test.ts`, `outbox/store.test.ts`: states, ordering, storage, restore on start,
  the attachment limit.
- `outbox/delivery.test.ts`: error classification, resending already uploaded images, the
  composer's record, release and ordering.
- `outbox/runner.test.ts`: a disconnect mid-send leaves the entry pending, and the reconnect
  sends it once with the same id; order per chat; the echo removes an entry; the retry timer.
- `composer/submit.test.ts`: the submit paths with and without the outbox, the appending
  fallback.
- `stores/session-store.test.ts`: after an accepted send and a status update with no echo the
  chat does not read as running, and plain Enter sends; the 10 s release.
- `outbox/actions.test.ts`: Retry, Edit (appends, keeps attachments and provider switch),
  Discard, and the rows' contents.
- Browser: `e2e/browser/agent-message-submission.spec.ts`, "keeps a queued message that lost
  the connection and delivers it once on reconnect", drops the socket while the send is held and
  checks the resend carries the same id and reaches the host once. "does not accept a lost
  submission from an unrelated running turn" checks a dropped send stays with the outbox and is
  not shown as delivered, and "keeps a follow-up draft after the earlier send is rejected" checks
  a refused message is appended to the draft typed since.

## Not covered

- No test on an Android device; the rows and the runner are shared code, but storage and
  reconnect timing there are untested.
- Two windows of the web app share one storage: both runners can send the same entry. The host
  deduplicates by id, so the message runs once, but this is not tested.
- The review-feedback send (`use-feedback.ts`) and a composer whose parent handles the send do
  not use the outbox.
- The app cannot see whether a canonical user row was refused by the provider, so such a row
  counts as an echo and removes the entry.
