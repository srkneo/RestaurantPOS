package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// OFFA9: what the page hears about the phone for its licence.
class PhoneAboutTest {
    @Test
    fun theNumberIsAFingerprintAndNeverTheNumberOfThePhone() {
        val number = PhoneAbout.number("9774d56d682e549c")!!
        assertTrue(Regex("[0-9a-f]{32}").matches(number))
        assertFalse(number.contains("9774d56d"))
        assertEquals(number, PhoneAbout.number("9774d56d682e549c"))
        assertNotEquals(number, PhoneAbout.number("9774d56d682e549d"))
        assertNull(PhoneAbout.number(" "))
    }

    @Test
    fun onlyThePlayStoreIsThePlayStore() {
        assertEquals("{\"version\":\"3.3.0\",\"number\":null,\"play\":true}", PhoneAbout.json("3.3.0", null, "com.android.vending"))
        listOf(null, "com.android.chrome", "com.google.android.packageinstaller").forEach { assertTrue(PhoneAbout.json("3.3.0", null, it).endsWith("\"play\":false}")) }
        assertEquals("{\"version\":\"3.3.0x\",\"number\":\"${PhoneAbout.number("a")}\",\"play\":false}", PhoneAbout.json("3.3.0\"x", "a", null))
    }
}
