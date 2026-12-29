package pos.allinone.app

import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

// OFFA12: the small web server for the kitchen screen on a second phone. It knows four addresses and nothing else of the shop:
//   GET /             the page (assets/kitchen/index.html)
//   POST /join        {code, name} -> {key}
//   GET /orders       what has to be cooked (GET /api/phone/kitchen of the engine), with the header X-Kitchen: key
//   POST /orders/12   {status, version}
// near() says if a phone is in the own hotspot or Wi-Fi; everybody else is hung up on. ask() is EngineCall.
class KitchenServer(
    private val door: KitchenDoor,
    private val page: () -> ByteArray,
    private val near: (InetAddress) -> Boolean,
    private val ask: (method: String, url: String, body: String?) -> EngineCall.Answer,
    private val joined: () -> Unit = {},
    // KITCHEN2: a phone knocked; false: it is in another network. The page on the shop phone shows it, so that everybody sees where it stops.
    private val knocked: (near: Boolean) -> Unit = {}
) {
    class Request(val method: String, val path: String, val headers: Map<String, String>, val body: String)
    class Response(val status: Int, val type: String, val body: ByteArray)

    private var socket: ServerSocket? = null
    private var workers: ThreadPoolExecutor? = null
    val port: Int get() = socket?.localPort ?: 0

    @Synchronized
    fun start(ports: IntRange = PORTS): Boolean {
        if (socket != null) return true
        val open = ports.firstNotNullOfOrNull { port ->
            val s = ServerSocket()
            try {
                s.reuseAddress = true
                s.bind(InetSocketAddress(port), 20)
                s
            } catch (e: IOException) {
                s.close()
                null
            }
        } ?: return false
        val pool = ThreadPoolExecutor(8, 8, 30, TimeUnit.SECONDS, ArrayBlockingQueue(30), { work -> Thread(work, "kitchen").apply { isDaemon = true } }, ThreadPoolExecutor.DiscardPolicy())
        socket = open
        workers = pool
        Thread({ listen(open, pool) }, "kitchen-door").apply { isDaemon = true }.start()
        return true
    }

    @Synchronized
    fun stop() {
        try { socket?.close() } catch (e: IOException) { /* already closed */ }
        workers?.shutdownNow()
        socket = null
        workers = null
    }

    private fun listen(open: ServerSocket, pool: ThreadPoolExecutor) {
        while (!open.isClosed) {
            val guest = try { open.accept() } catch (e: IOException) { if (open.isClosed) return else continue }
            val known = near(guest.inetAddress)
            knocked(known)
            if (!known || pool.queue.remainingCapacity() == 0) quietly(guest) else try { pool.execute { serve(guest) } } catch (e: Exception) { quietly(guest) }
        }
    }

    private fun quietly(s: Socket) { try { s.close() } catch (e: IOException) { /* gone */ } }

    private fun serve(guest: Socket) {
        try {
            guest.soTimeout = 5000
            guest.tcpNoDelay = true
            val input = BufferedInputStream(guest.getInputStream())
            // Some browsers try https first. A quick no, and they come back with http at once.
            input.mark(1)
            if (input.read() == TLS) return
            input.reset()
            val request = read(input)
            write(guest.getOutputStream(), if (request == null) said(400, "bad") else try { handle(request) } catch (e: Exception) { said(500, "failed") })
        } catch (e: Exception) { /* the other phone went away */ } finally {
            quietly(guest)
        }
    }

    // The address must be typed as numbers: a page of the internet that points its own name at this phone gets nothing.
    fun handle(r: Request): Response {
        val host = r.headers["host"] ?: ""
        if (!Regex("\\d{1,3}(\\.\\d{1,3}){3}:\\d{1,5}").matches(host)) return said(403, "address")
        val origin = r.headers["origin"]
        if (origin != null && origin != "http://$host") return said(403, "address")
        if (r.method == "GET" && r.path == "/") return Response(200, "text/html", page())
        if (r.method == "POST" && r.path == "/join") return join(r)
        val step = Regex("/orders/(\\d{1,15})").matchEntire(r.path)
        val known = r.path == "/orders" || step != null
        if (!known) return said(404, "address")
        if (!door.knows(r.headers["x-kitchen"])) return said(401, "code")
        if (r.method == "GET" && step == null) return passOn("GET", "/api/phone/kitchen", null)
        if (r.method != "POST" || step == null) return said(405, "address")
        val wanted = try { JSONObject(r.body) } catch (e: Exception) { return said(400, "bad") }
        val change = JSONObject().put("status", wanted.optString("status")).put("version", wanted.optInt("version", -1))
        return passOn("PUT", "/api/phone/kitchen/${step.groupValues[1]}", change.toString())
    }

    private fun passOn(method: String, url: String, body: String?): Response {
        val answer = ask(method, url, body)
        // 401 of the engine: somebody signed out on the shop phone. That is not the fault of the kitchen's key.
        if (answer.status == 401 || answer.status >= 500) return said(503, "locked")
        return Response(answer.status, "application/json", answer.body.toByteArray())
    }

    private fun join(r: Request): Response {
        val sent = try { JSONObject(r.body) } catch (e: Exception) { return said(400, "bad") }
        return when (val answer = door.join(sent.optString("code"), sent.optString("name"))) {
            is KitchenDoor.Answer.Key -> {
                joined()
                Response(200, "application/json", JSONObject().put("key", answer.key).toString().toByteArray())
            }
            KitchenDoor.Answer.Wrong -> said(403, "wrong")
            KitchenDoor.Answer.Wait -> said(429, "wait")
        }
    }

    private fun said(status: Int, code: String) = Response(status, "application/json", "{\"code\":\"$code\"}".toByteArray())

    companion object {
        val PORTS = 47820..47829
        private const val LONGEST_LINE = 2048
        private const val TLS = 0x16
        private const val MOST_HEADERS = 50
        private const val LONGEST_BODY = 1024

        // null: not a request that this server understands.
        fun read(input: InputStream): Request? {
            val (method, target) = (line(input) ?: return null).split(' ').takeIf { it.size == 3 && it[2].startsWith("HTTP/1.") } ?: return null
            val headers = HashMap<String, String>()
            while (true) {
                val header = line(input) ?: return null
                if (header.isEmpty()) break
                if (headers.size >= MOST_HEADERS) return null
                val colon = header.indexOf(':')
                if (colon < 1) return null
                headers[header.substring(0, colon).trim().lowercase()] = header.substring(colon + 1).trim()
            }
            val length = headers["content-length"]?.let { it.toIntOrNull() ?: return null } ?: 0
            if (length < 0 || length > LONGEST_BODY || headers.containsKey("transfer-encoding")) return null
            val body = ByteArray(length)
            var got = 0
            while (got < length) {
                val n = input.read(body, got, length - got)
                if (n < 0) return null
                got += n
            }
            return Request(method, target.substringBefore('?'), headers, String(body, Charsets.UTF_8))
        }

        private fun line(input: InputStream): String? {
            val text = StringBuilder()
            while (true) {
                val c = input.read()
                if (c < 0) return null
                if (c == '\n'.code) return text.toString().trimEnd('\r')
                if (text.length >= LONGEST_LINE) return null
                text.append(c.toChar())
            }
        }

        fun write(output: OutputStream, r: Response) {
            val head = "HTTP/1.1 ${r.status} ${if (r.status < 400) "OK" else "Refused"}\r\n" +
                "Content-Type: ${r.type}; charset=utf-8\r\nContent-Length: ${r.body.size}\r\nConnection: close\r\nCache-Control: no-store\r\n" +
                "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\n" +
                "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src mediastream: blob:; img-src data:\r\n\r\n"
            output.write(head.toByteArray(Charsets.US_ASCII))
            output.write(r.body)
            output.flush()
        }
    }
}
