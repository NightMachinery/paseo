# YPaseo versions

YPaseo has a version of its own, beside the version of Paseo it is built on. It is one number for
the daemon, the CLI and the desktop, web and Android apps, and it goes up with every build that is
handed out: a greater number is newer. An app shows it in Settings, About, and
`paseo apps` lists the version of each app that has connected to a host.

## Y 38 (2027-01-01, Paseo 0.19.2)

- Comment on an open image: press a spot to put a numbered mark there and say something about it, or comment on the whole image with the button in the corner. The comments go with that image in your next message. It works for images in the chat and for ones you attached, by typing or dictating. The host needs Y 38 too.
- With modal keys, the key hints show above an open image.

## Y 37 (2027-01-01, Paseo 0.19.2)

- A recording sent while a Codex chat is replying, and for which the chat has no room before the reply ends, waits for that end instead of being refused.
- The line that says older recordings became text no longer lengthens the "Worked for" time of the reply before it, and no longer speaks of "0 minutes".

## Y 36 (2027-01-01, Paseo 0.19.2)

- The context meter of a Codex chat shows how much sound the chat holds and how much is left, as an inner ring and in its details.
- A chat's older recordings now become text only half a minute before the limit of Codex (23 min 18 s), and the chat says so when it happens. A recording that would cross the limit while the model is still replying waits for the reply to end.

## Y 35 (2027-01-01, Paseo 0.19.2)

- On the web and the desktop, the microphone can stay open between recordings, so that the next one starts at once, also with a Bluetooth headset. Turn it on in Settings, Voice, and choose for how long (10 minutes at first). Three commands open it for that time, release it, and switch the setting. A dot on the microphone button shows that it is open.

## Y 34 (2026-12-31, Paseo 0.19.2)

- On Android, a chat that opens at a reply you have not seen shows its first line below the header, not under it.

## Y 33 (2026-12-31, Paseo 0.19.2)

- A host can give every new chat of one provider the same reply and chat display settings, however the chat is started: "chat" at the provider in config.json.

## Y 32 (2026-12-31, Paseo 0.19.2)

- A chat can stop at the first line of a new reply instead of moving on to its end, so you read from the top while the rest arrives below. Set it per chat under "Follow replies" in its menu, or with , f. A chat opened later stands at the first reply you have not seen.
- When a permission request or a question waits below what you see, the round button that goes to the end gets an amber dot.
- Long voice chats in Codex stay fast: before Codex reaches its limit of about 23 minutes of recordings, the older ones become their text, many at once, and the newest 7 minutes stay sound. Your last message always stays sound. Choose the minutes in the Compaction sheet of an agent or a workspace.
- The green frame of the modal keys stays on its row when the list moves, and no longer covers open menus.
- With modal keys, F does what holding does on a phone: it marks a word, a play link or the grammar of a sentence for your next message, and opens the menu of anything else. With Shift on the last letter you can mark several.

## Y 31 (2026-12-31, Paseo 0.19.2)

- A recording for a model that hears goes out the moment you stop recording. Its text is written meanwhile and appears on the voice pill when it is ready, also after the message was sent, and on your other devices.
- You can start the next recording while the last one is still being transcribed.
- Recent dictations can be opened from the command palettes, and with SPC i r.
- Sent recordings no longer disappear from a chat after the app was reloaded, and an unsent message with a recording survives a reload.
- With modal keys, f puts letters on the words of a word card too, on their parts, on the meaning of the whole word and on an opened translation. The last letter with Shift keeps the letters for the next word. F leaves words out, and y f copies a word alone.
- If a word on a card has no pronunciation, your next message names it, so that the agent can supply it. The cards on the screen fill in when its turn ends.

## Y 30 (2026-12-31, Paseo 0.19.2)

- The recorder appears the moment you start dictation. It is gray until it hears something, and green from the first sound on; it used to take a second longer to notice.
- Recording no longer waits for the output side of a Bluetooth headset.
- A recording in which no words were recognized goes to a model that can hear, unless it is silent.
- The notice in the recorder, such as "Only silence was recorded", is no longer cut off.
- On Android, setting a compaction limit puts the keyboard away. In Y 29 it stayed over the second number, and what you typed next landed in the message box.

