package pos.allinone.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import org.json.JSONObject
import pos.allinone.app.ShopFile.number
import pos.allinone.app.ShopFile.text
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.Executors

// OFFA4 (owner, 28 Dec 2026): window.AioFiles, the backup and the move to a new phone. The owner chooses once, in Android's own window, where the
// backup goes: her Google Drive, or a folder of the phone. Android then lets the app write that one file again and again; the Drive app sends it
// when there is internet. So the app needs no Google account, no password and no right to see other files.
class ShopFiles(private val activity: Activity, private val shop: ShopDb, private val allowed: () -> Boolean, private val tell: (String) -> Unit) {
    private val prefs = activity.getSharedPreferences("files", Context.MODE_PRIVATE)
    private val work = Executors.newSingleThreadExecutor()
    @Volatile private var kind = "backup"
    private var picked: JSONObject? = null
    private val incoming = File(activity.cacheDir, "incoming.db")

    @JavascriptInterface
    fun info(): String {
        if (!allowed()) return "{}"
        return JSONObject().put("place", prefs.getString("placeName", null) ?: JSONObject.NULL).put("lastAt", prefs.getLong("lastAt", 0))
            .put("lastError", prefs.getString("lastError", null) ?: JSONObject.NULL).toString()
    }

    // Where the backup goes, once. It makes the first backup at once, so the owner sees that it works.
    @JavascriptInterface
    fun choosePlace() = ask(create("Backup"), PLACE)

    @JavascriptInterface
    fun saveFile(what: String?) { kind = kindOf(what); ask(create(LocalDate.now().toString()), SAVE) }

    @JavascriptInterface
    fun pickFile() = ask(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK)

    @JavascriptInterface
    fun backupNow() { if (allowed()) inBackground("backup") { backup() } }

    // WhatsApp, mail, Bluetooth: Android shows its own list.
    @JavascriptInterface
    fun sendFile(what: String?) {
        if (!allowed()) return
        val sending = kindOf(what)
        inBackground("send") {
            share(name(LocalDate.now().toString()), TYPE) { file -> write(sending) { file.outputStream() } }
            say("sent", JSONObject().put("kind", sending))
        }
    }

    // OFFA6: a report for Excel, Tally or the accountant.
    @JavascriptInterface
    fun sendText(name: String?, type: String?, text: String?) {
        if (!allowed() || text == null || !ShopFile.isReportName(name)) return
        inBackground("report") { share(name!!, type ?: "text/plain") { file -> file.writeText(text) } }
    }

    private fun share(name: String, type: String, fill: (File) -> Unit) {
        val folder = File(activity.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        val file = File(folder, name)
        fill(file)
        val uri = Uri.parse("content://${activity.packageName}.files/${Uri.encode(file.name)}")
        val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = android.content.ClipData.newRawUri(file.name, uri)
        activity.runOnUiThread { activity.startActivity(Intent.createChooser(send, null)) }
    }

    // The shop in the file takes the place of the empty one on this phone. "" or the word for what is wrong.
    @JavascriptInterface
    fun takeOver(): String {
        if (!allowed()) return "failed"
        val about = picked ?: return "failed"
        return try {
            ShopFile.markImport(incoming, about)
            shop.replaceWith(incoming)
            prefs.edit().clear().apply()
            picked = null
            ""
        } catch (e: ShopFile.Refused) {
            e.code
        } catch (e: Exception) {
            "failed"
        }
    }

    // While the app is open and when it goes to the background: only when something was sold since the last one.
    fun backupWhenOlder(milliseconds: Long) {
        val last = prefs.getLong("lastAt", 0)
        if (prefs.getString("place", null) == null || System.currentTimeMillis() - last < milliseconds || shop.file.lastModified() <= last) return
        inBackground("backup") { backup() }
    }

    fun onResult(request: Int, result: Int, data: Intent?): Boolean {
        if (request !in listOf(PLACE, SAVE, PICK)) return false
        val uri = data?.data
        if (result != Activity.RESULT_OK || uri == null) return true
        when (request) {
            PLACE -> inBackground("backup") {
                activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                val drive = uri.authority.orEmpty().startsWith("com.google.android.apps.docs")
                prefs.edit().putString("place", uri.toString()).putString("placeName", if (drive) "Google Drive" else "phone").putLong("lastAt", 0).apply()
                backup()
            }
            SAVE -> inBackground("save") {
                write(kind) { activity.contentResolver.openOutputStream(uri, "wt") }
                say("saved", JSONObject().put("kind", kind))
            }
            PICK -> inBackground("pick") {
                picked = null
                val stream = activity.contentResolver.openInputStream(uri) ?: throw ShopFile.Refused("failed")
                picked = stream.use { ShopFile.unpack(it, incoming) }
                say("picked", JSONObject().put("about", picked))
            }
        }
        return true
    }

    private fun backup() {
        val place = prefs.getString("place", null) ?: return
        val at = System.currentTimeMillis()
        try {
            write("backup") { activity.contentResolver.openOutputStream(Uri.parse(place), "wt") }
        } catch (e: Exception) {
            prefs.edit().putString("lastError", if (e is SecurityException || e is java.io.FileNotFoundException) "placeGone" else "failed").apply()
            throw ShopFile.Refused(prefs.getString("lastError", "failed")!!)
        }
        prefs.edit().putLong("lastAt", at).remove("lastError").apply()
        say("backup", JSONObject())
    }

    private fun write(what: String, open: () -> java.io.OutputStream?) {
        val copy = File(activity.cacheDir, "copy.db")
        try {
            shop.snapshot(copy)
            (open() ?: throw ShopFile.Refused("failed")).use { ShopFile.pack(copy, it, what, Instant.now().toString()) }
        } finally {
            copy.delete()
        }
    }

    private fun inBackground(what: String, job: () -> Unit) {
        work.execute {
            try {
                job()
            } catch (e: Exception) {
                val code = (e as? ShopFile.Refused)?.code ?: if (e.message.orEmpty().contains("ENOSPC")) "noSpace" else "failed"
                say("error", JSONObject().put("what", what).put("code", code))
            }
        }
    }

    private fun say(type: String, more: JSONObject) = tell(more.put("type", type).toString())
    private fun kindOf(what: String?) = if (what == "move") "move" else "backup"
    private fun name(day: String) = ShopFile.nameFor(shop.name(), day)
    private fun create(day: String) = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(TYPE).putExtra(Intent.EXTRA_TITLE, name(day))

    private fun ask(intent: Intent, request: Int) {
        if (!allowed()) return
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        @Suppress("DEPRECATION")
        activity.runOnUiThread {
            try { activity.startActivityForResult(intent, request) } catch (e: Exception) { say("error", JSONObject().put("what", "ask").put("code", "failed")) }
        }
    }

    private companion object {
        const val TYPE = "application/octet-stream"
        const val PLACE = 11
        const val SAVE = 12
        const val PICK = 13
    }
}
