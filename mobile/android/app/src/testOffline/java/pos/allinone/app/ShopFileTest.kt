package pos.allinone.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26])
class ShopFileTest {
    private lateinit var folder: File
    private val into get() = File(folder, "incoming.db")

    @Before
    fun clean() {
        folder = File(RuntimeEnvironment.getApplication().cacheDir, "test").apply { deleteRecursively(); mkdirs() }
    }

    private fun shop(name: String, bills: Int, more: String? = null): ShopDb {
        val db = ShopDb.open(File(folder, "$name.db"))
        listOf(
            "CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT)", "CREATE TABLE item (id INTEGER PRIMARY KEY AUTOINCREMENT, deleted INTEGER)",
            "CREATE TABLE bill (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT, issued_at TEXT)", "CREATE INDEX ix ON bill (number)",
            "INSERT INTO setting VALUES ('store', '{\"restaurantName\":\"$name\"}')", "INSERT INTO item (deleted) VALUES (0), (1)"
        ).forEach(db::execSQL)
        repeat(bills) { db.execSQL("INSERT INTO bill (number, issued_at) VALUES ('INV/$it', '2026-12-28')") }
        more?.let(db::execSQL)
        return ShopDb(db) { true }
    }

    private fun fileOf(shop: ShopDb, kind: String = "backup"): ByteArray {
        val copy = File(folder, "copy.db")
        shop.snapshot(copy)
        return ByteArrayOutputStream().also { ShopFile.pack(copy, it, kind, "2026-12-28T10:00:00Z") }.toByteArray()
    }

    private fun refused(bytes: ByteArray): String = try {
        ShopFile.unpack(ByteArrayInputStream(bytes), into).toString()
    } catch (e: ShopFile.Refused) {
        e.code
    }

    private fun zip(vararg entries: Pair<String, ByteArray>) = ByteArrayOutputStream().also { out ->
        ZipOutputStream(out).use { z -> entries.forEach { (name, bytes) -> z.putNextEntry(ZipEntry(name)); z.write(bytes); z.closeEntry() } }
    }.toByteArray()

    private fun about(app: String = ShopFile.APP, schema: Int = 1) = "about.json" to JSONObject().put("app", app).put("schema", schema).toString().toByteArray()

    @Test
    fun the_whole_shop_goes_to_an_empty_phone() {
        val file = fileOf(shop("Asha Tea", 3), "move")
        val told = ShopFile.unpack(ByteArrayInputStream(file), into)
        assertEquals(listOf("Asha Tea", 1, 3, "INV/2", "move"), listOf("shop", "items", "bills", "lastBill", "kind").map { told.get(it).let { v -> if (v is Long) v.toInt() else v } })
        val fresh = shop("New", 0)
        ShopFile.markImport(into, told)
        fresh.replaceWith(into)
        assertEquals("Asha Tea", fresh.name())
        assertTrue(fresh.query("SELECT value FROM setting WHERE key = 'importing'", "[]").contains("move"))
        assertEquals("{\"rows\":[]}", fresh.query("INSERT INTO bill (number) VALUES ('INV/3')", "[]"))
        assertTrue(folder.listFiles()!!.none { it.name.endsWith(".old") || it.name == "incoming.db" })
    }

    @Test
    fun a_phone_with_bills_keeps_its_own_shop() {
        ShopFile.unpack(ByteArrayInputStream(fileOf(shop("Asha Tea", 1))), into)
        val busy = shop("Busy", 1)
        val code = try { busy.replaceWith(into); "" } catch (e: ShopFile.Refused) { e.code }
        assertEquals("hasBills", code)
        assertEquals("Busy", busy.name())
    }

    @Test
    fun a_file_that_is_not_right_gets_its_own_word() {
        val good = fileOf(shop("Asha Tea", 1))
        assertEquals("notOurs", refused("hello".toByteArray()))
        assertEquals("notOurs", refused(zip("photo.jpg" to ByteArray(5))))
        assertEquals("notOurs", refused(zip(about(app = "Other"))))
        assertEquals("newer", refused(zip(about(schema = 2), "shop.db" to ByteArray(5))))
        assertEquals("damaged", refused(zip(about())))
        assertEquals("damaged", refused(zip(about(), "shop.db" to "not a database, but long enough to look at it".toByteArray())))
        assertEquals("damaged", refused(good.copyOf(good.size / 2)))
        assertEquals("damaged", refused(fileOf(shop("Trick", 0, "CREATE TRIGGER t AFTER INSERT ON bill BEGIN DELETE FROM bill; END"))))
        assertEquals("damaged", refused(fileOf(shop("Trick2", 0, "CREATE TABLE other (id INTEGER)"))))
    }

    // OFFA5: the drawer and the expenses come along to the new phone.
    @Test
    fun a_shop_with_a_drawer_and_expenses_is_whole() {
        listOf("shift", "cash_move", "expense", "customer", "due", "item_option", "choice_group", "item_group", "combo_part", "picture", "credit_note", "tip", "point_move", "coupon", "guest_group", "stock_item", "stock_move", "recipe_line", "stock_link", "dining_table", "person", "audit", "station", "menu_card", "advance_order", "advance_payment", "reservation", "feedback", "bill_link", "rating", "g_product", "g_code", "g_discount", "g_offer", "g_rule", "g_sale", "g_sale_line", "g_stock", "g_customer", "g_khata", "g_shift", "g_cash", "g_void", "g_purchase", "g_purchase_line", "g_batch", "g_return", "g_return_line", "g_take", "g_take_count", "g_order", "g_order_line").forEach { ShopFile.unpack(ByteArrayInputStream(fileOf(shop("Till $it", 1, "CREATE TABLE $it (id INTEGER)"))), into) }
    }

    @Test
    fun a_report_has_a_simple_name() {
        listOf("sales-2026-12-01-to-2026-12-28.csv", "gstr1-2026-12.json", "tally-sales-2026-12-28-to-2026-12-28.xml").forEach { assertTrue(it, ShopFile.isReportName(it)) }
        listOf(null, "", "../shop.csv", "a/b.csv", "shop.db", "x.csv.apk", ".csv", "Report 1.csv").forEach { assertFalse("$it", ShopFile.isReportName(it)) }
    }

    @Test
    fun the_name_of_the_file_is_safe_in_every_language() {
        assertEquals("Asha Tea 2026-12-28.aiopos", ShopFile.nameFor("Asha / Tea: ", "2026-12-28"))
        assertEquals("ચા ની કીટલી Backup.aiopos", ShopFile.nameFor("ચા ની કીટલી", "Backup"))
        assertEquals("My shop Backup.aiopos", ShopFile.nameFor("...", "Backup"))
    }
}
