# Follow a reply

A chat that stands at its end moves with every line that arrives. For a reply meant to be read, such
as a story or a long explanation, that puts the reader at the last line, and they scroll back up. This
setting of one chat stops the view at the reply's first line instead.

| Value              | Where the view stops                                           |
| ------------------ | -------------------------------------------------------------- |
| `end`              | It goes to the end, as always. The default.                    |
| `start`            | The reply's first line is at the very top.                     |
| `start-below-mine` | The same, with the last line of the reader's message above it. |

## The rule

- The view moves with the reply until its first line is at its place, then it stands still while the
  rest arrives below. A reply that fits on the screen changes nothing.
- "The reply" begins with the first text after the reader's own last message. Thinking and tool
  calls before it scroll by. A message from another agent is not the reader's own.
- Who goes to the end by hand, or with the round arrow, has seen what is there: from then on the
  next text stops at its own first line. The arrow goes to the end at once.
- Who scrolls by hand stays where they are.
- A chat opened later, also from a notification, stands at the first reply this device has not
  shown yet. A chat that was left somewhere above its end opens there again.
- Switching it on in an open chat does not move the view.
- A permission request or a question below the visible part does not move the view either. The round
  arrow gets an amber dot, and goes there.

## Setting it

The label is `ypaseo.follow-reply` on the agent, so it holds on every device. Set it under **Follow
replies** in the chat's menu (on a phone too), in the command centre, with M-x `follow-reply`
(`, f`), with `paseo agent update ID --follow-reply start` (also `paseo run`), with `followReply`
in the agent tools `create_agent` and `update_agent`, or as `agent.followReply` in a
[workspace starter](ypaseo-workspace-starters.md).

For every new chat of one provider, however it is started, set it in `$PASEO_HOME/config.json`, and
run `paseo daemon reload`. `chatDisplay` works the same way. A setting that comes with the chat, such
as a starter's, wins, and chats that exist stay as they are.

```json
{ "agents": { "providers": { "codex": { "chat": { "followReply": "start" } } } } }
```

## How it works

`useFollowReply` (`packages/app/src/ypaseo/follow-reply/`) answers two questions for the viewports:
where the view must stop (`stopAt`), and what has been seen (`markSeen`). It looks back from the last
row to the reader's last message or to the last row they saw. That row is kept per chat on the
device, with its position in the timeline for a chat that is read afresh.

Stopping means letting go of the end, as if the reader had scrolled, so everything that holds a
scrolled chat in place holds this one, and its [reading place](../YPASEO.md) is kept.

- **Web and desktop:** every way to the end goes through `scrollMessagesToBottom`, which asks first.
- **Android:** the native end pin moves the chat in the frame a line mounts, before JS knows. The
  reply's first row therefore holds an empty view at the offset to stop at (`ReplyStopMark`), and
  `PaseoScrollView.java` does not scroll past it. JS lets go of the end afterwards.
- **iOS** has no such stop: the chat may go a line too far for a moment, and JS brings it back.

A list that opens at a reply starts there, detached. If the reply turns out to fit, the chat goes on
following (`followShortReply`).
