package pos.allinone.app

import org.junit.Assert.assertEquals
import org.junit.Test

class FilePickerTest {
    @Test
    fun pictures_are_asked_by_their_types() {
        assertEquals(listOf("image/*"), FilePicker.typesOf(arrayOf("image/*")))
        assertEquals(listOf("image/png", "image/jpeg", "image/webp"), FilePicker.typesOf(arrayOf("image/png, image/jpeg", "IMAGE/WEBP", "image/png")))
    }

    @Test
    fun a_list_by_its_ending_or_nothing_means_any_file() {
        listOf(null, arrayOf(), arrayOf(""), arrayOf(".csv,.xlsx"), arrayOf("image/*,.pdf"), arrayOf("strange")).forEach { assertEquals(listOf("*/*"), FilePicker.typesOf(it)) }
    }
}
