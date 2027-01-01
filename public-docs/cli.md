---
title: CLI reference
description: "Paseo CLI reference: manage projects, workspaces, agents, plugins, scripts, schedules, daemons, and permissions from your terminal."
nav: CLI reference
order: 35
category: Orchestration
---

# CLI reference

The Paseo CLI lets you manage agents from your terminal. It's the same interface exposed by the daemon's API, so anything you can do in the app you can do from the command line.

> **Agent orchestration:** You can tell coding agents to use the Paseo CLI to spawn and manage other agents. Paseo recognizes the calling agent, so CLI-created workers get the same workspace and parent defaults as MCP-created workers.

## Quick reference

```bash
paseo run "fix the tests"            # Start an agent
paseo ls                             # List running agents
paseo attach <id>                    # Stream agent output
paseo send <id> "also fix linting"   # Send follow-up task
paseo logs <id>                      # View agent timeline
paseo stop <id>                      # Stop an agent
paseo usage                          # Show account quotas and balances
```

## Account usage

Show account quotas and balances from the host's usage sources:

```bash
paseo usage
paseo usage ls --refresh
paseo usage ls --agent <agent-id>
paseo usage inspect <report-id>
paseo usage inspect <report-id> --refresh
```

`paseo usage` is equivalent to `paseo usage ls`. The summary groups windows and balances by account, with report IDs, source and account labels, status, and fetch timestamps. Missing values appear as `-`; unavailable and failed reports include their reasons.

Copy the full report ID from the list into `inspect` to see reset times, balances and units, plan details, supplied forecasts, and login failures with recovery instructions. Report IDs require exact matches.

`--agent` selects the account quota associated with an agent. It does not measure that agent's token consumption or cost. Use the full agent ID, and do not combine `--agent` with `inspect`.

Queries use the host's five-minute cache when available. Add `--refresh` to bypass it. Use `--host` or `--home` to [select a daemon](#select-one-daemon). Hosts without usage-source support return an update message.

For OpenRouter, set `OPENROUTER_API_KEY` in the daemon’s environment to show what the key spent today, this week, and this month in UTC. Set `OPENROUTER_MANAGEMENT_KEY` to show the remaining account credits. Each variable adds its own report to the host’s Usage panel and `paseo usage`.

### Usage in scripts

```bash
paseo usage ls --json
paseo usage inspect <report-id> --json
paseo usage ls --quiet
```

List JSON is always an array, including `[]` when no reports are returned. Inspect JSON is one report entry. Each entry includes `id`, `sourceId`, `sourceLabel`, `account`, `fetchedAt`, and a nested `report`. Read `report.status` before accessing its data:

| Status        | Fields                                                                 |
| ------------- | ---------------------------------------------------------------------- |
| `available`   | `windows`, with optional `planLabel`, `balances`, and `details`        |
| `unavailable` | `problem`, describing expired or rejected credentials or missing quota |
| `error`       | `error`, the failure message                                           |

Entries may also include `loginErrors`. Structured output preserves numeric values and optional fields. Standard `--format yaml`, `--no-headers`, and `--no-color` options are supported; `--quiet` prints full report IDs.

A completed query exits with status `0`, including when individual reports are unavailable or failed. Connection or request failures, unsupported hosts, unknown report IDs, and conflicting selectors exit with status `1` and write the error to stderr. Human output says **No usage reports returned** for an empty result; this does not establish whether account discovery succeeded for every source.

## Connected hosts

`--host` selects the daemon whose saved connections you manage. Registrations use their
`registrationId`, not their label.

```sh
paseo --host localhost:6767 host add 'ssh://deploy@build-box' --label build-box --meta team=infra
paseo --host localhost:6767 host ls --json
paseo --host localhost:6767 host inspect hst_123
paseo --host localhost:6767 host update hst_123 --meta team=tools --remove-meta obsolete
paseo --host localhost:6767 host update hst_123 --connection 'ssh://deploy@new-address'
paseo --host localhost:6767 host disable hst_123
paseo --host localhost:6767 host enable hst_123
paseo --host localhost:6767 host rm hst_123
```

Add accepts TCP/host-and-port, `ws://`/`wss://`, local socket/pipe, SSH, and relay/pairing URLs.
SSH connects to an already running daemon. Add `?password=...` to an SSH URI when that daemon requires a password (`&password=...` after `daemonPort`). Unreachable targets remain saved and retry automatically.
`ls` includes disabled and failed hosts. `inspect` includes safe connection details and recovery guidance.
JSON output never includes connection credentials.

`update --meta` replaces supplied keys; `--remove-meta` removes keys. Replacing a connection retains
the pinned daemon identity. Add `--replace-identity` with `--connection` only after verifying a changed
destination. `rm` removes the saved connection; agents and workspaces on that host keep running.

