import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sqrt

/**
 * One way of opening a headset microphone. Each method differs from M0 (what dictation does
 * today) in the one thing its label names, so a run on a phone shows which choice it rejects.
 */
internal data class MicTestMethod(
    val id: String,
    val label: String,
    val route: Route,
    val source: Int = MediaRecorder.AudioSource.VOICE_COMMUNICATION,
    val sampleRate: Int = 16_000,
    val effects: Boolean = true,
    val playback: Boolean = false,
    val communicationMode: Boolean = true,
    /** Set AudioManager.isBluetoothScoOn once SCO connects, as the engine's legacy route does. */
    val scoOn: Boolean = true,
) {
    enum class Route { COMMUNICATION_DEVICE, LEGACY_SCO }

    companion object {
        val ALL = listOf(
            MicTestMethod("M0", "today's method", Route.COMMUNICATION_DEVICE),
            MicTestMethod("M1", "silent playback", Route.COMMUNICATION_DEVICE, playback = true),
            MicTestMethod(
                "M2", "speech-recognition source", Route.COMMUNICATION_DEVICE,
                source = MediaRecorder.AudioSource.VOICE_RECOGNITION,
            ),
            MicTestMethod("M3", "no effects", Route.COMMUNICATION_DEVICE, effects = false),
            MicTestMethod("M4", "legacy SCO", Route.LEGACY_SCO),
            MicTestMethod(
                "M5", "voice-message style", Route.LEGACY_SCO,
                source = MediaRecorder.AudioSource.DEFAULT,
                sampleRate = 48_000,
                effects = false,
                communicationMode = false,
                scoOn = false,
            ),
            MicTestMethod("M6", "call style", Route.LEGACY_SCO, playback = true),
        )
    }
}

internal enum class MicTestOutcome(val wire: String) {
    HEARD("heard"),
    ZEROS("zeros"),
    NO_DATA("no_data"),
    PHONE_MIC("phone_mic"),
    FAILED("failed"),
    SKIPPED("skipped");

    companion object {
        /** [inputIsHeadset] null: Android did not say which input the recording used. */
        fun of(failed: Boolean, bytes: Long, nonZeroSamples: Long, inputIsHeadset: Boolean?): MicTestOutcome =
            when {
                failed -> FAILED
                inputIsHeadset == false -> PHONE_MIC
                bytes == 0L -> NO_DATA
                nonZeroSamples == 0L -> ZEROS
                else -> HEARD
            }
    }
}

/** PCM16 mono measurements for one method. */
internal class MicTestStats {
    var reads = 0
        private set
    var bytes = 0L
        private set
    var nonZeroSamples = 0L
        private set
    var peak = 0
        private set
    /** Milliseconds after the capture started at which the first non-zero chunk arrived. */
    var firstNonZeroMs: Long? = null
        private set
    private var samples = 0L
    private var squareSum = 0.0

    fun add(buffer: ByteArray, size: Int, elapsedMs: Long) {
        reads++
        bytes += size
        var nonZero = 0
        for (index in 0 until size - 1 step 2) {
            val sample = ((buffer[index].toInt() and 0xff) or
                (buffer[index + 1].toInt() shl 8)).toShort().toInt()
            if (sample != 0) nonZero++
            peak = max(peak, abs(sample))
            squareSum += sample.toDouble() * sample
            samples++
        }
        nonZeroSamples += nonZero
        if (nonZero > 0 && firstNonZeroMs == null) firstNonZeroMs = elapsedMs
    }

    val rms: Int get() = if (samples == 0L) 0 else sqrt(squareSum / samples).toInt()
}

internal class MicTestResult(
    val method: MicTestMethod,
    val outcome: MicTestOutcome,
    val routeReady: Boolean,
    val routeMs: Long,
    val inputType: Int?,
    val inputId: Int?,
    val silenced: Boolean?,
    val stats: MicTestStats,
    val expectedBytes: Long,
    val stopMs: Long,
    val scoStart: Int?,
    val scoEnd: Int?,
    val error: String?,
) {
    fun logLine(): String =
        "mic test ${method.id} ${method.label}: outcome=${outcome.wire} " +
            "route ready=$routeReady ms=$routeMs input=type=$inputType id=$inputId silenced=$silenced " +
            "reads=${stats.reads} bytes=${stats.bytes}/$expectedBytes nonzero=${stats.nonZeroSamples} " +
            "peak=${stats.peak} rms=${stats.rms} firstNonZeroMs=${stats.firstNonZeroMs} " +
            "stopMs=$stopMs sco=$scoStart->$scoEnd" + (error?.let { " error=$it" } ?: "")

    fun toMap(): Map<String, Any?> = mapOf(
        "method" to method.id,
        "label" to method.label,
        "outcome" to outcome.wire,
        "routeReady" to routeReady,
        "routeMs" to routeMs.toDouble(),
        "inputType" to inputType,
        "inputId" to inputId,
        "reads" to stats.reads,
        "bytes" to stats.bytes.toDouble(),
        "expectedBytes" to expectedBytes.toDouble(),
        "nonZeroSamples" to stats.nonZeroSamples.toDouble(),
        "peak" to stats.peak,
        "rms" to stats.rms,
        "firstNonZeroMs" to stats.firstNonZeroMs?.toDouble(),
        "scoStart" to scoStart,
        "scoEnd" to scoEnd,
        "error" to error,
    )
}

