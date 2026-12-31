package pos.allinone.app

import java.net.URI

// OFFA2b: the pages of the offline app. They have an https address that exists only inside the app (Google keeps this name free for that),
// so cookies, storage and the camera work like on the website. Everything else on the internet opens in the phone's browser.
object LocalPages {
    const val HOST = "appassets.androidplatform.net"
    const val ROOT = "https://$HOST/"

    private val types = mapOf(
        "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml", "jpg" to "image/jpeg", "png" to "image/png",
        "webp" to "image/webp", "woff" to "font/woff", "woff2" to "font/woff2", "webmanifest" to "application/manifest+json", "json" to "application/json"
    )

    fun isLocal(url: String?): Boolean = try {
        val uri = URI(url ?: "")
        uri.scheme == "https" && uri.host == HOST && uri.port == -1 && uri.userInfo == null
    } catch (e: Exception) {
        false
    }

    // /api/... is answered by the engine in the page, also for pictures (the QR code of a UPI payment).
    fun isApi(path: String): Boolean = path == "/api" || path.startsWith("/api/")

    // The file inside the app for an address; null = not there. /orders, /admin/menu and so on are all the one page index.html.
    fun assetFor(path: String): String? {
        if (path.contains("..") || path.contains('\\') || path.contains('\u0000')) return null
        val name = path.substringAfterLast('/')
        return if (name.contains('.')) "web$path" else "web/index.html"
    }

    fun typeOf(asset: String): String = types[asset.substringAfterLast('.').lowercase()] ?: "application/octet-stream"

    // Links that may leave the app: websites, WhatsApp, a call, an SMS, a mail, a UPI app. Never a file or a script.
    fun mayOpenOutside(url: String): Boolean =
        listOf("https://", "http://", "whatsapp://", "tel:", "sms:", "mailto:", "upi://").any { url.startsWith(it, ignoreCase = true) }

    // The built pages need Chrome 111 (March 2023) or newer. An unknown version is tried.
    fun tooOld(version: String?): Boolean = (version?.substringBefore('.')?.toIntOrNull() ?: 111) < 111

    // Three stops within two minutes: starting the page once more would go on for ever.
    fun stopsAgain(times: List<Long>): Boolean = times.size >= 3 && times.last() - times[times.size - 3] < 120_000

    fun updateText(language: String): String = when (language) {
        "gu" -> "આ ફોનમાં Android System WebView જૂનું છે. Play Store માં તેને અપડેટ કરો, પછી એપ ફરી ખોલો. તમારો ડેટા સુરક્ષિત છે."
        "hi" -> "इस फ़ोन में Android System WebView पुराना है। Play Store में उसे अपडेट करें, फिर ऐप दोबारा खोलें। आपका डेटा सुरक्षित है।"
        else -> "Android System WebView on this phone is too old. Update it in the Play Store, then open the app again. Your data is safe."
    }
}
