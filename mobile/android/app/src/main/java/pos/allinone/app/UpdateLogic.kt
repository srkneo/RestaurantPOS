package pos.allinone.app

import java.net.URI

// APP1b2: the "new version" bar. Plain Kotlin (no Android classes) so JUnit tests it (UpdateLogicTest).
// The app asks its POS server GET /api/app/android when it opens and then at most once a day; a newer release shows
// the bar, and Download opens /app/allinone-pos.apk of that same POS address in the phone's browser.
object UpdateLogic {
    const val DAY_MS = 24L * 60 * 60 * 1000
    const val API_PATH = "/api/app/android"
    const val MAX_ANSWER = 4096

    data class Latest(val version: String, val downloadUrl: String)

    fun dueForCheck(lastCheckedAtMs: Long, nowMs: Long, appJustOpened: Boolean): Boolean =
        appJustOpened || lastCheckedAtMs <= 0L || nowMs < lastCheckedAtMs || nowMs - lastCheckedAtMs >= DAY_MS

    // Scheme, host and port of the POS address: "http://192.168.1.20:8080/pos" -> "http://192.168.1.20:8080".
    fun origin(address: String?): String? {
        if (address.isNullOrBlank()) return null
        return try {
            val uri = URI(address.trim())
            val host = uri.host
            if ((uri.scheme != "http" && uri.scheme != "https") || host.isNullOrEmpty()) null
            else uri.scheme + "://" + host + (if (uri.port > 0) ":" + uri.port else "")
        } catch (e: Exception) {
            null
        }
    }

    fun apiUrl(posAddress: String?): String? = origin(posAddress)?.let { it + API_PATH }

    private val versionField = Regex("\"version\"\\s*:\\s*\"([^\"]*)\"")
    private val urlField = Regex("\"url\"\\s*:\\s*\"([^\"]*)\"")
    private val apkPath = Regex("^/app/[a-z0-9-]+(\\.[a-z0-9-]+)*\\.apk$")

    // {"version":"2.5.15","url":"/app/allinone-pos.apk"}: only a release number and a download on the same POS address.
    fun parse(json: String?, posAddress: String?): Latest? {
        val text = json ?: return null
        val version = versionField.find(text)?.groupValues?.get(1) ?: return null
        val path = urlField.find(text)?.groupValues?.get(1) ?: return null
        if (!Regex("^\\d+\\.\\d+\\.\\d+$").matches(version) || !apkPath.matches(path)) return null
        val base = origin(posAddress) ?: return null
        return Latest(version, base + path)
    }

    fun showBar(latest: Latest?, currentVersion: String?): Boolean =
        latest != null && VersionLogic.isNewer(latest.version, currentVersion)

    private val texts = mapOf(
        "en" to mapOf(
            "newVersion" to "A new version of the app is ready.",
            "download" to "Download",
            "later" to "Later",
        ),
        "gu" to mapOf(
            "newVersion" to "ઍપનું નવું વર્ઝન તૈયાર છે.",
            "download" to "ડાઉનલોડ કરો",
            "later" to "પછી",
        ),
        "hi" to mapOf(
            "newVersion" to "ऐप का नया वर्ज़न तैयार है।",
            "download" to "डाउनलोड करें",
            "later" to "बाद में",
        ),
    )

    fun text(lang: String?, key: String): String = texts[lang]?.get(key) ?: texts.getValue("en")[key] ?: key
}
