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
2. their pronunciation (IPA). To give only some of them, or none,
   [leave this line out](#pronunciations-of-some-words);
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

Lines that start with another mark (`#`, `%`, `~`, `&`, `*`, `^`, `!`, `<` or `>`, unless a digit
follows) are ignored, so that later additions do not break older apps.

`-` leaves a cell empty, or a whole line. Rows of different lengths are shown as far as they go.
Keep the lines readable. Clients without word cards show the block as written.

### Pronunciations of some words

From Y 25 on, a pronunciation can stand behind its word, between slashes, and its line is left out:

````markdown
```gloss-de
Guten | Abend, | ich | bin | Anna /ˈana/ | Petersen /ˈpeːtɐzn̩/.
good | evening | I | am | Anna | Petersen
= Good evening, I'm Anna Petersen.
```
````

- It is taken out of the word, so it is never shown there, spoken, copied or compared with an
  answer. The card shows it where it shows every other pronunciation. In a `blank` card it may stand
  behind a box: `[Petra] /ˈpeːtʁa/`.
- A space comes before the first slash, and none stands right inside the slashes. So `und/oder`,
  `km/h` and `1 / 2 / 3` stay text.
- Several in one cell are joined by a space.
- Three lines without a mark are still words, pronunciations and meanings. Two are words and
  meanings, unless the second has only `-`: then it is a pronunciation line without any. If a word
  has both, the one behind it wins.

Before Y 25 an app shows and speaks the slashes, and takes two lines for words and pronunciations.

### Choosing what to cover

A word box shows `···` in place of its meaning until you press it. Pressing the box speaks the
word. The translation is covered in the same way: grey bars stand where its words are, and a press
shows the text in place, so nothing moves. Another press covers it again. Opening it opens no word,
and no word opens it. Use one of these fence names, without spaces, since Markdown passes on only
the first word.

- `gloss-de` shows the sentence and its pronunciation, and covers the translation and the meanings.
  Before Y 20 the translation stood there from the start.
- `gloss-de-open` shows the translation and all meanings.
- `gloss-de-quiz` looks the same as `gloss-de`, but the reader's next message tells you what they
  opened (see "What the reader opened").
- `gloss-de-hidden` starts with play buttons and one covered box per word. Press a box to hear
  the word and uncover it with its pronunciation. Press once more for the meaning. A
  [word cut into parts](#words-cut-into-parts) takes a press for each. **Next part** uncovers the first
  covered part, never a meaning. **Show the text** uncovers all words at once. When the text is complete, the sentence and pronunciation appear
  below the boxes. **Show the translation** opens the translation alone.

Four more names make [exercises](#exercises-the-reader-writes-the-sentence)
([one of them](#exercises-the-reader-says) is said aloud).

A name that an app does not know, such as `gloss-de-later`, shows a listening card from Y 20 on, so
that a new kind of card gives nothing away. Older apps show it as `gloss-de`.

On a listening card, **Hide again** covers everything you opened, including individual meanings. It
appears once the translation is open, or without a translation line once the text is complete.

### Words cut into parts

From Y 26 on, a `·` in the first row cuts a word, and the meanings can say what each part means:

````markdown
```gloss-de
Die | Haus·tür | ist | ab·geschlossen.
the | house·door = front door | is | off·locked = locked
= The front door is locked.
```
````

`Haustür` is one box with two connected parts, `Haus` and `tür`, each with its own spelling,
pronunciation and meaning. The bar below them has the meaning of the whole word. If only its
pronunciation as a whole is known, that stands in the bar too, once the word is uncovered.

- On `gloss-de` and `gloss-de-quiz` cards the parts are there from the start. The meaning of each part
  and that of the whole word are covered, and each opens with its own press.
- On a listening card the first press on a part shows how it is written and said, the next one what it
  means. The bar opens on its own at any time.
- An `open` card shows everything.
- An exercise only takes the cuts out and uses the meaning of the whole word. A cut may stand inside
  a box: `[Haus·tür]`.

Writing them:

- The `·` is never shown, spoken, copied or compared with an answer.
- It stands between two letters or digits. `3 · 4` is text. In Catalan (`ca`) `·` is a letter and
  cuts nothing.
- Beside a hyphen it is one cut together with it. In a word that is cut, every hyphen and space cuts
  too, so `8-·Uhr-·Zug` and `8-Uhr-·Zug` both have three parts. The hyphen stays with the part before it.
- In the meanings, `=` with a space on both sides separates the parts from the whole. Give as many
  parts as the word has, and `-` for one without a meaning of its own: `-·caught = managed to catch`.
  With another number only the whole meaning counts.
- Without `=` the parts have no meanings of their own. The box then has one meaning, below the parts.
- A word without `·` stays as it is, also with a hyphen, unless its meaning has the parts:
  `U-Bahn` above `under·train = subway`.
- Parts that are too wide for the screen go on in a second row inside the box.

Every press speaks the whole word. Before Y 26 an app shows and speaks the `·`, and shows the meaning
as written.

### Splitting words on a listening card, the older way

````markdown
```gloss-de-hidden
Die | Zugfahrt | beginnt | heute.
- | - | - | -
the | train journey | begins | today
= The train journey starts today.
+ Zug·fahrt
```
````

This works from Y 15 on and on listening cards only. The optional `+` line lists multipart words in any
order, separated by `|`. Put `·` between pieces.
Here `Zugfahrt` is one box with two connected segments, both `···` and equally wide, so the reader
sees how many parts the word has. Each segment opens with its own press, in any order, and shows its
text with its pronunciation below, if the [host's program](#pronunciations-from-a-program) knows
that. **Next part** goes from left to right. Once all segments are open, the whole word's
pronunciation stands below them, and the next press shows its one meaning. A press always speaks the
whole word. Before Y 24 the parts opened from left to right only: `Zug···`, then `Zugfahrt`.

The app takes the spelling and punctuation from the first row and applies the cuts to every matching word. It compares letters and digits
without regard to case. It accepts `+` or `‧` between pieces too. You can repeat the entire row
or put `-` for words without cuts. Empty pieces and unmatched entries change nothing.

A word without cuts takes one press. On a listening card, a space or a hyphen within a cell also separates pieces.
Punctuation stays with the piece it touches. A cell without letters or digits starts uncovered.
Other modes and apps before Y 15 skip the `+` line.

Chat find skips listening cards, exercises and covered answers. The host cannot tell which ones you opened
on this device. Copying a card copies the sentence, pronunciation and translation visible on
screen. Copying a message as Markdown keeps the block and turns a `say:` link into its text.

### Exercises: the reader writes the sentence

From Y 21 on, three more names make a card with text boxes. The lines are those of any other card,
and an app before Y 20 would show the answer, so ask for an updated app before you use them. Y 20
shows them as listening cards.

````markdown
```gloss-de-write
@ Anna
Der | Zug | fährt | heute | nicht.
deːɐ̯ | tsuːk | fɛːɐ̯t | ˈhɔʏtə | nɪçt
the | train | goes | today | not
= The train isn't running today.

Wann | fährt | der | nächste?
van | fɛːɐ̯t | deːɐ̯ | ˈnɛːçstə
when | goes | the | next one
= When does the next one leave?
```
````

- `gloss-de-write` shows the `=` line with one text box below it, and covers everything else. The
  `=` line may also be a task ("You are late. Apologize."), and then the words may be missing.
- `gloss-de-order` does the same and adds the words, shuffled and without the punctuation around
  them. A press writes a word at the end of the text box, and another press takes it out. The
  reader can type there too.
- `gloss-de-blank` shows the sentence with a small box for each part in square brackets. That can
  be a word or a part of one: `Ich | gehe | mit | mein[em] | Hund.` A card without brackets shows
  nothing. The translation is covered, and one press opens it.

A block can hold several sentences, with an empty line between them. One `@` line counts for all
of them; a sentence can also have its own.

**Help** opens in steps. The first press shows a box per word with its meaning, and a press on one
of these shows and speaks that word. **Show the answer** shows the whole sentence with its
pronunciation and play buttons. On an `order` card, whose words lie there already, that is the only
step. The app does not judge what the reader wrote, because a sentence has many good answers. Your
reply does.

Everything written goes out with the reader's next message, below what they typed and any
questions about marked words, in the order of the cards:

```text
Is that right?

„The train isn't running today.“ → Der Zug nicht fährt heute.
„Ich gehe mit mein___ Hund in ___ Park.“ → em, …

---
Opened: while writing: „heute“, all of „When does the next one leave?“
```

- Quotation marks hold what the card asked, with `___` for each box. The answers for several boxes
  are separated by `, `; `…` is a box left empty. An exercise without any answer has no line.
- `while writing` names the words the reader opened under **Help**, and `all of` the sentences they
  opened entirely. On a `blank` card, the bare question means they opened its translation. If the
  reply also had `quiz` or `hidden` cards, this part follows a `; `. Without help the line reads
  `Opened: nothing`.

After sending, the boxes are closed and show what was sent. The sentence below them is covered
until the reader presses it: one good answer to compare with. **Write it again** opens the box for
another try, which goes out as a new answer. Until the message is sent, the answers belong to the
chat's draft, like marked words, and a message that could not be sent gives them back.

### Exercises the reader says

From Y 23 on, `gloss-de-speak` shows the sentence for the reader to say aloud, and `write` and
`order` cards have **Say it** too, so that the reader can say the answer instead of writing it, or
as well. The recording itself reaches the model. Nothing turns it into text on the way, so the
model hears the pronunciation. An app before Y 23 shows a `speak` card as a listening card.

````markdown
```gloss-de-speak
Ich | muss | mich | beeilen.
ɪç | mʊs | mɪç | bəˈʔaɪlən
I | must | myself | hurry
= I have to hurry.
```
````

- The microphone needs a model that takes audio (at the end of 2026, only `gpt-6.3-astra`) and a host
  that passes audio on. With another model a `speak` card says so, and the other cards leave the
  button out.
- **Say it** starts recording and **Stop** ends it, after a minute at the latest. The reader can
  listen to it, say it again or remove it until the message is sent. A `speak` card covers the
  translation as other cards do. **Hear it first** plays the sentence and shows its pronunciation
  and words.
- The recordings travel as audio files with the reader's next message, numbered in the order of
  their lines. If the reader added audio files of their own, those count first.

```text
„Ich muss mich beeilen.“ → (spoken, recording 1)
„The train isn't running today.“ → (spoken, recording 2)
„When does the next one leave?“ → Wann fährt der nächste? (spoken, recording 3)

---
Opened: while writing: „heute“; before speaking: all of „Ich muss mich beeilen.“
```

- The first two were only said, the third was written and said. The model gets the files as part of
  the message and needs no tool to hear them.
- `before speaking: all of` names the `speak` sentences the reader heard first. The bare sentence
  means they only opened its translation.

After sending, a `speak` card shows how the sentence sounds, with play buttons, beside the reader's
own recording. Recordings stay on the device that made them. The oldest are deleted when all of them
take more than 20 MB, about ten minutes of speech. The host keeps the files it received, like every
attached file.

### Pronunciations from a program

A model gets a pronunciation wrong now and then, and writing them all takes time. A program on the
chat's host can correct them and fill in the missing ones. Then leave the line out, or write `-` for
it or for a cell of it. Before Y 25 the line must be there: without it, the card shows the meanings
as the pronunciation.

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
{"language":"de","words":["Die","Haustür!"],"ipa":["diː",""],"pieces":[[],["Haus","tür!"]]}
{"ipa":["diː","ˈhaʊ̯styːɐ̯"],"pieces":[[],["ˈhaʊ̯s","tyːɐ̯"]]}
```

- `words` are the cells of the card, with their punctuation. From Y 25 on they have the pronunciation
  [behind the word](#pronunciations-of-some-words) too, as written: `Petersen /ˈpeːtɐzn̩/.`. So the
  program knows that it stands at its word, while one in the line of its own may have slipped.
  `ipa` has an entry for each word, which is empty where that line has none.
- The answer has as many entries. Change one only if it is wrong, and leave it empty if the word is
  unknown: an empty entry changes nothing on the card.
- `pieces` comes from Y 24 on, and only for a card with a cut word (before Y 26 only for a listening
  card): for each word its parts as the card cuts them, with their punctuation, or an empty list. The answer may have `pieces` too,
  with the pronunciation of each part, or an empty list for a word where they are unknown. A program
  that leaves it out still works: the card then shows no pronunciation until the word is complete.
- The program keeps running while it is asked, and ends after five idle minutes. An answer that
  takes longer than 5 seconds counts as a failure; a program that failed is started again after 30
  seconds at the earliest.
- The host's log (`$PASEO_HOME/daemon.log`, "Pronunciation check has a problem") says what went
  wrong.

A card asks once it is finished, and shows what the model wrote until the answer is there, or when
none comes. If its pronunciation is missing, the line for it stays free meanwhile. The app remembers
the answers until it is closed. A copy has the corrected pronunciation. Apps and hosts from Y 6 on
do this; an older host is not asked, because it does not report the `ipaCheck` feature.

If a word stays without a pronunciation, [the next message says so](#words-without-a-pronunciation).
The card then asks again when it comes back into view and when the agent's turn ends (from Y 31 on),
because the agent may have taught the program the word.

### When the reader asks about a word

The reader can hold a complete word or a `say:` link to mark it. The draft shows the word alone,
even when the rest of the sentence is covered. Their next message then ends with one line
per mark. An empty line and `---` set these lines apart from what the reader wrote:

```text
Um vs für?

---
Please explain „heute“ in „Der Zug fährt heute nicht.“
Please explain „der Bahnhof“
Please explain the grammar of „Der Zug fährt heute nicht.“
```

The first form is a word of a card in its sentence; the second is the text of a `say:` link. The
third asks about a whole card, whose sentence is never cut (from Y 17 on). The wording is fixed, so
instructions for an agent can quote it. A message that consists of such lines alone has no `---`.
Apps before Y 17 leave only the empty line.

Every card has **Explain grammar** after its last word. Pressing it asks for the grammar of the
sentence with your next message, and pressing it again takes that back. It speaks and opens
nothing, so it does not count for the line below. On a listening card it waits until the whole text
is uncovered, since the mark above the text box shows the sentence. Hiding the card again keeps the
mark.

### What the reader opened

From Y 15 on, when the reply contains `hidden` or `quiz` cards, the next message ends with a line
like one of these, after any questions about marked words. Without such questions the `---` stands
above this line. Only [words without a pronunciation](#words-without-a-pronunciation) come after it.

```text
Opened: nothing
Opened: „Treppe“
Opened: only the text of „Haustür“, „Wo ist der Schlüssel?“
Opened: „Der Schlüssel liegt unter der alten …“, „Treppe“; only the text of „Haustür“
Opened: all 8
Opened: all 8, „Treppe“
Opened: „tür“ in „Haustür“
Opened: „Haustür“, the parts of „Haustür“
```

- A sentence means its translation was opened. A word means its meaning was opened in its box.
  Both can appear. A sentence longer than seven words is cut after six.
- `only the text of` names a listening card if its whole text was uncovered, otherwise each word
  with at least one piece uncovered. Each name appears once. A meaning takes precedence over text.
- `„tür“ in „Haustür“` means the reader opened what that part of a
  [cut word](#words-cut-into-parts) means, and `the parts of „Haustür“` that they opened it for every
  part that has a meaning. `„Haustür“` alone is the meaning of the whole word. A word with an open
  part is not listed under `only the text of`.
- `all 8` means the reader opened every translation on eight quiz and listening cards. If even one
  has no translation line, the message lists names instead.
- `nothing` means the reader opened no part of any quiz or listening card. Plain and `open` cards
  never count. A reply with only those cards gets no line.

Closing a card again does not take it back. The reply is everything the agent wrote since the
reader's last message. It is told once, so a second message without a new reply has no such line.
A message that starts with `/` is a command and stays as it is; the next message tells it. This
wording is fixed too. Only cards opened on the device sending the message count.

### Words without a pronunciation

From Y 31 on, if the chat's host has a [program for pronunciations](#pronunciations-from-a-program),
the next message also names the words that the reader saw without one, because the reply gave none
and the program knows none. This is always its last line:

```text
Opened: „Treppe“
No IPA: „Sara“, „Anna Petersen“
```

- Put the pronunciation [behind such words](#pronunciations-of-some-words) from then on, and behind
  others of their kind, such as names.
- If the program can learn words, teach it these. The cards on screen fill in when your turn ends.
- A name is what one box of the card holds, without the punctuation around it. With two words in the
  box, only one of them may be unknown.
- A word that is still covered, on a listening card or an exercise, is not named.
- Each reply is told once, and a message has at most 20 names. The app has to have shown the card
  since it was opened, because it does not ask the program about others.

## Listening

- The speaker speaks slowly, at about two thirds of the natural speed, and a natural Siri voice at
  the slowest speed it has. **1×** on a card is the
  natural speed. On the small speaker in a sentence that is Shift-click or right-click.
- Pressing again stops playback unless the press uncovers more of a word. Then it repeats the word.
- **Hold** a complete word of a card, or a speaker or link in a sentence, to ask about it in your next
  message. ⌘-click or Ctrl-click does the same, and on the keyboard `m` or `F` with the letters of the
  word. It gets a question mark, and appears above the text box with a × to take it back; holding it
  again does that too. Nothing is spoken, and a quiz card keeps its answer. The marks belong to the
  chat's draft: they stay when you leave the chat and go once the message is sent.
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
  one. The Mac plays nothing itself. It uses the same voices as the desktop app. When a Siri voice
  fails there, as it does without anybody logged in at the screen, the best other voice speaks for
  five minutes before the host tries again.
- **Without a Mac host** the web app falls back to the browser's own voices.

When there is no voice for the language, a message says so.

### Sounds that are ready before the press

A Siri voice takes about 0.5 seconds for a word and 1.2 for a sentence. From Y 25 on, nobody waits for
that. The Mac host makes the sounds of a word card as soon as the agent has written its last line,
while the rest of the reply is still on its way, and the app fetches them when the card is on
screen: every sentence and every word slowly, from top to bottom, and then the sentences at natural
speed. A word at natural speed is only made when pressed, and so is a text of more than 500 letters.

- The host starts by itself only in chats where an app asked for a sound in the last 24 hours. An open
  app does that for every card and `say:` link on screen, without a press. Chats that nobody listens to
  cost nothing.
- The host uses one voice and reads one text at a time. What somebody presses goes first, right
  after the text that is being read.
- The host keeps 300 MB of sounds in `$PASEO_HOME/cache/ypaseo-sounds`. Each app keeps 100 MB: a phone
  in its cache folder, which Android leaves out of its backup and may empty when space runs out, and
  a browser or the desktop app in IndexedDB. What was unused for longest is deleted first. These sounds
  play without a connection too, also after a restart.
- The Mac's desktop app plays the kept sounds as well. What is not there yet it speaks by itself, so
  it never waits for a host.
- A sound belongs to the voice that made it. After you chose another voice in the System Settings, the
  host notices within five minutes, and an app at its next connection or within ten minutes. The sounds
  are then made again. While another voice stands in for a Siri voice that failed, nothing is made
  ahead, and apps do not keep what it says.

Raise `SOUND_VERSION` in `packages/server/src/ypaseo/speech.ts` when the same text and voice give
another sound, for example with another file format or speed. That puts all kept sounds out of date.

Off a Mac, a host has nothing to offer. An older host is not asked, because only a host that
reports the `hostSpeech` feature is. One that does not report `preparedSounds` is only asked after a
press.

## Code

- `packages/protocol/src/ypaseo/gloss/`: `gloss.ts` and `exercise.ts` parse the cards, and `sounds.ts`
  lists what can be heard on one, for the host and the app.
- `packages/app/src/ypaseo/speech/`: `say-link.ts` parses the links, `gloss-card.tsx` and
  `say-button.web.tsx` render, `player.ts` holds the one thing being spoken, `engine.web.ts` and
  `engine.ts` (phones) find a voice, `host-sounds.ts` fetches sound from a host,
  `sound-store.ts` keeps it, `known-voices.ts` remembers which voice each host has, and
  `word-question.ts` keeps the marked words, as attachments of the draft, and `opened-cards.ts`
  the opened cards. `word-segments.tsx` and `cut-word.tsx` draw a word cut into parts, the second one
  when the parts have meanings. `exercise-card.tsx` draws the exercises (the parts it
  shares with the other cards are in `card-parts.tsx`), `exercise-answer.ts` keeps the answers in
  the draft, and `exercise-focus.ts` finds the next box, and
  `exercise-room-view.tsx` keeps the exercise above a phone's keyboard. `submit.ts` puts all of this into the
  message as text. `checked-ipa.ts` asks the host's
  program for the pronunciations, which `packages/server/src/ypaseo/ipa-check.ts` runs
  (`speech.check_ipa`), and `missing-ipa.ts` tells the agent which words stay without one.
- `packages/server/src/ypaseo/speech.ts`: reads a text into a sound file with `say`, or through
  `siri-voice.ts` when the best voice is a Siri voice, which `say` cannot use. That one works like
  the desktop's helper and has the same traps, so it has a `siri-voice.local.test.ts` too. The text goes
  in as input, never as an argument, and without `say`'s embedded `[[ ]]` commands. The requests are
  `speech.synthesize_text` after a press and `speech.get_sounds` before one, in
  `packages/protocol/src/ypaseo/speech.ts`. `card-watch.ts` finds the finished cards in what agents
  write, `speech-queue.ts` holds the line, and `sound-files.ts` keeps the sounds.
- `packages/desktop/src/ypaseo-speech.ts`: the macOS helper. It runs in Apple's own `osascript`
  because the Siri voices are visible only to Apple's programs. It has the voice write its sound
  into buffers and plays them itself, because macOS cuts a Siri voice off after 2.4 seconds when
  it speaks by itself (`speakUtterance`). It uses one synthesizer for everything, as each loads its
  own copy of the voice (280 MB), and writes one text at a time. Nothing cancels a text that is
  being written, so stopping a long one replaces the helper. `YPASEO_SPEECH_VOLUME=0` silences it
  for a test. After a macOS update, run `ypaseo-speech.local.test.ts` beside it, which uses the
  real voices.
- `packages/app/src/ypaseo/evil/commands/speech.web.ts`: the keys.
- Tests: beside each file, and `packages/app/e2e/browser/ypaseo-speech.spec.ts`. Their hosts use `say`
  only (`YPASEO_SIRI_VOICES=off`), so they do not slow down the voice somebody is listening to.
