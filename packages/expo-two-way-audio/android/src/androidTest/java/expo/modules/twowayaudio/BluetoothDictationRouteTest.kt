package expo.modules.twowayaudio

import BluetoothRouteWait
import DictationCaptureStats
import HeadsetFallbackMemory
import HeadsetSilenceWatch
import android.media.AudioDeviceInfo
import isBluetoothCommunicationSink
import org.junit.Assert.assertEquals
import wantsSilentPlayback
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BluetoothDictationRouteTest {
    @Test
    fun onlyBluetoothHeadsetSinksCanBeSelectedAsCommunicationDevices() {
        assertTrue(isBluetoothCommunicationSink(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, true))
        assertTrue(isBluetoothCommunicationSink(AudioDeviceInfo.TYPE_BLE_HEADSET, true))
        assertFalse(isBluetoothCommunicationSink(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, false))
        assertFalse(isBluetoothCommunicationSink(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, true))
    }

    @Test
    fun onlyAnAlreadyActiveRouteCanSkipTheWait() {
        assertEquals(BluetoothRouteWait.Start.WAIT, BluetoothRouteWait(deviceId = 24).initialDecision(false))
        assertEquals(
            BluetoothRouteWait.Start.FALLBACK,
            BluetoothRouteWait(deviceId = 24, accepted = false).initialDecision(false)
        )
        assertEquals(
            BluetoothRouteWait.Start.READY,
            BluetoothRouteWait(deviceId = 24, alreadyActive = true).initialDecision(false)
        )
        assertEquals(BluetoothRouteWait.Start.WAIT, BluetoothRouteWait().initialDecision(false))
        assertEquals(BluetoothRouteWait.Start.READY, BluetoothRouteWait().initialDecision(true))
    }

    @Test
    fun modernRouteWaitIgnoresOtherSinksAndScoBroadcasts() {
        val route = BluetoothRouteWait(deviceId = 24)
        assertFalse(route.matchesDevice(null))
        assertFalse(route.matchesDevice(23))
        assertFalse(route.matchesSco(true))
        assertTrue(route.matchesDevice(24))
    }

    @Test
    fun legacyRouteWaitRequiresScoConnected() {
        val route = BluetoothRouteWait()
        assertFalse(route.matchesDevice(24))
        assertFalse(route.matchesSco(false))
        assertTrue(route.matchesSco(true))
    }

    @Test
    fun silentHeadsetFallsBackOnlyWithoutAnyNonZeroSample() {
        // No read at all (a stalled SCO link) still falls back.
        assertEquals(HeadsetSilenceWatch.Verdict.FALL_BACK, HeadsetSilenceWatch().verdict(true, false))

        val zeros = HeadsetSilenceWatch()
        assertFalse(zeros.onRead(false))
        assertFalse(zeros.onRead(false))
        assertEquals(2, zeros.reads)
        assertEquals(HeadsetSilenceWatch.Verdict.FALL_BACK, zeros.verdict(true, false))

        // One quiet but non-zero chunk is real input: never fall back after it.
        val quiet = HeadsetSilenceWatch()
        assertFalse(quiet.onRead(false))
        assertTrue(quiet.onRead(true))
        assertFalse(quiet.onRead(true))
        assertEquals(HeadsetSilenceWatch.Verdict.HEARD, quiet.verdict(true, false))
    }

    @Test
    fun silencedCaptureRestartsTheWindowAndOtherInputsNeverFallBack() {
        assertEquals(HeadsetSilenceWatch.Verdict.RESTART, HeadsetSilenceWatch().verdict(true, true))
        assertEquals(HeadsetSilenceWatch.Verdict.HEARD, HeadsetSilenceWatch().verdict(false, false))
    }

    @Test
    fun fallbackMemoryKeysByAddressElseTypeAndName() {
        val sco = AudioDeviceInfo.TYPE_BLUETOOTH_SCO
        assertEquals(
            HeadsetFallbackMemory.key(sco, "00:11:22:33:44:55", "Input"),
            HeadsetFallbackMemory.key(sco, "00:11:22:33:44:55", "Output"),
        )
        assertEquals(HeadsetFallbackMemory.key(sco, "", "Headset"), HeadsetFallbackMemory.key(sco, null, "Headset"))
        assertFalse(HeadsetFallbackMemory.key(sco, null, "Headset") == HeadsetFallbackMemory.key(sco, null, "Other"))

        val memory = HeadsetFallbackMemory()
        val headset = HeadsetFallbackMemory.key(sco, "00:11:22:33:44:55", "Headset")
        assertFalse(memory.contains(headset))
        memory.remember(headset)
        assertTrue(memory.contains(headset))
        assertFalse(memory.forget(listOf(HeadsetFallbackMemory.key(sco, "66:77:88:99:AA:BB", "Headset"))))
        assertTrue(memory.contains(headset))
        assertTrue(memory.forget(listOf(headset)))
        assertFalse(memory.contains(headset))
    }

    @Test
    fun onlyHeadsetDictationPlaysSilence() {
        assertTrue(wantsSilentPlayback(dictation = true, usingDeviceMicrophone = false, headsetInput = true))
        assertFalse(wantsSilentPlayback(dictation = false, usingDeviceMicrophone = false, headsetInput = true))
        assertFalse(wantsSilentPlayback(dictation = true, usingDeviceMicrophone = true, headsetInput = true))
        assertFalse(wantsSilentPlayback(dictation = true, usingDeviceMicrophone = false, headsetInput = false))
    }

    @Test
    fun captureStatsDistinguishPcmZerosFromDroppedInput() {
        val stats = DictationCaptureStats()
        assertTrue(stats.add(byteArrayOf(0, 0, 0, 0), 4, true))
        assertFalse(stats.add(byteArrayOf(-1, 0, 0, -128), 4, false))
        assertEquals("read=2 peak=32768 rms=16384 zero=1 dropped=1", stats.toString())
    }
}
