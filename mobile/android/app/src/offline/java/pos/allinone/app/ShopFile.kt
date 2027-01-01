package pos.allinone.app

import android.database.sqlite.SQLiteDatabase
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

// OFFA4: the whole shop in one file (.aiopos): a ZIP with about.json and the database. Made for the backup and for the move to a new phone.
object ShopFile {
    const val APP = "AllInOne POS Offline"
    const val SCHEMA = 1
    private const val MOST = 4L * 1024 * 1024 * 1024
    private val tables = setOf("setting", "counter", "category", "item", "orders", "order_item", "bill", "bill_line", "payment",
        "shift", "cash_move", "expense", "customer", "due", "item_option", "choice_group", "item_group", "combo_part", "picture",
        "credit_note", "tip", "point_move", "coupon", "guest_group", "stock_item", "stock_move", "recipe_line", "stock_link", "dining_table", "person", "audit", "station", "menu_card", "advance_order", "advance_payment", "reservation", "feedback", "bill_link", "rating",
        "g_product", "g_code", "g_discount", "g_offer", "g_rule", "g_sale", "g_sale_line", "g_stock", "g_customer", "g_khata", "g_shift", "g_cash", "g_void", "g_purchase", "g_purchase_line", "g_batch", "g_return", "g_return_line", "g_take", "g_take_count", "g_order", "g_order_line")

    // code: a word the page has a text for (src/phone/words.js, file-...).
    class Refused(val code: String) : Exception(code)

    fun isReportName(name: String?): Boolean = name != null && Regex("[a-z0-9][a-z0-9-]{0,80}\\.(csv|xml|json)").matches(name)

    // A copy of the database as it is between two bills. The transaction keeps every writer out, and without WAL the file is then complete.
    fun snapshot(db: SQLiteDatabase, source: File, to: File) {
        db.beginTransaction()
        try {
            source.copyTo(to, overwrite = true)
        } finally {
            db.endTransaction()
        }
    }

    fun pack(database: File, out: OutputStream, kind: String, madeAt: String) {
        ZipOutputStream(out.buffered()).use { zip ->
            zip.putNextEntry(ZipEntry("about.json"))
            zip.write(JSONObject().put("app", APP).put("schema", SCHEMA).put("kind", kind).put("madeAt", madeAt).toString().toByteArray())
            zip.closeEntry()
            zip.putNextEntry(ZipEntry("shop.db"))
            database.inputStream().use { it.copyTo(zip) }
            zip.closeEntry()
        }
    }

    // Reads a file that somebody chose, writes its database to `to` and says what is in it. Nothing of the shop on this phone is touched.
    fun unpack(input: InputStream, to: File): JSONObject {
        var about: JSONObject? = null
        var found = false
        try {
            ZipInputStream(input.buffered()).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    when (entry.name) {
                        "about.json" -> about = JSONObject(String(zip.readNBytesOrLess(64 * 1024)))
                        "shop.db" -> { to.outputStream().use { copy(zip, it) }; found = true }
                    }
                }
            }
        } catch (e: Refused) {
            throw e
        } catch (e: Exception) {
            throw Refused(if (about == null) "notOurs" else "damaged")
        }
        val told = about ?: throw Refused("notOurs")
        if (told.optString("app") != APP) throw Refused("notOurs")
        if (told.optInt("schema") > SCHEMA) throw Refused("newer")
        if (!found) throw Refused("damaged")
        val kind = if (told.optString("kind") == "move") "move" else "backup"
        return look(to).put("kind", kind).put("madeAt", told.optString("madeAt"))
    }

    private fun InputStream.readNBytesOrLess(most: Int): ByteArray {
        val bytes = java.io.ByteArrayOutputStream()
        val part = ByteArray(8192)
        while (bytes.size() < most) {
            val n = read(part, 0, minOf(part.size, most - bytes.size()))
            if (n < 0) break
            bytes.write(part, 0, n)
        }
        return bytes.toByteArray()
    }

    private fun copy(from: InputStream, to: OutputStream) {
        val part = ByteArray(64 * 1024)
        var sum = 0L
        while (true) {
            val n = from.read(part)
            if (n < 0) return
            sum += n
            if (sum > MOST) throw Refused("damaged")
            to.write(part, 0, n)
        }
    }

    // The database is whole and holds only what this app makes: its own tables, no triggers or views.
    fun look(file: File): JSONObject = try {
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            if (db.text("PRAGMA quick_check") != "ok") throw Refused("damaged")
            val strange = db.rawQuery("SELECT type, name FROM sqlite_master", null).use { rows ->
                generateSequence { if (rows.moveToNext()) rows.getString(0) to rows.getString(1) else null }
                    .any { (type, name) -> !(type == "index" || (type == "table" && (name in tables || name.startsWith("sqlite_") || name == "android_metadata"))) }
            }
            if (strange) throw Refused("damaged")
            val store = db.text("SELECT value FROM setting WHERE key = 'store'")?.let { JSONObject(it).optString("restaurantName") }
            JSONObject().put("shop", store ?: "").put("items", db.number("SELECT COUNT(*) FROM item WHERE deleted = 0")).put("bills", db.number("SELECT COUNT(*) FROM bill"))
                .put("lastBill", db.text("SELECT number FROM bill ORDER BY id DESC LIMIT 1") ?: JSONObject.NULL)
                .put("lastBillAt", db.text("SELECT issued_at FROM bill ORDER BY id DESC LIMIT 1") ?: JSONObject.NULL)
        }
    } catch (e: Refused) {
        throw e
    } catch (e: Exception) {
        throw Refused("damaged")
    }

    // Written into the database that is about to be used: the engine finishes the import at its next start, also when the app was closed in between.
    fun markImport(file: File, about: JSONObject) {
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
            db.execSQL("INSERT OR REPLACE INTO setting (key, value) VALUES ('importing', ?)", arrayOf(JSONObject().put("kind", about.getString("kind")).put("madeAt", about.getString("madeAt")).toString()))
        }
    }

    fun nameFor(shop: String, day: String): String {
        val clean = shop.map { if (it.isLetterOrDigit() || it.category == CharCategory.NON_SPACING_MARK || it.category == CharCategory.COMBINING_SPACING_MARK) it else ' ' }.joinToString("").trim().replace(Regex(" +"), " ").take(40).trim()
        return "${clean.ifEmpty { "My shop" }} $day.aiopos"
    }

    fun SQLiteDatabase.text(sql: String): String? = rawQuery(sql, null).use { if (it.moveToFirst()) it.getString(0) else null }
    fun SQLiteDatabase.number(sql: String): Long = rawQuery(sql, null).use { if (it.moveToFirst()) it.getLong(0) else 0 }
}
