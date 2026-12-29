package pos.allinone.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import kotlin.concurrent.thread

// Android's own SQLite, on the oldest Android the app runs on (8.0, SQLite 3.18).
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26])
class ShopDbTest {
    private lateinit var db: ShopDb
    private var ours = true

    @Before
    fun open() {
        db = ShopDb(ShopDb.open(RuntimeEnvironment.getApplication())) { ours }
        ok("CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, price INTEGER UNIQUE)")
    }

    private fun ok(sql: String, params: String = "[]") = JSONObject(db.query(sql, params)).also { assertEquals(it.toString(), false, it.has("error")) }.getJSONArray("rows")
    private fun count() = ok("SELECT COUNT(*) AS n FROM t").getJSONObject(0).getInt("n")

    @Test
    fun numbers_texts_and_empty_fields_come_back_as_they_went_in() {
        ok("INSERT INTO t (name, price) VALUES (?, ?)", "[\"મસાલા ચા 'x'\", 2000]")
        ok("INSERT INTO t (name, price) VALUES (?, ?)", "[null, 10000000000]")
        assertEquals("[{\"id\":2}]", ok("SELECT last_insert_rowid() AS id").toString())
        val rows = ok("SELECT * FROM t WHERE id >= ? ORDER BY id", "[1]")
        assertEquals("મસાલા ચા 'x'", rows.getJSONObject(0).getString("name"))
        assertTrue(rows.getJSONObject(1).isNull("name"))
        assertEquals(10000000000L, rows.getJSONObject(1).getLong("price"))
        assertEquals(1, ok("SELECT id FROM t WHERE name = ?", "[\"મસાલા ચા 'x'\"]").length())
    }

    // OFFA5c: store.js adds a new column to a shop that already sells, and sees in sqlite_master that it is there.
    @Test
    fun a_new_column_is_seen_in_the_text_of_the_table() {
        ok("CREATE TABLE shop_line (id INTEGER)")
        ok("ALTER TABLE shop_line ADD COLUMN free INTEGER NOT NULL DEFAULT 0")
        val sql = ok("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", "[\"shop_line\"]").getJSONObject(0).getString("sql")
        assertEquals(true, Regex("\\bfree\\b").containsMatchIn(sql))
    }

    @Test
    fun a_rollback_leaves_nothing_and_a_commit_everything() {
        assertEquals("", db.begin())
        ok("INSERT INTO t (price) VALUES (1)")
        assertEquals("", db.rollback())
        assertEquals(0, count())
        assertEquals("", db.begin())
        ok("INSERT INTO t (price) VALUES (1)")
        assertTrue(JSONObject(db.query("INSERT INTO t (price) VALUES (1)", "[]")).getString("error").contains("UNIQUE"))
        assertEquals("", db.commit())
        assertEquals(1, count())
        assertEquals("", db.rollback())
    }

    @Test
    fun says_an_error_instead_of_breaking_the_page() {
        listOf("SELECT * FROM nothing" to "[]", "SELEC" to "[]", "SELECT 1" to "not json", null to "[]").forEach { (sql, params) ->
            assertTrue("$sql", JSONObject(db.query(sql, params)).has("error"))
        }
    }

    @Test
    fun another_page_gets_nothing() {
        ours = false
        assertTrue(JSONObject(db.query("SELECT * FROM t", "[]")).getString("error").startsWith("Only the pages"))
        assertTrue(db.begin().startsWith("Only the pages"))
    }

    @Test
    fun the_data_is_there_when_the_app_opens_again() {
        ok("INSERT INTO t (price) VALUES (7)")
        val again = ShopDb(ShopDb.open(RuntimeEnvironment.getApplication())) { true }
        assertEquals("{\"rows\":[{\"price\":7}]}", again.query("SELECT price FROM t", "[]"))
    }

    @Test
    fun the_engine_answers_a_call_from_outside_the_page() {
        lateinit var engine: EngineCall
        val asked = mutableListOf<String>()
        engine = EngineCall({ script ->
            asked.add(script)
            if (!script.contains("slow")) engine.answer(Regex("\"([0-9a-f-]{36})\"").find(script)!!.groupValues[1], "{\"status\":200,\"type\":\"image/svg+xml\",\"body\":\"<svg/>\"}")
        }, 300)
        val answers = mutableListOf<EngineCall.Answer>()
        val caller = thread { answers.add(engine.ask("GET", "/api/x?a=\"1\"")); answers.add(engine.ask("GET", "/api/slow")) }
        while (caller.isAlive) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(5) }
        assertEquals(listOf(EngineCall.Answer(200, "image/svg+xml", "<svg/>"), EngineCall.Answer(503, "text/plain", "")), answers)
        assertTrue(asked[0].contains("a=\\\"1\\\""))
        engine.answer("unknown", "{}")
        engine.answer(null, null)
    }

    // OFFA7d
    @Test
    fun a_photo_comes_out_as_the_same_bytes() {
        lateinit var engine: EngineCall
        val photo = ByteArray(70_000) { it.toByte() }
        val text = android.util.Base64.encodeToString(photo, android.util.Base64.NO_WRAP)
        engine = EngineCall({ script -> engine.answer(Regex("\"([0-9a-f-]{36})\"").find(script)!!.groupValues[1], "{\"status\":200,\"type\":\"image/jpeg\",\"base64\":true,\"body\":\"$text\"}") }, 300)
        val answers = mutableListOf<EngineCall.Answer>()
        val caller = thread { answers.add(engine.ask("GET", "/api/menu/items/1/photo")) }
        while (caller.isAlive) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(5) }
        assertEquals("image/jpeg", answers.single().type)
        assertTrue(photo.contentEquals(answers.single().bytes()))
        assertTrue("<svg/>".toByteArray().contentEquals(EngineCall.Answer(200, "image/svg+xml", "<svg/>").bytes()))
    }
}
