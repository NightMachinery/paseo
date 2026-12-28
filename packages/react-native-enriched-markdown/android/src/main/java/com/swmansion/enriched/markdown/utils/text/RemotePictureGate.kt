package com.swmansion.enriched.markdown.utils.text

/**
 * YPaseo fork: see YPASEO.md (pictures from the internet). The last step before a request: when the
 * app names the addresses that may load, in a header that is never sent, no other one does.
 */
object RemotePictureGate {
  private const val HEADER = "x-ypaseo-allowed-pictures"

  fun allows(
    url: String,
    headers: Map<String, String>,
  ): Boolean {
    val allowed = headers[HEADER] ?: return true
    return url in allowed.split('\n')
  }

  fun toSend(headers: Map<String, String>): Map<String, String> = headers - HEADER
}
