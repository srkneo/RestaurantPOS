package pos.allinone.app

// SCAN3: who may use the camera inside the app. No Android classes here, so the CI machine can test it.
object CameraLogic {
    const val VIDEO = "android.webkit.resource.VIDEO_CAPTURE"

    // The page that asks must be the POS itself over https, and it may ask for the picture only (no sound).
    fun allowed(origin: String?, savedUrl: String?, resources: Array<String>?): Boolean {
        if (origin == null || !origin.startsWith("https://", ignoreCase = true)) return false
        if (resources == null || resources.size != 1 || resources[0] != VIDEO) return false
        return PrintLogic.opensInApp(origin, savedUrl)
    }
}
