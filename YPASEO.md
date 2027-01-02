# YPaseo: rules for this fork

`ypaseo` is a personal build of Paseo: the upstream code plus a short list of
local changes, built as a desktop app (`YPaseo.app`) and an Android app. Every
stable upstream release is merged into it. Those merges stay cheap only if the
local changes stay small, separate and easy to find, and that is what this file
is for. Read it before changing anything on this branch.

## Two terms

- **Local change**: one topic this fork adds or alters, such as "prompt
  navigation shortcuts". Each has an entry in the ledger below.
- **Upstream file**: any file that exists in `getpaseo/paseo`. Editing one is
  what makes merges conflict; adding a new file almost never does.

## Writing a local change

- Prefer a new file to editing an upstream file. Put the logic in the new file
  and make the edit to the upstream file a call or a registration: one to a few
  lines, at a stable spot (the end of a list, beside an existing call).
- Never reformat, reorder or rename upstream code, and never fix upstream style
  in passing. Every touched line is a future conflict.
- Keep each local change in its own commits, with a message that says what it
  does. Do not mix two local changes, or a local change and a merge fix, in
  one commit.
- Translations: add English strings only. Other locales fall back to English,
  and touching nine locale files per change multiplies conflicts by nine.
- Tests follow upstream's rules in `CLAUDE.md`. A local change with logic has a
  test beside it.
- Record the change in the ledger, with its upstream link and the condition
  for dropping it, in the same commit.
- If the change is generally useful, propose it upstream (Discussion first,
  per `CONTRIBUTING.md`) and link it in the ledger. A change upstream adopts is
  a change we stop carrying.
- Remove a change's worktree as soon as its commits are merged into `ypaseo`,
  or pushed to the branch of its upstream PR, once `git status` there is clean
  and nothing runs in it. An open PR is no reason to keep it: the branch stays,
  and `git worktree add` brings the checkout back.

## Merging upstream

- Merge stable release tags only: `vX.Y.Z` that GitHub marks as a release and
  not a prerelease. Never merge `main` or a beta.
- `git config rerere.enabled true` in every clone, so a conflict resolved once
  is resolved the same way next time.
- `git merge --no-ff -m "Merge upstream vX.Y.Z into ypaseo" vX.Y.Z`. Never
  rebase or force-push `ypaseo`.
- Resolving conflicts: keep upstream's version of the surrounding code and
  reapply the local change on top of it. If a conflict needs a decision about
  behaviour (upstream redesigned the code a local change hooks into, or now
  does the same thing differently), stop and report it rather than guess.
- Before asking, read **Settled decisions** below. Apply what it settles and
  never ask it again. Keeping a ledger entry whose drop condition is not met
  is not a decision either: reapply it on upstream's new code. Ask only when
  upstream's new behaviour and ours cannot both hold and nothing below says
  which wins. Write every new answer into that section, in the merge's commits.
- Check the ledger after every merge: a change whose drop condition is met is
  removed in its own commit after the merge.
- Before declaring a merge done: `npm ci`, `npm run build:app-deps:clean`,
  then typecheck `packages/app` and `packages/desktop`, and run the tests of
  every package a local change touches.

## Settled decisions

Behaviour the owner has already decided. A merge applies these and does not
ask about them again.

### Message queue and delivery (decided 2026-12-01)

