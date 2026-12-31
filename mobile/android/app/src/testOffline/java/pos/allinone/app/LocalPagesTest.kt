package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalPagesTest {
    @Test
    fun only_the_address_inside_the_app_is_local() {
        assertTrue(LocalPages.isLocal("https://appassets.androidplatform.net/pos?x=1"))
        listOf(
            "http://appassets.androidplatform.net/", "https://appassets.androidplatform.net.evil.com/", "https://evil.com/appassets.androidplatform.net",
            "https://a@appassets.androidplatform.net/", "https://appassets.androidplatform.net:444/", "file:///android_asset/web/index.html", "about:blank", "", null, "https://bad host/"
        ).forEach { assertFalse("$it", LocalPages.isLocal(it)) }
    }

    @Test
    fun every_page_is_index_html_and_files_are_files() {
        listOf("/", "", "/pos", "/admin/menu").forEach { assertEquals("web/index.html", LocalPages.assetFor(it)) }
        assertEquals("web/assets/index-1.js", LocalPages.assetFor("/assets/index-1.js"))
        listOf("/../start.html", "/assets/..\\x.js", "/a\u0000.js").forEach { assertNull(LocalPages.assetFor(it)) }
    }

    @Test
    fun a_module_script_needs_its_right_type() {
        assertEquals("text/javascript", LocalPages.typeOf("web/assets/index-1.js"))
        assertEquals("font/woff2", LocalPages.typeOf("web/a.WOFF2"))
        assertEquals("application/octet-stream", LocalPages.typeOf("web/a.bin"))
    }

    @Test
    fun api_and_links_to_other_apps() {
        assertTrue(LocalPages.isApi("/api/bills/1/upi-qr.svg"))
        assertFalse(LocalPages.isApi("/apiary"))
        listOf("https://wa.me/919825012345", "upi://pay?pa=a@b", "tel:123", "sms:+919825012345?body=Hi").forEach { assertTrue(LocalPages.mayOpenOutside(it)) }
        listOf("intent://x#Intent;end", "javascript:alert(1)", "file:///data", "content://x").forEach { assertFalse(LocalPages.mayOpenOutside(it)) }
    }

    @Test
    fun an_old_browser_part_and_a_page_that_keeps_stopping_get_a_message() {
        listOf("110.0.5481.65", "83.0.1").forEach { assertTrue(it, LocalPages.tooOld(it)) }
        listOf("111.0.1", "149.0.7", null, "unknown").forEach { assertFalse("$it", LocalPages.tooOld(it)) }
        assertTrue(LocalPages.stopsAgain(listOf(1_000, 50_000, 120_000)))
        listOf(emptyList(), listOf(1L, 2L), listOf(1_000L, 50_000L, 200_000L)).forEach { assertFalse(LocalPages.stopsAgain(it)) }
        assertEquals(3, listOf("en", "gu", "hi").map { LocalPages.updateText(it) }.toSet().size)
    }
}