## Y 29 (2026-12-31, Paseo 0.19.2)

- Compaction limits: choose how large a chat may grow before it compacts, for one agent, for a workspace (also per program), or in a saved profile. Open "Compaction" from the menu of an agent tab or a workspace, on the desktop and the phone.
- A second, optional number compacts a chat quietly once its reply is over: no notification, and an unread reply stays unread.
- The context meter counts up to the limit, so 100% is where the chat compacts.
- Agents and scripts can set the limits too: the Paseo tools and the paseo command take them.

## Y 28 (2026-12-30, Paseo 0.19.2)

- Copying a message that went to a model which cannot hear gives the words of its recording once, not twice. (Y 27 was never handed out; its changes come with this one.)

## Y 27 (2026-12-30, Paseo 0.19.2)

- A workspace started from a story or another item of a starter list is called by that item's name.
- Dictations to models that can hear, such as Astra 6.3, are sent as your recording instead of the transcript. Tap the voice pill to play it, read or copy the text, or copy the audio.
- Copied audio can be pasted into another chat, and on the Mac into other apps. Recent dictations have Copy audio too.
- Recordings in messages that wait in the queue together, or that come from another agent, are no longer lost.

## Y 26 (2026-12-30, Paseo 0.19.2)

- In a word cut into parts, each part can have a meaning of its own, beside the meaning of the whole word.
- With modal keys, pick the word to ask about by its letters.
- A long word stays inside its card.
- The last lines of a chat are no longer covered by the line below them, such as Worked for 0s.
- On the phone, a chat that got messages while you were elsewhere comes back at its end, unless you had scrolled up.

## Y 25 (2026-12-30, Paseo 0.19.2)

- The sounds of a card are ready before the first press, on the phone too, and also without a connection.
- A natural Siri voice speaks more slowly on the slow speed.
- In a card, a pronunciation can stand behind its word, such as Anna /ˈana/, so only the words that need one have it.
- On Android, your recordings and the spoken texts stay out of the cloud backup.

## Y 24 (2026-12-29, Paseo 0.19.2)

- On a listening card, a word cut into parts is a box of connected segments. Each opens with its own tap, in any order, and shows its own pronunciation.
- The Help menu shows the full version of the app and of each host, such as v0.19.2 · Y 24.
- A Codex provider can keep the pictures it makes in the workspace.

## Y 23 (2026-12-29, Paseo 0.19.2)

- Exercises you answer aloud: tap **Say it**, and the model hears your voice with your next message. Listen to it first, or say it again. It needs a model that takes audio, such as GPT-6.3 Astra.
- The box of a gap grows with its text.

## Y 22 (2026-12-29, Paseo 0.19.2)

- With modal keys, holding Cmd+N or Cmd+M shows your recent places as a list. N and M move in it, letting go of Cmd goes there, Esc goes back to where you were.

## Y 21 (2026-12-29, Paseo 0.19.2)

- Exercise cards: write a sentence, put its words in order or fill its gaps, and send the answers with your next message.
- On the phone, cards no longer crash the app: Y 20 did, and was never released there.

## Y 20 (2026-12-29, Paseo 0.19.2)

- On word cards, the translation of the whole sentence stays covered by grey bars until you tap them. A tap covers it again. The card does not move, and the words stay covered.
- On a Mac, a speech helper that hangs is replaced after 25 seconds, so speech comes back by itself.

## Y 19 (2026-12-29, Paseo 0.19.2)

- Phones hear the Siri voices of a Mac host too.

## Y 18 (2026-12-29, Paseo 0.19.2)

- On a Mac, a downloaded Siri voice is no longer cut off after 2.4 seconds, and starts sooner.

## Y 17 (2026-12-29, Paseo 0.19.2)

- On Android, the question mark on a marked word shows whole
- In a sent message, `---` separates what you wrote from the lines about marked words and opened cards

