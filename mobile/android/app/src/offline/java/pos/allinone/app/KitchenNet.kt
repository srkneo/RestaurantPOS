package pos.allinone.app

import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface

// OFFA12: the addresses of this phone in its own hotspot or Wi-Fi. Never the mobile network: its addresses can look private too.
object KitchenNet {
    class Net(val card: String, val address: Inet4Address, val bits: Int) {
        val hotspot: Boolean get() = HOTSPOT.containsMatchIn(card)
    }

    fun nets(): List<Net> = try {
        NetworkInterface.getNetworkInterfaces()?.toList().orEmpty().filter { it.isUp && !it.isLoopback }.flatMap { card ->
            card.interfaceAddresses.mapNotNull { a -> (a.address as? Inet4Address)?.let { Net(card.name, it, a.networkPrefixLength.toInt()) } }
        }.let(::own)
    } catch (e: Exception) {
        emptyList()
    }

    // The hotspot first: that is the one the kitchen phone is most likely in.
    fun own(all: List<Net>): List<Net> = all.filter { it.address.isSiteLocalAddress && LOCAL.containsMatchIn(it.card) }.sortedBy { if (it.hotspot) 0 else 1 }

    fun near(guest: InetAddress, nets: List<Net> = nets()): Boolean = guest is Inet4Address && nets.any { sameNet(guest, it.address, it.bits) }

    fun sameNet(a: Inet4Address, b: Inet4Address, bits: Int): Boolean {
        if (bits !in 8..30) return false
        val mask = -1 shl (32 - bits)
        return number(a) and mask == number(b) and mask
    }

    private fun number(a: Inet4Address) = a.address.fold(0) { n, byte -> (n shl 8) or (byte.toInt() and 255) }
    private val HOTSPOT = Regex("^(ap|swlan|softap|wlan1|wifi_br|br|rndis|usb|bt-pan)")
    private val LOCAL = Regex("^(ap|swlan|softap|wlan|wifi_br|br|rndis|usb|bt-pan|eth)")
}
