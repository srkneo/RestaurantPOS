package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// APP2: when the app asks for the fingerprint, face or phone PIN.
class AppLockLogicTest {
    private val min = 60_000L
    private val paused = 1_000_000L

    private fun lock(
        enabled: Boolean = true,
        isTv: Boolean = false,
        api: Int = 34,
        pausedAt: Long = paused,
        now: Long = paused,
        minutes: Int = 5,
        firstOpen: Boolean = false,
    ): Boolean = AppLockLogic.shouldLock(enabled, isTv, api, pausedAt, now, minutes, firstOpen)

    @Test
    fun offByDefaultNeverLocks() {
        assertFalse(lock(enabled = false, firstOpen = true))
        assertFalse(lock(enabled = false, now = paused + 60 * min))
    }

    @Test
    fun firstOpenLocks() {
        assertTrue(lock(firstOpen = true))
    }

    @Test
    fun underTheLimitStaysOpen() {
        assertFalse(lock())
        assertFalse(lock(now = paused + 5 * min - 1))
        assertFalse(lock(minutes = 30, now = paused + 29 * min))
    }

    @Test
    fun exactlyAtTheLimitLocks() {
        assertTrue(lock(now = paused + 5 * min))
        assertTrue(lock(minutes = 1, now = paused + min))
        assertTrue(lock(minutes = 15, now = paused + 16 * min))
    }

    @Test
    fun clockMovedBackLocks() {
        assertTrue(lock(now = paused - 1))
    }

    @Test
    fun unknownPauseTimeLocks() {
        assertTrue(lock(pausedAt = 0L, now = 10L))
    }

    @Test
    fun tvNeverLocks() {
        assertFalse(AppLockLogic.available(true, 34))
        assertFalse(lock(isTv = true, firstOpen = true))
        assertFalse(lock(isTv = true, now = paused + 60 * min))
    }

    @Test
    fun belowAndroid10IsHiddenAndNeverLocks() {
        assertFalse(AppLockLogic.available(false, 28))
        assertFalse(lock(api = 28, firstOpen = true))
        assertFalse(lock(api = 26, now = paused + 60 * min))
        assertTrue(AppLockLogic.available(false, 29))
    }

    @Test
    fun minuteChoicesAndDefault() {
        assertEquals(listOf(1, 5, 15, 30), AppLockLogic.minuteChoices)
        assertEquals(5, AppLockLogic.minutesOrDefault(null))
        assertEquals(5, AppLockLogic.minutesOrDefault(7))
        assertEquals(5, AppLockLogic.minutesOrDefault(0))
        assertEquals(30, AppLockLogic.minutesOrDefault(30))
        // An unknown saved value counts as 5 minutes.
        assertTrue(lock(minutes = 7, now = paused + 5 * min))
        assertFalse(lock(minutes = -3, now = paused + 4 * min))
    }

    @Test
    fun noScreenLockSwitchesTheLockOffButCancelDoesNot() {
        assertTrue(AppLockLogic.turnsOffOnError(AppLockLogic.ERROR_NO_DEVICE_CREDENTIAL))
        assertTrue(AppLockLogic.turnsOffOnError(AppLockLogic.CANNOT_ASK))
        assertFalse(AppLockLogic.turnsOffOnError(10)) // user cancelled
        assertFalse(AppLockLogic.turnsOffOnError(7)) // too many tries
        assertFalse(AppLockLogic.turnsOffOnError(5)) // cancelled by the system
    }

    @Test
    fun textsInGujaratiAndHindiWithEnglishFallback() {
        assertEquals("AllInOne POS is locked", AppLockLogic.text("en", "locked"))
        assertEquals("Unlock AllInOne POS", AppLockLogic.text(null, "promptTitle"))
        assertEquals("Use your fingerprint, face or phone PIN", AppLockLogic.text("fr", "promptSubtitle"))
        assertNotEquals(AppLockLogic.text("en", "unlock"), AppLockLogic.text("gu", "unlock"))
        assertNotEquals(AppLockLogic.text("en", "unlock"), AppLockLogic.text("hi", "unlock"))
        assertEquals("missing", AppLockLogic.text("en", "missing"))
    }
}
