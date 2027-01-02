import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresApi
import java.util.LinkedList
import java.util.Queue
import java.util.concurrent.Executors
import kotlin.math.pow


class AudioEngine (private val context: Context) {
    private val SAMPLE_RATE = 16000
    private val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
    private val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
    private val STOP_DRAIN_TIMEOUT_MS = 250L

    private enum class RecordingState { IDLE, RECORDING, DRAINING }

    private data class RetiredRecording(
        val recorder: AudioRecord?,
        val completions: List<() -> Unit>,
    )

    private val recordingLock = Any()
    private val eventOrderLock = Any()
    private var recordingState = RecordingState.IDLE
    private var stopGeneration = 0L
    @Volatile private var activeRecorder: AudioRecord? = null
    private val drainCompletions = mutableListOf<() -> Unit>()

    private lateinit var audioManager: AudioManager
    private lateinit var audioTrack: AudioTrack
    @Volatile private var audioFocusRequest: AudioFocusRequest? = null
    private val audioSampleQueue: Queue<ByteArray> = LinkedList()
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null
    // One thread per capture: a read stalled on a dead headset route must not delay the next recorder.
    private val executorServiceMicrophone = Executors.newCachedThreadPool()
    // Stopping a recorder on a stalled route can block in a binder call for over a second.
    private val recorderReleaseExecutor = Executors.newSingleThreadExecutor()
    private val executorServicePlayback = Executors.newFixedThreadPool(1)
    private enum class CaptureMode { CONVERSATION, DICTATION }
    private var captureMode = CaptureMode.CONVERSATION
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var captureSilenced = false
    @Volatile private var captureRequestedAtMs = 0L
    @Volatile private var captureStartedAtMs = 0L
    private var routedInputId: Int? = null
    @Volatile private var usingDeviceMicrophone = false
    private var waitingForRoute: BluetoothRouteWait? = null
    @Volatile private var routedInputIsHeadset: Boolean? = null
    @Volatile private var expectedHeadset = false
    private var routeTimeout: Runnable? = null
    private var pendingDictation: ((Boolean?) -> Unit)? = null
    private var tornDown = false
    private var scoConnected = false
    private var headsetSilenceWatch: HeadsetSilenceWatch? = null
    private var headsetSilenceTimer: Runnable? = null
    private val silentHeadsets = HeadsetFallbackMemory()
    private var silentPlayback: SilentVoicePlayback? = null
    @Volatile private var micTestRunning = false
    private val micTestExecutor = Executors.newSingleThreadExecutor()