## Y 16 (2026-12-29, Paseo 0.19.2)

- Every word card has **Explain grammar**. Tap it, and your next message asks the agent to explain the grammar of that sentence. Keys: `SPC l g`, or `m` on a card.

## Y 15 (2026-12-29, Paseo 0.19.2)

- Each chat reopens where you were reading. Switch to another workspace and back, or close the app, and you are at the same line; new messages wait below. A chat you left at its end still opens at its end, and a tap on a notification goes to the newest message.
- Word cards keep every meaning back until you tap the word. `gloss-de-open` shows all meanings from the start.
- Listening cards uncover one part of a word per tap, on its box or with **Next part**. **Show the text** shows it all at once. Your next message tells the agent which words you only read and which meanings you looked at.

## Y 14 (2026-12-29, Paseo 0.19.2)

- On Android, the words of a dictation that worked on the second try show at once
- In the browser version, a tapped picture no longer tells its site where YPaseo is open

## Y 13 (2026-12-28, Paseo 0.19.2)

- A failed dictation stays in the message as a pill, to try again or remove

## Y 12 (2026-12-28, Paseo 0.19.2)

- Pictures from the internet in a chat load after a tap; Settings > Chat and panes has a switch per device
- A previewed HTML file can no longer open an address by itself

## Y 11 (2026-12-28, Paseo 0.19.2)

- Agents on a host the app cannot reach show as disconnected, instead of the last state it heard.

## Y 10 (2026-12-28, Paseo 0.19.2)

- [Schedules without tools](docs/ypaseo-no-tools-schedules.md): a run can let the model only read and answer, for text written by strangers. A command before the run fetches the text and one after it gets the checked answer.

## Y 9 (2026-12-27, Paseo 0.19.2)

- On phones, a new agent without messages has the button for switching workspaces too.

## Y 8 (2026-12-26, Paseo 0.19.2)

- A host can limit [the modes it offers](docs/ypaseo-provider-modes.md) for a provider, and Codex has a mode "As configured" that leaves approvals and sandbox to its own settings.

## Y 7 (2026-12-26, Paseo 0.19.2)

- The @@ list shows each agent's workspace and its agent-desk nodes.
- The desktop app can be prepared for somebody else: [a defaults file](docs/ypaseo-defaults.md) sets modal keys and skips setup, and [a link](docs/ypaseo-workspace-starters.md#opening-your-list-by-a-link) opens a program's list.
- On a Mac without Apple's developer tools, the host no longer makes macOS offer to install them.
- The `paseo` command inside YPaseo.app works.

## Y 6 (2026-12-26, Paseo 0.19.2)

- The buttons of word cards say what to do: listen first, or guess first.
- The next message tells the agent which hidden or quiz cards were opened, and a sentence that comes back later is closed again.
- A program on the host can correct and fill in the pronunciations on word cards ([how](docs/ypaseo-speech.md#pronunciations-from-a-program)).

## Y 5 (2026-12-26, Paseo 0.19.2)

- Typing @@ in a message also finds agents by their project and folder.
- The @@ list shows agent-desk's unfinished nodes, on phones too; a switch in Settings leaves them out.

## Y 4 (2026-12-26, Paseo 0.19.2)

- Codex agents run the Paseo tools that only read without an approval check.
- Only the daemon changed; the apps stay at Y 3.

## Y 3 (2026-12-26, Paseo 0.19.2)

- Programs can offer workspaces to start in the New workspace project list ([workspace starters](docs/ypaseo-workspace-starters.md)). `SPC n s` lists them.
- Each app tells its host its Y version; `paseo apps` and the agent tool `list_apps` show them. This is the first version that is told.
- So an app with any version also knows what came just before: the name of who says a card's sentence (`@ Name`), holding a word to ask about it, and the chat display setting of each chat.

## Y 1 (until 2026-12-26, Paseo 0.19.2)

- Everything before the versions were counted. These builds do not tell a host their version. The
  apps called themselves YPaseo 1.0.0.
