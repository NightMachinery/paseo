import android.media.AudioDeviceInfo

internal fun isBluetoothMicrophone(type: Int): Boolean =
    type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type == AudioDeviceInfo.TYPE_BLE_HEADSET

internal fun isBluetoothCommunicationSink(type: Int, isSink: Boolean): Boolean =
    isSink && isBluetoothMicrophone(type)

/**
 * Dictation on a headset microphone plays silence on the call route for the whole capture: on
 * some phones the headset sends only zeros while nothing plays (mic test: M0 silent, M1 heard).
 * Voice mode already plays its own audio; the built-in microphone needs no playback.
 */
internal fun wantsSilentPlayback(dictation: Boolean, usingDeviceMicrophone: Boolean, headsetInput: Boolean): Boolean =
    dictation && !usingDeviceMicrophone && headsetInput

internal class BluetoothRouteWait(
    private val deviceId: Int? = null,
    val accepted: Boolean = true,
    val alreadyActive: Boolean = false,
) {
    enum class Start { READY, WAIT, FALLBACK }

    fun initialDecision(scoConnected: Boolean): Start = when {
        !accepted -> Start.FALLBACK
        alreadyActive || matchesSco(scoConnected) -> Start.READY
        else -> Start.WAIT
    }

    fun matchesDevice(id: Int?): Boolean = deviceId != null && deviceId == id
    fun matchesSco(connected: Boolean): Boolean = deviceId == null && connected

    companion object {
        const val TIMEOUT_MS = 2_000L
    }
}

/**
 * Decides whether a dictation capture on a headset microphone has produced sound. The read loop
 * reports each chunk; a timer on the main thread asks for a [verdict] once [TIMEOUT_MS] has passed
 * since the capture started (or since Android stopped silencing it). Time, not samples, because a
 * stalled Bluetooth SCO link can deliver almost no samples, or none, while recording "succeeds".
 */
internal class HeadsetSilenceWatch {
    enum class Verdict { HEARD, RESTART, FALL_BACK }

    @Volatile var heardSound = false
        private set
    @Volatile var reads = 0
        private set

    /** Called by the read loop only. Returns true for the first chunk with a non-zero sample. */
    fun onRead(nonZero: Boolean): Boolean {
        reads++
        if (!nonZero || heardSound) return false
        heardSound = true
        return true
    }

    /**
     * [headsetInput]: the capture still records from a headset microphone. [silenced]: Android
     * silences this client, or the user muted the microphone; that time does not count, so the
     * window restarts.
     */
    fun verdict(headsetInput: Boolean, silenced: Boolean): Verdict = when {
        heardSound || !headsetInput -> Verdict.HEARD
        silenced -> Verdict.RESTART
        else -> Verdict.FALL_BACK
    }

    companion object {
        const val TIMEOUT_MS = 2_000L
    }
}

/**
 * Headsets whose microphone produced no sound in an earlier dictation, so the next dictation
 * goes straight to the built-in microphone. A headset is forgotten when it disconnects.
 */
internal class HeadsetFallbackMemory {
    private val keys = mutableSetOf<String>()

    @Synchronized fun remember(key: String) {
        keys += key
    }

    @Synchronized fun contains(key: String): Boolean = key in keys

    /** Returns true if any of [removed] was remembered. */
    @Synchronized fun forget(removed: Collection<String>): Boolean = keys.removeAll(removed.toSet())

    companion object {
        /** The address identifies one headset across its input and output entries; else type and name. */
        fun key(type: Int, address: String?, productName: CharSequence?): String =
            if (!address.isNullOrEmpty()) "address:$address" else "type:$type name:$productName"
    }
}