## Provider diagnostics

Ask the daemon to inspect the provider environment it actually uses:

```bash
paseo provider diagnostic claude
paseo provider diagnostic codex --json
paseo --host devbox:6767 provider diagnostic opencode
```

The diagnostic includes the configured command, daemon `PATH` and shell, matching binaries, resolved path, version, model count, and provider status. Use the global `--host` option for a remote daemon. This is the same diagnostic shown under **Settings → your host → Providers → provider → Diagnostic report**.

## Provider login

When a provider's login expires on a host, its agents fail with an authentication error. Log in again from anywhere, and the daemon runs the provider's own login with the command and environment it launches that provider's agents with, so a profile's login lands in the profile's config:

```bash
paseo provider login claude
paseo --host devbox:6767 provider login claude-work
```

Claude prints a sign-in URL. Open it, sign in, and paste the code the page shows. Antigravity prints a Google sign-in link: paste the authorization code, or the full URL of the page you land on. The CLI reads the code from the terminal, or from the first line of stdin when stdin is not a terminal; it never takes the code as an argument. Codex shows a one-time code to enter on the sign-in page and waits until you finish there. A login needs owner access to the host and stops after 10 minutes. Running Claude agents pick up the new login on their next turn.

## Running agents

Use `paseo run` to start a new agent with a task:

```bash
paseo run "implement user authentication"
paseo run --provider codex "refactor the API layer"
paseo run --no-wait "run the focused test suite"
paseo run --output-schema schema.json "name this branch"
paseo run --new-workspace worktree --worktree-mode branch-off --new-branch feature/x --base origin/main "implement feature X"
paseo run --workspace <workspace-id> "review the current diff"
paseo run --output-schema schema.json "extract release notes"
paseo run --output-schema '{"type":"object","properties":{"summary":{"type":"string"}},"required":["summary"]}' "summarize release notes"
```

From a human shell, a bare `paseo run` creates a new local workspace for the current directory. Use `--workspace <id>` to add the agent to an existing workspace, or `--new-workspace local|worktree` to explicitly create a separate workspace for the run.

Worktree creation accepts `--worktree-mode branch-off|checkout-branch|checkout-pr` plus the matching `--new-branch`/`--base`, `--branch`, or `--pr-number`/`--forge` options. Use `--worktree-slug` to choose the managed directory slug.

When an existing Paseo agent runs the same command, Paseo recognizes it through `PASEO_AGENT_ID`. Without explicit placement, the new agent becomes its subagent in the same workspace. `--workspace` can place that subagent elsewhere without changing its parent.

Use `--output-schema` to return only matching JSON output. You can pass a schema file path or an inline JSON schema object. This mode cannot be used with `--no-wait`.

By default, `paseo run` waits for completion. Use `--no-wait` to return immediately while the agent keeps running, the same flag `paseo send` takes.

Use `--background` to hide the new agent from tabs, default lists, and its parent's subagent track. A workspace created by the same run is also hidden. An existing workspace keeps its visibility. When you omit the flag, the agent inherits its caller's setting and runs visibly from a human shell. Use `--no-background` to override inheritance. Both visibility flags require a host that supports background agents.

Combine `--background --no-wait` to launch a hidden agent and return immediately. If a script used an older CLI's `run --background` to return immediately, change it to `--no-wait`. The deprecated `-d` alias still means `--no-wait`.

## Projects

Register the current directory as a project, then list the projects known to the daemon:

```bash
cd ~/dev/my-app
paseo project create
paseo project ls
```

Use the project ID from `paseo project ls` to rename, reset, or delete a project:

```bash
paseo project rename <project-id> "My app"
paseo project rename <project-id> --reset
paseo project delete <project-id>
```

`--reset` restores the name derived from the project directory. Deleting a project archives its active workspaces and removes the project from Paseo. It does not delete the project directory.

For a local daemon, `paseo project create [path]` defaults to the current directory and resolves relative paths on the CLI machine. When you use the global `--host` option or `PASEO_HOST`, provide a path that the target daemon can access:

```bash
paseo --host devbox:6767 project create /srv/repos/api
```

The remote daemon interprets that path on its own machine. See [Workspaces](/docs/workspaces) for how projects group working directories and sessions.

## Workspaces

Create a workspace independently when you want to prepare its files before starting an agent:

```bash
paseo workspace create --isolation local --path ~/dev/my-app --title main

paseo workspace create \
  --isolation worktree \
  --path ~/dev/my-app \
  --mode branch-off \
  --new-branch feature/auth \
  --worktree-slug feature-auth \
  --base origin/main

paseo workspace create \
  --isolation worktree \
  --path ~/dev/my-app \
  --mode checkout-branch \
  --branch feature/existing \
  --worktree-slug existing-copy

paseo workspace create \
  --isolation worktree \
  --path ~/dev/my-app \
  --mode checkout-pr \
  --pr-number 2186
```

