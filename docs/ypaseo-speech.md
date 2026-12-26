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

`-` leaves a cell empty, or a whole line. Rows of different lengths are shown as far as they go.
The card shows the sentence with its buttons, the pronunciation, the translation, and one box per
word, which speaks that word when pressed. Any other client shows the code block as written, so
keep the lines readable.

Two more modes, each **one word with no spaces**, because the Markdown engine hands over only the
first word of a fence line:

- `gloss-de-hidden` shows only the play buttons and **Show text**: listen first, then read.
- `gloss-de-quiz` shows the sentence and its pronunciation, and keeps back the translation and
  the meanings until **Show meaning**. Pressing a word speaks it and gives away that word only.

Copying a card copies the sentence, the pronunciation and the translation that are on screen.
Copying a message as Markdown keeps the block, and turns a `say:` link into its text.

## Listening

- The speaker speaks slowly, at about two thirds of the natural speed. **1×** on a card is the
  natural speed. On the small speaker in a sentence that is Shift-click or right-click, and on a
  phone a long press.
- Pressing again stops. Pressing another button stops the first.
- Every control has a key: see [Listening](ypaseo-modal-keys.md#listening).

## Where the voice comes from

- **The desktop app on a Mac** uses the best macOS voice for the language: a Siri voice, then a
  Premium one, then Enhanced, then the plain one. Better voices are downloaded in System
  Settings > Accessibility > Spoken Content > System Voice > Manage Voices. One silent helper
  process starts when a chat with something to hear is on screen, so a press is heard at once,
  and ends after five idle minutes.
- **Elsewhere** the browser's own voices are used.

When there is no voice for the language, a message says so.

## Code

- `packages/app/src/ypaseo/speech/`: `say-link.ts` and `gloss.ts` parse, `gloss-card.tsx` and
  `say-button.web.tsx` render, `player.ts` holds the one thing being spoken, `engine.web.ts` finds
  a voice.
- `packages/desktop/src/ypaseo-speech.ts`: the macOS helper. It runs in Apple's own `osascript`
  because the Siri voices are visible only to Apple's programs. `YPASEO_SPEECH_VOLUME=0` silences
  it for a test.
- `packages/app/src/ypaseo/evil/commands/speech.web.ts`: the keys.
- Tests: beside each file, and `packages/app/e2e/browser/ypaseo-speech.spec.ts`.
