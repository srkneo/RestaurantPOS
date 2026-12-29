package pos.allinone.app

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.webkit.WebChromeClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

// FILEPICK1: the window of Android and what the page gets from it.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26])
class FilePickerWindowTest {
    private class Wanted(private val types: Array<String>, private val many: Boolean = false) : WebChromeClient.FileChooserParams() {
        override fun getMode() = if (many) MODE_OPEN_MULTIPLE else MODE_OPEN
        override fun getAcceptTypes() = types
        override fun isCaptureEnabled() = false
        override fun getTitle(): CharSequence? = null
        override fun getFilenameHint(): String? = null
        override fun createIntent() = Intent()
    }

    private val activity = Robolectric.buildActivity(Activity::class.java).create().get()
    private val picker = FilePicker(activity)
    private val got = mutableListOf<List<String>?>()
    private fun ask(vararg types: String, many: Boolean = false) = picker.show({ uris -> got.add(uris?.map { it.toString() }) }, Wanted(arrayOf(*types), many))
    private fun started() = shadowOf(activity).nextStartedActivityForResult

    @Test
    fun a_chosen_photo_reaches_the_page_once() {
        assertTrue(ask("image/*"))
        val asked = started()
        assertEquals(Intent.ACTION_GET_CONTENT to "image/*", asked.intent.action to asked.intent.type)
        assertTrue(picker.onResult(asked.requestCode, Activity.RESULT_OK, Intent().setData(Uri.parse("content://photos/7"))))
        picker.onResult(asked.requestCode, Activity.RESULT_OK, Intent().setData(Uri.parse("content://photos/8")))
        assertEquals(listOf(listOf("content://photos/7")), got.toList())
    }

    @Test
    fun several_files_at_once() {
        ask("image/png", "image/jpeg", many = true)
        val asked = started()
        assertEquals(listOf("image/png", "image/jpeg"), asked.intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)!!.toList())
        val clip = ClipData.newRawUri("", Uri.parse("content://a/1")).apply { addItem(ClipData.Item(Uri.parse("content://a/2"))) }
        picker.onResult(asked.requestCode, Activity.RESULT_OK, Intent().apply { clipData = clip })
        assertEquals(listOf(listOf("content://a/1", "content://a/2")), got.toList())
    }

    @Test
    fun going_back_a_file_path_and_a_second_question_leave_nothing_open() {
        ask("image/*")
        val asked = started()
        picker.onResult(asked.requestCode, Activity.RESULT_CANCELED, null)
        ask("image/*")
        picker.onResult(asked.requestCode, Activity.RESULT_OK, Intent().setData(Uri.parse("file:///data/data/in.vyompos.offline/databases/shop.db")))
        ask("image/*")
        ask("image/*")
        assertEquals(3, got.size)
        got.forEach { assertNull(it) }
        assertFalse(picker.onResult(1, Activity.RESULT_OK, null))
    }
}