Add `--background` to hide a workspace from default discovery. Its agents and terminals keep
ordinary history, persistence, hooks, and restart recovery. `--no-background` explicitly overrides
caller-workspace inheritance; omission inherits when run by a Paseo agent and defaults to false
from a human shell. Visibility is creation-only.

```bash
paseo workspace create --isolation local --background --path /path/to/repo
paseo run --workspace <workspace-id> --no-wait "review the checkout flow"
```

Exact workspace and agent IDs remain accessible regardless of listing visibility.

Then list, use, rename, or archive it:

```bash
paseo workspace ls
paseo workspace ls --background               # Also include background workspaces
paseo run --workspace <workspace-id> "implement authentication"
paseo workspace rename <workspace-id> "Auth rework"
paseo workspace rename <workspace-id> --reset   # back to the branch or directory name
paseo workspace archive <workspace-id>
```

Inside an agent session, `PASEO_WORKSPACE_ID` holds the agent's own workspace ID, so an agent can run `paseo workspace rename "$PASEO_WORKSPACE_ID" "Auth rework"` or `paseo workspace archive "$PASEO_WORKSPACE_ID"` even when other workspaces share its directory.

Add `--forge <name>` to PR checkout when Paseo cannot infer the forge from the source checkout. See [Git worktrees](/docs/worktrees) for setup hooks and services.

## Terminals

Use the workspace ID when multiple workspaces share a directory:

```bash
paseo terminal create --workspace <workspace-id> --name Development
paseo terminal ls --workspace <workspace-id> --json
paseo terminal send-keys <terminal-id> -l "echo ready"
paseo terminal send-keys <terminal-id> Enter
paseo terminal capture <terminal-id>
paseo terminal kill <terminal-id>
```

Creation defaults to the workspace directory. Add `--cwd <absolute-path>` to change the process directory while keeping that workspace as the owner. Unknown and archived workspace IDs fail.

Without `--workspace`, creation opens the project at `--cwd` or the current directory and reuses its oldest active workspace. Listing without `--workspace` filters by `--cwd` or the current directory and can include multiple workspaces. `ls --all` lists every terminal on the host and cannot be combined with directory or workspace filters.

