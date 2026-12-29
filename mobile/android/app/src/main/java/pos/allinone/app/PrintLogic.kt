package pos.allinone.app

import java.net.URI
import java.util.concurrent.atomic.AtomicInteger

// APP1a2: plain Kotlin (no Android classes) so the JUnit tests run on the CI machine.
object PrintLogic {
    // Bluetooth Classic serial port profile, used by almost every receipt printer.
    const val SPP_UUID = "00001101-0000-1000-8000-00805F9B34FB"
    const val CHUNK = 4096
    const val IDLE_MS = 30_000L
    // PRNWAIT1: how long one step may take before the connection is closed.
    const val CONNECT_MS = 15_000L
    const val PART_MS = 10_000L
    const val CLOUD_HOST = "vyompos.in"

    // The printer bridge answers only on the saved POS address (and never for another site opened in the app).
    fun hostAllowed(currentUrl: String?, savedUrl: String?): Boolean {
        val current = hostOf(currentUrl) ?: return false
        val saved = hostOf(savedUrl) ?: return false
        return current.equals(saved, ignoreCase = true)
    }

    // APK3 (Mahesh, 13 Dec 2026): the page sends a bill to Open ESC/POS Print Service with an intent:// link whose
    // scheme is print-intent. Only that link is handed to Android as an intent; every other intent:// link is ignored.
    fun isPrintIntent(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val u = url.trim()
        return u.startsWith("intent:", ignoreCase = true) && u.contains(";scheme=print-intent;", ignoreCase = true)
    }

    // Pages that may open inside the app: the saved POS address and the cloud POS. Others open in the phone's browser.
    fun opensInApp(url: String?, savedUrl: String?): Boolean {
        val host = hostOf(url) ?: return false
        val saved = hostOf(savedUrl)
        return host.equals(saved, ignoreCase = true) || host.equals(CLOUD_HOST, ignoreCase = true) || host.endsWith(".$CLOUD_HOST", ignoreCase = true)
    }

    fun hostOf(url: String?): String? {
        if (url.isNullOrBlank()) return null
        return try {
            val uri = URI(url.trim())
            if (uri.scheme != "http" && uri.scheme != "https") null else uri.host?.lowercase()
        } catch (e: Exception) {
            null
        }
    }

    // What the owner types on the start screen: "vyompos.in" -> "https://vyompos.in", "192.168.1.20" -> "http://192.168.1.20".
    fun normalizeAddress(input: String?): String? {
        val text = input?.trim().orEmpty()
        if (text.isEmpty() || text.contains(' ')) return null
        if (text.contains("://") && !text.startsWith("http://", true) && !text.startsWith("https://", true)) return null
        val withScheme = when {
            text.startsWith("http://", true) || text.startsWith("https://", true) -> text
            Regex("^\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?(/.*)?$").matches(text) -> "http://$text"
            else -> "https://$text"
        }
        val host = hostOf(withScheme) ?: return null
        return if (host.isEmpty()) null else withScheme.trimEnd('/')
    }

    class TooLong : Exception("The printer stopped.")

    // PRNWAIT1: a printer without paper stops taking data, and a Bluetooth write then waits for ever. After the given time stop() closes the
    // connection from another thread, which ends the work, and the caller gets TooLong.
    fun <T> within(milliseconds: Long, stop: () -> Unit, work: () -> T): T {
        val state = AtomicInteger(RUNNING)
        val guard = Thread {
            try {
                Thread.sleep(milliseconds)
                if (state.compareAndSet(RUNNING, STOPPED)) stop()
            } catch (e: InterruptedException) { /* the work was ready in time */ }
        }
        guard.isDaemon = true
        guard.start()
        try {
            val result = work()
            if (!state.compareAndSet(RUNNING, READY)) throw TooLong()
            return result
        } catch (e: Exception) {
            if (state.get() == STOPPED) throw TooLong()
            throw e
        } finally {
            state.compareAndSet(RUNNING, READY)
            guard.interrupt()
        }
    }

    private const val RUNNING = 0
    private const val READY = 1
    private const val STOPPED = 2

    fun chunks(data: ByteArray, size: Int = CHUNK): List<ByteArray> {
        require(size > 0) { "chunk size must be positive" }
        if (data.isEmpty()) return emptyList()
        return (data.indices step size).map { start -> data.copyOfRange(start, minOf(start + size, data.size)) }
    }

    // JSON for listPaired(): [{"name":"...","address":"..."}], names escaped.
    fun pairedJson(devices: List<Pair<String?, String>>): String =
        devices.joinToString(prefix = "[", postfix = "]", separator = ",") { (name, address) ->
            "{\"name\":\"${escape(name ?: address)}\",\"address\":\"${escape(address)}\"}"
        }

    private fun escape(s: String): String = buildString {
        for (c in s) {
            when {
                c == '"' -> append("\\\"")
                c == '\\' -> append("\\\\")
                c < ' ' -> append(String.format("\\u%04x", c.code))
                else -> append(c)
            }
        }
    }
}
