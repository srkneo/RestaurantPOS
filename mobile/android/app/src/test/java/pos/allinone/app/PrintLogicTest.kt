package pos.allinone.app

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// APP1a2: the printer bridge's rules, tested on the CI machine (./gradlew testDebugUnitTest).
class PrintLogicTest {
    @Test
    fun bridgeAnswersOnlyOnTheSavedHost() {
        assertTrue(PrintLogic.hostAllowed("http://192.168.1.20/pos", "http://192.168.1.20"))
        assertTrue(PrintLogic.hostAllowed("https://VyomPos.in/kitchen", "https://vyompos.in"))
        assertFalse(PrintLogic.hostAllowed("https://evil.example/pos", "https://vyompos.in"))
        assertFalse(PrintLogic.hostAllowed("file:///android_asset/start.html", "https://vyompos.in"))
        assertFalse(PrintLogic.hostAllowed("https://vyompos.in", null))
        assertFalse(PrintLogic.hostAllowed(null, "https://vyompos.in"))
    }

    @Test
    fun onlyThePrinterIntentIsHandedToAndroid() {
        assertTrue(PrintLogic.isPrintIntent("intent://#Intent;scheme=print-intent;S.content=H4sI;end"))
        assertFalse(PrintLogic.isPrintIntent("intent://evil#Intent;scheme=market;package=x.y;end"))
        assertFalse(PrintLogic.isPrintIntent("https://vyompos.in/print-intent"))
        assertFalse(PrintLogic.isPrintIntent(null))
    }

    @Test
    fun otherSitesOpenInThePhonesBrowser() {
        assertTrue(PrintLogic.opensInApp("http://192.168.1.20/orders", "http://192.168.1.20"))
        assertTrue(PrintLogic.opensInApp("https://vyompos.in/login", "http://192.168.1.20"))
        assertFalse(PrintLogic.opensInApp("https://wa.me/919800000000", "https://vyompos.in"))
        assertFalse(PrintLogic.opensInApp("javascript:alert(1)", "https://vyompos.in"))
    }

    @Test
    fun startScreenAddressIsCompleted() {
        assertEquals("https://vyompos.in", PrintLogic.normalizeAddress(" vyompos.in/ "))
        assertEquals("http://192.168.1.20", PrintLogic.normalizeAddress("192.168.1.20"))
        assertEquals("http://192.168.1.20:8080", PrintLogic.normalizeAddress("192.168.1.20:8080"))
        assertEquals("https://shop.example.in", PrintLogic.normalizeAddress("https://shop.example.in"))
        assertNull(PrintLogic.normalizeAddress(""))
        assertNull(PrintLogic.normalizeAddress("two words"))
        assertNull(PrintLogic.normalizeAddress("ftp://x"))
    }

    @Test
    fun chunkingWritesEveryByteInOrder() {
        val data = ByteArray(10_000) { (it % 251).toByte() }
        val parts = PrintLogic.chunks(data)
        assertEquals(listOf(4096, 4096, 1808), parts.map { it.size })
        assertArrayEquals(data, parts.fold(ByteArray(0)) { acc, p -> acc + p })
        assertTrue(PrintLogic.chunks(ByteArray(0)).isEmpty())
    }

    @Test
    fun classicPrintersUseTheSerialPortProfile() {
        assertEquals("00001101-0000-1000-8000-00805F9B34FB", PrintLogic.SPP_UUID)
    }

    @Test
    fun pairedListIsJsonWithEscapedNames() {
        assertEquals(
            "[{\"name\":\"SHREYANS \\\"588\\\"\",\"address\":\"00:11:22:33:44:55\"},{\"name\":\"AA:BB\",\"address\":\"AA:BB\"}]",
            PrintLogic.pairedJson(listOf("SHREYANS \"588\"" to "00:11:22:33:44:55", null to "AA:BB"))
        )
        assertEquals("[]", PrintLogic.pairedJson(emptyList()))
    }
}