Create and list results include `id`, `name`, `cwd`, and `workspaceId`. Use `--json` for structured output and the global `--host` option to target another daemon. These commands require a host that supports the [workspace terminal API](/docs/sdk/reference#clientterminals); older hosts return an update message.

## Workspace scripts

List, start, and stop the scripts configured in a workspace's `paseo.json`:

```bash
paseo script ls
paseo script start web
paseo script stop web
```

By default, Paseo selects the workspace whose directory is the current directory. Pass `--cwd <path>` to select a different directory, or `--workspace <workspace-id>` when a directory has multiple workspaces. Use the global `--host` option to target another daemon. These commands also accept standard output options such as `--json`.

The output includes each script's lifecycle and supervised terminal ID. Services also include their assigned port, proxy URL, and health. See [Git worktrees](/docs/worktrees#scripts-and-services) for `paseo.json` configuration.

## Plugins

> **Trust every plugin you add.** `paseo plugin add` and `paseo plugin install` mean “I trust this codebase.” Plugin server code and Git preparation commands run unsandboxed with the daemon user's access on the daemon host; client contributions run inside Paseo. Dependencies and future updates are part of that decision. With the global `--host` option, commands run on the remote daemon host.

Create and manage trusted plugins on a daemon:

```bash
paseo plugin init ./plugin
paseo plugin install ./plugin
paseo plugin add owner/slug
paseo plugin add git:owner/repository
paseo plugin add https://gitlab.com/group/repository.git --ref main
paseo plugin add git:owner/monorepo:plugins/review
paseo plugin ls [id]
paseo plugin update my-plugin
paseo plugin update --all
paseo plugin reload my-plugin
paseo plugin logs my-plugin
paseo plugin disable my-plugin
paseo plugin enable my-plugin
paseo plugin remove my-plugin
```

`paseo plugin reload <id>` reports the result of the reload itself: it waits while the daemon stops
and starts the plugin, however long that takes, and it queues behind the daemon's other plugin work.
Cancelling the command or losing the connection does not stop the daemon's work, and no listing or
log entry settles what a cancelled reload did — the [Plugin reference](/docs/plugins/reference)
covers those interim states. Running the reload again is what reports the result: it waits behind the
outstanding one, then stops and starts the plugin once more.

Bare `owner/slug` installs a reviewed registry listing. Use `git:owner/repository` for GitHub
source, or `./plugin` for a local directory. Append `:<directory>` for a plugin in a monorepo.

`paseo plugin ls [id]` does not contact the remote. `paseo plugin logs <id>` returns the
plugin's recent daemon-side stdout and stderr. Add `--json` for structured entries, or run
`paseo --host <target> plugin logs <id>` for another daemon. See the
[Plugin reference](/docs/plugins/reference) for installation, trust, lifecycle, and log-retention
behavior.

## Listing agents

```bash
paseo ls                    # Non-archived agents in active workspaces
paseo ls -a                 # Also include archived and background agents, with a BACKGROUND column
paseo ls -g                 # Non-archived agents across all workspaces
paseo ls -a -g --json       # All agents, including archived, as JSON
paseo ls --background       # Also include background agents and agents in background workspaces
```

## Streaming output

Use `paseo attach` to stream an agent's output in real-time:

```bash
paseo attach abc123   # Attach to agent (Ctrl+C to detach)
```

Agent IDs can be shortened, `abc` works if it's unambiguous.

## Sending messages

Send follow-up tasks to a running or idle agent:

Use the recipient's agent ID from `paseo ls`, or [copy it from the agent's tab](/docs/orchestration-workflows#send-a-prompt-to-another-agent).

```bash
paseo send <id> "now run the tests"
paseo send <id> --image screenshot.png "what's wrong here?"
paseo send <id> --no-wait "run this task"
paseo send <id> --behavior interrupt "stop and do this instead"
paseo send <id> --behavior queue "when you are done, update the changelog"
```

Queue by default; use steer for something the recipient must see now. Without `--behavior`, `paseo send` uses `$PASEO_SEND_BEHAVIOR` when it is set (`interrupt`, `steer` or `queue`; any other value is an error and nothing is sent). Otherwise a send from an agent (`PASEO_AGENT_ID` set) names no behavior and the daemon uses the recipient's setting, then `agents.defaultSendBehavior`, then `queue`, and a send from a person steers. These defaults are YPaseo's: upstream Paseo steers an agent's send and interrupts a person's, and an interrupt that lands during a Claude tool call makes Claude Code tell the agent its tool call was rejected and to stop. An explicit steer joins the running turn now. If the provider cannot steer, an agent's steer waits for the turn to end, and a person's steer interrupts and replaces the running turn, as the client does.

### Message delivery

Open **Message delivery** on the receiving agent's tab or run the command of the same name. An envelope beside the composer controls opens the same settings while either override is set.

```bash
paseo agent update <id> --agent-send-behavior steer --instant-delivery on
paseo inspect <id>
paseo agent update <id> --agent-send-behavior default --instant-delivery default
```

Both flags also work on `paseo run`. Use `--agent-send-behavior default|queue|steer|interrupt` for messages from other agents. The sender's explicit choice wins. Finish notifications follow it too. A person's send behavior is unchanged.

Codex accepts `--instant-delivery default|on|off`. On reads every steer immediately, including yours, even during a command. It can cut off an answer Codex is writing. Off waits for the current step. Default follows `[features] instant_interrupt` in Codex config.toml. Changes wait for the turn and background work to finish. If Codex cannot resume with the change, the menu shows a warning. Select a setting to retry. Children inherit neither override. Forks and rewinds keep both.

### Chat display

How much of an agent's work its chat shows is a setting of the app (Settings, Chat display; Full unless you change it). A chat can have its own: open **Chat display** in the agent's tab menu, on a phone or a desktop, or run the command of the same name. The choice is kept with the agent, so it holds on every device.

```bash
paseo agent update <id> --chat-display full
paseo agent update <id> --chat-display default
```

`full` shows everything, `collapseToolCalls` groups the tool calls between messages, `collapseTurns` shows only the last message of each finished turn (and any message with [something to hear](../docs/ypaseo-speech.md)), and `default` follows the app's setting. The flag also works on `paseo run`, and `paseo inspect <id>` shows the value. An agent can set it for itself with the MCP tool `update_agent` and its field `chatDisplay`. Children do not inherit it. Forks and rewinds keep it.

### Follow replies

A chat that stands at its end normally moves with a reply, so the newest line stays in view and you scroll back up to read. It can stop at the reply's first line instead:

```bash
paseo agent update <id> --follow-reply start
paseo agent update <id> --follow-reply end
```

`start` stands still once the first line is at the top, while the rest arrives below. `start-below-mine` keeps the last line of your own message above it. `end` is the default. Also in the agent's tab menu under **Follow replies**, on a phone or a desktop, with `paseo run`, and for agents with the field `followReply` of the MCP tools `create_agent` and `update_agent`. Children do not inherit it. Forks and rewinds keep it. [What it does exactly](../docs/ypaseo-follow-reply.md).

### Compaction limits

A Claude or Codex chat compacts (sums itself up and goes on from the summary) when it runs full. When that happens is normally one setting per program, in `settings.json` or `config.toml`. YPaseo can set it for a workspace, a saved profile or a single agent instead. There are two numbers, both in tokens:

- **Compact at:** the chat compacts here at the latest, even in the middle of a turn.
- **After a reply, compact above:** optional. A minute after a reply ends, a chat above this number compacts, unless messages are queued or background work still runs. It costs you no wait in the middle of a task, and nobody is told that it finished.

Open **Compaction** in an agent's tab menu, or in a workspace's menu in the sidebar, on a phone or a desktop. The closest number wins: the agent's own, then the workspace's for that program, then the workspace's for all programs. Where none is set, the program's own settings decide. A saved profile gives its numbers to each agent it starts. A child agent follows its workspace, not its parent.

```bash
paseo agent update <id> --compact-at 250k --compact-after-reply 150k
paseo agent update <id> --compact-at default --compact-after-reply off
paseo workspace update <id> --compact-at 300k
paseo workspace update <id> --program codex --compact-at 400k
```

`default` removes a number, so the next wider level counts. `off` (or `none`) means no number here, whatever the wider level says. `--compact-at` and `--compact-after-reply` also work on `paseo run`. Agents set the same with `compactAt` and `compactAfterReply` in the MCP tools `create_agent`, `update_agent` and `update_workspace` (there with `compactProgram`), and read them back with `get_agent_status`.

A running chat takes a new limit with its next message; if its background work is still running, with the first message after that. Claude Code cannot compact below 67,000 tokens. The context meter counts up to the limit, so 100% is where the chat compacts.

#### Recordings in a Codex chat

Codex keeps about 23 minutes of recordings in one chat, whatever their size. Past that it drops the oldest at nearly every message, leaves nothing in their place, and shows "Context compacted". Each time the start of the chat changes, so the model has to read all of it again before it answers.

YPaseo steps in before that. When your next message would take a chat past 22 min 48 s of recordings, 30 seconds before Codex's own limit, it replaces the older ones with their text, all at once, and keeps the newest 7 minutes as sound. A line in the chat says so, and the context meter shows how much sound the chat holds. A recording sent while the model is still replying joins that reply, unless it would cross the limit: then it waits for the reply to end. While the agent has background work running, nothing is replaced. Your last message always stays sound, however long it is. The chat you see does not change, and Rewind still works.

Choose how many minutes stay under **Recordings kept as sound** in the same sheets (in a workspace, under Codex), or with:

```bash
paseo agent update <id> --hear-last 10
paseo workspace update <id> --hear-last all
```

`all` leaves the recordings to Codex, `default` removes the choice, and 15 minutes is the most. Agents use `hearLast` in the same tools as `compactAt`.

### Default send behavior

To change the default for recipients without an override, set `agents.defaultSendBehavior` in the daemon’s `config.json` to `queue`, `steer` or `interrupt`, for example `paseo daemon config set agents.defaultSendBehavior steer --home ~/.paseo`, which saves and reloads the running daemon (after editing the file by hand, run `paseo daemon reload`). The setting covers agent sends through the CLI and MCP `send_agent_prompt`. An explicit `--behavior`, `$PASEO_SEND_BEHAVIOR` or MCP `activeTurnBehavior` still wins, and a person's sends are unchanged. Finish notifications follow the setting too, while change-request updates always wait for the recipient's turn to end. Any other value logs a warning on the daemon and queues.

`--behavior queue` leaves the running turn alone. The host holds the message and starts it as its own turn once the running turn ends, whether it finished, failed or was stopped. Several queued messages run in the order they were sent, one turn each. An idle agent starts the message at once. Queued messages survive a host restart and are shown in `paseo inspect <id>` (`Queue` in `--json`). Archiving the agent drops them. Without `--no-wait`, `paseo send` waits until the last queued message's turn ends.

`--json` reports what the host did:

```json
{
  "agentId": "…",
  "status": "queued",
  "message": "Message queued at position 2; …",
  "disposition": "queued",
  "queuePosition": 2,
  "revived": false
}
```

`disposition` is `turn_started`, `steered`, `interrupted`, `queued` or `out_of_band` (a command the provider ran without a turn). `revived` is true when the send loaded or unarchived the agent first. Agent-originated `steer` and `interrupt` sends report `"status": "queued"` without a `disposition`: the host collects them for two quiet seconds and delivers them together, so what they will do is not known yet.

`queue` needs a host that supports it. Scripts can check `features.agentMessageQueue` in `paseo daemon status --json`; against an older host, `paseo send --behavior queue` fails without sending anything.

## Viewing logs

```bash
paseo logs <id>                  # Full timeline
paseo logs <id> -f               # Follow (streaming)
paseo logs <id> --tail 10        # Last 10 entries
paseo logs <id> --filter tools   # Only tool calls
```

## Managing queued messages

```bash
paseo agent queue ls <id> [--json]
paseo agent queue cancel <id> <message-id>
paseo agent queue send-now <id> <message-id> [--behavior steer|interrupt]
paseo agent queue resume <id>
paseo agent queue batchable <id> <message-id> on|off
paseo agent queue move <id> <message-id> up|down [--batch]
```

The list shows the queue in delivery order: message IDs, position, the turn each message runs
in (`2 (together, 3)` when it shares that turn with two others), state, sender, and the first
line of each message. When the queue moves on, every batchable message waiting in it goes in
one turn, at the place of the first of them; a message that is not batchable runs on its own.
A person's queued message is not batchable unless you make it so; an agent's is.
`paseo inspect <id>` also shows whether the queue is held. Cancel removes one message.
Send now sends this message now, alone; the rest of the queue keeps its order (a batchable
message takes its whole batch with it). It defaults to `steer`. Use `--behavior interrupt` to
replace the running turn.

`batchable on` sends a message with the batch, `off` gives it a turn of its own. `move` moves a
message one place in the delivery order: past the whole batch when it is on its own, or inside
its batch when it is in one. With `--batch` the whole batch moves past the message above or
below it. A message that is already being sent cannot be changed.

`paseo stop <id>` reports any messages it held and prints the resume command. Resume releases
the hold and the queue delivers in order when the agent is idle. Calling resume on an empty
or active queue leaves the queue as it is.

## Waiting for agents

Block until an agent finishes its current task:

```bash
paseo wait <id>
paseo wait <id> --timeout 60   # 60 second timeout
```

Useful in scripts or when one agent needs to wait for another.

## Schedules

Run an agent on a cron schedule. The CLI also accepts simple cadence presets and compiles them to cron. See [Schedules from the CLI](/docs/schedules-cli) for the full reference.

```bash
paseo schedule create --every 30m --cwd ~/dev/my-app "Continue the refactor and leave a note."
paseo schedule ls
paseo schedule pause <id>
```

## Permissions

Agents may request permission for certain actions. Manage these from the CLI:

```bash
paseo permit ls                # List pending requests
paseo permit allow <id>        # Allow all pending for agent
paseo permit deny <id> --all   # Deny all pending
```

## Agent modes

Change an agent's operational mode (provider-specific):

```bash
paseo agent mode <id> --list   # Show available modes
paseo agent mode <id> bypass   # Set bypass mode
paseo agent mode <id> plan     # Set plan mode
paseo agent detach <id>        # Make a subagent top-level
```

Detaching is an explicit lifecycle action, not a creation flag. The agent keeps running; only its relationship to its parent changes.

## Daemon management

Define an instance once, then start its saved configuration:

```bash
paseo daemon config set daemon.listen 127.0.0.1:6799 --home ~/paseo-test
paseo daemon config set daemon.relay.enabled false --home ~/paseo-test
paseo daemon start --home ~/paseo-test
paseo project ls --home ~/paseo-test
paseo daemon restart --home ~/paseo-test
paseo daemon stop --home ~/paseo-test
```

`start` runs in the background and reports the actual listening address and supervisor PID. It accepts only home selection and `--timeout <seconds>` (default 600). If waiting times out, the supervisor remains running: use the printed status, log, and stop instructions. A worker that exits before becoming ready makes startup fail.

`restart` requests a replacement worker from the existing supervisor. It rereads the file and retains the supervisor's original environment and arguments. Success confirms a different ready worker, following a changed address for a home target. It never starts a stopped daemon or refreshes the supervisor binary. A timeout reports whether the request was acknowledged; it does not prove why reconnection failed.

`stop --home` waits for that local supervisor to exit. On POSIX it signals the supervisor without contacting a TCP endpoint. On Windows it uses the ready daemon's shutdown RPC; an unbound instance requires explicit `--force`. `--force` permits forced process-tree cleanup after the graceful timeout (default 15 seconds). `stop --host` only reports **shutdown requested**; remote process exit is not verified. A service manager may start another instance after the captured supervisor exits.

`status` separates local supervisor state, its published endpoint, the configured address, and RPC reachability. A stopped home is never probed at its configured address. An unbound live supervisor is **not ready**. If an authenticated local connection remains open but status details time out, the result stays `reachable` with a note explaining the unavailable details. Worker and provider fields are omitted. An explicit `--host` query still fails when its status request fails.

`reload` validates the file, applies runtime-safe changes, and reports `appliedPaths`, `restartRequiredPaths`, and `overrideControlledPaths`. It never implicitly restarts. Use `--json` or `--format yaml` for structured results. An older host lacking the capability reports that it needs an update.

The root aliases `start`, `status`, `restart`, `reload`, and `pair` use the same commands as `daemon`. Root `run` and `stop` remain agent operations.

### Foreground deployments and migration

Use environment overrides with the foreground deployment command:

```bash
PASEO_LISTEN=127.0.0.1:6799 PASEO_RELAY_ENABLED=false paseo daemon run --home ~/paseo-test
```

It stays attached until the supervisor exits or you cancel, without a readiness timeout. Worker restart retains these launch inputs. Stop and relaunch the deployment to change them. If the home already has a live supervisor, `run` returns `already_running` without owning or launching a foreground process.

Managed `start` ignores inherited daemon-setting overrides, including `PORT`, `PASEO_LISTEN`, relay, voice, and web UI settings. It preserves provider credentials and executable/runtime controls. `start --foreground` is removed; use `daemon run`. Former start/restart configuration flags such as `--port`, `--no-relay`, and `--web-ui` fail before side effects, with the corresponding `config set` migration. See [configuration edits](/docs/configuration#apply-changes).

### Select one daemon

Every daemon-connected CLI command accepts global `--home` or `--host`, before or after the command. A home selects a local supervisor's published endpoint; a host selects an explicit endpoint. There is no configured-address or default-port fallback.

| Selectors                                  | Result                                                 |
| ------------------------------------------ | ------------------------------------------------------ |
| `--home`                                   | That local home, overriding both environment selectors |
| `--host`                                   | That endpoint, overriding both environment selectors   |
| Both flags, or conflicting duplicate flags | `TARGET_AMBIGUOUS`                                     |
| Only `PASEO_HOME` or only `PASEO_HOST`     | The corresponding target                               |
| Both environment selectors, without a flag | `TARGET_AMBIGUOUS`                                     |
| Neither                                    | Default local home, `~/.paseo`                         |

Local-only `start`, `daemon run`, `config`, `onboard`, and `set-password` reject explicit `--host` and ignore `PASEO_HOST`. Endpoint operations retain TCP, Unix socket, Windows pipe, SSH, and pairing-offer transports. A host-side CLI controlling a container needs `--host` or `PASEO_HOST`.

## Hub

```bash
paseo hub login [url]          # Approve and store organization-scoped CLI access
paseo hub init                 # Create and optionally deploy a starter trigger here
paseo hub connect [url]        # Enroll this daemon using CLI access
paseo hub projects             # List legacy projects in the authenticated organization
paseo hub status               # Show the current Hub relationship
paseo hub permissions list     # Show what this Hub may do on this daemon
paseo hub permissions grant hub.execute    # Let Hub automations run agents here
paseo hub permissions revoke hub.execute   # Take it back
paseo hub disconnect           # End it
paseo hub deploy               # Validate and install .paseo/triggers/*.yml
paseo hub deploy --dry-run     # Validate without installing
paseo hub deploy -p <project>   # Deploy an existing legacy project bundle
paseo hub run <trigger> [prompt]  # Start a manual.run trigger
paseo hub logout               # Remove the active stored CLI login
```

Run `paseo hub deploy` from the repository root. By default, it reads every direct `.paseo/triggers/*.yml` file in deterministic path order and validates all triggers before installing them one at a time.

If an installation fails after earlier ones succeeded, the error lists the installed files. `--dry-run` validates without creating or activating revisions. Pass `-p, --project <slug>` for an existing legacy project bundle.

`paseo hub login` opens the Hub approval page and stores an organization-scoped CLI credential under `PASEO_HOME`. In an interactive terminal, it offers to connect this daemon (default yes) and separately asks whether to grant `hub.execute` (default no).

`--json` and non-TTY logins never prompt. The stored CLI login stays separate from the daemon relationship created by `connect`.

`paseo hub init` requires a TTY, signs in and connects the daemon as needed, and selects a ready integration (or sends you to **Hub → Apps** if none is ready). It then prompts for an enabled provider on your daemon that exposes both a selectable model and at least one execution mode.

Providers that report zero execution modes (such as Pi) are filtered out by `paseo hub init`, but can still be configured in the Hub dashboard or in `.paseo/triggers/*.yml` and deployed with `paseo hub deploy`.

Setup next asks for the allowed sender identity (GitHub username, Slack member ID, or Discord user ID), validates the trigger against the connected daemon, writes `.paseo/triggers/<provider>-help.yml`, and asks whether to deploy. Replacing an existing starter file requires confirmation while preserving other trigger files. See the [generated starter trigger](/docs/hub/configuration#generated-starter-trigger).

`paseo hub run` starts a trigger that has a `manual.run` event:

```bash
paseo hub run triage
paseo hub run deploy -i environment=staging "ship the hotfix"
RUN_ID=$(paseo hub run triage --prompt-file report.md --quiet)
```

Set declared inputs with `-i name=value`, once per input. A value cannot contain spaces; put free text in the prompt or in `--prompt-file`. Hub receives inputs and prompt as one string, so `${{ paseo.prompt }}` starts with the `name=value` pairs, and pairs at the start of the prompt or prompt file set inputs too. If that text is untrusted, set every declared input with `-i`; Hub rejects a second value. In a terminal, omit the trigger to pick one, and answer for any required input you left out. Non-TTY, `--json`, and `--quiet` runs never prompt.

The command exits `0` when Hub accepts the run. It does not wait for the run to finish; follow it under **Activity** in Hub. In CI, set `PASEO_HUB_URL` and `PASEO_HUB_API_KEY`. The key needs `runs:dispatch`; add `configuration:validate` so `-i` names are checked before the run starts. The sender name is `paseo-cli`; pass `--actor <name>` when the trigger's `filters.from_users` restricts senders. If you don't know whether Hub received a request, retry with the `--delivery-key` from the error so the run starts once. Hub keeps the first request sent with a key, so use a new key when you change anything.

Interactive `paseo hub logout` checks for a daemon connected to the same Hub and asks whether to disconnect it before deleting the login. JSON and non-interactive logouts never prompt or disconnect unless you pass `--disconnect-daemon` (with optional `--force`). If disconnection fails, the login stays intact.

Every Hub command resolves its destination and credentials in order:

- Origin precedence: explicit `[url]` or `--hub`, then `PASEO_HUB_URL`, then the active stored login, then `https://hub.paseo.sh`.
- Credential precedence: `--api-key <secret>`, then `PASEO_HUB_API_KEY`, then a stored login matching the exact resolved origin.
- API keys passed via flags or environment variables are never written to disk, and stored credentials are never sent to another origin.

Human output prints the resolved destination before each action, while `--json` writes machine-readable output including the normalized Hub origin. Diagnostics name file paths without printing contents or credentials.

See [Daemons in Hub](/docs/hub/daemons), [Hub configuration](/docs/hub/configuration), and the [Hub public API](/docs/hub/api).

## Connecting to a remote daemon

The global `--host` option accepts either a local target (`host:port`, a unix socket, or a Windows pipe) or a pairing offer URL, the same `https://app.paseo.sh/#offer=...` link the mobile app uses for QR pairing. With an offer URL the CLI connects through the Paseo relay with end-to-end encryption, so you can drive a daemon on another machine without exposing it to the network.

Get an offer URL from the daemon you want to control:

```bash
paseo daemon pair          # prints the QR and link when relay is enabled
paseo daemon pair --relay  # enables relay without prompting
paseo daemon pair --json   # structured output; never prompts
```

Relay is off for new installations. A disabled relay returns a `RELAY_DISABLED` error; pass `--relay` to provide explicit consent. For a stopped home, pairing is labelled offline; `--relay` saves relay enablement and the offer includes a start instruction. A live but unreachable home never falls back to an offline identity. Relay pairing is end-to-end encrypted. See [Security](/docs/security).

Use it from anywhere:

```bash
paseo --host 'https://app.paseo.sh/#offer=eyJ2IjoyLC...' ls
paseo --host "$OFFER_URL" run "fix the failing tests"
```

You can also set it once via `PASEO_HOST` instead of passing `--host` on every command. An explicit flag overrides the environment variable.

## Multi-agent workflows

The CLI is designed to be used by agents themselves. You can instruct an agent to spawn sub-agents for parallel work:

```bash
# Agent A spawns Agent B and waits for it
agent_id=$(paseo run --no-wait --quiet --title api-agent "implement the API")
paseo wait "$agent_id"
paseo logs "$agent_id" --tail 5
```

Because Agent A's ID is present in the environment, Agent B is created as its subagent in the same workspace unless `--workspace` is specified.

Simple implement + verify loop:

```bash
# Requires jq
while true; do
  paseo run --provider codex "make the tests pass" >/dev/null

  verdict=$(paseo run --provider claude --output-schema '{"type":"object","properties":{"criteria_met":{"type":"boolean"}},"required":["criteria_met"],"additionalProperties":false}' "ensure tests all pass")
  if echo "$verdict" | jq -e '.criteria_met == true' >/dev/null; then
    echo "criteria met"
    break
  fi
done
```

This pattern enables hierarchical task decomposition, a lead agent can break down work, delegate to specialists, and synthesize results.

## Output formats

Most commands support multiple output formats for scripting:

```bash
paseo ls --json                # JSON output
paseo ls --format yaml         # YAML output
paseo ls -q                    # IDs only (quiet)
```

## Global options

- `--host <target>`, connect to a different daemon (`host:port`, unix socket, or `https://app.paseo.sh/#offer=...` for relay). See [Connecting to a remote daemon](#connecting-to-a-remote-daemon).
- `--json`, JSON output
- `-q, --quiet`, minimal output
- `--no-color`, disable colors
