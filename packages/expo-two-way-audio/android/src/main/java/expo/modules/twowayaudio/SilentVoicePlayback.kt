import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.util.Log

/** The engine's playback track: 16-bit mono PCM, voice-communication usage, its own session. */
internal fun createVoiceCommunicationTrack(audioManager: AudioManager, sampleRate: Int): AudioTrack =
    AudioTrack(
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build(),
        AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT),
        AudioTrack.MODE_STREAM,
        audioManager.generateAudioSessionId(),
    )

/**
 * Plays zeros on a voice-communication track until [stop]. Some Bluetooth headsets send their
 * microphone audio only while the call route also carries playback (the mic test's M1 method).
 * The writer thread owns the track and releases it, so [stop] never blocks its caller.
 */
internal class SilentVoicePlayback private constructor(private val track: AudioTrack) {
    @Volatile private var running = true

    private val writer = Thread({
        val silence = ByteArray(CHUNK_BYTES)
        try {
            // Blocking writes pace the loop at real time.
            while (running && track.write(silence, 0, silence.size) >= 0) Unit
        } catch (error: Exception) {
            Log.w("AudioEngine", "silent playback stopped", error)
        } finally {
            runCatching { track.stop() }
            runCatching { track.release() }
        }
    }, "silent-voice-playback")

    fun stop() {
        if (!running) return
        running = false
        // Ends a write in progress; the writer then stops and releases the track.
        runCatching { track.pause() }
    }

    companion object {
        private const val SAMPLE_RATE = 16_000
        /** 20 ms at 16 kHz. */
        private const val CHUNK_BYTES = 640

        fun start(audioManager: AudioManager): SilentVoicePlayback {
            val track = createVoiceCommunicationTrack(audioManager, SAMPLE_RATE)
            try {
                track.play()
            } catch (error: Exception) {
                track.release()
                throw error
            }
            return SilentVoicePlayback(track).also { it.writer.start() }
        }
    }
}
