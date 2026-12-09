package pos.allinone.app

// APP1b: app versions are the POS release numbers (2.5.14); versionCode = major * 10000 + minor * 100 + patch.
object VersionLogic {
    private val pattern = Regex("^v?(\\d+)\\.(\\d+)\\.(\\d+)$")

    fun code(version: String?): Int? {
        val m = pattern.matchEntire(version?.trim().orEmpty()) ?: return null
        val (major, minor, patch) = m.destructured
        return major.toInt() * 10000 + minor.toInt() * 100 + patch.toInt()
    }

    // True when `latest` is a newer release than `current` (2.5.10 is newer than 2.5.9).
    fun isNewer(latest: String?, current: String?): Boolean {
        val l = code(latest) ?: return false
        val c = code(current) ?: return true
        return l > c
    }
}
