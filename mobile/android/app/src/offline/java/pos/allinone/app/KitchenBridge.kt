package pos.allinone.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

// OFFA12: window.AioKitchen for the page Kitchen screen. state() -> {on, failed, port, nets: [{address, hotspot}], code, phones, knock: {at, near}}. changed() tells the page to look again.
class KitchenBridge(private val activity: Activity, engine: EngineCall, private val allowed: () -> Boolean, changed: () -> Unit) {
    private val memory = activity.getSharedPreferences("kitchen", Context.MODE_PRIVATE)
    private val door = KitchenDoor({ memory.getString("phones", null) }, { memory.edit().putString("phones", it).apply() })
    private val server = KitchenServer(door, { activity.assets.open("kitchen/index.html").use { it.readBytes() } }, { KitchenNet.near(it) }, engine::ask, changed, ::knock)
    @Volatile private var knockAt = 0L
    @Volatile private var knockNear = false
    @Volatile private var failed = false

    private fun knock(near: Boolean) {
        knockNear = near
        knockAt = System.currentTimeMillis()
    }

    // At the start of the app, and from turn().
    fun startWhenOn() {
        if (!memory.getBoolean("on", false)) return
        failed = !server.start()
        if (!failed) KitchenService.start(activity)
    }

    fun close() {
        server.stop()
        KitchenService.stop(activity)
    }

    @JavascriptInterface
    fun state(): String {
        if (!allowed()) return "{}"
        val on = memory.getBoolean("on", false)
        val phones = door.phones().map { JSONObject().put("id", it.id).put("name", it.name).put("at", it.at) }
        val nets = if (on) KitchenNet.nets().map { JSONObject().put("address", it.address.hostAddress).put("hotspot", it.hotspot) } else emptyList()
        val knock = if (knockAt > 0) JSONObject().put("at", knockAt).put("near", knockNear) else JSONObject.NULL
        return JSONObject().put("on", on).put("failed", on && failed).put("port", server.port).put("nets", JSONArray(nets)).put("knock", knock)
            .put("code", if (on) door.code() else JSONObject.NULL).put("phones", JSONArray(phones)).toString()
    }

    @JavascriptInterface
    fun turn(on: Boolean) {
        if (!allowed()) return
        memory.edit().putBoolean("on", on).commit()
        if (!on) return close()
        if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            activity.runOnUiThread { activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTES_ASK) }
        }
        startWhenOn()
    }

    @JavascriptInterface
    fun remove(id: String?) { if (allowed()) door.remove(id) }

    // The page of the hotspot has no official name; when it is not there, the page for all connections opens.
    @JavascriptInterface
    fun openHotspot() {
        if (!allowed()) return
        val pages = listOf(Intent().setClassName("com.android.settings", "com.android.settings.TetherSettings"), Intent(Settings.ACTION_WIRELESS_SETTINGS), Intent(Settings.ACTION_SETTINGS))
        activity.runOnUiThread { pages.any { try { activity.startActivity(it); true } catch (e: Exception) { false } } }
    }

    private companion object {
        const val NOTES_ASK = 5
    }
}
