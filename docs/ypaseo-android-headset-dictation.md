# Android dictation with a Bluetooth headset (YPaseo)

Written by Claude (Opus 5.5), 2026-12-06, from logs the fork's owner collected on their own
phone. The ledger entry in `YPASEO.md` ("Android dictation recovers from a silent Bluetooth
microphone") says what the fork changes; this file records why.

## The fault

With a Bluetooth headset connected, dictation recorded nothing. Without the headset it worked.
The headset's microphone worked in other apps on the same phone (calls in a Telegram Android
client), so the headset and the phone were fine.

Two app logs (Settings > About > Diagnostics > App diagnostic > Send logs) showed the same
sequence:

- The app asks for the headset as the communication device, and Android accepts it: the route
  changes to `TYPE_BLUETOOTH_SCO` and the engine logs `dictation route ready=true`.
- `AudioRecord` starts on that input, and Android reports it as not silenced.
- Then almost no audio arrives. In one capture of 8.5 s the read loop got 3 chunks of 1024
  bytes, all zero; in another of 3.2 s it got none. The vendor audio layer logged the whole
  capture as muted. Stopping the stalled recorder took about 1.1 s in one binder call.

## Why the existing fallback did not help

The fork already switched to the phone mic after "2 s of silence". It counted silent samples,
not time: 2 s meant 32,000 zero samples at 16 kHz. A link that stalls delivers a few hundred
samples in 8 s, so the count never reached the threshold and the fallback never fired. On the
emulator the silence arrives at full speed, which is why the test there passed.

Fix: the check became a 2 s wall-clock timer on the main thread, which fires whether the reads
return zeros or block. After a fallback the app remembers the headset (by address) and uses the
built-in mic for it until it disconnects, so later dictations do not lose 2 s each. Stopping a
stalled recorder moved off the main thread.

## Finding the cause: the headset mic test

Settings > About > Diagnostics > Test headset microphone records 2.5 s with each of seven
variants, each differing from the dictation path of the time (M0) in one thing, and logs what
each received. The owner's run, counting aloud, with the headset connected:

- **M0, dictation as it was:** voice-communication source, call mode, the communication device
  set to the headset, echo canceller and noise suppressor on, nothing playing. **Zeros.**
- **M1, M0 plus silence played** on a voice-communication output track. **Heard**, from a cold
  start (the headset's call audio link was down before it began).
- **M2, speech-recognition source** instead of voice-communication. **Heard**, but the call
  audio link was already up from M1.
- **M3, M0 without the audio effects.** **Zeros.**
- **M4, the older `startBluetoothSco()` route**, waiting for the link, nothing playing.
  **Zeros.**
- **M5, voice-message style:** normal mode, `startBluetoothSco()`, microphone source, 48 kHz,
  no effects, nothing playing. **Heard**, with the link already up from M4.
- **M6, call style:** M4 plus silence played. **Heard**, from a cold start.

Every variant that worked from a cold start had something playing. Both route APIs (the
communication device and the older SCO call) failed without playback and worked with it, and the
audio effects made no difference. On this phone, a call-mode capture from a Bluetooth headset
gets no audio unless an output stream is active, as it always is in a call. That also explains
why the same headset works in calls in other apps.

How the Telegram Android client records, for comparison: calls run in call mode with call
audio playing. Voice messages record with the default source in normal mode and use the headset
only when a setting to record via Bluetooth is on (off by default), so they usually record from
the phone's own microphone and prove nothing about the headset.

## The fix

Dictation from a headset plays silence on a separate voice-communication output track for the
whole capture (`SilentVoicePlayback.kt`), which is what M1 measured. It keeps the route, source
and effects the app already used. Built-in-mic dictation and two-way voice (which already plays
audio) do not play silence. The test in Diagnostics uses the same class, so a rerun measures
exactly what dictation does.

Music: the silence adds no interruption. While a headset sends its microphone it is in call
mode and cannot play music, and dictation already takes transient audio focus. To keep music
playing, dictate with the phone's microphone (Settings > Voice > Dictation > Microphone).

## Still unverified

- One phone and one headset. Other phones may need M2 or M5 instead; the test in Diagnostics is
  the way to find out.
- M2 and M5 were measured with the link already up, so whether they work from a cold start is
  unknown.
