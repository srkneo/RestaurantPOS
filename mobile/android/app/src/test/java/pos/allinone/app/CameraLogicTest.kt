package pos.allinone.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// SCAN3: the camera is only for the POS.
class CameraLogicTest {
    private val video = arrayOf(CameraLogic.VIDEO)

    @Test
    fun thePosMayUseTheCamera() {
        assertTrue(CameraLogic.allowed("https://vyompos.in/", "https://vyompos.in", video))
        assertTrue(CameraLogic.allowed("https://pos.myshop.example/", "https://pos.myshop.example/login", video))
    }

    @Test
    fun otherSitesAndPlainHttpMayNot() {
        assertFalse(CameraLogic.allowed("https://evil.example/", "https://vyompos.in", video))
        assertFalse(CameraLogic.allowed("http://192.168.1.20/", "http://192.168.1.20", video))
        assertFalse(CameraLogic.allowed("file:///android_asset/start.html", "https://vyompos.in", video))
        assertFalse(CameraLogic.allowed(null, "https://vyompos.in", video))
    }

    @Test
    fun theMicrophoneIsNeverGiven() {
        val sound = "android.webkit.resource.AUDIO_CAPTURE"
        assertFalse(CameraLogic.allowed("https://vyompos.in/", "https://vyompos.in", arrayOf(sound)))
        assertFalse(CameraLogic.allowed("https://vyompos.in/", "https://vyompos.in", arrayOf(CameraLogic.VIDEO, sound)))
        assertFalse(CameraLogic.allowed("https://vyompos.in/", "https://vyompos.in", arrayOf()))
        assertFalse(CameraLogic.allowed("https://vyompos.in/", "https://vyompos.in", null))
    }
}
