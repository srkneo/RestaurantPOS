package pos.allinone.app

// APP2: when the app asks for the fingerprint, face or phone PIN. No Android classes here, so JUnit tests it
// (AppLockLogicTest). Android 10+ only: the Android 9 prompt cannot offer the phone PIN, so a phone without a
// fingerprint could lock itself out. Never on a TV (kitchen screen).
object AppLockLogic {
    const val MIN_API = 29
    const val DEFAULT_MINUTES = 5
    val minuteChoices = listOf(1, 5, 15, 30)

    // BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL: the phone has no screen lock any more.
    const val ERROR_NO_DEVICE_CREDENTIAL = 14

    // The prompt could not be shown at all.
    const val CANNOT_ASK = -1

    fun available(isTv: Boolean, apiLevel: Int): Boolean = !isTv && apiLevel >= MIN_API

    fun minutesOrDefault(minutes: Int?): Int = if (minutes != null && minutes in minuteChoices) minutes else DEFAULT_MINUTES

    // Times are SystemClock.elapsedRealtime() values; a time before the pause (clock moved back) locks.
    fun shouldLock(enabled: Boolean, isTv: Boolean, apiLevel: Int, lastPausedAtMs: Long, nowMs: Long, minutes: Int, firstOpen: Boolean): Boolean {
        if (!enabled || !available(isTv, apiLevel)) return false
        if (firstOpen || lastPausedAtMs <= 0L) return true
        val away = nowMs - lastPausedAtMs
        if (away < 0L) return true
        return away >= minutesOrDefault(minutes) * 60_000L
    }

    // Nobody can be asked (no screen lock, prompt not shown): the lock switches itself off instead of locking the
    // owner out. Cancel, wrong finger and too many tries keep the app locked.
    fun turnsOffOnError(errorCode: Int): Boolean = errorCode == ERROR_NO_DEVICE_CREDENTIAL || errorCode == CANNOT_ASK

    private val texts = mapOf(
        "en" to mapOf(
            "locked" to "AllInOne POS is locked",
            "unlock" to "Unlock",
            "promptTitle" to "Unlock AllInOne POS",
            "promptSubtitle" to "Use your fingerprint, face or phone PIN",
        ),
        "gu" to mapOf(
            "locked" to "AllInOne POS લૉક છે",
            "unlock" to "અનલૉક કરો",
            "promptTitle" to "AllInOne POS અનલૉક કરો",
            "promptSubtitle" to "તમારી ફિંગરપ્રિન્ટ, ચહેરો અથવા ફોન PIN વાપરો",
        ),
        "hi" to mapOf(
            "locked" to "AllInOne POS लॉक है",
            "unlock" to "अनलॉक करें",
            "promptTitle" to "AllInOne POS अनलॉक करें",
            "promptSubtitle" to "अपना फिंगरप्रिंट, चेहरा या फ़ोन PIN इस्तेमाल करें",
        ),
    )

    fun text(lang: String?, key: String): String = texts[lang]?.get(key) ?: texts.getValue("en")[key] ?: key
}
