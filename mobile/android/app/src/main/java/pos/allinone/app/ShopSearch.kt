package pos.allinone.app

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException

// TVFIND1 (owner, 26 Dec 2026): a TV has no camera and typing an address with the remote is hard, so the app finds the shop PC
// by itself. It asks the shop's Wi-Fi; the shop PC answers with the business name and its port (Modules/Platform/ShopAnswer.cs,
// the same question as the Windows app). Plain Kotlin (no Android classes) so JUnit tests it (ShopSearchTest).
object ShopSearch {
    const val PORT = 47815
    const val QUESTION = "AllInOnePOS?"
    private const val TRIES = 3

    data class Shop(val name: String, val address: String)

    private val posField = Regex("\"pos\"\\s*:\\s*\"AllInOnePOS\"")
    private val portField = Regex("\"port\"\\s*:\\s*(\\d{1,5})\\b")
    private val nameField = Regex("\"name\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
    private val unicode = Regex("\\\\u([0-9a-fA-F]{4})")

    // {"pos":"AllInOnePOS","name":"My shop","port":80}: the address is where the answer came from, never something in the text.
    fun read(answer: String, from: String): Shop? {
        if (!posField.containsMatchIn(answer)) return null
        val port = portField.find(answer)?.groupValues?.get(1)?.toInt() ?: return null
        if (port !in 1..65535) return null
        val name = nameField.find(answer)?.groupValues?.get(1).orEmpty()
        val plain = unicode.replace(name) { it.groupValues[1].toInt(16).toChar().toString() }.replace(Regex("\\\\(.)"), "$1")
        return Shop(plain.trim().take(60), if (port == 80) "http://$from" else "http://$from:$port")
    }

    // Every shop PC that answers within the time; the question goes out three times, as Wi-Fi may lose one.
    fun find(milliseconds: Int, network: String = "255.255.255.255", port: Int = PORT): List<Shop> {
        val found = linkedSetOf<Shop>()
        try {
            DatagramSocket().use { socket ->
                socket.broadcast = true
                val question = QUESTION.toByteArray(Charsets.US_ASCII)
                val to = InetAddress.getByName(network)
                repeat(TRIES) {
                    socket.send(DatagramPacket(question, question.size, to, port))
                    listen(socket, milliseconds / TRIES, found)
                }
            }
        } catch (e: java.io.IOException) {
            // No Wi-Fi: nothing found, the start screen says so.
        }
        return found.toList()
    }

    private fun listen(socket: DatagramSocket, milliseconds: Int, found: MutableSet<Shop>) {
        val end = System.nanoTime() + milliseconds * 1_000_000L
        while (true) {
            val left = ((end - System.nanoTime()) / 1_000_000L).toInt()
            if (left <= 0) return
            socket.soTimeout = left
            val packet = DatagramPacket(ByteArray(2048), 2048)
            try {
                socket.receive(packet)
            } catch (e: SocketTimeoutException) {
                return
            }
            val from = packet.address.hostAddress ?: continue
            read(String(packet.data, 0, packet.length, Charsets.UTF_8), from)?.let { found.add(it) }
        }
    }

    // For the start screen: [{"name":"My shop","address":"http://192.168.1.20"}].
    fun json(shops: List<Shop>): String = shops.joinToString(prefix = "[", postfix = "]", separator = ",") {
        "{\"name\":\"${escape(it.name)}\",\"address\":\"${escape(it.address)}\"}"
    }

    private fun escape(text: String): String = buildString {
        for (c in text) {
            if (c.isLetterOrDigit() || c in " .:/-_&()'") append(c) else append("\\u%04x".format(c.code))
        }
    }
}
