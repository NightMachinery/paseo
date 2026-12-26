# Text that can be heard

An agent can put play buttons into a reply: next to any piece of text, or on a card that takes a
sentence apart word by word. Pressing a button speaks the text on the device you are using.
Nothing is ever spoken without a press.

## Writing it (for agents)

### A play button: `[text](say:de)`

A link whose destination is `say:` and a [BCP-47 tag](https://www.rfc-editor.org/info/bcp47), such
as `de`, `en-GB` or `zh-Hant`. The reader sees the text and a small speaker.

```markdown
Good morning is [Guten Morgen!](say:de), and **[„Bis bald.“](say:de)** ends a visit.

| English     | German                |
| ----------- | --------------------- |
| the station | [der Bahnhof](say:de) |
```

It works wherever a link does: in a sentence, in bold, in a list and in a table cell. Markdown
marks and quotation marks around the text are not read aloud. Any other client shows a link with
that text.

### A word card: `gloss-de`

A code block named `gloss-` and the language tag. The cells of a line are split by `|`.

````markdown
```gloss-de
Der | Zug | fährt | heute | nicht.
deːɐ̯ | tsuːk | fɛːɐ̯t | ˈhɔʏtə | nɪçt
the | train | goes | today | not
= The train isn't running today.
```
````

1. the words, with their punctuation;
2. their pronunciation (IPA);
3. their meanings;
4. a line that starts with `=`: the translation of the sentence. It may stand anywhere.

In a conversation, name who says the sentence on a line that starts with `@`, which may also stand
anywhere:

````markdown
```gloss-de
@ Anna
Der | Zug | fährt | heute | nicht.
= The train isn't running today.
```
````

The name stands above the sentence in every mode, in a colour that stays the same for that name,
and a copy reads `Anna: Der Zug fährt heute nicht.` Older apps do
not know this line; every app that tells a [Y version](ypaseo-version.md) (Y 3 or later) does.

Lines that start with another mark (`#`, `%`, `~`, `&`, `*`, `^`, `+`, `!`, `<` or `>`, unless a digit
follows) are ignored, so that later additions do not break older apps.

`-` leaves a cell empty, or a whole line. Rows of different lengths are shown as far as they go.
The card shows the sentence with its buttons, the pronunciation, the translation, and one box per
word, which speaks that word when pressed. Any other client shows the code block as written, so
keep the lines readable.

Two more modes, each **one word with no spaces**, because the Markdown engine hands over only the
first word of a fence line:

- `gloss-de-hidden` shows only the play buttons and **Listen first, then show the text**.
- `gloss-de-quiz` shows the sentence and its pronunciation, and keeps back the translation and
  the meanings until **Guess first, then show the meaning**. Pressing a word speaks it and gives
  away that word only.

Copying a card copies the sentence, the pronunciation and the translation that are on screen.
Copying a message as Markdown keeps the block, and turns a `say:` link into its text.

### Pronunciations from a program

A model gets a pronunciation wrong now and then, and writing them all takes time. A program on the
chat's host can correct them and fill in the missing ones. Then write `-` for that line, or for a
cell of it. Do not drop the line: the third line would become the second, and the card would show
the meanings as the pronunciation.

A file in `$PASEO_HOME/ipa-checks/` (usually `~/.paseo/ipa-checks/`) registers it, with any name
that ends in `.json`. Nothing needs a restart:

```json
{ "languages": ["de"], "command": ["~/bin/dictionary", "ipa", "--check"] }
```

`de` covers `de-AT` too. The command is a list of arguments and runs without a shell, in your home
directory; the first one must be absolute or start with `~/`. It reads one JSON object per line and
answers each with one line, in the same order, until its input ends:

```text
{"language":"de","words":["Der","Schlüssel"],"ipa":["der",""]}
{"ipa":["deːɐ̯","ˈʃlʏsl̩"]}
```

- `words` are the cells of the card, with their punctuation. `ipa` has an entry for each, which is
  empty where the card has none.
- The answer has as many entries. Change one only if it is wrong, and leave it empty if the word is
  unknown: an empty entry changes nothing on the card.
- The program keeps running while it is asked, and ends after five idle minutes. An answer that
  takes longer than 5 seconds counts as a failure; a program that failed is started again after 30
  seconds at the earliest.
- The host's log (`$PASEO_HOME/daemon.log`, "Pronunciation check has a problem") says what went
  wrong.

A card asks once it is finished, and shows what the model wrote until the answer is there, or when
none comes. If its pronunciation is missing, the line for it stays free meanwhile. The app remembers
the answers until it is closed. A copy has the corrected pronunciation. Apps and hosts from Y 6 on
do this; an older host is not asked, because it does not report the `ipaCheck` feature.

### When the reader asks about a word

The reader can hold a word or a `say:` link to mark it. Their next message then ends with one line
per mark, after an empty line, or consists of such lines alone:

```text
Please explain „heute“ in „Der Zug fährt heute nicht.“
Please explain „der Bahnhof“
```

The first form is a word of a card in its sentence; the second is the text of a `say:` link. The
wording is fixed, so instructions for an agent can quote it.

### What the reader opened

When the reply that the reader answers has `hidden` or `quiz` cards, their message ends with one
more line, after the lines above if there are any. It is one of these:

```text
Opened: nothing
Opened: „Der Schlüssel liegt unter der alten …“, „Treppe“
Opened: all 8
```

- A sentence is a card opened with its button. A sentence of more than seven words is cut after six.
- A single word is one of a `quiz` card that was pressed for its meaning while the card was closed.
- `all 8` means that every such card was opened; the number is how many there were.

Closing a card again does not take it back. The reply is everything the agent wrote since the
reader's last message. It is told once, so a second message without a new reply has no such line.
A message that starts with `/` is a command and stays as it is; the next message tells it. This
wording is fixed too. Y 6 and later send the line, and they know what was opened on the same
device only: a card opened on a phone counts as closed in a message sent from a computer.

## Listening

- The speaker speaks slowly, at about two thirds of the natural speed. **1×** on a card is the
  natural speed. On the small speaker in a sentence that is Shift-click or right-click.
- Pressing again stops. Pressing another button stops the first.
- **Hold** a word of a card, or a speaker or link in a sentence, to ask about it in your next
  message (⌘-click or Ctrl-click does the same). It gets a question mark, and appears above the text
  box with a × to take it back; holding it again does that too. Nothing is spoken, and a quiz card
  keeps its answer. The marks belong to the chat's draft: they stay when you leave the chat and go
  once the message is sent.
- Messages with something to hear stay on screen when
  [the chat collapses its turns](../public-docs/cli.md#chat-display).
- Every control has a key: see [Listening](ypaseo-modal-keys.md#listening).

## Where the voice comes from

- **The desktop app on a Mac** uses the best macOS voice for the language: a Siri voice, then a
  Premium one, then Enhanced, then the plain one. Better voices are downloaded in System
  Settings > Accessibility > Spoken Content > System Voice > Manage Voices. One silent helper
  process starts when a chat with something to hear is on screen, so a press is heard at once,
  and ends after five idle minutes.
- **Everywhere else** (the phone, and the web app without a Mac's desktop app) a Mac host makes the
  sound and this device plays it: the chat's own host if it is a Mac, else any other connected
  one. The Mac plays nothing itself. It uses the best voice that its `say` command lists, which
  leaves the Siri voices out: only the desktop app can use those.
- **Without a Mac host** the web app falls back to the browser's own voices.

When there is no voice for the language, a message says so.

The host reads a text into a file in about 0.7 seconds. So that a press is not that slow, a
client that depends on a host asks for the sentences of a finished reply while they are on
screen, one at a time and behind every press. Single words are made when pressed. Both sides
keep what they made: the client 8 MB and the host 32 MB of the most recently used.

Off a Mac, a host has nothing to offer. An older host is not asked, because only a host that
reports the `hostSpeech` feature is.

## Code

- `packages/app/src/ypaseo/speech/`: `say-link.ts` and `gloss.ts` parse, `gloss-card.tsx` and
  `say-button.web.tsx` render, `player.ts` holds the one thing being spoken, `engine.web.ts` and
  `engine.ts` (phones) find a voice, `host-sounds.ts` fetches sound from a host, and
  `word-question.ts` keeps the marked words, as attachments of the draft, and `opened-cards.ts`
  the opened cards. `submit.ts` puts both into the message as text. `checked-ipa.ts` asks the host's
  program for the pronunciations, which `packages/server/src/ypaseo/ipa-check.ts` runs
  (`speech.check_ipa`).
- `packages/server/src/ypaseo/speech.ts`: reads a text into a sound file with `say`. The text goes
  in as input, never as an argument, and without `say`'s embedded `[[ ]]` commands. The request is
  `speech.synthesize_text` in `packages/protocol/src/ypaseo/speech.ts`.
- `packages/desktop/src/ypaseo-speech.ts`: the macOS helper. It runs in Apple's own `osascript`
  because the Siri voices are visible only to Apple's programs. `YPASEO_SPEECH_VOLUME=0` silences
  it for a test.
- `packages/app/src/ypaseo/evil/commands/speech.web.ts`: the keys.
- Tests: beside each file, and `packages/app/e2e/browser/ypaseo-speech.spec.ts`.
