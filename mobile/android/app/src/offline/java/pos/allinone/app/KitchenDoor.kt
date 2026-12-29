package pos.allinone.app

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

// OFFA12: who may see the kitchen screen. The shop phone shows a code of 6 digits; a phone that knows it gets a long random key of its own.
// Only a fingerprint (SHA-256) of the key is kept here. keep() and kept() are the small memory of the app, not the shop's data or its backup.
class KitchenDoor(private val kept: () -> String?, private val keep: (String) -> Unit, private val now: () -> Long = System::currentTimeMillis) {
    class Phone(val id: String, val name: String, val at: Long, val print: String)
    sealed class Answer {
        class Key(val key: String) : Answer()
        object Wrong : Answer()
        object Wait : Answer()
    }

    private val random = SecureRandom()
    private val phones = read()
    private var code: String? = null
    private var codeUntil = 0L
    private var wrong = 0
    private var waitUntil = 0L

    @Synchronized
    fun code(): String {
        val old = code
        if (old != null && now() < codeUntil) return old
        return newCode()
    }

    @Synchronized
    fun newCode(): String {
        val next = (random.nextInt(900_000) + 100_000).toString()
        code = next
        codeUntil = now() + CODE_MS
        return next
    }

    // Five wrong codes: nobody can try for a minute.
    @Synchronized
    fun join(typed: String?, name: String?): Answer {
        if (now() < waitUntil) return Answer.Wait
        val right = code
        if (right == null || now() >= codeUntil || typed == null || !same(typed.trim(), right)) {
            wrong += 1
            if (wrong >= TRIES) {
                wrong = 0
                waitUntil = now() + WAIT_MS
            }
            return Answer.Wrong
        }
        wrong = 0
        code = null
        val key = ByteArray(32).also(random::nextBytes).joinToString("") { "%02x".format(it) }
        while (phones.size >= MOST) phones.removeAt(0)
        phones.add(Phone(key.substring(0, 8), clean(name), now(), print(key)))
        write()
        return Answer.Key(key)
    }

    @Synchronized
    fun knows(key: String?): Boolean {
        if (key == null || key.length != 64) return false
        val mine = print(key)
        return phones.any { same(it.print, mine) }
    }

    @Synchronized
    fun phones(): List<Phone> = phones.toList()

    @Synchronized
    fun remove(id: String?) {
        if (phones.removeAll { it.id == id }) write()
    }

    private fun clean(name: String?) = (name ?: "").filter { it.isLetterOrDigit() || it in " .-()" }.trim().take(40).ifEmpty { "Phone" }
    private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())
    private fun print(key: String) = MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }

    private fun read(): MutableList<Phone> = try {
        val list = JSONArray(kept() ?: "[]")
        MutableList(list.length()) { i -> list.getJSONObject(i).let { Phone(it.getString("id"), it.getString("name"), it.getLong("at"), it.getString("print")) } }
    } catch (e: Exception) {
        mutableListOf()
    }

    private fun write() = keep(JSONArray(phones.map { JSONObject().put("id", it.id).put("name", it.name).put("at", it.at).put("print", it.print) }).toString())

    companion object {
        const val CODE_MS = 15 * 60_000L
        const val WAIT_MS = 60_000L
        const val TRIES = 5
        const val MOST = 5
    }
}