    private val scoReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            synchronized(this@AudioEngine) {
                val state = scoState(intent)
                scoConnected = state == AudioManager.SCO_AUDIO_STATE_CONNECTED
                Log.i("AudioEngine", "legacy SCO state=$state ${captureTiming()}")
                if (waitingForRoute?.matchesSco(scoConnected) == true) finishRouteWait(true)
            }
        }
    }

    private val recordRoutingListener = android.media.AudioRouting.OnRoutingChangedListener { routing ->
        if (routing is AudioRecord) onInputRouteChanged(routing)
    }
    private val communicationDeviceListener = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        AudioManager.OnCommunicationDeviceChangedListener { device ->
            synchronized(this) {
                if (!tornDown) {
                    Log.i("AudioEngine", "communication route=${device.description()} ${captureTiming()}")
                    if (waitingForRoute?.matchesDevice(device?.id) == true) finishRouteWait(true)
                }
            }
        }
    } else null
    private val recordingCallback = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
            val sessionId = synchronized(recordingLock) {
                if (recordingState != RecordingState.RECORDING) return
                activeRecorder?.audioSessionId ?: return
            }
            val config = configs.firstOrNull { it.clientAudioSessionId == sessionId }
                ?: return
            logRecordingConfiguration(config)
            setCaptureSilenced(config.isClientSilenced)
        }
    }
    private val deviceCallback = object : android.media.AudioDeviceCallback() {
        override fun onAudioDevicesAdded(devices: Array<out AudioDeviceInfo>) {
            refreshCommunicationRoute()
        }
        override fun onAudioDevicesRemoved(devices: Array<out AudioDeviceInfo>) {
            val headsets = devices.filter { it.isHeadsetMicrophone() }
            if (silentHeadsets.forget(headsets.map { it.fallbackKey() })) {
                Log.i("AudioEngine", "silent headset disconnected, its microphone gets another try")
            }
            refreshCommunicationRoute()
        }
    }
    @Synchronized
    private fun refreshCommunicationRoute() {
        if (communicationRouteActive && pendingDictation == null) updateAudioRouting()
    }

    private var communicationRouteActive = false
    private var bridgeWindowStartedAtMs = System.currentTimeMillis()
    private var micEvents = 0
    private var micBytes = 0L
    private var playbackEvents = 0
    private var playbackQueuedBytes = 0L
    private var playbackWrites = 0
    private var playbackWriteBytes = 0L

    val isRecording: Boolean
        get() = synchronized(recordingLock) { recordingState != RecordingState.IDLE }
    private var isRecordingBeforePause = false
    var isPlaying = false

    // Callbacks
    var onMicDataCallback: ((ByteArray) -> Unit)? = null
    var onInputVolumeCallback: ((Float) -> Unit)? = null
    var onOutputVolumeCallback: ((Float) -> Unit)? = null
    var onAudioInterruptionCallback: ((String) -> Unit)? = null

    init {
        initializeAudio(context)
    }

    private fun flushBridgeStats(reason: String) {
        val now = System.currentTimeMillis()
        val elapsedMs = now - bridgeWindowStartedAtMs
        if (elapsedMs < 1000) {
            return
        }
        Log.d(
            "AudioEngine",
            "[bridge] $reason mic=$micEvents" +
                "ev/${micBytes}B playbackQueue=$playbackEvents" +
                "ev/${playbackQueuedBytes}B playbackWrites=$playbackWrites" +
                "ev/${playbackWriteBytes}B windowMs=$elapsedMs"
        )
        bridgeWindowStartedAtMs = now
        micEvents = 0
        micBytes = 0
        playbackEvents = 0
        playbackQueuedBytes = 0
        playbackWrites = 0
        playbackWriteBytes = 0
    }

    @SuppressLint("NewApi", "UnspecifiedRegisterReceiverFlag")
    private fun initializeAudio(context:Context) {
        audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        // Initialization must not interrupt music before a capture/playback operation owns a session.
        audioManager.registerAudioDeviceCallback(deviceCallback, mainHandler)
        audioManager.registerAudioRecordingCallback(recordingCallback, mainHandler)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.addOnCommunicationDeviceChangedListener(context.mainExecutor, requireNotNull(communicationDeviceListener))
        } else {
            val sticky = context.registerReceiver(
                scoReceiver, IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED), null, mainHandler
            )
            scoConnected = scoState(sticky) == AudioManager.SCO_AUDIO_STATE_CONNECTED
        }

        audioTrack = createVoiceCommunicationTrack(audioManager, SAMPLE_RATE)
    }

    private fun AudioDeviceInfo?.description(): String =
        if (this == null) "none" else "type=$type name=$productName id=$id"

    private fun captureTiming(): String {
        val now = SystemClock.elapsedRealtime()
        val requested = captureRequestedAtMs.takeIf { it != 0L }?.let { now - it }
        val started = captureStartedAtMs.takeIf { it != 0L }?.let { now - it }
        return "requestMs=$requested captureMs=$started"
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun logRecordingConfiguration(config: AudioRecordingConfiguration) {
        Log.i(
            "AudioEngine",
            "input config=${config.audioDevice.description()} silenced=${config.isClientSilenced} ${captureTiming()}"
        )
    }

    @SuppressLint("NewApi")
    private fun updateAudioRouting(): BluetoothRouteWait? {
        expectedHeadset = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = audioManager.availableCommunicationDevices
            // A2DP is a music output, not a microphone route. Android chooses the matching
            // input for a valid communication sink (including SCO and BLE headsets).
            val selected = devices.firstOrNull { isBluetoothCommunicationSink(it.type, it.isSink) }
                ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    it.type == AudioDeviceInfo.TYPE_USB_HEADSET }
                ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
            val alreadyActive = selected != null && selected.id == audioManager.communicationDevice?.id
            val routed = try {
                selected != null && audioManager.setCommunicationDevice(selected)
            } catch (_: IllegalArgumentException) {
                // The device disconnected between enumeration and selection.
                false
            }
            Log.i(
                "AudioEngine",
                "communication devices=${devices.joinToString { it.description() }} " +
                    "selected=${selected.description()} accepted=$routed ${captureTiming()}"
            )
            if (!routed) audioManager.clearCommunicationDevice()
            if (selected?.isHeadsetMicrophone() == true) {
                expectedHeadset = routed
                return BluetoothRouteWait(deviceId = selected.id, accepted = routed, alreadyActive = alreadyActive)
            }
        } else {
            @Suppress("DEPRECATION")
            val devices = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            // Before Android 12, A2DP signals a connected headset; start SCO to open its mic.
            val bluetooth = devices.any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP }
            Log.i(
                "AudioEngine",
                "legacy outputs=${devices.joinToString { it.description() }} sco=$bluetooth ${captureTiming()}"
            )
            @Suppress("DEPRECATION")
            if (bluetooth) audioManager.startBluetoothSco() else stopSco()
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = !bluetooth && !devices.any {
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    it.type == AudioDeviceInfo.TYPE_USB_HEADSET
            }
            if (bluetooth) {
                expectedHeadset = true
                return BluetoothRouteWait()
            }
        }
        return null
    }

    private fun AudioDeviceInfo.isHeadsetMicrophone(): Boolean = isBluetoothMicrophone(type)

    private fun AudioDeviceInfo.fallbackKey(): String = HeadsetFallbackMemory.key(
        type,
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) address else null,
        productName,
    )

    /** A connected headset whose microphone was silent in an earlier dictation. */
    private fun rememberedSilentHeadset(): AudioDeviceInfo? =
        audioManager.getDevices(AudioManager.GET_DEVICES_ALL)
            .firstOrNull { it.isHeadsetMicrophone() && silentHeadsets.contains(it.fallbackKey()) }

    @SuppressLint("NewApi")
    private fun rememberSilentHeadset(recorder: AudioRecord) {
        val device = recorder.routedDevice?.takeIf { it.isHeadsetMicrophone() }
            ?: if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.communicationDevice?.takeIf { it.isHeadsetMicrophone() }
            } else null
        device?.let { silentHeadsets.remember(it.fallbackKey()) }
    }

    @Suppress("DEPRECATION")
    private fun scoState(intent: Intent?): Int =
        intent?.getIntExtra(AudioManager.EXTRA_SCO_AUDIO_STATE, AudioManager.SCO_AUDIO_STATE_ERROR)
            ?: AudioManager.SCO_AUDIO_STATE_ERROR

    @Suppress("DEPRECATION")
    private fun stopSco() {
        scoConnected = false
        audioManager.isBluetoothScoOn = false
        audioManager.stopBluetoothSco()
    }

    @SuppressLint("NewApi")
    private fun activateCommunicationRoute(): BluetoothRouteWait? {
        communicationRouteActive = true
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        return updateAudioRouting()
    }

    @SuppressLint("NewApi")
    private fun releaseCommunicationRoute() {
        if (!communicationRouteActive) return
        communicationRouteActive = false
        expectedHeadset = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice()
        } else {
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = false
            stopSco()
        }
        audioManager.mode = AudioManager.MODE_NORMAL
    }

    /**
     * Give the complete communication session back once we are neither recording nor playing.
     * Focus pauses the user's music, while MODE_IN_COMMUNICATION and the selected communication
     * device can leave Bluetooth earbuds on their narrow-band call route after capture stops.
     */
    @SuppressLint("NewApi")
    @Synchronized
    fun releaseAudioSession() {
        if (isRecording || isPlaying || pendingDictation != null) {
            return
        }
        audioFocusRequest?.let { request ->
            audioManager.abandonAudioFocusRequest(request)
            audioFocusRequest = null
        }
        if (::audioTrack.isInitialized) {
            audioTrack.pause()
        }
        releaseCommunicationRoute()
    }

    /**
     * Take the audio session back before playing, mirroring iOS `activateAudioSessionIfNeeded()`.
     *
     * `releaseAudioSession()` abandons focus and pauses the track once we go idle, so a playback
     * turn that starts after that release has to reclaim both. Without this, the assistant's
     * response plays with no focus held and competes with whatever the user is listening to.
     * A null [audioFocusRequest] is what "we released" looks like, so it is the guard against
     * re-requesting focus mid-turn.
     *
     * Focus is best effort here, and deliberately not fatal. `playPCMData` is fire-and-forget
     * from JS — `playAudio()` settles on a duration timer, not on a native ack — so refusing to
     * queue would report a chunk as played that nobody heard. Playing unfocused is what this
     * path did before the session was ever released, and it is the better failure. Leaving the
     * request outstanding instead of abandoning it is also what lets a delayed grant arrive
     * later through the listener, which is the point of `setAcceptsDelayedFocusGain(true)`.
     */
    @SuppressLint("NewApi")
    @Synchronized
    private fun acquireAudioSessionIfNeeded() {
        if (audioFocusRequest != null || pendingDictation != null ||
            (isRecording && usingDeviceMicrophone)) {
            return
        }
        activateCommunicationRoute()
        requestAudioFocus()
        if (::audioTrack.isInitialized) {
            audioTrack.play()
        }
    }

    @SuppressLint("NewApi")
    private fun requestAudioFocus(): Boolean {
        audioFocusRequest?.let { request ->
            audioManager.abandonAudioFocusRequest(request)
            audioFocusRequest = null
        }

        lateinit var focusRequest: AudioFocusRequest
        focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAcceptsDelayedFocusGain(true)
                .setOnAudioFocusChangeListener { focusChange ->
                    if (audioFocusRequest !== focusRequest) return@setOnAudioFocusChangeListener
                    when (focusChange) {
                        AudioManager.AUDIOFOCUS_GAIN -> {
                            Log.d("AudioEngine", "Audio focus gained")
                        }
                        AudioManager.AUDIOFOCUS_LOSS -> {
                            Log.d("AudioEngine", "Audio focus lost")
                            handleAudioFocusBlocked()
                        }
                        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                            Log.d("AudioEngine", "Audio focus lost transiently")
                            handleAudioFocusBlocked()
                        }
                        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                            Log.d("AudioEngine", "Audio focus duck requested")
                        }
                    }
                }
                .build()

        audioFocusRequest = focusRequest
        val result = audioManager.requestAudioFocus(focusRequest)

        if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            return true
        }

        Log.w("AudioEngine", "Audio focus request was not granted: $result")
        return false
    }

    @Synchronized
    private fun handleAudioFocusBlocked() {
        // Focus governs playback. Dictation keeps its AudioRecord alive; Android's
        // recording configuration reports real input silencing and restores it after calls.
        if (captureMode == CaptureMode.DICTATION) {
            stopPlayback()
            audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            audioFocusRequest = null
            return
        }
        if (isRecording) {
            stopRecordingImmediate()
        }
        audioFocusRequest?.let { request ->
            audioManager.abandonAudioFocusRequest(request)
            audioFocusRequest = null
        }
        if (::audioTrack.isInitialized) {
            audioTrack.pause()
        }
        releaseCommunicationRoute()
        audioSampleQueue.clear()
        isPlaying = false
        synchronized(recordingLock) {
            isRecordingBeforePause = false
        }
        onOutputVolumeCallback?.invoke(0.0F)
        onAudioInterruptionCallback?.let { it("blocked") }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    @SuppressLint("MissingPermission")
    private fun startRecording(
        requestFocus: Boolean = true,
        expectedStopGeneration: Long? = null,
    ): Boolean {
        val startGeneration = expectedStopGeneration ?: synchronized(recordingLock) { stopGeneration }
        if (requestFocus) {
            captureRequestedAtMs = SystemClock.elapsedRealtime()
            captureStartedAtMs = 0L
            activateCommunicationRoute()
        }
        if (requestFocus && !requestAudioFocus()) {
            handleAudioFocusBlocked()
            if (captureMode == CaptureMode.CONVERSATION) return false
        }

        val bufferSize = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT)
        startSilentPlaybackIfWanted()
        val recorder = AudioRecord(
            if (usingDeviceMicrophone) MediaRecorder.AudioSource.VOICE_RECOGNITION
            else MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            SAMPLE_RATE,
            CHANNEL_CONFIG,
            AUDIO_FORMAT,
            bufferSize
        )

        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            recorder.release()
            stopSilentPlayback()
            throw RuntimeException("Audio Record can't initialize!")
        }

        if (usingDeviceMicrophone) {
            val mic = audioManager.getDevices(AudioManager.GET_DEVICES_INPUTS)
                .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_MIC }
            if (mic == null || !recorder.setPreferredDevice(mic)) {
                recorder.release()
                stopSilentPlayback()
                error("Built-in microphone could not be selected")
            }
        }

        var tapEchoCanceler: AcousticEchoCanceler? = null
        if (!usingDeviceMicrophone && AcousticEchoCanceler.isAvailable()){
            tapEchoCanceler = AcousticEchoCanceler.create(recorder.audioSessionId)
            if (tapEchoCanceler != null) {
                tapEchoCanceler.enabled = true
                Log.i("AudioEngine", "Echo Canceler enabled")
            }
        }

        var tapNoiseSuppressor: NoiseSuppressor? = null
        if (!usingDeviceMicrophone && NoiseSuppressor.isAvailable()){
            tapNoiseSuppressor = NoiseSuppressor.create(recorder.audioSessionId)
            if (tapNoiseSuppressor != null) {
                tapNoiseSuppressor.enabled = true
                Log.i("AudioEngine", "Noise Suppressor enabled")
            }
        }

        val routed = try {
            recorder.addOnRoutingChangedListener(recordRoutingListener, mainHandler)
            recorder.startRecording()
            check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                "AudioRecord could not start"
            }
            recorder.routedDevice.also {
                check(!usingDeviceMicrophone || it == null || it.type == AudioDeviceInfo.TYPE_BUILTIN_MIC) {
                    "AudioRecord routed away from the built-in microphone"
                }
            }
        } catch (error: Exception) {
            recorder.release()
            tapEchoCanceler?.release()
            tapNoiseSuppressor?.release()
            stopSilentPlayback()
            throw error
        }
        val cancelledByStop = synchronized(recordingLock) {
            if (stopGeneration != startGeneration) {
                true
            } else {
                activeRecorder = recorder
                echoCanceler = tapEchoCanceler
                noiseSuppressor = tapNoiseSuppressor
                recordingState = RecordingState.RECORDING
                captureSilenced = false
                false
            }
        }
        if (cancelledByStop) {
            try {
                if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    recorder.stop()
                }
            } catch (_: Exception) {}
            try {
                recorder.release()
            } catch (_: Exception) {}
            tapEchoCanceler?.release()
            tapNoiseSuppressor?.release()
            releaseAudioSession()
            return false
        }
        routedInputId = routed?.id
        routedInputIsHeadset = routed?.isHeadsetMicrophone()
        captureStartedAtMs = SystemClock.elapsedRealtime()
        Log.i("AudioEngine", "input started route=${routed.description()} ${captureTiming()}")
        val config = recorder.activeRecordingConfiguration
        config?.let { logRecordingConfiguration(it) }
        setCaptureSilenced(config?.isClientSilenced ?: false)
        startMicSampleTap(recorder, tapEchoCanceler, tapNoiseSuppressor)
        return true
    }

    @Synchronized
    private fun onInputRouteChanged(recorder: AudioRecord) {
        if (!isCurrentRecording(recorder)) return
        val routed = recorder.routedDevice
        Log.i("AudioEngine", "input route=${routed.description()} ${captureTiming()}")
        if (captureMode != CaptureMode.DICTATION || routed == null) return
        routedInputIsHeadset = routed.isHeadsetMicrophone()
        if (usingDeviceMicrophone && routed.type != AudioDeviceInfo.TYPE_BUILTIN_MIC) {
            handleRecorderFailure(recorder)
            return
        }
        val previous = routedInputId
        routedInputId = routed.id
        if (previous != null && previous != routed.id) replaceDictationRecorder(recorder)
    }

    private fun isCurrentRecording(recorder: AudioRecord): Boolean =
        synchronized(recordingLock) {
            activeRecorder === recorder && recordingState == RecordingState.RECORDING
        }

    @SuppressLint("NewApi")
    private fun replaceDictationRecorder(recorder: AudioRecord) {
        val generation = synchronized(recordingLock) {
            if (!isCurrentRecording(recorder)) return
            retireRecorder(recorder)
            stopGeneration
        }
        resetCaptureReadout()
        // Stop the old read without blocking the replacement or releasing the tap's resources twice.
        recorderReleaseExecutor.execute {
            try {
                if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) recorder.stop()
            } catch (error: Exception) {
                Log.w("AudioEngine", "Could not stop the previous recorder", error)
            }
        }
        try {
            startRecording(requestFocus = false, expectedStopGeneration = generation)
        } catch (error: Exception) {
            Log.e("AudioEngine", "Could not restart dictation input", error)
            releaseAudioSession()
            onAudioInterruptionCallback?.invoke("blocked")
        }
    }

    @Synchronized
    private fun handleRecorderFailure(recorder: AudioRecord) {
        if (!isCurrentRecording(recorder)) return
        stopRecordingImmediate()
        releaseAudioSession()
        onAudioInterruptionCallback?.invoke("blocked")
    }

    @Synchronized
    private fun fallBackFromSilentHeadset(recorder: AudioRecord, reads: Int) {
        if (!isCurrentRecording(recorder) || usingDeviceMicrophone || captureSilenced) return
        if (!(routedInputIsHeadset ?: expectedHeadset) ||
            audioManager.isMicrophoneMute) return
        Log.i(
            "AudioEngine",
            "no sound from headset after ${HeadsetSilenceWatch.TIMEOUT_MS} ms (reads=$reads), " +
                "switching to built-in mic"
        )
        rememberSilentHeadset(recorder)
        usingDeviceMicrophone = true
        releaseCaptureRoute()
        replaceDictationRecorder(recorder)
        if (isRecording) onAudioInterruptionCallback?.invoke("headset_mic_fallback")
    }

    @SuppressLint("NewApi")
    private fun releaseCaptureRoute() {
        audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        audioFocusRequest = null
        releaseCommunicationRoute()
    }

    private fun setCaptureSilenced(silenced: Boolean) {
        val changed = synchronized(recordingLock) {
            if (recordingState != RecordingState.RECORDING || captureSilenced == silenced) {
                false
            } else {
                captureSilenced = silenced
                true
            }
        }
        if (!changed) return
        if (!silenced) restartHeadsetSilenceTimer()
        if (silenced) onInputVolumeCallback?.invoke(0.0F)
        onAudioInterruptionCallback?.invoke(if (silenced) "capture_paused" else "capture_resumed")
    }

    /**
     * In a headset dictation, fall back to the built-in microphone when no non-zero sample has
     * arrived [HeadsetSilenceWatch.TIMEOUT_MS] after the capture started. A timer, because a
     * stalled SCO link can block [AudioRecord.read] for seconds or return nothing at all.
     */
    private fun armHeadsetSilenceTimer(recorder: AudioRecord, watch: HeadsetSilenceWatch) {
        cancelHeadsetSilenceTimer()
        lateinit var timer: Runnable
        timer = Runnable { onHeadsetSilenceTimer(recorder, watch, timer) }
        headsetSilenceWatch = watch
        headsetSilenceTimer = timer
        mainHandler.postDelayed(timer, HeadsetSilenceWatch.TIMEOUT_MS)
    }

    private fun cancelHeadsetSilenceTimer() {
        headsetSilenceTimer?.let { mainHandler.removeCallbacks(it) }
        headsetSilenceTimer = null
        headsetSilenceWatch = null
    }

    /** Time Android spent silencing the capture does not count: start a full window again. */
    private fun restartHeadsetSilenceTimer() {
        val timer = headsetSilenceTimer ?: return
        mainHandler.removeCallbacks(timer)
        mainHandler.postDelayed(timer, HeadsetSilenceWatch.TIMEOUT_MS)
    }

    @Synchronized
    private fun onHeadsetSilenceTimer(recorder: AudioRecord, watch: HeadsetSilenceWatch, timer: Runnable) {
        if (headsetSilenceTimer !== timer) return
        if (!isCurrentRecording(recorder) || usingDeviceMicrophone) {
            cancelHeadsetSilenceTimer()
            return
        }
        val verdict = watch.verdict(
            headsetInput = routedInputIsHeadset ?: expectedHeadset,
            silenced = captureSilenced || audioManager.isMicrophoneMute,
        )
        when (verdict) {
            HeadsetSilenceWatch.Verdict.HEARD -> cancelHeadsetSilenceTimer()
            HeadsetSilenceWatch.Verdict.RESTART -> mainHandler.postDelayed(timer, HeadsetSilenceWatch.TIMEOUT_MS)
            HeadsetSilenceWatch.Verdict.FALL_BACK -> {
                cancelHeadsetSilenceTimer()
                fallBackFromSilentHeadset(recorder, watch.reads)
            }
        }
    }

    private fun emitMicData(recorder: AudioRecord, data: ByteArray, includeVolume: Boolean) {
        synchronized(eventOrderLock) {
            if (activeRecorder !== recorder) return
            micEvents += 1
            micBytes += data.size.toLong()
            flushBridgeStats("mic")
            if (includeVolume) {
                val micVolume = calculateRMSLevel(data)
                onInputVolumeCallback?.invoke(micVolume)
            }
            onMicDataCallback?.invoke(data)
        }
    }

    private fun retireRecorder(expectedRecorder: AudioRecord? = null): RetiredRecording? {
        synchronized(recordingLock) {
            if (expectedRecorder != null) {
                if (activeRecorder !== expectedRecorder) return null
            } else if (recordingState == RecordingState.IDLE) {
                return null
            }
            val retired = RetiredRecording(
                recorder = activeRecorder,
                completions = drainCompletions.toList(),
            )
            activeRecorder = null
            echoCanceler = null
            noiseSuppressor = null
            recordingState = RecordingState.IDLE
            captureSilenced = false
            drainCompletions.clear()
            return retired
        }
    }

    private fun finishRetiredRecording(completions: List<() -> Unit>) {
        synchronized(eventOrderLock) {
            onInputVolumeCallback?.invoke(0.0F)
            for (completion in completions) {
                completion()
            }
        }
    }

    @Synchronized
    private fun onHeadsetSound(watch: HeadsetSilenceWatch) {
        if (headsetSilenceWatch === watch) cancelHeadsetSilenceTimer()
    }

    private fun startMicSampleTap(
        recorder: AudioRecord,
        tapEchoCanceler: AcousticEchoCanceler?,
        tapNoiseSuppressor: NoiseSuppressor?,
    ) {
        val isDictation = captureMode == CaptureMode.DICTATION
        val silenceWatch = if (isDictation) HeadsetSilenceWatch() else null
        if (silenceWatch != null && !usingDeviceMicrophone) armHeadsetSilenceTimer(recorder, silenceWatch)
        executorServiceMicrophone.execute {
            val buffer = ByteArray(1024)
            val stats = if (isDictation) DictationCaptureStats() else null
            var statsStartMs = SystemClock.elapsedRealtime()
            var failed = false
            try {
                while (true) {
                    val state = synchronized(recordingLock) {
                        if (activeRecorder !== recorder) null else recordingState
                    }
                    if (state != RecordingState.RECORDING) break

                    val read = recorder.read(buffer, 0, buffer.size)
                    if (activeRecorder !== recorder) break
                    if (read < 0) {
                        val stillRecording = synchronized(recordingLock) {
                            activeRecorder === recorder && recordingState == RecordingState.RECORDING
                        }
                        if (!stillRecording) break
                        throw IllegalStateException("AudioRecord read failed: $read")
                    }
                    val silenced = captureSilenced
                    if (read > 0 && stats != null) {
                        val zero = stats.add(buffer, read, silenced)
                        if (silenceWatch?.onRead(!zero && !silenced) == true) {
                            mainHandler.post { onHeadsetSound(silenceWatch) }
                        }
                        val now = SystemClock.elapsedRealtime()
                        if (now - statsStartMs >= 1000) {
                            Log.i("AudioEngine", "dictation $stats")
                            stats.reset()
                            statsStartMs = now
                        }
                    }
                    if (read > 0 && !silenced) {
                        val includeVolume = synchronized(recordingLock) {
                            activeRecorder === recorder && recordingState == RecordingState.RECORDING
                        }
                        emitMicData(recorder, buffer.copyOf(read), includeVolume)
                    }
                }

                val shouldDrain = synchronized(recordingLock) {
                    activeRecorder === recorder && recordingState == RecordingState.DRAINING
                }
                if (shouldDrain) {
                    val deadlineMs = SystemClock.elapsedRealtime() + STOP_DRAIN_TIMEOUT_MS
                    while (SystemClock.elapsedRealtime() < deadlineMs) {
                        val keepDraining = synchronized(recordingLock) {
                            activeRecorder === recorder && recordingState == RecordingState.DRAINING
                        }
                        if (!keepDraining) break
                        val read = recorder.read(buffer, 0, buffer.size, AudioRecord.READ_NON_BLOCKING)
                        if (read <= 0) break
                        if (!captureSilenced) {
                            emitMicData(recorder, buffer.copyOf(read), includeVolume = false)
                        }
                    }
                }
                Log.d("AudioEngine", "Mic sample tap stopped.")
            } catch (e: Exception) {
                failed = true
                Log.e("AudioEngine", "Error reading mic sample data", e)
            } finally {
                try {
                    if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                        recorder.stop()
                    }
                } catch (_: Exception) {}
                try {
                    recorder.removeOnRoutingChangedListener(recordRoutingListener)
                    recorder.release()
                } catch (_: Exception) {}
                tapEchoCanceler?.release()
                tapNoiseSuppressor?.release()

                val retired = retireRecorder(expectedRecorder = recorder)
                if (retired != null) {
                    finishRetiredRecording(retired.completions)
                    mainHandler.post {
                        synchronized(this) {
                            if (activeRecorder == null && pendingDictation == null) {
                                resetCaptureReadout()
                                if (failed) {
                                    releaseAudioSession()
                                    onAudioInterruptionCallback?.invoke("blocked")
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun takePendingDictation(): ((Boolean?) -> Unit)? {
        val pending = pendingDictation
        clearRouteWait()
        pendingDictation = null
        return pending
    }

    private fun resetCaptureReadout() {
        cancelHeadsetSilenceTimer()
        stopSilentPlayback()
        routedInputId = null
        routedInputIsHeadset = null
    }

    @Synchronized
    fun stopRecordingAsync(onComplete: () -> Unit): Boolean {
        takePendingDictation()?.let { pending ->
            synchronized(recordingLock) { stopGeneration += 1 }
            pending(null)
            resetCaptureReadout()
            return false
        }
        val recorderToStop: AudioRecord?
        synchronized(recordingLock) {
            isRecordingBeforePause = false
            stopGeneration += 1
            when (recordingState) {
                RecordingState.IDLE -> return false
                RecordingState.DRAINING -> {
                    drainCompletions.add(onComplete)
                    return true
                }
                RecordingState.RECORDING -> {
                    recordingState = RecordingState.DRAINING
                    drainCompletions.add(onComplete)
                    recorderToStop = activeRecorder
                }
            }
        }
        try {
            if (recorderToStop?.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                recorderToStop.stop()
            }
        } catch (e: Exception) {
            Log.w("AudioEngine", "Error stopping AudioRecord during drain", e)
        }
        return true
    }

    private fun stopRecordingImmediate() {
        synchronized(recordingLock) {
            stopGeneration += 1
        }
        takePendingDictation()?.invoke(null)
        resetCaptureReadout()
        val retired = retireRecorder() ?: return
        try {
            if (retired.recorder?.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                retired.recorder.stop()
            }
        } catch (e: Exception) {
            Log.w("AudioEngine", "Error stopping AudioRecord", e)
        }
        finishRetiredRecording(retired.completions)
    }

    private fun startSilentPlaybackIfWanted() {
        stopSilentPlayback()
        val headset = routedInputIsHeadset ?: expectedHeadset
        if (!wantsSilentPlayback(captureMode == CaptureMode.DICTATION, usingDeviceMicrophone, headset)) return
        silentPlayback = try {
            SilentVoicePlayback.start(audioManager)
        } catch (error: Exception) {
            Log.w("AudioEngine", "Could not start silent playback for the headset microphone", error)
            return
        }
        Log.i("AudioEngine", "dictation silent playback started on the headset route ${captureTiming()}")
    }

    private fun stopSilentPlayback() {
        silentPlayback?.stop()
        silentPlayback = null
    }

    @Synchronized
    @RequiresApi(Build.VERSION_CODES.Q)
    fun startDictationAsync(useDeviceMicrophone: Boolean, onComplete: (Boolean?) -> Unit) {
        isRecordingBeforePause = false
        if (synchronized(recordingLock) { recordingState == RecordingState.DRAINING }) {
            stopRecordingImmediate()
        }
        if (tornDown || micTestRunning || pendingDictation != null || isRecording) {
            onComplete(isRecording && captureMode == CaptureMode.DICTATION)
            return
        }
        captureMode = CaptureMode.DICTATION
        usingDeviceMicrophone = useDeviceMicrophone
        // The Settings choice of the built-in microphone needs no memory; "automatic" consults it.
        val silentHeadset = if (useDeviceMicrophone) null else rememberedSilentHeadset()
        if (silentHeadset != null) {
            Log.i("AudioEngine", "headset ${silentHeadset.description()} fell back earlier, using built-in mic")
            usingDeviceMicrophone = true
        }
        if (usingDeviceMicrophone) releaseCaptureRoute()
        prepareDictation(requestFocus = true) { started ->
            if (silentHeadset != null && started == true) {
                onAudioInterruptionCallback?.invoke("headset_mic_fallback")
            }
            onComplete(started)
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun prepareDictation(requestFocus: Boolean, onComplete: (Boolean?) -> Unit) {
        pendingDictation = onComplete
        captureRequestedAtMs = SystemClock.elapsedRealtime()
        captureStartedAtMs = 0L

        val route = try {
            val request = if (usingDeviceMicrophone) null else activateCommunicationRoute()
            if (requestFocus && !usingDeviceMicrophone && !requestAudioFocus()) handleAudioFocusBlocked()
            request
        } catch (error: Exception) {
            Log.e("AudioEngine", "Could not configure dictation route", error)
            pendingDictation = null
            releaseAudioSession()
            onComplete(false)
            return
        }
        val decision = route?.initialDecision(scoConnected) ?: BluetoothRouteWait.Start.READY
        when (decision) {
            BluetoothRouteWait.Start.READY -> finishRouteWait(ready = true)
            BluetoothRouteWait.Start.FALLBACK -> finishRouteWait(ready = false)
            BluetoothRouteWait.Start.WAIT -> {
                val pendingRoute = requireNotNull(route)
                waitingForRoute = pendingRoute
                val timeout = Runnable {
                    synchronized(this) { if (waitingForRoute === pendingRoute) finishRouteWait(ready = false) }
                }
                routeTimeout = timeout
                mainHandler.postDelayed(timeout, BluetoothRouteWait.TIMEOUT_MS)
            }
        }
    }

    private fun clearRouteWait() {
        routeTimeout?.let { mainHandler.removeCallbacks(it) }
        routeTimeout = null
        waitingForRoute = null
    }

    @SuppressLint("NewApi")
    @Suppress("DEPRECATION")
    private fun finishRouteWait(ready: Boolean) {
        val complete = pendingDictation ?: return
        clearRouteWait()
        pendingDictation = null
        Log.i("AudioEngine", "dictation route ready=$ready ${captureTiming()}")
        if (!ready) {
            usingDeviceMicrophone = true
            releaseCaptureRoute()
        } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && scoConnected && expectedHeadset) {
            audioManager.isBluetoothScoOn = true
        }
        val started = try {
            startRecording(requestFocus = false)
        } catch (error: Exception) {
            Log.e("AudioEngine", "Could not start dictation input", error)
            releaseAudioSession()
            false
        }
        if (started && !ready) onAudioInterruptionCallback?.invoke("headset_mic_fallback")
        complete(started)
    }

    @Synchronized
    @RequiresApi(Build.VERSION_CODES.Q)
    fun startDictation(): Boolean {
        if (tornDown || micTestRunning || pendingDictation != null) return false
        val state = synchronized(recordingLock) {
            isRecordingBeforePause = false
            recordingState
        }
        if (state == RecordingState.RECORDING) return true
        if (state == RecordingState.DRAINING) {
            stopRecordingImmediate()
        }
        captureMode = CaptureMode.DICTATION
        usingDeviceMicrophone = false
        return startRecording()
    }

    @Synchronized
    @RequiresApi(Build.VERSION_CODES.Q)
    fun toggleRecording(value: Boolean): Boolean {
        if (tornDown || (value && (micTestRunning || pendingDictation != null))) return false
        val state = synchronized(recordingLock) {
            isRecordingBeforePause = false
            recordingState
        }
        if (value) {
            if (state == RecordingState.RECORDING) return true
            if (state == RecordingState.DRAINING) {
                stopRecordingImmediate()
            }
            captureMode = CaptureMode.CONVERSATION
            usingDeviceMicrophone = false
            return startRecording()
        } else {
            stopRecordingImmediate()
            return false
        }
    }

    @SuppressLint("NewApi")
    fun playPCMData(data: ByteArray) {
        acquireAudioSessionIfNeeded()
        audioTrack.play()
        audioSampleQueue.add(data)
        playbackEvents += 1
        playbackQueuedBytes += data.size.toLong()
        Log.d(
            "AudioEngine",
            "playPCMData queued bytes=${data.size} queueSize=${audioSampleQueue.size} " +
                "playing=$isPlaying"
        )
        flushBridgeStats("queue")
        if (!isPlaying) {
            playAudioFromSampleQueue()
        }
    }

    private fun playAudioFromSampleQueue() {
        executorServicePlayback.execute{
            isPlaying = true
            try {
                while (audioSampleQueue.isNotEmpty()){
                    val data = audioSampleQueue.poll()
                    if (data != null){
                        playSample(data)
                        val audioVolume = calculateRMSLevel(data)
                        onOutputVolumeCallback?.invoke(audioVolume)
                    }else{
                        break
                    }
                }
            }catch (e: Exception){
                Log.e("AudioEngine", "Error playing audio", e)
                e.printStackTrace()
            }finally {
                isPlaying = false
                onOutputVolumeCallback?.invoke(0.0F)
            }
        }
    }

    private fun playSample(data: ByteArray) {
        val written = audioTrack.write(data, 0, data.size)
        playbackWrites += 1
        playbackWriteBytes += written.coerceAtLeast(0).toLong()
        Log.d(
            "AudioEngine",
            "playSample wrote=$written requested=${data.size} playState=${audioTrack.playState} " +
                "queueSize=${audioSampleQueue.size}"
        )
        flushBridgeStats("write")
    }

    fun bypassVoiceProcessing(bypass: Boolean) {
        synchronized(recordingLock) {
            echoCanceler?.enabled = !bypass
            noiseSuppressor?.enabled = !bypass
        }
    }

    @Synchronized
    @RequiresApi(Build.VERSION_CODES.Q)
    fun pauseRecordingAndPlayer() {
        val wasStarting = pendingDictation != null
        synchronized(recordingLock) {
            isRecordingBeforePause = (recordingState == RecordingState.RECORDING)
        }
        stopRecordingImmediate()
        audioTrack.pause()
        if (wasStarting) releaseAudioSession()
    }

    @Synchronized
    @RequiresApi(Build.VERSION_CODES.Q)
    fun resumeRecordingAndPlayer() {
        val (wasRecordingBeforePause, resumeGeneration) = synchronized(recordingLock) {
            val shouldResume = isRecordingBeforePause
            isRecordingBeforePause = false
            Pair(shouldResume, stopGeneration)
        }
        // Only take the session back if something was actually live when we backgrounded. The
        // activity lifecycle listener calls this on every onResume, so requesting
        // AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE unconditionally re-paused the user's music every
        // time the app came to the foreground — the exact symptom this change exists to remove.
        if (!wasRecordingBeforePause && !isPlaying) {
            return
        }
        if (wasRecordingBeforePause) {
            // Returning from music controls must not pause music the user explicitly resumed.
            if (captureMode == CaptureMode.DICTATION) {
                prepareDictation(requestFocus = false) { started ->
                    if (started == false) onAudioInterruptionCallback?.invoke("blocked")
                }
                return
            }
            if (!startRecording(expectedStopGeneration = resumeGeneration)) return
        } else {
            activateCommunicationRoute()
            if (!requestAudioFocus()) {
                handleAudioFocusBlocked()
                return
            }
        }
        if (captureMode == CaptureMode.CONVERSATION) audioTrack.play()
    }

    fun stopPlayback() {
        audioSampleQueue.clear()
        audioTrack.pause()
        audioTrack.flush()
        isPlaying = false
        onOutputVolumeCallback?.invoke(0.0F)
        Log.d("AudioEngine", "Playback stopped")
    }

    fun pausePlayback() {
        audioTrack.pause()
        Log.d("AudioEngine", "Playback paused")
    }

    @SuppressLint("NewApi")
    fun resumePlayback() {
        acquireAudioSessionIfNeeded()
        audioTrack.play()
        Log.d("AudioEngine", "Playback resumed")
    }

    /**
     * Diagnostics: measure several ways of opening the headset microphone (see [HeadsetMicTest]).
     * Refused while anything captures or plays; captures are refused while it runs.
     */
    @Synchronized
    internal fun runHeadsetMicTest(onDone: (MicTestReport) -> Unit) {
        // An idle engine can still hold the communication route; give it back first.
        if (!tornDown) releaseAudioSession()
        if (tornDown || micTestRunning || isRecording || isPlaying || pendingDictation != null ||
            communicationRouteActive) {
            onDone(MicTestReport("busy"))
            return
        }
        micTestRunning = true
        micTestExecutor.execute {
            val report = try {
                HeadsetMicTest(context, audioManager).run()
            } catch (error: Exception) {
                Log.e("AudioEngine", "mic test failed", error)
                MicTestReport("failed")
            } finally {
                micTestRunning = false
            }
            onDone(report)
        }
    }

    @SuppressLint("NewApi")
    @Synchronized
    fun tearDown() {
        tornDown = true
        stopRecordingImmediate()
        audioTrack.stop()
        releaseCommunicationRoute()
        audioFocusRequest?.let { request ->
            audioManager.abandonAudioFocusRequest(request)
        }
        audioFocusRequest = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.removeOnCommunicationDeviceChangedListener(requireNotNull(communicationDeviceListener))
        } else {
            context.unregisterReceiver(scoReceiver)
        }
        audioManager.unregisterAudioDeviceCallback(deviceCallback)
        audioManager.unregisterAudioRecordingCallback(recordingCallback)
        audioTrack.release()
        executorServiceMicrophone.shutdownNow()
        recorderReleaseExecutor.shutdown()
        micTestExecutor.shutdown()
        executorServicePlayback.shutdownNow()
    }


    private fun calculateRMSLevel(buffer: ByteArray): Float {
        val epsilon = 1e-5f // To avoid log(0)

        // Convert ByteArray to FloatArray by treating each pair of bytes as a single 16-bit PCM sample
        val floatBuffer = FloatArray(buffer.size / 2)
        for (i in floatBuffer.indices) {
            // Combine two bytes into a 16-bit signed integer
            val sample = (buffer[i * 2].toInt() or (buffer[i * 2 + 1].toInt() shl 8)).toShort()
            // Normalize sample to -1.0 to 1.0 range for FloatArray
            floatBuffer[i] = sample / 32768.0f
        }

        // Calculate RMS value
        val rmsValue = kotlin.math.sqrt(floatBuffer.fold(0f) { acc, sample -> acc + sample * sample } / floatBuffer.size)

        // Convert to decibels
        val dbValue = 20 * kotlin.math.log10(maxOf(rmsValue, epsilon))

        // Normalize decibel value to 0-1 range
        // Assuming minimum audible is -80dB and maximum is 0dB
        val minDb = -80.0f
        val normalizedValue = maxOf(0.0f, minOf(1.0f, (dbValue - minDb) / kotlin.math.abs(minDb)))

        // Optional: Apply exponential factor to push smaller values down
        val expFactor = 2.0f // Adjust this value to change the curve
        val adjustedValue = normalizedValue.pow(expFactor)

        return adjustedValue
    }

}
