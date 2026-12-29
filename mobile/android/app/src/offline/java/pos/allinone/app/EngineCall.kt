package pos.allinone.app

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// OFFA2b: asks the engine in the page from outside the page: pictures under /api, and the kitchen screen on a second phone (OFFA12).
// run() gets a piece of JavaScript and runs it in the page; the page answers with AioEngine.answer(id, text). Never call ask() on the main thread.
class EngineCall(private val run: (String) -> Unit, private val waitMilliseconds: Long = 5000) {
    // base64: the body is a picture (photo of a dish, logo).
    data class Answer(val status: Int, val type: String, val body: String, val base64: Boolean = false) {
        fun bytes(): ByteArray = if (base64) android.util.Base64.decode(body, android.util.Base64.DEFAULT) else body.toByteArray()
    }

    private class Waiting(val latch: CountDownLatch = CountDownLatch(1), @Volatile var text: String? = null)

    private val waiting = ConcurrentHashMap<String, Waiting>()

    fun ask(method: String, url: String, body: String? = null): Answer {
        check(Looper.myLooper() != Looper.getMainLooper()) { "Not on the main thread." }
        val id = java.util.UUID.randomUUID().toString()
        val mine = Waiting()
        waiting[id] = mine
        try {
            val call = JSONObject().put("method", method).put("url", url).put("body", body ?: JSONObject.NULL)
            Handler(Looper.getMainLooper()).post { run("window.aioEngine && window.aioEngine(${JSONObject.quote(id)}, $call)") }
            if (!mine.latch.await(waitMilliseconds, TimeUnit.MILLISECONDS)) return Answer(503, "text/plain", "")
            val answer = JSONObject(mine.text ?: "{}")
            return Answer(answer.optInt("status", 500), answer.optString("type", "application/json"), answer.optString("body", ""), answer.optBoolean("base64"))
        } finally {
            waiting.remove(id)
        }
    }

    @JavascriptInterface
    fun answer(id: String?, text: String?) {
        val mine = waiting[id ?: return] ?: return
        mine.text = text
        mine.latch.countDown()
    }
}