internal class MicTestReport(val status: String, val results: List<MicTestResult> = emptyList()) {
    fun toMap(): Map<String, Any?> = mapOf("status" to status, "results" to results.map { it.toMap() })
}

/**
 * Measures each [MicTestMethod] for [CAPTURE_MS] with a Bluetooth headset connected. Blocking:
 * run it on a background thread, never while the engine captures or plays.
 */
@SuppressLint("NewApi", "MissingPermission", "UnspecifiedRegisterReceiverFlag")
@Suppress("DEPRECATION")
internal class HeadsetMicTest(private val context: Context, private val audioManager: AudioManager) {

    fun run(methods: List<MicTestMethod> = MicTestMethod.ALL): MicTestReport {
        if (!headsetConnected()) {
            Log.i(TAG, "mic test: no Bluetooth headset connected")
            return MicTestReport("no_headset")
        }
        val results = methods.map { method ->
            val result = measure(method)
            Log.i(TAG, result.logLine())
            SystemClock.sleep(PAUSE_MS)
            result
        }
        Log.i(TAG, "mic test summary ${results.joinToString(" ") { "${it.method.id}=${it.outcome.wire}" }}")
        return MicTestReport("ok", results)
    }

    private fun headsetConnected(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.availableCommunicationDevices.any { isBluetoothCommunicationSink(it.type, it.isSink) }
        } else {
            audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
            }
        }

    /** The last SCO audio state Android broadcast, or null if it never did. */
    private fun scoState(): Int? =
        register(null)?.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, AudioManager.SCO_AUDIO_STATE_ERROR)

    private fun measure(method: MicTestMethod): MicTestResult {
        val stats = MicTestStats()
        val expectedBytes = method.sampleRate * 2L * CAPTURE_MS / 1000
        val scoStart = scoState()
        if (method.route == MicTestMethod.Route.COMMUNICATION_DEVICE && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return MicTestResult(
                method, MicTestOutcome.SKIPPED, false, 0, null, null, null, stats, expectedBytes, 0,
                scoStart, scoStart, "needs Android 12",
            )
        }
        var routeReady = false
        var routeMs = 0L
        var inputType: Int? = null
        var inputId: Int? = null
        var silenced: Boolean? = null
        var scoEnd: Int? = null
        var error: String? = null
        var stopMs = 0L
        var recorder: AudioRecord? = null
        var track: AudioTrack? = null
        var scoReceiver: BroadcastReceiver? = null
        val effects = mutableListOf<AudioEffect>()
        try {
            if (method.communicationMode) audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
            val routeStarted = SystemClock.elapsedRealtime()
            when (method.route) {
                MicTestMethod.Route.COMMUNICATION_DEVICE -> routeReady = selectCommunicationDevice()
                MicTestMethod.Route.LEGACY_SCO -> {
                    val connected = CountDownLatch(1)
                    if (scoStart == AudioManager.SCO_AUDIO_STATE_CONNECTED) connected.countDown()
                    val receiver = object : BroadcastReceiver() {
                        override fun onReceive(context: Context, intent: Intent) {
                            val state = intent.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, -1)
                            if (!isInitialStickyBroadcast && state == AudioManager.SCO_AUDIO_STATE_CONNECTED) {
                                connected.countDown()
                            }
                        }
                    }
                    scoReceiver = receiver
                    register(receiver)
                    audioManager.startBluetoothSco()
                    routeReady = connected.await(SCO_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    if (routeReady && method.scoOn) audioManager.isBluetoothScoOn = true
                }
            }
            routeMs = SystemClock.elapsedRealtime() - routeStarted

            if (method.playback) track = startSilentPlayback()
            val bufferSize = max(
                AudioRecord.getMinBufferSize(method.sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT),
                method.sampleRate / 5,
            )
            val record = AudioRecord(
                method.source, method.sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufferSize,
            )
            recorder = record
            check(record.state == AudioRecord.STATE_INITIALIZED) { "AudioRecord could not initialize" }
            if (method.effects) {
                if (AcousticEchoCanceler.isAvailable()) {
                    AcousticEchoCanceler.create(record.audioSessionId)?.let { it.enabled = true; effects += it }
                }
                if (NoiseSuppressor.isAvailable()) {
                    NoiseSuppressor.create(record.audioSessionId)?.let { it.enabled = true; effects += it }
                }
            }
            record.startRecording()
            check(record.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "AudioRecord could not start" }
            capture(record, track, stats)
            // Read after capturing: Android can move a recording after it starts.
            record.routedDevice?.let { inputType = it.type; inputId = it.id }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                silenced = record.activeRecordingConfiguration?.isClientSilenced
            }
        } catch (failure: Exception) {
            error = failure.message ?: failure.javaClass.simpleName
        } finally {
            scoEnd = scoState()
            val stopStarted = SystemClock.elapsedRealtime()
            runCatching { recorder?.stop() }
            runCatching { recorder?.release() }
            stopMs = SystemClock.elapsedRealtime() - stopStarted
            effects.forEach { runCatching { it.release() } }
            track?.let { runCatching { it.stop() }; runCatching { it.release() } }
            if (method.route == MicTestMethod.Route.COMMUNICATION_DEVICE && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runCatching { audioManager.clearCommunicationDevice() }
            }
            if (method.route == MicTestMethod.Route.LEGACY_SCO) {
                runCatching { audioManager.isBluetoothScoOn = false }
                runCatching { audioManager.stopBluetoothSco() }
            }
            scoReceiver?.let { runCatching { context.unregisterReceiver(it) } }
            runCatching { audioManager.mode = AudioManager.MODE_NORMAL }
        }
        val outcome = MicTestOutcome.of(
            error != null, stats.bytes, stats.nonZeroSamples, inputType?.let { isBluetoothMicrophone(it) },
        )
        return MicTestResult(
            method, outcome, routeReady, routeMs, inputType, inputId, silenced, stats, expectedBytes, stopMs,
            scoStart, scoEnd, error,
        )
    }

    /** SCO state broadcasts come from the system, so a non-exported receiver still gets them. */
    private fun register(receiver: BroadcastReceiver?): Intent? {
        val filter = IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(receiver, filter)
        }
    }

    /** The engine's choice: the first Bluetooth headset sink, then wait until Android reports it. */
    private fun selectCommunicationDevice(): Boolean {
        val selected = audioManager.availableCommunicationDevices
            .firstOrNull { isBluetoothCommunicationSink(it.type, it.isSink) } ?: return false
        val accepted = try {
            audioManager.setCommunicationDevice(selected)
        } catch (_: IllegalArgumentException) {
            false
        }
        if (!accepted) return false
        val deadline = SystemClock.elapsedRealtime() + BluetoothRouteWait.TIMEOUT_MS
        while (SystemClock.elapsedRealtime() < deadline) {
            if (audioManager.communicationDevice?.id == selected.id) return true
            SystemClock.sleep(POLL_MS)
        }
        return audioManager.communicationDevice?.id == selected.id
    }

    /** The engine's playback track parameters, playing zeros. */
    private fun startSilentPlayback(): AudioTrack {
        val bufferSize = AudioTrack.getMinBufferSize(16_000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val track = AudioTrack(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
            AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(16_000)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build(),
            bufferSize,
            AudioTrack.MODE_STREAM,
            audioManager.generateAudioSessionId(),
        )
        track.play()
        return track
    }

    /** Non-blocking reads, so a stalled route cannot hold the test past [CAPTURE_MS]. */
    private fun capture(record: AudioRecord, track: AudioTrack?, stats: MicTestStats) {
        val buffer = ByteArray(1024)
        val silence = ByteArray(640)
        val started = SystemClock.elapsedRealtime()
        while (true) {
            val elapsed = SystemClock.elapsedRealtime() - started
            if (elapsed >= CAPTURE_MS) break
            track?.write(silence, 0, silence.size, AudioTrack.WRITE_NON_BLOCKING)
            val read = record.read(buffer, 0, buffer.size, AudioRecord.READ_NON_BLOCKING)
            if (read < 0) throw IllegalStateException("AudioRecord read failed: $read")
            if (read > 0) stats.add(buffer, read, elapsed) else SystemClock.sleep(POLL_MS)
        }
    }

    companion object {
        private const val TAG = "AudioEngine"
        const val CAPTURE_MS = 2_500L
        const val SCO_TIMEOUT_MS = 3_000L
        const val PAUSE_MS = 300L
        private const val POLL_MS = 10L
    }
}
