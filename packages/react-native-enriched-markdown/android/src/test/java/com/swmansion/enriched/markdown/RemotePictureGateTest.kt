package com.swmansion.enriched.markdown

import android.graphics.Bitmap
import com.swmansion.enriched.markdown.utils.text.ImageDownloader
import com.swmansion.enriched.markdown.utils.text.RemotePictureGate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [34])
class RemotePictureGateTest {
  private val gate = "x-ypaseo-allowed-pictures"

  @Test
  fun `loads only the addresses the app named`() {
    val headers = mapOf(gate to "https://a.example/1\nhttps://a.example/2", "referer" to "x")
    assertTrue(RemotePictureGate.allows("https://a.example/2", headers))
    assertFalse(RemotePictureGate.allows("https://a.example/", headers))
    assertFalse(RemotePictureGate.allows("https://a.example/3", mapOf(gate to "")))
    assertTrue(RemotePictureGate.allows("https://a.example/3", emptyMap()))
    assertEquals(mapOf("referer" to "x"), RemotePictureGate.toSend(headers))
  }

  @Test
  fun `a refused picture is answered at once, without a request`() {
    val answers = mutableListOf<Bitmap?>()
    val context = RuntimeEnvironment.getApplication()
    ImageDownloader.download(context, "http://127.0.0.1:9/x", mapOf(gate to "")) { answers += it }
    assertEquals(listOf(null), answers)
  }
}
