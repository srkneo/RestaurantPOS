package pos.allinone.app

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteCursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteProgram
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

// OFFA2b: window.AioDb for the pages inside the app (src/phone/phoneDb.js): the shop's data in SQLite, in the app's private storage, which
// Android encrypts with the phone's lock. One connection and full sync, so a bill that was saved is still there after the battery is empty.
class ShopDb(private val db: SQLiteDatabase, private val allowed: () -> Boolean) {

    // {"rows":[...]} or {"error":"..."}. Numbers stay numbers and an empty field stays null, both ways.
    @JavascriptInterface
    fun query(sql: String?, params: String?): String = try {
        check(allowed()) { "Only the pages of this app can read the shop." }
        val values = JSONArray(params ?: "[]")
        val rows = if (sql!!.trimStart().startsWith("SELECT", ignoreCase = true)) read(sql, values) else write(sql, values)
        JSONObject().put("rows", rows).toString()
    } catch (e: Exception) {
        JSONObject().put("error", e.message ?: e.javaClass.simpleName).toString()
    }

    @JavascriptInterface
    fun begin(): String = step { db.beginTransaction() }

    @JavascriptInterface
    fun commit(): String = step {
        db.setTransactionSuccessful()
        db.endTransaction()
    }

    @JavascriptInterface
    fun rollback(): String = step { if (db.inTransaction()) db.endTransaction() }

    private fun step(work: () -> Unit): String = try {
        check(allowed()) { "Only the pages of this app can change the shop." }
        work()
        ""
    } catch (e: Exception) {
        e.message ?: e.javaClass.simpleName
    }

    private fun bind(to: SQLiteProgram, values: JSONArray) {
        for (i in 0 until values.length()) {
            when (val value = values.get(i)) {
                JSONObject.NULL -> to.bindNull(i + 1)
                is Int -> to.bindLong(i + 1, value.toLong())
                is Long -> to.bindLong(i + 1, value)
                is Number -> to.bindDouble(i + 1, value.toDouble())
                else -> to.bindString(i + 1, value.toString())
            }
        }
    }

    private fun write(sql: String, values: JSONArray): JSONArray {
        db.compileStatement(sql).use {
            bind(it, values)
            it.execute()
        }
        return JSONArray()
    }

    private fun read(sql: String, values: JSONArray): JSONArray {
        val rows = JSONArray()
        val typed = SQLiteDatabase.CursorFactory { _, driver, table, query ->
            bind(query, values)
            SQLiteCursor(driver, table, query)
        }
        db.rawQueryWithFactory(typed, sql, null, "").use { cursor ->
            while (cursor.moveToNext()) {
                val row = JSONObject()
                for (i in 0 until cursor.columnCount) row.put(cursor.getColumnName(i), valueOf(cursor, i))
                rows.put(row)
            }
        }
        return rows
    }

    private fun valueOf(cursor: Cursor, i: Int): Any = when (cursor.getType(i)) {
        Cursor.FIELD_TYPE_NULL -> JSONObject.NULL
        Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(i)
        Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(i)
        else -> cursor.getString(i)
    }

    companion object {
        fun open(context: Context): SQLiteDatabase {
            val file = context.getDatabasePath("shop.db")
            file.parentFile?.mkdirs()
            val db = SQLiteDatabase.openOrCreateDatabase(file, null)
            db.disableWriteAheadLogging()
            db.rawQuery("PRAGMA synchronous = FULL", null).use { it.moveToFirst() }
            return db
        }
    }
}
