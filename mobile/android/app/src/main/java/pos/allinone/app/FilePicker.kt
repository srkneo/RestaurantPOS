package pos.allinone.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient

// FILEPICK1: a WebView shows no window for <input type="file"> by itself, so "Choose file" did nothing in the Android apps (photo of a dish, logo,
// menu from a photo, bill photo, product list). Android's own window shows the pictures and files; the page gets only what the person chose.
class FilePicker(private val activity: Activity) {
    private var waiting: ValueCallback<Array<Uri>>? = null

    fun show(answer: ValueCallback<Array<Uri>>, wanted: WebChromeClient.FileChooserParams): Boolean {
        waiting?.onReceiveValue(null)
        waiting = answer
        val types = typesOf(wanted.acceptTypes)
        val ask = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (types.size == 1) types[0] else "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, wanted.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        if (types.size > 1) ask.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
        return try {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(ask, ASK)
            true
        } catch (e: Exception) {
            // No app for files: the page may ask again later.
            done(null)
            true
        }
    }

    // true: this answer was for the page.
    fun onResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != ASK) return false
        val many = data?.clipData?.let { clip -> List(clip.itemCount) { clip.getItemAt(it).uri } }.orEmpty().filterNotNull()
        val chosen = many.ifEmpty { listOfNotNull(data?.data) }
        // Only what another app offers; never a file path of this app.
        done(if (resultCode == Activity.RESULT_OK) chosen.filter { it.scheme == "content" }.toTypedArray().ifEmpty { null } else null)
        return true
    }

    private fun done(chosen: Array<Uri>?) {
        waiting?.onReceiveValue(chosen)
        waiting = null
    }

    companion object {
        private const val ASK = 31

        // What the page takes: "image/png,image/jpeg" or ".csv,.xlsx". Many file apps do not know the type of a list, so an ending means any file.
        fun typesOf(accept: Array<String>?): List<String> {
            val all = accept.orEmpty().flatMap { it.split(',') }.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
            if (all.isEmpty() || all.any { !Regex("[a-z]+/[a-z0-9.+*-]+").matches(it) }) return listOf("*/*")
            return all.distinct()
        }
    }
}
