package pos.allinone.app

import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.Socket
import java.net.URL

// OFFA12: the door and the server for the kitchen phone, over a real connection inside this computer.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26])
class KitchenTest {
    private var memory: String? = null
    private var time = 1_000_000L
    private val door = KitchenDoor({ memory }, { memory = it }, { time })
    private val asked = mutableListOf<String>()
    private var engine = EngineCall.Answer(200, "application/json", "{\"orders\":[]}")
    private var near = true
    private val knocks = java.util.Collections.synchronizedList(mutableListOf<Boolean>())
    private val server = KitchenServer(door, { "<html>".toByteArray() }, { near }, { method, url, body -> asked.add("$method $url ${body ?: ""}".trim()); engine }, {}, { knocks.add(it) })

    @After
    fun stop() = server.stop()

    private fun key(name: String = "Redmi") = (door.join(door.code(), name) as KitchenDoor.Answer.Key).key

    private fun call(method: String, path: String, key: String? = null, body: String? = null, origin: String? = null): Pair<Int, String> {
        val c = URL("http://127.0.0.1:${server.port}$path").openConnection(java.net.Proxy.NO_PROXY) as HttpURLConnection
        c.requestMethod = method
        key?.let { c.setRequestProperty("X-Kitchen", it) }
        origin?.let { c.setRequestProperty("Origin", it) }
        if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body.toByteArray()) } }
        val status = c.responseCode
        return status to ((if (status < 400) c.inputStream else c.errorStream)?.use { String(it.readBytes()) } ?: "")
    }

    @Test
    fun a_code_works_once_and_the_key_is_not_kept_here() {
        val code = door.code()
        assertTrue(Regex("\\d{6}").matches(code))
        assertEquals(code, door.code())
        val key = (door.join(" $code ", "Redmi <b>9</b>") as KitchenDoor.Answer.Key).key
        assertTrue(door.knows(key))
        assertEquals("Redmi b9b", door.phones().single().name)
        assertFalse(memory!!.contains(key))
        assertTrue(door.join(code, "Second") is KitchenDoor.Answer.Wrong)
        assertTrue(KitchenDoor({ memory }, {}, { time }).knows(key))
        assertFalse(KitchenDoor({ "damaged" }, {}, { time }).knows(key))
    }

    @Test
    fun five_wrong_codes_close_the_door_for_a_minute() {
        val right = door.code()
        val wrong = if (right == "111111") "222222" else "111111"
        repeat(5) { assertTrue(door.join(wrong, null) is KitchenDoor.Answer.Wrong) }
        assertTrue(door.join(right, null) is KitchenDoor.Answer.Wait)
        time += KitchenDoor.WAIT_MS
        assertTrue(door.join(right, null) is KitchenDoor.Answer.Key)
    }

    @Test
    fun an_old_code_and_a_removed_phone_do_not_get_in() {
        val old = door.code()
        time += KitchenDoor.CODE_MS
        assertTrue(door.join(old, null) is KitchenDoor.Answer.Wrong)
        assertTrue(door.join(null, null) is KitchenDoor.Answer.Wrong)
        val key = key()
        door.remove("unknown")
        assertTrue(door.knows(key))
        door.remove(door.phones().single().id)
        assertFalse(door.knows(key))
        listOf(null, "", "0".repeat(64), "x").forEach { assertFalse("$it", door.knows(it)) }
        val first = key("1")
        (2..6).forEach { key("$it") }
        assertFalse(door.knows(first))
        assertEquals(KitchenDoor.MOST, door.phones().size)
    }

    @Test
    fun a_kitchen_phone_joins_sees_the_orders_and_marks_one_ready() {
        assertTrue(server.start(0..0))
        assertEquals(200 to "<html>", call("GET", "/"))
        val (status, answer) = call("POST", "/join", body = JSONObject().put("code", door.code()).put("name", "Redmi").toString(), origin = "http://127.0.0.1:${server.port}")
        assertEquals(200, status)
        val key = JSONObject(answer).getString("key")
        assertEquals(200 to "{\"orders\":[]}", call("GET", "/orders", key))
        assertEquals(200, call("POST", "/orders/12", key, "{\"status\":\"Ready\",\"version\":3,\"total\":0}").first)
        assertEquals(listOf("GET /api/phone/kitchen", "PUT /api/phone/kitchen/12 {\"status\":\"Ready\",\"version\":3}"), asked)
        engine = EngineCall.Answer(409, "application/json", "{}")
        assertEquals(409, call("POST", "/orders/12", key, "{\"status\":\"Ready\",\"version\":3}").first)
        listOf(401, 500, 503).forEach { engine = EngineCall.Answer(it, "text/plain", "secret"); assertEquals(503 to "{\"code\":\"locked\"}", call("GET", "/orders", key)) }
    }

    @Test
    fun nothing_else_of_the_shop_is_given_out() {
        assertTrue(server.start(0..0))
        val key = key()
        listOf("/orders", "/orders/1").forEach { assertEquals(it, 401, call(if (it == "/orders") "GET" else "POST", it, null, if (it == "/orders") null else "{}").first) }
        listOf("/api/bills", "/api/orders", "/api/phone/kitchen", "/orders/../api/bills", "/orders/1/x", "/orders/x", "/admin/store", "/kitchen/index.html", "//orders").forEach { assertEquals(it, 404, call("GET", it, key).first) }
        assertEquals(405, call("GET", "/orders/1", key).first)
        assertEquals(405, call("POST", "/orders", key, "{}").first)
        assertEquals(400, call("POST", "/orders/1", key, "not json").first)
        assertEquals(403, call("POST", "/join", null, "{}", "http://evil.example").first)
        assertEquals(emptyList<String>(), asked)
    }

    @Test
    fun a_page_that_points_its_own_name_here_gets_nothing() {
        val key = key()
        fun with(host: String?) = server.handle(KitchenServer.Request("GET", "/orders", mapOf("x-kitchen" to key) + (host?.let { mapOf("host" to it) } ?: emptyMap()), "")).status
        assertEquals(200, with("192.168.43.1:47820"))
        listOf("evil.example:47820", "192.168.43.1", "192.168.43.1:47820.evil.example", "localhost:47820", "", null).forEach { assertEquals("$it", 403, with(it)) }
    }

    @Test
    fun somebody_outside_the_own_network_is_hung_up_on() {
        assertTrue(server.start(0..0))
        near = false
        Socket(InetAddress.getByName("127.0.0.1"), server.port).use { assertEquals(-1, it.getInputStream().read()) }
        near = true
        assertEquals(200, call("GET", "/").first)
        assertEquals(listOf(false, true), knocks.toList())
    }

    // KITCHEN2: Safari and Chrome may try https first, and open connections that they do not use yet.
    @Test
    fun a_browser_that_tries_https_first_or_waits_does_not_hold_up_the_page() {
        assertTrue(server.start(0..0))
        val start = System.nanoTime()
        Socket(InetAddress.getByName("127.0.0.1"), server.port).use { it.getOutputStream().write(byteArrayOf(0x16, 3, 1, 2, 0)); assertEquals(-1, it.getInputStream().read()) }
        val idle = List(6) { Socket(InetAddress.getByName("127.0.0.1"), server.port) }
        assertEquals(200, call("GET", "/").first)
        assertTrue((System.nanoTime() - start) / 1_000_000 < 3000)
        idle.forEach { it.close() }
    }

    @Test
    fun strange_requests_are_refused_and_the_server_goes_on() {
        fun read(text: String) = KitchenServer.read(ByteArrayInputStream(text.toByteArray()))
        assertEquals("/orders", read("GET /orders?x=1 HTTP/1.1\r\nHost: a\r\n\r\n")!!.path)
        assertEquals("કડક", read("POST /join HTTP/1.1\r\nContent-Length: 9\r\n\r\nકડક")!!.body)
        listOf(
            "", "GET\r\n\r\n", "GET / FTP/1\r\n\r\n", "GET / HTTP/1.1\r\nHost", "GET / HTTP/1.1\r\nno colon\r\n\r\n", "GET /${"a".repeat(3000)} HTTP/1.1\r\n\r\n",
            "POST / HTTP/1.1\r\nContent-Length: 99999\r\n\r\n", "POST / HTTP/1.1\r\nContent-Length: -1\r\n\r\n", "POST / HTTP/1.1\r\nContent-Length: x\r\n\r\n", "POST / HTTP/1.1\r\nContent-Length: 5\r\n\r\nab",
            "POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n", "GET / HTTP/1.1\r\n" + (1..60).joinToString("") { "h$it: 1\r\n" } + "\r\n"
        ).forEach { assertNull(it.take(60), read(it)) }
        assertTrue(server.start(0..0))
        Socket(InetAddress.getByName("127.0.0.1"), server.port).use { it.getOutputStream().write("rubbish\r\n\r\n".toByteArray()); assertTrue(String(it.getInputStream().readBytes()).startsWith("HTTP/1.1 400")) }
        assertEquals(200, call("GET", "/").first)
    }

    @Test
    fun it_starts_again_after_it_was_turned_off_and_takes_another_port_when_one_is_used() {
        assertTrue(server.start())
        val port = server.port
        val second = KitchenServer(door, { ByteArray(0) }, { true }, { _, _, _ -> engine })
        assertTrue(second.start())
        assertNotEquals(port, second.port)
        second.stop()
        server.stop()
        assertEquals(0, server.port)
        assertTrue(server.start())
        assertEquals(200, call("GET", "/").first)
    }

    @Test
    fun only_the_own_hotspot_or_wifi_is_near() {
        fun ip(text: String) = InetAddress.getByName(text) as Inet4Address
        val all = listOf(
            KitchenNet.Net("rmnet_data0", ip("10.20.30.40"), 8), KitchenNet.Net("tun0", ip("10.8.0.2"), 24), KitchenNet.Net("wlan0", ip("192.168.1.7"), 24),
            KitchenNet.Net("ap0", ip("192.168.43.1"), 24), KitchenNet.Net("wlan0", ip("8.8.8.8"), 24)
        )
        val own = KitchenNet.own(all)
        assertEquals(listOf("192.168.43.1", "192.168.1.7"), own.map { it.address.hostAddress })
        listOf("192.168.43.55", "192.168.1.200").forEach { assertTrue(it, KitchenNet.near(ip(it), own)) }
        listOf("10.20.30.41", "10.8.0.3", "192.168.2.7", "8.8.8.9", "127.0.0.1").forEach { assertFalse(it, KitchenNet.near(ip(it), own)) }
        assertFalse(KitchenNet.near(InetAddress.getByName("fe80::1"), own))
        assertFalse(KitchenNet.near(ip("192.168.43.55"), emptyList()))
    }

    @Test
    fun the_notification_speaks_the_language_of_the_phone() {
        assertEquals(3, listOf("en", "gu", "hi").map { KitchenService.words(it).first }.toSet().size)
        assertEquals(KitchenService.words("en"), KitchenService.words("fr"))
    }
}
