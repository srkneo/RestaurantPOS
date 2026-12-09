package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// APP1b1: version numbers of the app follow the POS release tags.
class VersionLogicTest {
    @Test
    fun versionCodeFollowsTheTag() {
        assertEquals(20514, VersionLogic.code("2.5.14"))
        assertEquals(20514, VersionLogic.code("v2.5.14"))
        assertEquals(30000, VersionLogic.code("3.0.0"))
        assertNull(VersionLogic.code("2.5.14-rc.1"))
        assertNull(VersionLogic.code(""))
    }

    @Test
    fun newerIsComparedAsNumbersNotText() {
        assertTrue(VersionLogic.isNewer("2.5.10", "2.5.9"))
        assertTrue(VersionLogic.isNewer("3.0.0", "2.9.99"))
        assertFalse(VersionLogic.isNewer("2.5.9", "2.5.10"))
        assertFalse(VersionLogic.isNewer("2.5.14", "2.5.14"))
        assertFalse(VersionLogic.isNewer("garbage", "2.5.14"))
        assertTrue(VersionLogic.isNewer("2.5.14", "0.1.0-dev"))
    }
}
