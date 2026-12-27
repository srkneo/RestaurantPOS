package pos.allinone.app

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShopSearchTest {
    @Test
    fun readsNameAndPort() {
        assertEquals(ShopSearch.Shop("Chaas Cafe", "http://192.168.1.11"), ShopSearch.read("{\"pos\":\"AllInOnePOS\",\"name\":\"Chaas Cafe\",\"port\":80}", "192.168.1.11"))
        assertEquals("http://192.168.1.11:8080", ShopSearch.read("{\"pos\":\"AllInOnePOS\",\"name\":null,\"port\":8080}", "192.168.1.11")?.address)
        assertEquals("\u0a9a\u0abe & Co", ShopSearch.read("{\"pos\":\"AllInOnePOS\",\"name\":\"\\u0A9A\\u0ABE \\u0026 Co\",\"port\":80}", "10.0.0.2")?.name)
    }

    @Test
    fun otherAnswersAreIgnored() {
        for (bad in listOf("", "hello", "{\"pos\":\"Other\",\"port\":80}", "{\"pos\":\"AllInOnePOS\"}", "{\"pos\":\"AllInOnePOS\",\"port\":0}", "{\"pos\":\"AllInOnePOS\",\"port\":70000}"))
            assertNull(bad, ShopSearch.read(bad, "192.168.1.11"))
    }

    @Test
    fun theNameCannotLeaveItsTextOnTheStartScreen() {
        val json = ShopSearch.json(listOf(ShopSearch.Shop("a\"');</script>", "http://10.0.0.2")))
        assertEquals("[{\"name\":\"a\\u0022')\\u003b\\u003c/script\\u003e\",\"address\":\"http://10.0.0.2\"}]", json)
        assertEquals("[]", ShopSearch.json(emptyList()))
    }

    @Test
    fun findsAShopPcThatAnswers() {
        DatagramSocket(0, InetAddress.getByName("127.0.0.1")).use { shopPc ->
            val answering = Thread {
                repeat(2) {
                    val asked = DatagramPacket(ByteArray(100), 100)
                    shopPc.receive(asked)
                    if (String(asked.data, 0, asked.length) != "AllInOnePOS?") return@Thread
                    val answer = "{\"pos\":\"AllInOnePOS\",\"name\":\"Test\",\"port\":80}".toByteArray()
                    shopPc.send(DatagramPacket(answer, answer.size, asked.socketAddress))
                }
            }
            answering.isDaemon = true
            answering.start()
            assertEquals(listOf(ShopSearch.Shop("Test", "http://127.0.0.1")), ShopSearch.find(900, "127.0.0.1", shopPc.localPort))
        }
    }

    @Test
    fun nobodyAnswers() {
        DatagramSocket(0, InetAddress.getByName("127.0.0.1")).use { silent ->
            assertEquals(emptyList<ShopSearch.Shop>(), ShopSearch.find(150, "127.0.0.1", silent.localPort))
        }
    }
}