Upstream moved queueing to one durable daemon queue (#11424, SQLite since
#11740). The fork builds on that queue and changes only the points below.

- **Queue store:** upstream's. The fork's own queue
  (`agent-message-queue.ts`, `$PASEO_HOME/agent-message-queue/`) is deleted,
  not ported, and its entries are not imported: the new daemon is activated
  only once the old stores are empty.
- **Own turn:** a message someone queues on purpose (the composer, CLI or MCP
  `queue`) runs in a turn of its own. Every message carries `batchable`: off
  for those, on for agent notices (finish reports, change-request updates, an
  agent's default send), settable with `paseo send --batchable/--no-batchable`
  and the MCP parameter. Upstream PR #11630.
- **Gather** (decided 2026-12-19): when the queue moves on, the batchable
  messages waiting in it (up to the next provider switch, and only those whose
  session mode fits one prompt with the first) go together in one turn, at the
  position of the first of them, in queue order; the rest form later batches
  by the same rule. A message that is not batchable keeps its own turn. Queue
  A (batchable), B (not), C (batchable) runs as A+C, then B. The rule is one
  function, the **delivery plan** in
  `packages/protocol/src/ypaseo/agent-queue-plan.ts`, which the daemon
  dispatches from and the clients render.
- **No riders:** a steer or an interrupt goes alone and leaves queued messages
  queued. Only a steer sent as `batchable` takes the batchable messages at the
  head of the queue, in order, and stops at the first one that is not. #11630.
- **Stop holds the queue** (upstream's behaviour). `paseo stop` and MCP
  `cancel_agent` print the held messages and the resume command, and the held
  state shows in `paseo inspect` and `get_agent_status`. Upstream PR #11616.
- **Reordering and the queue view** (decided 2026-12-19): the app lists the
  queue in delivery order, a batch of two or more in one frame ("Sent together
  · N"), with a toggle per row (Send with batch / Send on its own) and Move up /
  Move down on rows and batches. A message on its own passes a whole batch in
  one move; a batch moves as a whole, its messages together; a message inside
  a batch moves inside it. The stored order is the truth and the plan follows
  from it, so a person can put a message that is not batchable above the
  batch. Edits are refused once a message is dispatching.
- **Agent to agent:** honour the sender's explicit choice, then the receiving
  agent's **Messages from agents** setting, then the daemon default. A `steer` (flag,
  `$PASEO_SEND_BEHAVIOR` or MCP `activeTurnBehavior`) joins the running turn
  now, an explicit `interrupt` replaces it. A client without the capability
  keeps upstream's rule: its steer is the default send.
- **Configurable default** (decided 2026-12-17): the daemon key
  `agents.defaultSendBehavior` (`queue`, `steer` or `interrupt`) sets what an
  agent's send does when neither side chooses a behaviour, through CLI and MCP.
  Codex **Instant delivery** controls when a steer is read, including a person's.
  Its default follows `features.instant_interrupt` in Codex config.toml.
  An unset or invalid daemon default queues. An explicit
  behaviour always wins, and a person's sends are unchanged.
  `paseo daemon reload` applies a change.
- **A person's send:** `paseo send` steers by default or follows
  `$PASEO_SEND_BEHAVIOR`; the app follows its Sending setting.
- **Automatic notices:** a finish notice is delivered like any other agent's
  message: by the recipient's **Messages from agents** setting, then the daemon
  default (decided 2026-12-26; until then it always waited for the turn to
  end). A child's "needs permission" notice always steers (decided
  2026-12-18), since the child is blocked until someone answers it.
  Change-request updates still wait for the turn to end (the owner's choice,
  2026-12-26).
- **Session mode:** a prompt's mode change and its turn start are one step,
  and a steer that carries a different mode is rejected. Upstream PR #11638.
- **Editing:** plain Up in an empty composer edits the newest queued message,
  through upstream's Edit action. No time bound on waiting.
- **Send now** (decided 2026-12-06): Send now
  on a queued message sends that message now, alone. Messages ahead of it stay
  queued, keep their order and their own turns, and held ones stay held. A
  batchable message takes its whole batch (its turn in the delivery plan) with
  it. Upstream's provider-switch handling stays. #11630.
- **Unloaded agent:** a send is acknowledged once it is saved, before the
  agent loads; a later load failure is reported on the agent, and the message
  stays held in the queue.

### What installers rely on (decided 2026-12-26)

Installers prepare a Mac with YPaseo and keep it up to date without asking, so these stay as they
are. If a merge or a change cannot keep one, stop and ask the owner first.

- **`config.json` of the host:** `agents.providers.codex.{command,env,modes}`,
  `daemon.tools.enabled`, `daemon.relay.enabled`, `daemon.listen`, `features.dictation.enabled` and
  `features.voiceMode.enabled`.
- **[The defaults file](docs/ypaseo-defaults.md):** `modalKeys` and `setupDone`.
- **[Workspace starters](docs/ypaseo-workspace-starters.md):** the format, with `modeId`, and the
  link `paseo://starter/<id>`.
- **The app's own CLI, `Contents/Resources/bin/paseo`:** `daemon status --json` (`localDaemon`),
  `ls -g --json` (`status`), `daemon stop --json` and `usage --refresh` (also with `--agent`), which
  a check before each hand-out runs to see that nothing is contacted.
- **The app:** `YPaseoVersion` in `Info.plist`; SIGTERM ends the app and the server it started.
- **Codex under another program name:** no usage request goes to chatgpt.com (upstream's
  `isWrapperLaunch` in `plugins/usage-sources/provider-env.ts`).

### New workspace and dictation notices (decided 2027-01-02)

Both decisions preserve ledger entries whose drop conditions are still open. The owner was
told and may change them.

- **New workspace:** generic launches preselect Scratch workspace, including from a
  projectless workspace and on an empty Home. Upstream's No project stays available in
  the picker and from its own sidebar group action.
- **Dictation notices:** while the recorder is visible, a pause, empty result or failure
  replaces its meter and time. Upstream's toast reports it when the recorder is out of
  view. App-wide events such as a WAV save failure still use toasts.

## Building

The desktop app is built with `PASEO_DESKTOP_BUILDER_CONFIG=electron-builder.ypaseo.yml`
(see `packages/desktop/electron-builder.ypaseo.yml`), the Android app with the
`ypaseo` variant of `scripts/build-apk.mjs`. The wrappers that add private
inputs (signing keys, Firebase and Expo configuration), install the results
and run the upstream merge automatically are kept outside this repository.

## Versions

Every build that is handed out has a **Y version** of its own, one number
beside upstream's version, so anyone can tell which build a device has
([docs/ypaseo-version.md](docs/ypaseo-version.md)). Just before such a build:

```bash
npm run ypaseo:bump -- "What is new, in one line" "Another change"
```

Commit the two files it changes, on their own, and build from that commit. The
build wrappers refuse any other (`npm run ypaseo:bump -- --check`). The merge
of an upstream release gets its version from the script that takes the merge
in. Never lower the number: Android would refuse the app as an update.

## Ledger of local changes

Each entry: what it is, where it lives, upstream link, when to drop it.

- **Lint: no methods that the phone's engine lacks.** `paseo/no-missing-in-hermes`
  (`scripts/oxlint/paseo-plugin.mjs`, on for `packages/app/src`) refuses `toSorted`, `groupBy` and
  `fromAsync`, which crash the Android app although every test passes. Drop when upstream has such
  a rule, or when Hermes has them.
- **Text that can be heard.** [Play buttons and word cards](docs/ypaseo-speech.md): a
  `[text](say:de)` link gets a speaker, and a `gloss-de` code block becomes a card with a
  sentence, its pronunciation, its translation, the speaker and one box per word. The
  translation and each meaning wait for a press of their own unless the card says `open`. A word cut
  with `·` is a box of segments (`speech/word-segments.tsx`), and each can have a meaning beside that
  of the whole word (`speech/cut-word.tsx`). On a listening card, each opens with its own press. On an exercise (`write`, `order`, `blank`) the reader writes the sentence,
  and the answers go out with the next message (`speech/exercise*.ts`). On a phone,
  `exercise-room-view.tsx` wraps the chat list (`agent-stream/strategy-native.tsx`) and keeps the
  exercise in view above the keyboard, with `keyboard/shift/internal/target-lift.ts`. A `speak` card
  is said aloud, and `write` and `order` can be (`speech/say-it*`, `chat-hears.ts`, `said-store.ts`):
  the recording goes to the model as an audio attachment. It uses the dictation's microphone and
  recording store; upstream lines touched: `dictation/recordings/backend.native.ts` (a folder of
  its own) and `utils/pcm16-wav.ts` (`pcm16WavHeader`). The Mac desktop app
  speaks with macOS's own voices through a helper process; every other client plays sound that a
  Mac host makes with `say` or a Siri voice (`speech.synthesize_text`, feature `hostSpeech`).
  So that a press is heard at once, the host makes the sounds of a card as soon as the card is written
  (`server/src/ypaseo/card-watch.ts`, `speech-queue.ts`, `sound-files.ts`; one line in
  `bootstrap.ts`), and every app, the Mac's too, fetches and keeps them (`speech.get_sounds`, feature
  `preparedSounds`; `speech/host-sounds.ts`, `sound-store.ts`, `sound-files.*`, `known-voices.ts`).
  Host and app take the list of sounds from the same parser, `packages/protocol/src/ypaseo/gloss/`.
  A phone uses one player for all of them (`speech/lasting-player.ts`, and an optional argument of
  `playFile` in `packages/app/src/audio/file-playback.ts`).
  Code: `packages/app/src/ypaseo/speech/`, `packages/desktop/src/ypaseo-speech.ts`,
  `packages/app/src/ypaseo/evil/commands/speech.web.ts`, and for the host
  `packages/server/src/ypaseo/speech.ts`, `siri-voice.ts` and `packages/protocol/src/ypaseo/speech.ts`. Upstream lines touched, all under
  `packages/app/src/components/markdown/`: `renderers.web.tsx` (the two web renderers),
  `renderer.tsx` (`GlossSegment`, `useNativeSayLinks`), `fence/mermaid/segments.ts` (the split also
  takes gloss blocks), `source.ts` and `images.ts` (`sayLabelInUrl`: native link events carry only
  the URL, so the label travels in it); also `utils/rich-clipboard.ts` (`withoutSayLinks`, `withoutIpaJoiners`),
  `test-stubs/lucide-react-native.ts` (`Volume2`) and the handler registration in
  `packages/desktop/src/daemon/daemon-manager.ts`. For the host, the usual lines of a request:
  `messages.ts`, `daemon-client-core.ts`, `session.ts`, `websocket-server.ts` and
  `operation-permissions.ts`. `packages/app/playwright.config.ts` keeps the tests' hosts off the Siri
  voice. `packages/app/plugins/with-android-backup-rules.js` (in `app.config.js`) leaves the reader's
  recordings and failed dictations out of Android's cloud backup. A held word, or a card's **Explain grammar**, is marked to be asked about:
  `speech/word-question.ts`, stored as an
  attachment kind of the draft (`attachments/types.ts`, `stores/draft-store/state.ts`,
  `composer/attachments/submit.ts`, `composer/actions.ts`), turned into text on its way out by
  `speech/submit.ts`, called in `composer/index.tsx`, which also draws its pill. The same step adds
  which text and meanings, also of the parts of a word, the reader opened on `hidden` and `quiz` cards
  (`speech/card-state.ts`, `speech/opened-cards.ts`). Host chat find skips covered text
  (`packages/server/src/ypaseo/searchable-gloss.ts`, called by
  `packages/server/src/server/agent/timeline/internal/search.ts`).
  `assistant-file-links/provider.tsx` carries the `agentId` and the `replyId`, both set in
  `agent-stream/view.tsx`. A program registered in `$PASEO_HOME/ipa-checks` corrects the
  pronunciations and fills in missing ones (`packages/server/src/ypaseo/ipa-check.ts`,
  `speech/checked-ipa.ts`, `speech.check_ipa`, feature `ipaCheck`); it shares
  `registration-folder.ts` with the workspace starters. The next message names the words that stay
  without one (`speech/missing-ipa.ts`). Messages with something to hear stay visible in a collapsed turn
  (`agent-stream/turn-collapse/model.ts`). `packages/app/src/audio/file-playback.ts` pauses a player before letting it go:
  `remove()` in `expo-audio` does not stop the sound on Android. That part is an upstream bug too
  (plugin audio), not reported yet. Fork only; upstream not asked.
  Drop when upstream can speak a chosen part of a reply.
- **Pictures from the internet after a tap.** [What it does and how](docs/ypaseo-pictures.md): text an
  agent wrote does not load a picture from the internet by itself, because its address can carry the
  chat away. Decided 2026-12-28. Code: `packages/app/src/ypaseo/pictures/`. Upstream lines touched,
  under `packages/app/src/components/markdown/`: `source.ts` (`picturePlace`, `holdPictures` in
  `render`), `images.ts`, `renderer.tsx` (the context, the press, `imageRequestHeaders`),
  `renderers.web.tsx`, `fence/mermaid/segments.ts` and `link-menu/`; `screens/settings-screen.tsx`;
  in `packages/react-native-enriched-markdown`: `renderers.image` (`src` and `lib`),
  `ImageDownloader.kt` and `ENRMImageDownloader.m` (iOS not built or tested here). After a merge that
  adds a place where agent text becomes a picture, check it with `ypaseo-pictures.spec.ts`. Fork only;
  upstream not asked. Drop when upstream asks before it loads one.
- **A previewed HTML file stays where it is.** `frame-src data: blob:` in
  `packages/app/public/index.html`: the browser checks this rule of the page around a frame whenever
  the frame navigates, also when the page inside started it. A new kind of frame in the app needs its
  scheme added there. Browser test `ypaseo-html-preview.spec.ts`. Fork only; upstream not asked.
  Drop when upstream closes the gap that `SECURITY.md` describes.
- **Y version.** [What it is and how to ask for it](docs/ypaseo-version.md); see **Versions**
  above. The number is `packages/protocol/src/ypaseo/version.ts`, its history
  `YPASEO-CHANGELOG.md`, both raised by `scripts/ypaseo-bump.mjs`. An app sends it in the hello's
  `clientInfo`, a host in its `features`; the host keeps each app's last one
  (`packages/server/src/ypaseo/known-apps.ts`, `protocol/src/ypaseo/known-apps.ts`), listed by
  `paseo apps` (`packages/cli/src/ypaseo/apps.ts`) and the agent tool `list_apps`. Upstream lines
  touched: the usual ones of a request, `daemon-clients.ts`, `connected-clients.ts`,
  `connected-hosts/index.ts`, `paseo-tools.ts`, `tool-metadata.ts`, the tool catalog, `cli.ts`
  (`--version`), `app.config.js` (Android's version code), `devices/client-info*.ts` and the
  screens that show versions (About, a host's page, connected clients, and the Help menu in
  `sidebar-help-menu.tsx`). Permanent while this fork exists.
- **Workspace starters.** [For program authors](docs/ypaseo-workspace-starters.md): a JSON file in
  `$PASEO_HOME/workspace-starters` puts a row below "Scratch workspace" in the New workspace
  project picker; its items open a Local workspace with given agent settings and first message.
  Code: `packages/protocol/src/ypaseo/workspace-starters.ts`,
  `packages/server/src/ypaseo/workspace-starters.ts`, `packages/app/src/ypaseo/workspace-starters/`,
  `packages/app/src/ypaseo/evil/commands/workspace-starter.web.ts`; the rows join the picker in
  `packages/app/src/ypaseo/scratch-workspace-picker.ts`. Upstream lines touched: the usual ones of a
  request (`messages.ts`, `daemon-client-core.ts`, `session.ts`, `websocket-server.ts`,
  `operation-permissions.ts`; feature `workspaceStarters`), `screens/new-workspace-screen.tsx`,
  `screens/new-workspace/form/index.tsx`, `hooks/use-agent-form-state.ts` (`applyProfileOnce`:
  settings that do not become the defaults) and `components/ui/combobox.tsx` (`page`: other content
  inside the same open sheet, because two sheets that swap close each other; `keepOpenOnSelect` may
  depend on the option). Browser test `packages/app/e2e/browser/ypaseo-workspace-starters.spec.ts`.
  `paseo://starter/<id>` opens the screen with that starter's list open:
  `packages/desktop/src/ypaseo-starter-link.ts`, `starter-link.tsx` in the app's folder above; upstream
  lines `packages/desktop/src/main.ts` (argv, `open-url`, `second-instance`), `daemon-manager.ts` and
  `packages/app/src/app/_layout.tsx`. A link must never start an item. Browser test
  `ypaseo-installer.spec.ts`.
  The chosen item names the workspace and its chat, and `workspaceTitleCommand` renames them later:
  `packages/server/src/ypaseo/starter-titles.ts`. The host recognizes the item by its folder and
  first message, so an older app works too, and keeps the titles it gave in the chat's metadata
  (`ypaseo.starter`). Upstream lines: `session.ts` (`handleWorkspaceCreation`, the first title in
  `createSessionAgent`, and no generated title for a workspace created with one) and `bootstrap.ts`.
  Test `starter-titles.e2e.test.ts`.
  Fork only; upstream not asked. Drop when upstream lets programs offer workspaces.
- **Defaults file.** [For installers](docs/ypaseo-defaults.md): `~/.config/ypaseo/defaults.json` sets
  whether modal keys start on, and skips setup. Electron main reads it for each window and hands
  it to the page through the preload. Code: `packages/desktop/src/ypaseo-defaults.ts`,
  `packages/app/src/ypaseo/defaults.ts`. Upstream lines touched: `additionalArguments` in `main.ts`,
  `preload.ts`, `packages/app/src/desktop/host.ts` and
  `packages/app/src/onboarding/internal/completion-storage.ts`. Browser test
  `ypaseo-installer.spec.ts`. Fork only; permanent while modal keys are on by default.
- **A Mac without Apple's developer tools.** `/usr/bin/git` and some 76 more are then one stub that
  opens a window offering to install the tools, and the workspace watchers start git all the time.
  The daemon asks `xcode-select -p` when it starts and, while the tools are missing, treats a stub
  as a program that is not installed (ENOENT); after a minute the next command asks again. Code:
  `packages/server/src/ypaseo/apple-tool-stubs.ts`. Upstream lines touched: `spawnProcess` and
  `execCommand` in `packages/server/src/utils/spawn.ts`, one line in `bootstrap.ts`, and the
  exemption in `.oxlintrc.json`. Commands run through a shell, in terminals and by agents are not
  covered. Upstream has the same fault; not reported yet. Drop when upstream handles it.
- **Codex pictures in the workspace.** A provider's `options` may hold
  `tools: { image_generation: { storage: "workspace" } }`, so that a chat whose sandbox cannot read
  `~/.codex/generated_images` finds the pictures it made. Codex takes it in a thread's config but
  refuses it as `-c`. One entry in `agent/providers/codex/options.ts`. Drop when upstream's schema
  has it.
- **Chat defaults per provider.** `agents.providers.<id>.chat` in config.json holds `chatDisplay` and
  `followReply` for the provider's chats. `createAgent` in `agent-manager.ts` writes them as the
  chat's labels, whoever starts it; what the request says wins, and chats that exist stay as they
  are. A provider that extends another follows its setting. Code: `packages/server/src/ypaseo/chat-defaults.ts`,
  `ProviderChatDefaultsSchema` in `provider-config.ts`, `chatLabels` in `agent/provider-registry.ts`.
  Fork only. Drop with chat display and follow a reply.
- **Provider modes.** [The setting and the Codex mode "As configured"](docs/ypaseo-provider-modes.md):
  `agents.providers.<id>.modes` names the only modes a host offers and runs, and `config` is a Codex
  mode that names no approval policy or sandbox. Codex threads keep what an earlier turn named, so
  the daemon asks Codex what its settings come to (an ephemeral thread) and puts the thread back
  with `thread/settings/update`. Code: `packages/server/src/ypaseo/provider-modes.ts` and
  `codex-config-mode.ts`. Upstream lines touched: `ProviderOverrideSchema` in
  `packages/protocol/src/provider-config.ts`; `agent/provider-registry.ts` (`offeredModes`, applied
  to the catalog and the client); `codex-app-server-agent.ts` (optional fields of
  `CodexModePreset`, `restoreConfiguredPermissions` after a resume, a mode switch and a rewind, no
  policy in turns); `codex-feature-definitions.ts` (`withoutPermissionOptions`).
  `agent/providers/codex-config-mode.local.e2e.test.ts` runs the real `codex` against a local fake
  model: run it after a Codex update. Fork only; upstream not asked. Drop when upstream has a Codex
  mode without overrides and a way to limit modes.
- **Test logins.** The tests that make GitHub repositories put the token into a remote's URL, where
  the process list and `.git/config` show it, and their daemons asked the login keychain, which put
  dialogs on the screen. They now sign in through `gh auth git-credential` alone
  (`githubLoginConfig` in `packages/server/src/server/test-utils/temp-github-repo.ts`). Upstream
  lines touched: `packages/app/e2e/support/helpers/github-fixtures.ts` and the `daemon-e2e` tests
  `checkout-ship`, `checkout-pr-merge` and `auto-archive-unrelated-github-merge.real`. When a merge
  brings a new `x-access-token` URL, change it too. Upstream has the same fault; not reported yet.
  Drop when upstream fixes it.
- **Read-only tools.** The MCP server marks the agent tools that change nothing as `readOnlyHint`,
  so Codex runs them without its approval check (one check took 27 s). The list and what is left
  out of it, with the reasons, is `packages/server/src/ypaseo/read-only-tools.ts`; test in
  `agent/tools/tool-registry.test.ts`. After a merge that changes a listed tool, read what it calls
  again. Upstream line touched: `agent/mcp-server.ts`. Fork only; upstream not asked. Drop when
  upstream marks its tools.
- **Preview and undo a rewind.** [Usage and recovery](docs/ypaseo-rewind-undo.md).
  The timeline stores the original session handle with each restorable
  retirement. The app and CLI use the daemon's preview and undo operations.
  Open the fork's `ypaseoRewindUndoSchema` after `timelineSchema` to leave
  upstream migration numbers free. An upstream PR would use a normal timeline migration.
  Proposed upstream in Discussion #14462. Drop when upstream confirms wider cuts and restores
  conversation rewinds with later messages intact.

- **Keep messages on rewind.** [Queue behavior and recovery](docs/ypaseo-rewind-undo.md#keep-messages-from-other-agents-and-automations).
  The optional `rewindKeep` host feature adds a per-rewind choice to the
  menu and confirmation dialog. The daemon keeps marked senders in
  `packages/server/src/ypaseo/rewind-keep.ts`. The timeline and message queue
  share a database so retirement and undo can update both atomically.
  Candidate for upstream. Drop when upstream offers the same choice and
  recovers queued copies across restart and undo.

- **Prompts sent during a rewind.** From the moment a rewind or an undo is
  requested, a new prompt waits for it to end and joins the conversation it
  leaves. Stop and reload wait too. Without this, a prompt could start in the
  old conversation and vanish from the chat and from the agent's memory. The
  gate is `packages/server/src/ypaseo/rewind-gate.ts`, called from
  `agent-manager.ts`. Tests: `agent/rewind/rewind-prompt-race.test.ts`.
  Upstream PR #14459. Drop when upstream makes prompts wait for a rewind.

- **Rewind across a queued batch.** Keep every prompt and the reply when the
  provider retains a batch. Recovery compares one provider ID per batch in
  `timeline/internal/agent-timeline.ts`. Upstream PR #14461. Drop when
  upstream handles batched prompts in rewind recovery and retirement.

- **Rewind a steered Codex message.** Keep the earlier part of a turn when Codex
  can replay it and Paseo can verify the result, including across compaction.
  If only an exact cut was confirmed, refuse a wider cut and report the available
  boundary. See [provider steering and rewind](docs/providers.md#direct). The preview
  hook lives in `agent-sdk-types.ts` and `provider-registry.ts`. Codex integration
  lives in `codex-app-server-agent.ts`, `codex/rewind.ts`, `codex/rewind-prefix.ts`
  and `codex/thread-history.ts`. Tests in `codex-app-server-agent.test.ts` and
  `codex/rewind.test.ts`. Upstream PR #14460, for issue #5612.
  Drop when upstream preserves steered history across rewind and resume.

- **Desktop crash diagnostics.** Electron writes lifecycle and memory samples
  to `main.log`, native V8 failure text to `chromium.log`, Node reports to
  `reports/`, and local native minidumps to the profile's `Crashpad/` directory.
  Daily cleanup applies a shared 30-day and 200 MB budget.
  See [Debugging crashes](packages/desktop/README.md#debugging-crashes) for
  paths and retention. Drop when upstream ships equivalent diagnostics.
- **Child agents copy a Fast speed only when asked.** `create_agent` and agent-created
  schedules copy the caller's provider options to a same-provider child; the daemon setting
  `daemon.childAgentSpeed` (`cheaper` by default, `copy`, `never`) now decides whether the
  speed (Codex `service_tier`, Claude `fast_mode`) comes along. `cheaper` copies only Normal
  and Flex. Code in `packages/server/src/server/agent/tools/paseo-tools.ts`, config in
  `persisted-config.ts`, `daemon-config-store.ts` and `@getpaseo/protocol` `provider-config.ts`;
  docs in `docs/data-model.md`. Upstream PR #14351; drop when merged.
- **Update agents to latest models.** [Bulk upgrades](docs/ypaseo-model-upgrade.md)
  use each host's catalog and keep closed agents asleep. Code under
  `src/ypaseo/model-upgrade` in the server and app, with protocol, client and CLI
  entry points. No upstream proposal yet. Drop when upstream supports family
  selection, saved profiles and schedules without waking closed agents.
- **Opus 5.6 and Sonnet 5.6 in the Claude model list.** Taken from upstream PR #14371
  (closed unmerged; upstream wants model discovery, discussion #9231). Adds
  `claude-opus-5-6` (the new default) and `claude-sonnet-5-6`, both gated on Claude Code
  2.1.354, and moves Opus 5.5 and Sonnet 5.5 under Previous release. Code in
  `packages/server/src/server/agent/providers/claude/model-manifest.ts`. Drop when upstream
  lists both models.
- **Provider login from Paseo.** When a provider's login on a host expires,
  the daemon runs the provider's own login (`claude auth login`, `codex login
--device-auth`, `agy acp --login` for the built-in Antigravity plugin) with
  the same command and environment its agents use, and the app (a Log in
  callout and a Settings button) or `paseo provider login <provider>` relays
  the sign-in link and the code. On macOS this is the way to log in remotely:
  a login over SSH cannot reach the locked keychain and lands in a file the
  daemon's agents never read. Server:
  `packages/server/src/server/agent/provider-login/`; app:
  `packages/app/src/provider-login/`; requests `provider.login.*` behind the
  `providerLogin` feature, owner access only. Login errors are recognized by
  their text (Claude, Codex refresh failures, agy), so custom providers that
  extend one get the callout too. The callout shows only when the provider
  reports a login (`canLogin` in its installation), so a custom ACP provider
  that runs agy (such as `agy-acp`) shows its plain error: it has no login of
  its own yet. Antigravity and Codex support came from fork PR #1. Upstream PR
  #11807 (Discussion #11804) now does this on upstream's own sign-in system
  (#13418), without the parts listed here. When `ypaseo` merges a tag that has
  #13418, port that branch (`provider-login`) and drop this version. Merge conflicts are likely in `protocol/src/messages.ts`, the
  i18n resource files, the `session.ts` dispatch and `provider-detail.tsx`.
- **Desktop event subscriptions.** The preload shares one IPC listener per
  channel across mounted workspace subscribers and removes it when the last
  subscriber leaves. Drop when upstream bounds the same listener fan-out.

- **Background visibility for CLI runs.** `packages/cli/src/commands/agent/run.ts`
  adds `--background` and `--no-background` for agent visibility. Use
  `--no-wait` to return immediately. Upstream:
  https://github.com/getpaseo/paseo/pull/10239. Drop when it (or an
  equivalent CLI visibility control) ships.
- **YPaseo app variant (Android).** `app.config.js`, `scripts/build-apk.mjs`,
  `packages/app/src/utils/app-version.ts`.
  Separate application id, own Firebase and Expo project, own version shown in
  About. Permanent while this fork exists.
- **YPaseo desktop variant.** `packages/desktop/electron-builder.ypaseo.yml`,
  `packages/desktop/src/ypaseo.ts`, hooks in `packages/desktop/src/main.ts`
  and `packages/desktop/src/features/auto-updater.ts`, the config override in
  `packages/desktop/package.json`, and the app name in
  `packages/desktop/scripts/after-pack.js` (it pruned only `Paseo.app`).
  `packages/desktop/scripts/ypaseo-after-pack.js` runs that one and then makes the bundled `paseo`
  command find YPaseo's helper app and writes the Y version into `Info.plist`. Own
  app id, name and icon; shares the official app's settings folder; upstream
  auto-update off; signed with the certificate named by `CSC_NAME` when set,
  ad hoc otherwise. Permanent while this fork exists.
- **Android dictation recovers from a silent Bluetooth microphone.** The Android
  audio engine waits for the headset route and switches to the phone mic if
  the route fails or returns only zero samples. The app keeps the dictation
  running and shows a notice. `AudioEngine` logs the route and PCM statistics.
  The silence check is a 2 s wall-clock timer, so a stalled link that delivers
  no samples also falls back, and the app then uses the built-in mic for that
  headset until it disconnects. Headset dictation plays silence on the call route
  for the whole capture (`SilentVoicePlayback`), because some headsets send only
  zeros while nothing plays. Settings > About > Diagnostics > Test headset
  microphone (`packages/app/src/ypaseo/headset-mic-test/`, native `HeadsetMicTest.kt`)
  records 2.5 s with each of seven route and source variants and logs what each heard.
  Evidence and the test results: `docs/ypaseo-android-headset-dictation.md`.
  Settings > Voice > Dictation > Microphone offers a device-local override
  that uses the built-in microphone without taking playback focus.
  Upstream draft on branch `android-bt-dictation`. Drop the recovery and
  the picker as upstream ships equivalent behavior.
- **Empty dictation results explain themselves and can be retried.**
  `packages/app/src/hooks/use-dictation*`. Upstream PR #8327, which maintainers
  carried into #8355 (issue #8339) with a reworded notice; drop when #8355 merges.
- **Dictation recorder grays out on silence.** `packages/app/src/dictation/pcm-level.ts`,
  `silence-monitor.ts` (the hold timer, behind an injected clock) and the recorder UI.
  The recorder shows as soon as dictation is started and stays gray until the first sound, which
  the web source reports as it comes (`onPeak`), not once its segment of a second is full.
  Upstream PR #8328; drop when merged.
- **Web and desktop recordings open the microphone faster.** `hooks/use-dictation-audio-source.web.ts`:
  the audio context has no output device (`sinkId: none`) and starts before the microphone. With an
  output it waited for a Bluetooth headset, which was just changing over to its microphone. That
  change itself (about 0.4 s on macOS) remains. Fork only; drop when upstream captures without an
  output.
- **The microphone can stay open between recordings.** `packages/app/src/ypaseo/mic-hold/`: `hold.ts`
  decides, `microphone.web.ts` is the browser's side, and `hooks/use-dictation-audio-source.web.ts`
  takes a copy of the held stream and hands one over before it closes its own. Opening a Bluetooth
  headset's microphone means changing the headset over, which takes its time at every recording. Off by
  default (Settings > Voice > Dictation); the commands `microphone-hold`, `microphone-release` and
  `microphone-hold-after-recording-toggle` are in the command center and M-x. It ends by itself after
  the chosen minutes (10), by the clock, so also after the computer slept, and moves to a headset that
  connects. Web and desktop only: on a phone it would hold the audio focus. Fork only.
- **The recorder's notice replaces its meter and time.** `components/dictation-controls.tsx`: both
  did not fit, and the notice was cut off. Fork only; drop when upstream's bar fits them.
- **Recent dictations kept for retry.** `packages/app/src/dictation/recordings/`,
  Settings > Voice. Loads are validated, audio and metadata are saved together (an
  interrupted save is removed on the next open), operations run one at a time, a failed
  save shows a notice and is retried, and the list stays visible while the host is
  offline. Upstream PR #8329, waiting on a maintainer decision about retention
  (overlaps issue #9036); drop when merged. Upstream's version is ported to #8355's
  empty reasons (`no-audio`, `no-transcript`); the fork keeps the older three. The command
  "Recent dictations" (M-x, `SPC i r`, the command center) shows the list over the chat
  (`src/ypaseo/recent-dictations.tsx`), to copy a recording and paste it there. Fork only.
- **A failed dictation stays in the message.** It leaves the mark `[voice KEY 0:12, failed]` where its
  words would have gone, and under the text a pill with the reason, "Try again" (the words take the
  mark's place) and a button to remove it. The mark is part of the draft, so it survives a restart;
  it is edited as one piece, and sending asks before it leaves one out. The audio is the entry under
  "Recent dictations". `packages/app/src/ypaseo/failed-dictation/`; upstream lines touched:
  `hooks/use-dictation*.ts` (`onFailedRecording`), `dictation/recordings/keeper.ts` (`savedId`) and
  `composer/input/input.tsx`. An empty result still shows in the recorder. Browser test
  `ypaseo-failed-dictation.spec.ts`. Fork only; upstream not asked. Drop when upstream keeps a failed
  dictation in the draft.
- **Text put into the box by the app grows it on Android.** Android measures a text input again only
  when it is rendered with the new text, and a replacement (`replaceText`: a retried dictation,
  for example) sends no change event, so the box kept its old height and hid the words. One added
  render in `packages/app/src/components/ui/text-input/text-input.native.tsx`, tested in
  `text-input.native.test.tsx`. Upstream has the same gap; not reported yet. Drop when fixed there.
- **No "Set up worktree scripts" callout.** `packages/app/src/ypaseo/` (`local-changes.ts`,
  `worktree-setup-callout-source.tsx`), imported by `packages/app/src/app/_layout.tsx`.
  Upstream Discussion #9197 (and issue #9192, which makes it recur); drop when
  upstream offers a global dismissal.
- **Alt+Up / Alt+Down jump to the previous / next prompt.**
  `packages/app/src/ypaseo/prompt-navigation*.ts` (web and desktop; a no-op on
  native), called from `packages/app/src/agent-stream/view.tsx`. Works when the
  focus is not in a text field. A key sent before the transcript has scrolled to the
  last jump's prompt goes on from that prompt, so evil's counts and held keys step
  once per key; each handled key records whether it moved or hit an end, for evil's
  `J`/`K`. Upstream Discussion #9198; drop when upstream ships prompt navigation keys.
- **Files pasted in the desktop app are attached.** A PDF or other non-image file copied in
  Finder used to paste only its name. Upstream PR #13801 (sheng143998), adopted without its
  newer test providers: `collectNonImageFilesFromClipboardData` in
  `utils/image-attachments-from-files.ts`, called by the rich prompt editor before
  the paste reaches `composer/input/input.tsx`. A copied
  folder still pastes its name (upstream #11177). Drop when upstream closes #13780.
- **Up in an empty composer edits the newest queued message.**
  `packages/app/src/composer/edit-newest-queued.ts` (the newest message the user queued, taken
  back through upstream's queue Edit action `editQueuedMessage`), `composer/recall.ts` and the
  composer's key handler in `packages/app/src/composer/index.tsx`. Upstream PR #9202 (Discussion #9201);
  drop when merged.
- **Desktop About shows how YPaseo updates.** `packages/app/src/ypaseo/desktop-update-row.tsx`,
  chosen in `packages/app/src/screens/settings-screen.tsx`. Replaces upstream's
  release channel and "Check for updates" rows, which do nothing in YPaseo (its
  updater is off) and whose channel setting is shared with the official app.
  Permanent while this fork exists.
- **A Claude turn that ends with a steer still queued finishes after Claude answers it.**
  `packages/server/src/server/agent/providers/claude/agent.ts` (`heldTurnCompletion`, held while
  `unstartedMessages` holds a steer), tests in `providers/claude/agent.test.ts` and
  `daemon-e2e/claude-steer-during-compaction.real.e2e.test.ts`. With upstream #10028 Claude
  Code queues a steer sent during a manual `/compact`, ends the `/compact` turn first and
  answers the steer in a turn of its own. The session now holds a turn's completion while a
  steer it accepted has not started, so status, `paseo wait` and finish notifications fire
  once, after the reply. The same covers a steer that lands while Claude writes its final
  reply. Bounded: a held completion is reported when Claude cancels the steer, or after 15 s
  (logged) if Claude never starts it. Daemon code. Offered upstream on #6806; drop when
  upstream fixes it.
- **[Schedules without tools](docs/ypaseo-no-tools-schedules.md).** The daemon can feed a page
  to Claude or an explicitly configured text-only ACP provider and send a validated answer to a
  fixed command. The session keeps its restrictions when reopened. The app and CLI share command
  quoting in `packages/protocol/src/ypaseo/command-line.ts`. The app shows a No tools badge and
  sends only the fields you edit. See `packages/app/src/ypaseo/no-tools-schedules/`,
  `packages/server/src/ypaseo/no-tools/` and `packages/cli/src/ypaseo/no-tools.ts`. Local to this
  fork. Drop when upstream offers equivalent editing, enforces isolation through restarts and
  protects command inputs on every MCP write.
- **A scheduled prompt waits for its busy agent.** Upstream fails a due run whose target agent is
  working ("already has an active run"), and that failure counts against `maxRuns`, so a one-shot
  heartbeat was lost. Here `tick()` in `packages/server/src/server/schedule/service.ts` leaves the
  run due (`waitingSince` on the stored schedule) and sends it once when the agent is idle; it
  never steers or interrupts, and slots missed meanwhile share that one run. The wait survives a
  daemon restart. A wait that ends in expiry or an archived agent is recorded as a failed run, and
  summaries carry `lastRunError`, which `paseo schedule ls` and the Schedules page show. Drop this
  when upstream does the same.
- **A scheduled run that finishes sends no phone push.** `packages/server/src/server/ypaseo/scheduled-push.ts`,
  hooked into `broadcastAgentAttention` in `packages/server/src/server/websocket-server.ts`.
  Permission and error pushes still go out. Daemon code. Replaces the bundle patch
  `setup/patches/paseo/disable-scheduled-push-notifs.zsh` in the scripts repository.
  Upstream Discussion #3948; drop when upstream offers a way to mute these.
- **A Luna agent continues on Luna Reserve when ordinary Codex usage runs out.**
  `packages/server/src/server/agent/providers/codex/luna-reserve.ts`, called from
  `providers/codex-app-server-agent.ts` (turn completion, turn start, turn parameters).
  Only an agent on the reserve's own model moves; it goes back once the backend allows
  ordinary usage again. Daemon code. Upstream PR #9299 (Discussion #4624, issue #4773;
  root cause openai/codex#45132); drop when merged, or when upstream supports the reserve
  another way.
- **The tab strip lists every agent and terminal in the workspace.**
  `packages/app/src/ypaseo/workspace-activity*.ts(x)`, rendered by
  `packages/app/src/screens/workspace/workspace-desktop-tabs-row.tsx` beside the pane
  actions (main panes only). Running items first, then by last activity, including agents
  with no tab (such as those another agent launched); the focused tab is checked, and
  choosing an item opens or focuses its tab. Browser test
  `packages/app/e2e/browser/ypaseo-workspace-activity-menu.spec.ts`. Upstream Discussion
  #9062 (a plugin panel asking for the same navigation); drop when upstream ships a
  workspace list of agents and terminals.
- **A typed file path offers its directory in Add project's Existing tab.**
  `packages/app/src/add-project-flow/typed-file-path.ts` and `existing-tab.tsx`,
  with options in `packages/app/src/components/project-picker-options.ts`.
  The exact daemon lookup (`matchMode: "exact"` in
  `packages/server/src/utils/directory-suggestions.ts`, feature
  `directorySuggestionsExactMatch`) confirms a file before offering its parent. It looks up the
  typed name exactly as sent and follows a symlink to a file anywhere.
  Upstream PR #9619 (Discussion #9601); drop when merged or equivalent behavior ships.
- **Cmd+N starts in a scratch workspace (a new git repository).**
  `packages/app/src/ypaseo/scratch-workspace*.ts(x)`, called from
  `packages/app/src/screens/new-workspace-screen.tsx` (in place of the project picker hook,
  and around the chat and terminal submit handlers) and from
  `packages/app/src/screens/new-workspace/form/index.tsx` (the picker row and the trigger
  icon); `NEW_WORKSPACE_STARTS_IN_SCRATCH` in `packages/app/src/ypaseo/local-changes.ts`,
  read by `hooks/use-global-new-workspace-action.ts` and
  `components/sidebar/sidebar-nav-rows.tsx`; daemon side
  `packages/server/src/server/ypaseo/scratch-project-directory.ts`, wrapped around
  `createProjectDirectory` in `session.ts`. Cmd+N and the sidebar's New workspace no longer
  pass the active project, and the picker then selects "Scratch workspace": the first row,
  with a flask icon, the subtitle "New git repository in ~/tmp/paseo-workspaces" and a
  separator before the projects; the trigger shows the same icon. The first message creates
  `~/tmp/paseo-workspaces/<noun-verb-adverb>` on the host, runs `git init` with one empty
  commit, registers it and continues as a Local workspace there. A project's own
  new-workspace button and New worktree still preselect that project. The `git init` is
  daemon code: a daemon without it makes a plain directory, and fails when the scratch root
  does not exist. Browser test `packages/app/e2e/browser/ypaseo-scratch-workspace.spec.ts`.
  Upstream browser specs that expect Cmd+N or the sidebar button to preselect the active
  project (`new-workspace-preselect.spec.ts`, the first test of `new-workspace-entry.spec.ts`)
  fail on this branch by design and are left unedited.
  Upstream Discussion #9623; drop when upstream ships a default scratch project for new
  workspaces.
- **A finished subagent in its own workspace does not ask for review.**
  `packages/server/src/server/ypaseo/subagent-attention.ts`, called from
  `applyAgentBucketContributions` in `packages/server/src/server/workspace-directory.ts`, and its
  app twin `packages/app/src/ypaseo/subagent-attention.ts`, called from
  `packages/app/src/utils/workspace-agent-activity.ts` (a workspace the daemon reports as done
  takes its newest root agent's bucket in the app, so both sides need the rule). While the
  parent is unarchived, a child's plain finished mark leaves its workspace in Done instead of
  Ready to review; permission and error marks still count, and the agent keeps its mark. Daemon
  code for the half that sets the bucket. Upstream Discussion #4495 (comment); drop when upstream
  stops cross-workspace subagents from flooding Ready to review.
- **"Mark all as read" on the sidebar's Ready to review group.**
  `packages/app/src/ypaseo/mark-all-read.ts` and `status-group-actions.tsx`, rendered by
  `SidebarSectionView` and `SidebarHeader` under `packages/app/src/components/sidebar/workspaces/internal/`. A
  hover-revealed button (always shown on touch layouts) that sends one `workspace.clear_attention`
  request per host with all of the group's workspaces, the request a row's own Mark as read uses.
  Browser test `packages/app/e2e/browser/ypaseo-ready-to-review.spec.ts`, which also covers the
  finished-subagent entry above. Upstream Discussion #4495 (comment); drop when upstream ships
  a bulk mark-as-read.
- **ACP thinking probe, and a recorded model that follows thinking changes.**
  `packages/server/src/server/agent/providers/acp-agent.ts` (with `acp-options.ts`, tests in
  `acp-agent.test.ts`, and `test-utils/fake-acp-agent.mjs`). Sits on upstream #9717 (v0.16.0,
  which merged doskoi's #9616 for issue #9646): a model with its own `_meta` reasoning levels
  shows those, and any other model gets the session's levels. Two upstream PRs carried as
  cherry-picks on top: an opt-in `probeModelThinking` provider option that switches the catalog
  probe session through each model that got the session's levels and reads its own
  `thought_level` choices and default, for agents such as `agy acp` that publish no per-model
  metadata (set `"options": {"probeModelThinking": true}` on the provider; the resolver context
  gains `sessionModels` so the probe can see each model's `_meta`); and a fix that records
  `<model>-<level>` after a thinking change, a model change or a `config_option_update` when the
  agent lists that id. Daemon code. Upstream PRs #9682 (written on #9616; needs rebasing on
  #9717) and #9683, both linked from issue #9646. On an upstream merge, a conflict in
  `fake-acp-agent.mjs` is resolved by taking upstream's file and reapplying the
  `models`/`modelLevels` scenario. Drop each part when upstream merges it.
- **Pin and unpin the open workspace from the workspace header's ⋯ menu.**
  `packages/app/src/hooks/use-workspace-pin-toggle.ts` (shared with
  `hooks/use-global-workspace-pin-action.ts`, which now calls it), the item in
  `packages/app/src/screens/workspace/workspace-header-menu.tsx`, wired in `workspace-screen.tsx`;
  carries the upstream PR's `workspace.header.actions.pin`/`unpin` strings in every locale so it
  merges cleanly. Browser test `packages/app/e2e/browser/workspace-header-pin.spec.ts` (the
  JSDOM unit test was dropped after the upstream review, which forbids JSDOM component tests). Upstream PR #9697 (branch
  `workspace-header-pin`; related Discussion #8644); drop when upstream merges it.
- **Shared pinned workspace order.** Sort keys follow each workspace across clients and put pins
  from different hosts in the same order. The daemon converts existing host ranks on load.
  Unpinning keeps the key, so pinning again restores the place (the fork only; #10204 puts it on
  top). Archiving still clears it.
  Upstream [#10204](https://github.com/getpaseo/paseo/pull/10204). Drop the shared implementation
  when it merges and keep the fork migration while earlier YPaseo data can still be opened.
- **Workspace tabs follow the host across clients.** The daemon shares open
  tabs, their order, and agent visibility through workspace updates. In host
  settings under Workspaces, Sync workspace splits offers Off (the default), Desktops only, or
  All devices. Older hosts keep the local layout. Plugin tabs keep their workspace or agent
  context on the wire. The client skips unfamiliar tab kinds and plugin contexts in received
  layouts, warns once per client, and uses the existing unavailable panel when a plugin
  cannot supply its view. Filtering affects only the received copy. A pane that contains only the
  launcher opens the first tab it receives from another client. Viewers receive the shared
  layout, offline edits replay when the workspace reconnects, and a remotely closed file
  stays open locally while its editor has unsaved changes. A failed tab request no longer stops
  later edits from syncing: the app retries with backoff, resends opens and closes, and never
  resends a move. Proposed upstream in PR
  #10420 (Discussion #10419). Related work is in issue #5886 and PR #5887.
- **Use zod-aot 0.21.8 for protocol validation.** Carries the generator cleanup
  and loose session tags from upstream PR #10296. This release includes the
  fixes for nested discriminated unions and both former local compiler patches.
  Drop the fork's dependency update when upstream carries equivalent generation
  and envelope handling. See [Protocol Validation](docs/protocol-validation.md).
- **Queued messages get their own turns, and steers leave the queue alone (queue-own-turn).**
  On upstream's durable queue: `agent-messages/delivery.ts` (`releaseAlone`, `batchablePrefix`,
  `urgentWithPrefix`, the idle path of `advance`), `guidance.ts`, and a `batchable` flag on every
  message (`store.ts`, `internal/queue-state.ts`, `internal/sqlite-store.ts`). The column comes
  from the fork's own schema module `ypaseo_agent_message_queue_batchable`, registered after
  upstream's in `bootstrap.ts`, so upstream's migration numbers stay free; rows saved before it
  read as batchable when they came from an agent and were not urgent. A person's batchable steer
  or interrupt goes through the queue (`session.ts`). Send now releases its message alone
  (Settled "Send now"): `promoteInQueue` and the SQLite `promote` mark only the target, and
  `releaseAlone` sends a promoted message even on an idle agent and holds the queue again after
  it when everything left was held. Surface: protocol `batchable` and
  `features.agentQueueBatchable`, the client's `QUEUE_BATCHABLE_UNSUPPORTED`, CLI
  `paseo send --batchable/--no-batchable`, the agent-scoped MCP `batchable`, and
  `docs/agent-lifecycle.md`. Tests `delivery.test.ts`, `durability.test.ts`,
  `store-contract.test.ts`, `mcp-server.test.ts`, CLI `send.test.ts`, `daemon-client.test.ts`.
  The fork's migration adds the column only when `PRAGMA table_info` does not list it yet, so a
  database a later upstream already altered still opens (`store-contract.test.ts`). Upstream PR
  #11630; drop when it merges. The reverse case cannot be fixed from here: a fork database already
  has the column, so upstream's own `ADD COLUMN batchable` would fail on it with "duplicate column
  name". When upstream ships the column, in that merge: make upstream's migration skip an existing
  column the same way (a one-line fork guard, or ask upstream to write it so), check that its
  column type and meaning match ours (0/1, null for rows saved before it), keep the fork's module
  registered so its recorded version stays known, and test opening a database the fork migrated.
- **Queues in the CLI and MCP, and Stop that shows what it held (queue-cli-view).**
  `paseo agent queue ls|cancel|send-now|resume` (`packages/cli/src/commands/agent/queue.ts`),
  held messages and the resume command after `paseo stop` (`stop.ts`) and MCP `cancel_agent`,
  the queue in `paseo inspect` (`Queue` in `--json`) and `get_agent_status` (`queue`), MCP
  `resume_agent_queue` (with its timeline label in the protocol's tool catalog), delivery
  `resume()` built on upstream's `clearHeld`, `features.agentQueueResume`,
  `protocol/src/agent-queue.ts` and `agent-messages/queue-presentation.ts`. Tests
  `daemon-e2e/cli-agent-queue.e2e.test.ts`, `durability.test.ts`. Upstream PR #11616; drop when
  it merges.
- **Batches in the queue, and editing it (queue-batch-ui).** Gather and Send now taking its
  batch: `agent-messages/delivery.ts` (`planEntryOf`, `plannedTurnOf`, `withRiders`, the idle
  path of `advance`), from the shared delivery plan
  `packages/protocol/src/ypaseo/agent-queue-plan.ts` (`planQueueDelivery`, `moveInQueue`).
  Editing: `agent.queue.edit.request` (`protocol/src/ypaseo/agent-queue-edit.ts`, set
  `batchable` or move a message or its batch) behind `features.agentQueueEdit`, handled in
  `server/session/ypaseo-agent-queue-edit.ts`; delivery `setBatchable` and `move` run between
  queue steps; the stores' `setBatchable` and `reorder` live in
  `agent-messages/internal/ypaseo-queue-edits.ts` (reorder permutes the seqs the messages
  hold). Queue items carry `batchable` and `sessionMode`; `summarizeAgentQueue` lists delivery
  order with each message's turn. CLI `paseo agent queue batchable|move` and a TURN column;
  MCP `edit_agent_queue`; client `editAgentQueueItem`. App: `packages/app/src/ypaseo/queue-batch/`
  (grouping, frame and row controls, optimistic edit) wired into `composer/queue/track.tsx` and
  the queue model's `edit`. Its strings use `t()` with English defaults and no locale entries.
  Docs `public-docs/cli.md`, `docs/agent-lifecycle.md`, `skills/paseo/SKILL.md`. Tests
  `agent-queue-plan.test.ts`, `durability.test.ts`, `internal/ypaseo-queue-edits.test.ts`,
  app `queue-batch/plan-view.test.ts`, browser `e2e/browser/ypaseo-queue-batch.spec.ts`. Not
  proposed upstream (it builds on #11630, which upstream has not taken); drop with
  queue-own-turn.
- **A prompt's mode change and its turn start are one step (atomic-mode-start).**
  `agent-manager.ts` reserves the foreground run before applying a prompt's session mode and
  tracks the running turn's mode (`activeTurnModeId`, `getActiveTurnMode`); OpenCode v1 restores
  its configured default when startup fails (`providers/opencode-agent.ts`,
  `provider-registry.ts`, `agent-sdk-types.ts`). A steer that asks for another mode is rejected
  (`AgentSteerModeError`, `assertSteerMode` in `agent-prompt.ts`): at enqueue, when its queue step
  runs, and when the provider refuses it (`delivery.ts`), and the sender gets the error (MCP,
  CLI `paseo send --mode`, connected hosts). On the own-turn queue a steer leaves riders in
  another mode queued, and Send now in another mode starts a new turn as upstream's fallback did.
  Fix found while porting: only a replacement's own canceled start clears `pendingReplacement`.
  Tests `agent-manager.test.ts`, `delivery.test.ts`, `session.test.ts`, `mcp-server.test.ts`,
  `opencode-agent.full-access.test.ts`, CLI `send.test.ts`. Upstream PR #11638; drop when it
  merges.
- **`paseo daemon status --json` lists the host's capability flags.** `serverInfoFields` in
  `packages/cli/src/commands/daemon/status.ts` adds `server_info.features` to the status as
  `features`, so a script can check a capability (for example `features.agentQueueResume`)
  before using it; the human output leaves it out. Test `daemon/status.test.ts`. Fork commit
  1f75a6720, reapplied on v0.19.2. Drop when upstream prints the flags.
- **Queue by default; steer for what the recipient must see now.** `resolveSendBehavior` in
  `packages/cli/src/commands/agent/send.ts` (tests in `send.test.ts`): without `--behavior` the
  CLI uses `$PASEO_SEND_BEHAVIOR` when set (`interrupt`, `steer` or `queue`; any other value is
  an error and nothing is sent), else sends no behavior for an agent caller and `steer` for a
  person. Upstream steers an agent's send and interrupts a person's; an interrupt during a
  Claude tool call makes Claude Code tell the agent its tool call was rejected and to stop. In
  the daemon an agent's send without a behavior is queued (`agentSenderBehavior` in
  `session.ts`, the agent-scoped MCP default in `tools/paseo-tools.ts`), and finish
  notifications are queued (`agent-subscriptions/index.ts`), so they never enter a running
  turn. The client advertises `agent_active_turn_behaviors`, so an agent's explicit steer joins
  the running turn. The `--behavior` and MCP help, `public-docs/cli.md`, `cli.zh-CN.md`,
  `docs/agent-lifecycle.md`, `docs/glossary.md` and `skills/paseo/SKILL.md` say so.
  Permanent while this fork exists.
- **Per-agent message delivery.** The agent tab menu, command centre and
  M-x `message-delivery` open the same sheet. A mail icon appears beside agent
  controls for overrides. Gate these on `server_info.features.messageDelivery`.
  Preserve the recipient label and Codex option across forks and rewinds.
  Children start with their own defaults. Codex ignores a turn override and
  a resume while subscribed. Unsubscribing loses background terminals, so
  defer until idle with no background work. See [the CLI guide](public-docs/cli.md#message-delivery)
  and [the lifecycle notes](docs/agent-lifecycle.md). Fork only. Drop when
  upstream supports both settings and live changes.
- **Chat display per agent, Full by default.** `chatDisplay` is `full` for new installs, and a stored
  `collapseTurns` becomes `full` once, since the old default was written to storage
  (`hooks/use-settings/storage.ts`, `migrations.ts`). An agent's own choice is the label
  `ypaseo.chat-display`, read by `useChatDisplay` in `agent-stream/view.tsx`, so it needs no host
  feature. Set it from the tab menu, the command centre, M-x `chat-display` (`, v`), the CLI's
  `--chat-display`, or `chatDisplay` in the MCP tools `create_agent` and `update_agent`. The tab
  menu's sheets of one agent's settings, this and message delivery, are listed in
  `packages/app/src/ypaseo/agent-sheet-target.ts`. Upstream specs that seed `collapseTurns` rely on
  the migration marker set in `e2e/support/fixtures.ts`. See [the CLI guide](public-docs/cli.md#chat-display).
  Fork only. Drop when upstream has a display setting per chat.
- **Follow a reply.** A chat that stands at its end can stop moving once a reply's first line is at the
  top. The agent's label `ypaseo.follow-reply` holds `end` (as upstream, the default), `start` or
  `start-below-mine`; `docs/ypaseo-follow-reply.md` has the rule, the ways to set it and how it works.
  The code is in `packages/app/src/ypaseo/follow-reply/`. Seams: `stopAtReply` and `markReplySeen` in
  both `agent-stream/strategy-*.tsx`, `useFollowReply` in `view.tsx`, `isReplyStart` in the reading
  place, `stopsAtReply` in `native-end-pin.tsx` with `stopAtReply` in `PaseoScrollView.java` (Android
  only; iOS corrects from JS). The last row seen in each chat is kept on the device, by the same
  `place-store.ts` as reading places. A request that waits below puts a dot on the round button
  (`request-below.tsx`). Fork only. Drop when upstream has such a setting.
- **Old recordings become text.** Codex keeps 64 MiB of decoded sound per chat, 23 min 18 s, then
  drops the oldest recordings at nearly every message (`core/src/compact_audio.rs`) and leaves nothing in
  their place. At the start of a turn, `packages/server/src/ypaseo/old-recordings/` counts the chat's sound
  from its rollout file, with the message that is about to go out. Within 30 seconds of the limit it moves the chat to a new thread in which all but the newest
  recordings are their transcripts: `swap.ts` forks the thread the chat came from before its first turn
  and adds the rewritten items with `thread/inject_items`, as a rewind inside a turn does. The new thread
  is kept as a rewind prefix with `whole: true`, so later rewinds and reads find the old turns. A chat
  that cannot be moved goes on as it is, with a warning in the log. A swap is only possible between turns,
  so a steer whose sound would cross the limit waits for the turn to end (`soundFits`, `AgentSoundFullError`).
  That holds for a person's own send too: `sendDirect` queues it and the app shows it as queued.
  The chat gets a `notification` item, in a turn of its own, that says what became text, and the context meter shows the sound as
  an inner ring and two lines (`usage.audioSeconds`, `packages/app/src/ypaseo/sound-meter/`). How much stays sound is
  `ypaseo.hear-last`, an agent label or workspace metadata: minutes, or `all` for no change; 7 when
  unset (`packages/protocol/src/ypaseo/old-recordings.ts`). It is set in the compaction sheets, with
  `--hear-last` and `hearLast`. Gate: `server_info.features.compactionLimits.hearLast`. Seams:
  `writeOutOldRecordings` in `agent-manager.ts` and `codex-app-server-agent.ts`. After a Codex update,
  check the limit in its source and that `thread/inject_items` still takes `input_audio`. Fork only. Drop
  when Codex keeps the text of what it drops and trims in larger steps.
- **Comments on images.** On an open image of a chat or of the message box, a press on a spot puts a
  numbered mark there, and a panel takes what is said about it, typed or dictated; a button in the
  corner comments on the whole image. Each change goes into the message box at once
  (`useChatCommentTarget`, `useMessageCommentTarget`): an image of the chat joins the next message with
  its first comment and leaves with its last. `comments` travels on the attachment
  (`packages/protocol/src/ypaseo/image-comments.ts`, `UploadedImageSchema`, `UploadedFileAttachmentSchema`),
  so it survives drafts and the queue. Before the image reaches the model,
  `packages/server/src/ypaseo/image-comments/` draws the numbered rings on a copy, and a text block right
  after that image says what belongs to which number (`prompt-attachments.ts`). The app's part is
  `packages/app/src/ypaseo/image-comments/`, opened from `attachment-lightbox.tsx`;
  `zoomable-viewport/` got presses on the content, an overlay, and places that keep their size
  (`unscaled*.tsx`). Gate: `server_info.features.imageComments`; without it the image only opens, and a
  message with comments is refused, not sent without them. Not for images in file panels. Fork only.
  Drop when upstream has comments on images.
- **Compaction limits per agent, profile and workspace.** Two numbers, `compactAt` (the program compacts
  there at the latest) and the optional `compactAfterReply` (the daemon sends `/compact` once a reply
  has rested for a minute). `packages/protocol/src/ypaseo/compaction.ts` holds where they are kept and
  which one wins: agent labels `ypaseo.compact-at` and `ypaseo.compact-after-reply`, then workspace
  metadata `ypaseo.compaction` (per program, then for all). A profile's `compactAt` and
  `compactAfterReply` become the new agent's labels. The daemon side is `packages/server/src/ypaseo/compaction/`:
  `agents.ts` resolves the number at the start of each turn, `session.ts` hands it to the program,
  `after-reply.ts` decides when to compact after a reply, and `connect.ts` wires them in `bootstrap.ts`.
  Claude Code reads the number (`settings.autoCompactWindow`, 33,000 above where it compacts) only when its
  process starts, so a change replaces the process before the next turn; Codex reads
  `model_auto_compact_token_limit` only when a thread is resumed, so a change goes through
  `applyDeliveryChange` with message delivery. Both wait for background work. A compaction Paseo starts is
  quiet (`runQuietly`): no notification, no finish notice, no change to what is unread. The context meter
  is measured against the limit. `claude-window.ts`, which reads Claude Code's own window, comes from
  upstream PR #9685 by KronixDev. The app's sheets are in `packages/app/src/ypaseo/compaction/`, opened from
  the tab menu, the workspace menu, the command centre and M-x `compaction` (`, c`) and
  `workspace-compaction` (`SPC d c`). Gate: `server_info.features.compactionLimits`. After a Claude Code or
  Codex update, check that both still read the number then. See [the CLI guide](public-docs/cli.md#compaction-limits).
  Fork only: upstream closed the request (#12933). Drop when upstream sets both per chat.
- **An agent's default send behaviour is a daemon setting.** `agents.defaultSendBehavior` in
  `$PASEO_HOME/config.json` (`queue`, the default, `steer` or `interrupt`) decides what an agent's
  send does when neither side specifies it. `packages/server/src/server/ypaseo/send-default.ts` reads and
  validates it (an invalid value warns once and is `queue`) and resolves explicit > recipient > daemon >
  `queue`. Upstream files: the schema key in `persisted-config.ts` (a string, so a bad value
  cannot stop the daemon); `DaemonConfigStore.agentSendDefault()` reads the last loaded or
  reloaded config, and the key is listed as reloadable (`daemon-config-store.ts`); the getter is
  passed to sessions (`websocket-server.ts`, used by `agentSenderBehavior` in `session.ts`) and
  to the agent-scoped MCP tool (`bootstrap.ts`, `tools/paseo-tools.ts`). Finish notices resolve
  the same way (`finishNoticeBehavior` in `agent-subscriptions/index.ts`, wired in `bootstrap.ts`);
  change-request updates keep their own `queue`. The published config schema
  (`packages/website/public/schemas/paseo.config.v1.json`) is regenerated. Docs:
  `public-docs/cli.md`, `cli.zh-CN.md`, `docs/agent-lifecycle.md`, `skills/paseo/SKILL.md`, the
  `--behavior` and MCP help. Tests `ypaseo/send-default.test.ts`, `daemon-config-store.test.ts`,
  `session.test.ts`, `agent-subscriptions.test.ts`, `mcp-server.test.ts` (a finish notice steers,
  or waits when the recipient's own setting is `queue`). Permanent while this fork exists.
- **Requests to an unloaded agent do not wait for its history replay.** Upstream
  PR #10140 (branch `unloaded-agent-requests`), part of issue #8314.
  Upstream #10369 in v0.17.2 replaces the fork's transcript reader with
  buffered, time-sliced reads. YPaseo still slices timeline ingestion by
  elapsed time in `providers/claude/agent.ts`. Since v0.19.2 the send rides on
  upstream's durable queue: a person's send to an agent that is not loaded is saved in
  the agent's message queue and answered at once (`deliveryStatus: "queued"`), and the
  queue loads the agent when it delivers it (`ypaseo/unloaded-agent-send.ts`, routed from
  `handleSendAgentMessageRequest` in `session.ts`). A steer or interrupt stays one, so it
  still starts a turn ahead of messages a Stop held; a retry of a message the queue holds
  stays with the queue. After the answer the daemon loads the agent and gives an untitled
  agent its provisional title. A failed load leaves a person's message held in the queue, also
  after a daemon restart: the fork's one change to upstream's `offerOutOfBand` (`delivery.ts`)
  holds a person's message the recipient never took instead of discarding it (an agent's message
  is still discarded and its sender gets the rejection), through the same `holdAfterFailure` the
  dispatch catch-all uses. The queue reports each such hold, and each catch-all hold (upstream only logged those), once
  on the agent through its `onHeld`
  dependency (`websocket-server.ts`, `reportUndeliveredMessage` with `describeHeldMessages`),
  naming `paseo agent queue resume`, Send now and the next prompt, which release it. A daemon
  stopped before delivery delivers the message on its next start. Command lists for an unloaded agent come from its stored config, and the provider
  subagent list loads for history only (`session.ts`). Agent senders need nothing: upstream
  already answers them before the load. Daemon code. Tests
  `daemon-e2e/unloaded-agent-requests.test.ts`, `ypaseo/unloaded-agent-send.test.ts`,
  `providers/claude/agent.history-load.test.ts`. Drop these parts when upstream
  ships equivalent send and history-load behavior.
- **Cmd+Shift+O opens the focused agent's transcript (desktop, local or registered host).**
  `packages/app/src/ypaseo/open-transcript*.ts(x)`: the binding (Ctrl+Shift+O off macOS,
  rebindable) is registered with the core bindings in `core-actions/internal/bindings.ts`.
  The action is registered in `core-actions/internal/actions.ts`, and `OpenTranscriptHost` (the handler
  and a command center action) is mounted in `app/_layout.tsx`. It targets the focused tab of the
  active workspace and looks up the label and server ID for remote workspaces.
  Desktop side `packages/desktop/src/ypaseo-open-transcript.ts`, registered in
  `daemon/daemon-manager.ts` as the `ypaseo_open_transcript` command, validates the UUID and
  optional host metadata and passes them as positional arguments to the detached
  `paseo-view-transcript` shell function. Registered-host downloads go through the
  local daemon, with progress and cancellation. An older destination daemon
  needs an update. The shell function lives in the owner's scripts repository.
  Upstream's two "old Cmd/Ctrl+Shift+O open-project binding" unit cases are replaced by a comment in
  `keyboard-shortcuts.test.ts`; on a merge conflict keep them out. Fork-only (a personal
  workflow, not offered upstream); permanent while this fork exists.
- **Bare commands are spawned from their resolved PATH location.** `spawnProcess`
  (`packages/server/src/utils/spawn.ts`) resolves a bare command name through PATH with
  `utils/resolve-spawn-command.ts` (directories checked in order without normalizing, at most
  two file checks at once across searches, cached for 10 s) and spawns
  the absolute path, keeping argv[0]. On macOS libuv otherwise calls `posix_spawn` once per PATH
  directory until one succeeds, on the event loop: with a long PATH (401 entries here, git near the
  end) every `git` the workspace watchers start blocked the loop 27 to 136 ms, which held the
  daemon's event-loop delay near 170 ms and made unloaded agents take minutes to load. Measured on
  an isolated daemon: median delay 144 ms to 11 ms. If the cached path fails to spawn (the file
  was removed), the wrapper absorbs that child's queued error, drops the cache entry and retries
  once by bare name (`7a77afa2d`, from the PR review). It retries only when a node ChildProcess
  has no pid after `spawn()`; a child from upstream's Linux process launcher gets its pid later and
  is never retried, its start failure only drops the cache entry. Unexpected lookup failures are
  logged through the daemon logger. Daemon code. Tests
  `utils/resolve-spawn-command.test.ts`, `utils/spawn.test.ts`. Upstream: issue
  https://github.com/getpaseo/paseo/issues/10240, PR https://github.com/getpaseo/paseo/pull/10241
  (branch `spawn-resolved-path`); drop when it merges.
- **Restart recovery keeps interrupted turns and queued messages.** Port of upstream PR
  https://github.com/getpaseo/paseo/pull/9277 (author kept) for issue
  https://github.com/getpaseo/paseo/issues/9278, adapted to the daemon's shutdown order:
  recovery intent is tracked from shutdown entry, so a turn that provider cancellation settles
  to idle during shutdown is still resumed, and upstream's durable message queue waits behind the
  recovery turn (`start({ waitForResume })` in `bootstrap.ts`, also when reopening publishes an
  idle snapshot). `agent-manager.ts`, `agent-storage.ts`, `restart-recovery/index.ts`,
  `bootstrap.ts`, with
  tests and `daemon-restart-resume.e2e.test.ts`. Used with `agents.resumeOnStartup` so the daemon
  can be restarted without waiting for idle. Drop when #9277 (or an equivalent fix) merges.

- **Native transcript downloads over registered hosts.** The session RPC
  `agent.transcript.read_chunk` reads the main Claude or Codex JSONL from the
  provider's configured home. `paseo agent transcript ID --destination HOST`
  uses the local daemon's authenticated host route. Add `-o FILE` to save the
  transcript or `--progress` for byte progress on stderr. Each request returns
  at most 1 MiB of decoded data. A download
  reads up to the initial file size. Appended bytes appear on the next download.
  Replacements and truncation can invalidate a download. Claude sidechains
  are outside the main file. Upstream proposal pending. Drop when upstream
  offers equivalent native transcript downloads.

- **Dictation is wrapped in a speech-to-text block.** Composer dictation is inserted as a
  fenced block labeled `speech-to-text` (on its own line, consecutive dictations merged, fences
  lengthened past any backtick run in the transcript), so agents can treat that text as speech.
  Configurable under Settings > Voice > Dictation or `features.dictation.wrap` (`enabled`,
  `prefix`, `suffix`, `mergeConsecutive`); on by default. App `composer/input/dictation-wrap.ts`,
  `state.ts`, `voice-page.tsx`; daemon `persisted-config.ts`, `speech/speech-settings.ts`. Upstream
  PR https://github.com/getpaseo/paseo/pull/10299 (branch `dictation-stt-block`); drop when it
  merges (keep it on by default here even if upstream ships it off).

- **The paseo skill tells agents to hide helpers' workspaces.** `skills/paseo/SKILL.md` says to
  pass `background: true` to `create_workspace` (CLI `paseo workspace create --background`) for a
  helper the user does not watch, instead of upstream's "override it only when the user
  explicitly asks", and to leave the helper agent itself visible. Without the first, every child
  in its own workspace, and each of its children, showed in the sidebar; with the agent hidden as
  well, the app also dropped it from its parent's subagent track, so it showed nowhere. Drop if
  upstream adopts equivalent guidance.

- **App diagnostic exports and sends client logs.** Settings > About > Diagnostics can
  share a redacted report, send it to a compatible host, or clear the local
  capture. Android includes app-process logcat. App code lives in
  `packages/app/src/diagnostics/client-log-*` and
  `packages/app/modules/paseo-client-logs`. The daemon writes to
  `$PASEO_HOME/client-logs` through `diagnostics.client_logs.upload`. This port
  carries the upstream proposal's translations in every locale to preserve
  translation parity. Upstream Discussion draft prepared. Drop when equivalent
  export, upload, and clear controls ship upstream.

- **Direct host connections before discovered routes.** A host reached "Via" another host's
  daemon (connected-hosts discovery) is used only while none of its saved direct, SSH or relay
  connections answers. The app returns to a direct connection on the first successful probe
  (checked every 10 s while routed), and a lost or silent active connection makes it probe the
  others at once. Before this, a faster route took over, and a hung origin left the target
  unreachable. Upstream [#11639](https://github.com/getpaseo/paseo/pull/11639). Drop when it merges.

- **A closed agent keeps its context-window numbers.** Only the provider session's memory held
  them, so every agent that was not mid-turn (shown from its stored record) said "No context
  data" while its tokens and cost still showed. The stored record now carries `lastUsage` with
  just `contextWindowMaxTokens` and `contextWindowUsedTokens` (`agent-storage.ts`), written by
  `toStoredAgentRecord` and kept from the existing record while a loaded agent has reported none;
  `buildStoredAgentPayload` sends it, and an agent loaded from its record starts with it
  (`agent-manager.ts`) until a turn reports new numbers. Marked lines in `agent-storage.ts`,
  `agent-projections.ts` and `agent-manager.ts`.
- **Evil: modal keys (web and desktop).** Vim and Doom Emacs style keys outside text boxes:
  Normal, Insert and Raw modes, the `SPC` leader and `,` localleader with which-key, counts,
  `M-x`, help views, link hints, list cursors, a status line row and a user keymap file
  (`~/.config/ypaseo/keys.edn`). How to use it: [docs/ypaseo-modal-keys.md](docs/ypaseo-modal-keys.md).
  Off means stock key behaviour apart from the `:global` keymap (`M-x`, `M-RET`, and what
  keys.edn adds there): it ranks below every other map, is read in every mode, and is the one map
  still read with modal keys off (not on phone-sized layouts), through the same `beforeResolve`
  hook (`attachEvilGlobalKeys` in `engine/controller.web.ts`), so `M-x` opens evil's palette
  from a text box too.
  A pointer press never scrolls a list: a list that gains its region by a press puts the cursor
  on the pressed row and stays where it is, so the click lands. `J`/`K` step through the
  prompts you sent in the focused chat (from any region), and a count on `gg` goes to that
  prompt counted from the chat's start (`5gg`, the fifth), on `G` counted from the newest (`1G`,
  the latest; the count reaches the command as `takesCount`, 0 when none was typed); plain `gg` is `1gg` in a chat (the transcript scrolls
  to its top instead when no older history is left, so rows above the first prompt show), and
  the top elsewhere; `3gt` goes to the focused pane's third tab (the count is `tab-next`'s
  argument, which wins over `repeatable` for counts), while `3gT` steps three tabs back;
  `C-j`/`C-k` step through workspaces.
  A scroll up (`k`, `C-u`, page up, the top) first sends the chat an untrusted wheel-up event
  (it scrolls nothing): the transcript only stops following its end after wheel, key, drag or
  touch evidence, so a bare scripted scroll was pinned back to the end at the next content change.
  `f` tags everything clickable in the window from any region, the sidebar included, except
  the chat outline rail and resize handles. [Hint shapes and arrows](docs/ypaseo-modal-keys.md#hints)
  identify the action and its target. Keep the action on the control where the handler is
  known. A translated label or a workspace name cannot tell you whether the key will delete
  something.
  A paste in Normal mode (Cmd+V, or a dictation app's synthetic Cmd+V) goes into the selected or
  focused pane's composer without focusing it, so the mode stays Normal
  (`engine/normal-paste.web.ts`). Text lands at the kept caret, also in a box the app unloaded and
  built again from its draft (a fourth tab in a pane, an eleventh workspace, a restart):
  `ypaseo/draft-caret.ts` saves each draft's caret in local storage as its box goes, and
  `composer/input/input.tsx` puts it back, or at the end of a text that changed meanwhile. That
  part works with modal keys off too. Images and files go to the
  rich-text prompt editor's own paste handler through a second, non-bubbling paste event.
  The editor registers its DOM node and kept caret so modal commands can target it without focusing it.
  Code: `packages/app/src/ypaseo/evil/` (renderer) and
  `packages/desktop/src/ypaseo-evil-keymap-file.ts` (Electron main). Off by default; on with
  Settings > Chat and panes > Modal keys, `SPC t k`, or the command center's "Toggle modal
  keys". Build variable: `EXPO_PUBLIC_YPASEO_MODAL_KEYS=on` makes it on by default until the
  switch is used once. Electron commands: `ypaseo_evil_keymap_read` (reads the file, creating
  the commented starter when missing, never overwriting), `ypaseo_evil_keymap_open` (opens it
  in the system editor) and the event `ypaseo-evil-keymap-changed` (the file was saved);
  `YPASEO_EVIL_KEYS_FILE` overrides the path for tests. Two more come from
  `packages/desktop/src/ypaseo-evil-menu.ts`: `ypaseo_evil_menu_keys {on}` (the renderer says
  whether modal keys are on) and `ypaseo_evil_minimize` (`SPC w m`). Upstream lines, each marked
  "YPaseo fork: see YPASEO.md":
  - Under `packages/app/src/`, `ypaseo/evil/hint-data.ts` supplies `data-ypaseo-hint`
    where the existing role and test ID do not identify an action. The hooks are in
    `composer/index.tsx`, `composer/input/input.tsx` and `composer/queue/track.tsx`
    (voice, send, queue and stop), `components/ui/{button,select-field,menu/menu-root,menu/menu-item}.tsx`
    (pickers and destructive actions), `components/adaptive-modal-sheet.tsx`,
    `components/headers/back-header.tsx` and `desktop/browser/pane/index.electron.tsx`
    (dismissal and navigation). Drop each marker when upstream exposes the same distinction
    through stable metadata.
  - `packages/app/src/keyboard/use-shortcuts.ts`: two imports; `setYpaseoShortcutRunner`
    receives `routeAndPerformShortcut`, so evil runs stock binding actions through the stock
    router; in `chordChanged`, `ypaseoEvilStockChord(next.step > 0)` leaves the keys of a
    half-typed stock chord to stock; at the end of `beforeResolve`,
    `if (ypaseoEvilKeyDown(input)) return false;` gives evil each key after stock overlays,
    the IME guard and shortcut capture had first refusal.
  - `packages/app/src/app/_layout.tsx`: the import and `<YpaseoEvilHost />` after
    `{workspaceChrome}` in `AppContainer`'s `surface` (the status line row and the floating
    surfaces).
  - `packages/app/src/screens/settings-screen.tsx`: the import and
    `<YpaseoEvilSettingsSection />` on the "Chat and panes" page (native renders null).
  - `packages/desktop/src/daemon/daemon-manager.ts`: the import and
    `...createEvilKeymapFileCommandHandlers()` beside `createOpenTranscriptCommandHandlers()`.
  - `packages/app/src/keyboard/internal/sources/index.web.ts`: the import and
    `withYpaseoEvilWebviewKeys(policy)` around the policy `publishKeyboardPolicy` sends to the
    desktop browser. A browser tab's page keeps every key unless it matches a published prefix,
    so without this `C-\` never leaves a page. Evil adds the strokes that start a `:raw` or
    `:global` sequence, and while one is half typed from the page, the strokes that can follow
    and `C-g`. With modal keys off it adds the `:global` ones only.
  - `packages/desktop/src/features/menu.ts`: the import, `ypaseoMinimizeMenuItem()` in
    place of `{ role: "minimize" }` in the Window menu, and `attachEvilMenu(rebuildApplicationMenu)`
    after the first build in `setupApplicationMenu`. The item is a Minimize with an id and the
    same label; while modal keys are on the menu is rebuilt with no accelerator on it, so the
    application menu holds no Cmd+M and macOS gives the key to the page (evil's "newer place")
    instead of minimizing. (A disabled item that kept Cmd+M did not let the key through in the
    installed app.) With modal keys off it gets CmdOrCtrl+M back and minimizes as the stock item
    does. It has no role, because on macOS Electron applies only the label and accelerator of an
    item with a role. A main window that starts loading counts as modal keys off until its
    renderer reports them on again.

  - `packages/app/src/keyboard/keyboard-shortcuts.ts`: the import, then two hooks. At the top
    of `resolveShortcutKeysForAction`, `ypaseoEvilShortcutKeys(...)` returns the keys to show
    while modal keys are on (undefined leaves it to stock). That one resolver feeds every
    tooltip through `useShortcutKeys`, the command center's entries and the settings rows. In
    `buildKeyboardShortcutHelpSections`, `chord:` goes through `ypaseoEvilHelpChord(...)` for
    the shortcuts dialog. A stock combo whose first stroke evil reads itself (Cmd+N, Cmd+K)
    shows evil's key for the same action instead (Cmd+K for a new workspace), or no key when
    evil has none for it (the command center, the keyless `stock-command-center` in `M-x`),
    taken from the keymap in force, so a `keys.edn` remap shows; a combo evil leaves alone
    stays stock. With modal keys off every label is stock. The labels are
    memoized on the shortcut overrides, so the fork hands that react-query entry a fresh copy
    when modal keys or the keymap change (`ypaseo/evil/ui/stock-label-refresh.web.ts`).

  When upstream changes these:
  - `use-shortcuts.ts` (the keyboard pipeline): keep the evil hook last in `beforeResolve`,
    after the overlay, IME and capture guards, and keep the runner fed the function a key
    press uses. If upstream renames `routeAndPerformShortcut` or splits `beforeResolve`, hook
    the equivalent spots; `e2e/browser/ypaseo-evil-core.spec.ts` and the stock
    `keyboard-shortcut-sequence.spec.ts` (modal keys off and on) show whether it still works.
  - A new stock binding action, dispatcher action or static command-center entry: the
    exhaustive maps in `ypaseo/evil/commands/stock.ts` fail the typecheck until it gets an
    evil command or a reason (see the rule in `CLAUDE.md`). Command-center entries built at run
    time (the workspace's entries, git actions, agent controls, a new file that registers
    entries) are checked by `ypaseo/evil/engine/coverage.test.ts` instead.
  - `index.web.ts` (the browser key policy): if upstream renames `publishKeyboardPolicy` or
    changes `BrowserKeyboardPolicy` or `BrowserShortcutPrefix`, keep the wrapper on whatever is
    sent, and update `ypaseo/evil/engine/webview-prefixes.ts`. The page test in
    `e2e/browser/ypaseo-evil-raw.spec.ts` shows whether the exit chord still gets through.
  - `_layout.tsx`: the host must stay inside `CommandCenterProvider` and
    `KeyboardActionDispatcherProvider`, in the column under the workspace chrome.
  - The settings page: move the row beside the editor's vim switch wherever that goes.
  - `daemon-manager.ts`: keep the spread in whatever builds the desktop command table.
  - `keyboard-shortcuts.ts`: keep the first hook at the top of whatever resolves a help id's
    display keys, and the second on the dialog rows' chord. If the overrides move out of
    react-query (`hooks/use-keyboard-shortcut-overrides.ts`, key
    `["keyboard-shortcut-overrides"]`), update `stock-label-refresh.web.ts`;
    `e2e/browser/ypaseo-evil-labels.spec.ts` shows whether the labels still follow the switch.
  - `menu.ts`: keep `ypaseoMinimizeMenuItem()` where the Window menu's Minimize is and the
    `attachEvilMenu` call beside whatever builds the menu first; if upstream gives Minimize
    another accelerator or drops it, follow it there or drop the line.
  - Theme tokens (`styles/theme.ts`): `ypaseo/evil/ui/evil-css.ts` maps them to `--ev-*`;
    a renamed token fails the typecheck there.
  - Where stock focuses a box by itself (the composer's autofocus, a terminal, an editor):
    `ypaseo/evil/engine/keep-normal.web.ts` keeps the mode across a move by recognising those
    boxes (`message-input-root`, `.xterm`, `.cm-editor` inside a `workspace-pane-*`) and by
    reading each key before the stock keyboard source does (its window keydown listener is
    added when the module loads). If a move starts landing in Insert, check those selectors
    and that order; the "going somewhere" tests in `e2e/browser/ypaseo-evil-nav.spec.ts` show it.
  - The pickers (`SPC SPC`, `SPC RET`, `SPC ,`) read the places from stock stores in
    `ypaseo/evil/commands/places.web.ts`: the session store's workspaces and agents, the sidebar
    order (`sidebarShortcutWorkspaceTargets`), `deriveEffectiveWorkspaceStatus` and
    `getStatusBucketLabel`, the layout store's tabs. They go there with `navigateToWorkspace`,
    `navigateToAgent` and `focusTab`, as a click does. A renamed field fails the typecheck; a
    changed meaning shows in `e2e/browser/ypaseo-evil-pickers.spec.ts`.
  - The insert pickers (`insert-agent-id`, `SPC i a` or `C-r a` while typing;
    `insert-agent-id-from-desk`, `SPC i d` or `C-r d`) put an agent's id into the composer at
    the caret; `S-RET` keeps the picker open for another. `ypaseo/evil/commands/agent-ids.ts`
    builds the rows from the session store's agents (main ones: no `parentAgentId`), and
    `insert-agent-id.web.ts` inserts as `normal-paste.web.ts` does. The desk's nodes come from
    the connected hosts, as for `@@` below; so that one needs a host with `agent-desk`.

  Permanent while this fork exists.

- **`@@` in the text box inserts an agent's id**, on phones too. It lists the rows of
  `insert-agent-id` in the composer's own autocomplete, joined with agent-desk's unfinished nodes:
  one row for each agent, found by its nodes too, and a row for a node whose agent is not listed.
  Below the title, a row shows the agent's workspace and all its nodes (`row-notes.tsx`, `notes` in
  `components/ui/autocomplete.tsx`).
  Words narrow them by title, workspace, host, id or node, and then by project and folder. A switch
  in Settings, "Chat & panes", leaves the nodes out. The host reads the desk
  (`packages/server/src/ypaseo/desk-nodes.ts`, request `desk.nodes.list`, feature `deskNodes`), also
  for `insert-agent-id-from-desk`; upstream lines touched for it are the usual ones of a request,
  and `screens/settings-screen.tsx`. Browser tests have a desk of their own
  (`e2e/support/helpers/ypaseo-desk.ts`, `e2e-worker.ts`). Code and tests: `packages/app/src/ypaseo/agent-mention/`,
  `e2e/browser/ypaseo-agent-mention.spec.ts`. Upstream lines: `ComposerAutocompleteBinding` in
  `composer/index.tsx` (`@@` wins over `@file` and `/command`), the `agent` icon in
  `components/ui/autocomplete.tsx`, and the optional selection of `setUserInput` in
  `hooks/use-agent-autocomplete.ts`. Fork only; upstream not asked.

  Permanent while this fork exists.

- **Show more fills a long sidebar group in steps.** Upstream mounts every hidden row in one commit:
  with 200 workspaces and a slowed CPU nothing moved for 2.6 s. Groups of more than 30 rows now add
  ten at a time, and the button counts ("Loading… 57 of 432"); a press meanwhile folds the group
  again. `packages/app/src/ypaseo/gradual-reveal.ts`; upstream lines, all in
  `components/sidebar/`: `use-limited-sidebar-group.ts`, `revealed` in
  `sidebar-group-visibility.ts`, `progress` in `sidebar-group-toggle-row.tsx`, passed on by
  `sidebar-status-list.tsx` and `sidebar-workspace-list.tsx`. Test
  `e2e/browser/ypaseo-show-more.spec.ts`. An upstream bug too, not reported yet. Drop when upstream
  virtualizes the list or reveals it in steps.

- **Message outbox.** A chat message is saved before the composer clears and stays in an
  outbox until the host accepts it or its user row comes back, and is sent again with the same
  id when the connection returns or the app starts. Waiting and failed messages show in the chat
  with Retry, Edit and Discard. The daemon answers a resend whose earlier attempt it cannot
  account for by checking the agent's history. Also fixes the composer queueing every message
  after an accepted send that the provider never echoed. Design and tests:
  [docs/ypaseo-message-outbox.md](docs/ypaseo-message-outbox.md). App:
  `packages/app/src/composer/outbox/`, hooks in `composer/submit.ts`, `composer/actions.ts`,
  `composer/index.tsx`, `composer/submission/model.ts`, `stores/session-store.ts`,
  `stores/draft-store/index.ts`, `agent-stream/view.tsx` and `app/_layout.tsx`. Daemon:
  `packages/server/src/server/message-receipts/index.ts` and its construction in
  `websocket-server.ts`. Fork only. Drop when upstream keeps unconfirmed messages across
  disconnects and restarts.

- **Audio attachments for models that hear audio.** "Add audio" in the composer attaches an
  audio file when the selected model lists `audio` among its `inputModalities` (Codex
  `model/list`; `gpt-6.3-astra` today) and the host advertises `audioAttachments`. The host
  sends it to Codex as `localAudio`, refuses it before dispatch for other models and providers,
  and the timeline shows it as an audio chip. Design: [docs/providers.md](docs/providers.md#audio-input).
  App: `packages/app/src/composer/audio-input.ts`, with hooks in `composer/index.tsx`,
  `composer/actions.ts`, `hooks/use-file-picker.ts`, `attachments/` and `types/stream.ts`.
  Daemon: `prompt-attachments.ts`, `agent-manager.ts` (`refuseUnacceptedAudio`), the Codex
  adapter and a `refuseAudioBlock` call in each other provider. Carries the upstream
  proposal's translations in every locale, since the locale types require every key. The
  fork has no `formatSubmittedTimelineItem` or per-message images, so audio rides
  `recordSubmittedPrompt` only. Upstream: Discussion
  [#13143](https://github.com/getpaseo/paseo/discussions/13143), PR
  [#13144](https://github.com/getpaseo/paseo/pull/13144) (open). Drop
  when upstream ships audio input. Merge conflicts are likely in `protocol/src/messages.ts`,
  `agent-manager.ts`, `codex-app-server-agent.ts`, `composer/index.tsx` and the i18n resource
  files.

- **Voice messages.** [Design](docs/ypaseo-voice-messages.md). For a model that hears, a dictation
  goes out as the recording, with its transcript kept for the person and for a model that cannot
  hear. Voice pills open the text, play it, and copy text or audio; `paseo send --audio`,
  `--audio-text` and `HearsAudio` in `paseo inspect`. Also keeps the audio of messages with a sender
  or in a batch, which `envelopeMessage` dropped. Own code in the `ypaseo` folders named there;
  hooks in `composer/index.tsx`, `composer/input/input.tsx`, `hooks/use-dictation.ts`,
  `components/message.tsx`, `components/rewind/`, `agent-manager.ts` (`voiceFor`, `placeVoice`),
  `prompt-attachments.ts`, `agent-messages/envelope.ts`, the Codex adapter and
  `cli/src/commands/agent/{send,inspect,attach}.ts`. Fork only. Builds on the audio attachments
  above; drop when upstream sends dictations as audio. In an existing chat a recording goes out
  before it is transcribed (`wordsLater`, `voice.save_words`, `features.voiceWordsLater`): also
  `composer/queue/`, `session.ts`, `provider-image-output.ts` and the timeline reads of
  `agent-manager.ts`. Two faults upstream has as well are fixed with it: a recording vanished from a
  sent message when the app loaded the chat from its own copy (`types/stream.ts`), and a draft with
  one was thrown away on a reload (`stores/draft-store/state.ts`).

- **Startup survives project roots that never answer.** A project root on a volume that does
  not answer (a macOS privacy prompt nobody has seen, a dead network mount, a sleeping or
  failing disk) kept the daemon from becoming ready: `WorkspaceReconciliationService.start()`
  awaited a watch on every root, and `fs.watch` opens its target synchronously on the main
  thread. Now `start()` sets up root watches in the background, and each root is first
  opened in a child process (`packages/server/src/utils/probe-directory-access.ts`) that is
  killed after 5 seconds. A root that does not answer gets no watch and one warning, and is
  retried on each rescan (5 minutes); only its projects lose live Git updates until it
  answers. The startup migration that pins legacy worktree branch identity
  (`workspace-registry-bootstrap.ts`) gives each worktree 5 seconds and stops at the first
  that does not answer. Tests: `probe-directory-access.test.ts` (a FIFO whose open never
  returns), `workspace-reconciliation-observation.test.ts` and
  `workspace-registry-bootstrap.test.ts`. Fork only; upstream not yet asked. Drop when
  upstream makes root watch setup non-blocking. Merge conflicts are likely in
  `workspace-reconciliation-service.ts` (`syncProjectRootWatches` was split into
  `installRootWatch`).

- **Prompt pill: prompt navigation on phones and narrow panes.** Upstream's Chat Outline is a
  rail for wide web panes only. A pill above the composer, right of jump-to-latest, shows
  `▲ 3/12 ▼` once you scroll away from the end of a chat with at least two prompts: the
  arrows go to the previous / next prompt, a tap on the counter opens a sheet listing every
  prompt (newest first by default, with a sort toggle; filterable; the current one marked
  and centred when it opens or the order flips, from the list's measured height),
  and a vertical drag on the counter scrubs
  through them with a preview bubble and a haptic tick per prompt (native), jumping on
  release. It shows on Android and iOS, and on web only where the rail does not (panes
  narrower than 918 px), and follows the Chat Outline setting. Native gained the plumbing
  the rail had on web: the prompt index fetch, `scrollToMessage` (prompt at the top, below
  the header) and reading-position reports. A native jump loads first, then navigates: while
  the target's window is fetched and revealed the transcript stays still and the counter
  shows a spinner (`pendingJumpSeq` from `useChatOutline`); the jump then waits until the list
  has absorbed the new rows (`waitForQuietLayout`). A near target (everything it crosses
  measured) moves by its measured landing error through the native scroll view, since
  LegendList's keyed scroll double-counted a fresh reveal and landed a screen off before
  settling. A far target is placed behind a hidden list (`createHiddenPlacement` in
  `hidden-placement.ts`: opacity 0 on the list only, re-aimed until the landing holds for 2
  frames, shown again after 800 ms at most, or at once on a drag, jump to the latest, pane
  deactivation, newer jump or unmount). Every landing then gets a landing guard
  (`landing-guard.ts`): for 1.5 s it samples the target's landing error each frame and scrolls by
  any error beyond 2 px that holds for 2 frames, since rows above the target that render for the
  first time (a long code block, tool calls) or older history loading above can push it off its
  line after it landed; it waits 300 ms after a row count change, when LegendList's positions
  briefly run ahead of its offset. The near path hands over to it when its 3 attempts run out.
  A landed jump is the row being read until the reader
  drags or jumps to the latest, so the counter names the prompt an arrow went to and the next
  arrow steps on from it. Picking a prompt in the sheet closes the filter's keyboard.
  Code: `packages/app/src/ypaseo/prompt-pill/`;
  the arrows reuse `ypaseo/prompt-navigation.ts`. Upstream lines touched:
  `agent-stream/chat-outline/use-chat-outline.ts` (the `isWeb` guard on the index fetch,
  `pendingJumpSeq` on `ChatOutline`, and the history-load toast when a jump's window loads
  without its prompt, where upstream ended the jump silently),
  `agent-stream/strategy-native.tsx` (`useNativePromptJump` and the hidden-placement
  opacity on the list, `scrollToMessage` on the handle, `reportReadingPosition` in `handleScroll` and `handleContentSizeChange`,
  `releaseJumpHold` in `handleScrollBeginDrag` and `scrollToBottom`),
  `agent-stream/view.tsx` (`usePromptOutlineEnabled` feeding `useChatOutline`, and
  `<PromptPill>` after `ScrollToBottomButton`) and `ChevronUp`, `ArrowDownWideNarrow` and
  `ArrowUpNarrowWide` in `packages/app/test-stubs/lucide-react-native.ts`. Fork only;
  upstream not yet asked.
  Drop when upstream ships prompt navigation on mobile.
- **Workspace switcher: Alt-Tab between workspaces on phones.** A small button floats at the
  bottom left of the chat, on the row of jump-to-latest and the prompt pill, always shown once
  there is a workspace to go back to: `⇄ <last workspace>` with its status dot. A new agent without
  messages has it at the same height, above **Import session**. A tap goes to the
  last workspace, so separate taps toggle between the last two. Holding it 0.25 s raises a
  ladder of the 10 most recent workspaces (name, host, status, how long ago), the one you are in
  nearest the finger; dragging up walks the rows with a haptic tick each and the button names
  the target, releasing on a row goes there and releasing back on the button cancels. A hold
  without a drag leaves the ladder open for tapping; a tap outside, on the button or Back closes
  it. The transcript's bottom inset grows to the top of the button row, so the end of a chat
  scrolls clear of the buttons. Android and iOS, compact layout only. The order is the desktop's
  recency model (`ypaseo/evil/commands/recent.ts`, by workspace instead of by tab), kept in
  AsyncStorage. Code: `packages/app/src/ypaseo/ws-switcher/` (`model.ts` the order,
  `gesture.ts` the button's state machine, `store.ts` the live list and the recorder,
  `workspace-switcher.tsx` the view). Upstream lines touched: `app/_layout.tsx`
  (`useWorkspaceSwitcherRecorder` after `useActiveWorkspaceSelection`),
  `agent-stream/view.tsx` (`<WorkspaceSwitcher>` after `<PromptPill>`, and the tail clearance in
  `renderLiveAuxiliary`) and `panels/agent-panel.tsx` (the import, and `<WorkspaceSwitcher>` for a
  draft in `AgentStreamSection`). Fork only; upstream not yet asked.
  Drop when upstream ships a workspace switcher on mobile.
- **A chat that grew behind another screen (Android).** A screen that opens on top, such as
  Settings, takes the chat out of its window, and React Native stops keeping the content position
  while it is out. A chat that followed its end came back short of it, with the lines that arrived
  meanwhile under the composer. The scroll view now goes to its end before the first frame after
  its return, when the chat's end pin says that it follows. Code: `onAttachedToWindow` and
  `restoreContentEnd` in `packages/app/modules/paseo-scroll/android/.../PaseoScrollView.java`.
  Fork only; upstream not yet asked. Drop when React Native keeps the position of a detached
  scroll view, or upstream does this.
- **Rows that arrive in a hidden tab.** A workspace keeps its other tabs mounted but hidden. On a
  phone, a chat mounted there has no size, and LegendList skipped the update for rows that arrived
  before it had one, then forgot them. Shown later, the last rows were missing from the content
  height, so the turn footer lay over them; in some orders the list retried measuring such a row
  without end. It also gave up on opening at the end after 8 hidden frames. Both are fixed in
  `patches/@legendapp+list+3.7.1.patch`. On v0.23.0, upstream waits for initial layout
  before starting the frame ticker, and the fork remembers data skipped while hidden. Test:
  `agent-stream/legend-list-hidden-mount.browser.test.tsx`. Not yet reported to LegendApp or
  upstream. Drop when a LegendList release fixes them.
- **A chat that follows its end is at its end (phones).** The end pin holds the end in the frame a
  row mounts, but not for rows that land in the same commit as the pin, as when a freshly started
  app catches up. Once the content was quiet for 6 frames, a chat that follows its end and is not
  there goes there. A scroll event whose offset did not move up is content that grew below, and no
  longer stops the following. Code: `packages/app/src/ypaseo/end-check/end-check.ts`, and
  `goToMissedEnd` and `handleScroll` in `agent-stream/strategy-native.tsx`. Fork only; upstream not yet asked. Drop when the pin covers it.
- **Reading place: a chat reopens where it was being read.** A phone keeps only the workspace on
  screen mounted (`workspace-deck-retention.ts`), so going to another one and back opened the chat
  at its end. Now each chat remembers the row at the top of its view and how much of that row is
  above it, for as long as it is away from its end. It opens there after a switch, after a reload
  and after the app was closed; messages that arrived meanwhile are below. A chat left at its end
  opens at its end and follows. If the row is older than what the app has loaded, the chat opens at
  its end, loads that part of the history once and goes there. If the row was folded away since,
  the chat opens at what took its place. A tap on a notification opens the chat at its newest
  message, since that is what the notification is about.
  The last 200 places are kept on the device, and a host never learns them. Only a chat's own pane
  does this, not a draft or a subagent's panel.
  Code: `packages/app/src/ypaseo/reading-place/` (`store.ts` the places, `find-row.ts` where a place
  is now, `use-reading-place.ts` opening there and the late way) and `jumpTo` in
  `ypaseo/prompt-pill/use-native-prompt-jump.ts`, which gives the place the same landing guard as a
  prompt jump. Upstream lines touched, all in `agent-stream/` unless named:
  `view.tsx` (the two hooks, no route request to the end while a place is known, and
  `leaveReadingPlace` on jumps to the end), `strategy.ts` (`readingPlace`, `scrollToPlace`),
  `strategy-native.tsx` (`initialScrollIndex`, `reportPlace`, the guard in `handleListPlaced`),
  `strategy-web.tsx` (`startAtRef`, `reportPlace`, `holdLanding`), `use-scroll-to-message.web.ts`
  (`scrollToPlace`, and `onSettled`: rows above that grew just after a landing moved the target,
  because nothing held the position by then), `use-stream-history-window.ts` (`includeRowId`,
  `revealRow`), `bottom-anchor-controller.ts` (`initialMode`), `reading-anchor.ts`
  (`getReadingPlace`), and `notification-open/react/index.tsx` (`forgetReadingPlace`).
  Test: `e2e/browser/ypaseo-reading-place.spec.ts`. Fork only; upstream not yet asked.
  Drop when upstream keeps the position of a chat it unmounts.
- **Offline host: a message, not an endless spinner.** Opening a chat whose host is not
  online, when the local cache has been read and holds no history for it, shows the pane's
  existing host-unavailable state ("Reconnecting to <host>...", with the last connection error,
  or "Connecting to <host>...") instead of a text-less spinner that waits until the host
  returns. Upstream shows that state only when there is no runtime client and the agent is not
  cached, which a chat restored from the cache never meets. A cached or already synced
  transcript still shows as before, and an online host takes upstream's loading path.
  Code: `packages/app/src/ypaseo/offline-host.ts`. Upstream lines touched:
  `panels/agent-panel.tsx` (the import, `useAgentWaitingOnUnavailableHost` in
  `AgentPanelContent`, and its term in the unavailable-state condition). Fork only; upstream
  not yet asked. Drop when upstream shows the unavailable state for a chat restored from the
  cache.
- **Disconnected hosts: their agents show as disconnected.** Upstream keeps drawing the last state
  it heard, so an agent on an unreachable host stays "working" or idle for as long as the host is
  away. After 5 seconds without a connection (`DISCONNECTED_AFTER_MS`, so a short drop does not
  flicker) every mark of that host's agents, terminals and subagents becomes a hollow grey circle:
  sidebar rows, tabs, the parent and subagents pills, search, the workspace switcher and the `@@`
  list. Grouping by status gets a last group "Disconnected", a row's host label reads
  "<host> · disconnected", and an open chat that was working says "Disconnected · was working when
  last seen" instead of the running loader and timer. A project on several hosts shows it only
  when none can be reached. The tab icon, the dock badge and "next workspace that needs you" leave
  the host out. Plugins still get the last known state, beside the host's own status.
  Code: `packages/app/src/ypaseo/disconnected-hosts/` (`state.ts` the timer and
  `shownStateBucket`, `mark.tsx`, `turn-note.tsx`), `deriveShownWorkspaceStatus` in
  `workspace-status/index.ts`, and `hostDisconnected` on the session in `stores/session-store.ts`,
  which `runtime/host-runtime.ts` sets. New surfaces must use `deriveShownWorkspaceStatus` or
  `shownStateBucket`, not the raw state. Upstream lines touched: the `disconnected` member of
  `SidebarStateBucket` (`utils/sidebar-agent-state.ts`) and the places that switch over it.
  Test: `e2e/browser/ypaseo-disconnected-hosts.spec.ts`. Fork only; upstream not yet asked. Drop
  when upstream marks agents of an unreachable host.
- **Full access mode for the `agy-acp` provider.** An ACP provider with the
  `fullAccessMarkerDir` option (set by the paseo-agy-driver setup) gets a synthetic **Full access**
  mode after agy's own, modelled on upstream's Copilot Allow All. It runs agy in `default` with
  the OS sandbox on, and the daemon keeps `<fullAccessMarkerDir>/<agent id>` while the agent is in
  the mode, so the driver's permission hook auto-approves every call no deny, ask or allow rule
  decides. The marker follows the reported mode, is removed before switching away and on session
  close, and comes back when a resumed agent restores the mode. Code:
  `packages/server/src/server/ypaseo/agy-full-access.ts` (tests beside it). Upstream lines
  touched: `provider-registry.ts` (the import and the client choice before the generic ACP
  client), `generic-acp-agent.ts` (a `modeHooks` pass-through), and `acp-agent.ts`
  (`modeIdTransformer` also receives the session's current mode, so agy's echoed `default` stays
  Full access). User docs: `docs/custom-providers.md`. Fork only; the hook is private to the
  driver. Drop when agy offers a mode that approves everything but keeps the hook's denies, or
  the driver stops using the hook.
