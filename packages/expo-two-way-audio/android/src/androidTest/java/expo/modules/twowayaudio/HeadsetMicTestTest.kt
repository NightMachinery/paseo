package expo.modules.twowayaudio

import MicTestMethod
import MicTestOutcome
import MicTestStats
import android.media.MediaRecorder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class HeadsetMicTestTest {
    @Test
    fun statsCountNonZeroSamplesAndWhenTheFirstArrived() {
        val stats = MicTestStats()
        stats.add(byteArrayOf(0, 0, 0, 0), 4, 100)
        assertNull(stats.firstNonZeroMs)
        stats.add(byteArrayOf(1, 0, 0, 0, -1, -1), 6, 250)
        assertEquals(2, stats.reads)
        assertEquals(10L, stats.bytes)
        assertEquals(2L, stats.nonZeroSamples)
        assertEquals(1, stats.peak)
        assertEquals(250L, stats.firstNonZeroMs)
        stats.add(byteArrayOf(0, 1), 2, 400)
        assertEquals(250L, stats.firstNonZeroMs)
        assertEquals(256, stats.peak)
    }

    @Test
    fun outcomeSeparatesPhoneMicNoDataZerosAndSound() {
        assertEquals(MicTestOutcome.FAILED, MicTestOutcome.of(true, 100, 5, true))
        assertEquals(MicTestOutcome.PHONE_MIC, MicTestOutcome.of(false, 100, 5, false))
        assertEquals(MicTestOutcome.NO_DATA, MicTestOutcome.of(false, 0, 0, true))
        assertEquals(MicTestOutcome.ZEROS, MicTestOutcome.of(false, 100, 0, true))
        assertEquals(MicTestOutcome.HEARD, MicTestOutcome.of(false, 100, 1, true))
        assertEquals(MicTestOutcome.HEARD, MicTestOutcome.of(false, 100, 1, null))
    }

    @Test
    fun methodsDifferFromTodaysMethodOnlyInWhatTheyName() {
        val methods = MicTestMethod.ALL.associateBy { it.id }
        assertEquals(listOf("M0", "M1", "M2", "M3", "M4", "M5", "M6"), MicTestMethod.ALL.map { it.id })
        val m0 = methods.getValue("M0")
        assertEquals(m0.copy(id = "M1", label = "silent playback", playback = true), methods["M1"])
        assertEquals(
            m0.copy(id = "M2", label = "speech-recognition source", source = MediaRecorder.AudioSource.VOICE_RECOGNITION),
            methods["M2"],
        )
        assertEquals(m0.copy(id = "M3", label = "no effects", effects = false), methods["M3"])
        val m4 = m0.copy(id = "M4", label = "legacy SCO", route = MicTestMethod.Route.LEGACY_SCO)
        assertEquals(m4, methods["M4"])
        assertEquals(m4.copy(id = "M6", label = "call style", playback = true), methods["M6"])
        val m5 = methods.getValue("M5")
        assertEquals(MicTestMethod.Route.LEGACY_SCO, m5.route)
        assertEquals(MediaRecorder.AudioSource.DEFAULT, m5.source)
        assertEquals(48_000, m5.sampleRate)
        assertFalse(m5.effects || m5.playback || m5.communicationMode || m5.scoOn)
    }
}
