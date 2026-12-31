# Voice messages

YPaseo fork. A dictation for a model that hears goes out as the recording itself. What the speech
service understood is kept beside it for the person, and the model does not get it: a wrong
transcript would mislead a model that can listen for itself.

## In the app

- With a model that hears (see [Audio input](providers.md#audio-input)) on a host that advertises
  `features.audioTranscripts`, a finished dictation becomes a voice pill in the text box instead of
  text: its length and its first words. With any other model a dictation is text, as before.
- In a chat that exists already, the pill appears as soon as the recording ends, or the message goes
  out, and the text follows: until then the pill says "Transcribing…". It appears on every device,
  also when the message was sent long before. The next recording can start meanwhile. The first
  message of a new chat still waits for its text, because the chat is named after it, and so does
  everything on a host without `features.voiceWordsLater`.
- A tap on a voice pill, in the text box or in a sent message, opens its text with **Play**, **Copy
  text** and **Copy audio**. In the text box there is also **Send as text instead**, which puts the
  text into the message as a dictation would and takes the recording out, and **Remove**.
- A recording that could not be transcribed, or in which the speech service found no words, is
  attached or sent all the same. Only a silent one stays back, with a notice. One that does not
  reach the host falls back to its text, or to the mark of a failed dictation; one without words is
  in Recent dictations then.
- Copied audio can be pasted into another chat whose model hears: **+**, **Paste audio**. The app
  on a Mac also puts the recording on the clipboard as a file, so Cmd+V works there, in the Finder
  and in other apps. The file stays for a week. **Copy audio** is also in Settings, Voice, Recent
  dictations.
- A message that was only spoken can be copied (its text), and rewinding to it puts the recording
  back into the text box.

## On the host

An `uploaded_file` attachment with `role: "audio"` may carry `transcript` and `durationMs`. The
message in the timeline keeps both in its `audio` list.

| The session's model               | It gets                                           |
| --------------------------------- | ------------------------------------------------- |
| hears                             | the audio, without a word about the transcript    |
| does not hear, transcript present | a `speech-to-text` block with the transcript      |
| does not hear, no transcript      | nothing: the message is refused, as for any audio |

The choice is made when the message is handed to the provider, so a message that waited in the queue
while the model changed still arrives. Titles, queue rows, the history handed to a new provider,
and `paseo logs` use the transcript. Codex remembers only the path of its copy of a recording, so
the transcript is written beside that copy, for a history that is read back from Codex.

Messages that share a prompt keep their own recordings. Before, a message with a sender or in a
batch lost its audio.

### Text that comes later

An attachment with `wordsLater` was sent before it was transcribed. The app that recorded it sends
the text with `voice.save_words.request` when it has it, empty if nothing was understood, and the
host writes it to a file beside the recording (its path plus `.txt`), and beside Codex's copy. The
message in the timeline is not rewritten: whoever reads the chat (a device, a search, `paseo logs`,
a new provider) gets the text filled in, and a message that waited in the queue is delivered with
it. A device that shows the message meanwhile looks for the file for about two minutes. After an
hour without a file nobody waits any longer, for example because the app was closed over it; the
recording is in Recent dictations then, on the device that made it.

## From the command line

```sh
paseo send ID --audio one.wav --audio two.wav --audio-text "What was said in one"
```

`--audio` is repeatable and keeps its order; the message may have no text then. The first
`--audio-text` belongs to the first `--audio`, and an empty one skips it. Files are uploaded when the
command runs. It works with `--no-wait`, `--json` and every `--behavior`.

Each of these errors means that nothing was sent:

| Code                       | Meaning                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `AUDIO_UNSUPPORTED`        | The model does not hear (or its provider does not say) and a recording has no text, or the host is too old |
| `AUDIO_TOO_LARGE`          | Over 25 MB                                                                                                 |
| `AUDIO_BAD_FORMAT`         | Empty, or not WAV, MP3, M4A, WebM or Ogg by its name                                                       |
| `AUDIO_READ_ERROR`         | The file could not be read                                                                                 |
| `AUDIO_TEXT_WITHOUT_AUDIO` | More texts than recordings                                                                                 |
| `AUDIO_UPLOAD_FAILED`      | The host did not take the file                                                                             |

`paseo inspect ID --json` has `HearsAudio`: `true`, `false`, or `null` when the provider does not say.

## Code

`packages/protocol/src/ypaseo/voice-text.ts`, `packages/server/src/ypaseo/voice-messages.ts`,
`packages/app/src/ypaseo/voice-message/`, `packages/desktop/src/ypaseo-copy-audio.ts`,
`packages/cli/src/ypaseo/{send-audio,hears-audio}.ts`. Browser tests:
`e2e/browser/ypaseo-voice-message.spec.ts`, and `ypaseo-say-it.spec.ts` for a message that also has
recordings from exercise cards, which are numbered after the ones attached by hand.
