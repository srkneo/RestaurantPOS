package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// APP1b2: when the app asks for a new version, what it accepts from the server, and when the bar shows.
class UpdateLogicTest {
    private val hour = 60L * 60 * 1000
    private val checked = 1_000_000_000L

    @Test
    fun checksWhenOpenedAndThenOnceADay() {
        assertTrue(UpdateLogic.dueForCheck(checked, checked + hour, true))
        assertTrue(UpdateLogic.dueForCheck(0L, checked, false))
        assertFalse(UpdateLogic.dueForCheck(checked, checked + 23 * hour, false))
        assertTrue(UpdateLogic.dueForCheck(checked, checked + 24 * hour, false))
        assertTrue(UpdateLogic.dueForCheck(checked, checked - 1, false))
    }

    @Test
    fun asksTheSamePosAddress() {
        assertEquals("https://vyompos.in/api/app/android", UpdateLogic.apiUrl("https://vyompos.in"))
        assertEquals("http://192.168.1.20:8080/api/app/android", UpdateLogic.apiUrl("http://192.168.1.20:8080/pos"))
        assertNull(UpdateLogic.apiUrl("ftp://vyompos.in"))
        assertNull(UpdateLogic.apiUrl(""))
        assertNull(UpdateLogic.apiUrl(null))
    }

    @Test
    fun readsTheServerAnswer() {
        val latest = UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"/app/allinone-pos.apk\"}", "https://vyompos.in")
        assertEquals(UpdateLogic.Latest("2.5.15", "https://vyompos.in/app/allinone-pos.apk"), latest)
        val spaced = UpdateLogic.parse("{ \"url\" : \"/app/allinone-pos.apk\", \"version\" : \"2.5.16\" }", "http://192.168.1.20")
        assertEquals("http://192.168.1.20/app/allinone-pos.apk", spaced?.downloadUrl)
    }

    @Test
    fun refusesOtherSitesFilesAndVersions() {
        val site = "https://vyompos.in"
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"https://evil.test/x.apk\"}", site))
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"//evil.test/app/x.apk\"}", site))
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"/app/../x.apk\"}", site))
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"/app/allinone-pos.exe\"}", site))
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15-rc.1\",\"url\":\"/app/allinone-pos.apk\"}", site))
        assertNull(UpdateLogic.parse("{\"url\":\"/app/allinone-pos.apk\"}", site))
        assertNull(UpdateLogic.parse("not json", site))
        assertNull(UpdateLogic.parse(null, site))
        assertNull(UpdateLogic.parse("{\"version\":\"2.5.15\",\"url\":\"/app/allinone-pos.apk\"}", "not an address"))
    }

    @Test
    fun barOnlyForANewerRelease() {
        val latest = UpdateLogic.Latest("2.5.15", "https://vyompos.in/app/allinone-pos.apk")
        assertTrue(UpdateLogic.showBar(latest, "2.5.14"))
        assertTrue(UpdateLogic.showBar(UpdateLogic.Latest("2.5.10", "x"), "2.5.9"))
        assertFalse(UpdateLogic.showBar(latest, "2.5.15"))
        assertFalse(UpdateLogic.showBar(latest, "2.6.0"))
        assertFalse(UpdateLogic.showBar(null, "2.5.14"))
        assertTrue(UpdateLogic.showBar(latest, "0.1.0"))
    }

    @Test
    fun textsInEnglishGujaratiAndHindi() {
        assertEquals("A new version of the app is ready.", UpdateLogic.text("en", "newVersion"))
        assertEquals("Download", UpdateLogic.text("fr", "download"))
        for (lang in listOf("gu", "hi")) {
            for (key in listOf("newVersion", "download", "later")) {
                assertNotEquals(UpdateLogic.text("en", key), UpdateLogic.text(lang, key))
            }
        }
    }
}
