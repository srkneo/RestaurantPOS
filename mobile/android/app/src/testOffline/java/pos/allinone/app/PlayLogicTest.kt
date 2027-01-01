package pos.allinone.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// OFFA9b: what the page hears from the Play Store.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26])
class PlayLogicTest {
    private val month = PlayLogic.Offer("monthly", "₹120.00", 120_000_000, "offer-1", false)
    private val cheap = PlayLogic.Offer("monthly", "₹99.00", 99_000_000, "offer-2", true)
    private val year = PlayLogic.Offer("yearly", "₹1,200.00", 1_200_000_000, "offer-3", false)

    @Test fun `the page gets the price of Google for each plan, once and without the secret of the offer`() {
        val known = JSONObject(PlayLogic.known(listOf(cheap, month, year), emptyList()))
        assertEquals("known", known.getString("what"))
        val offers = known.getJSONArray("offers")
        assertEquals(listOf("monthly ₹120.00", "yearly ₹1,200.00"), (0 until offers.length()).map { offers.getJSONObject(it).run { getString("plan") + " " + getString("price") } })
        assertFalse(known.toString().contains("offer-"))
        assertEquals("offer-1", PlayLogic.plain(listOf(cheap, month)).single().token)
    }

    @Test fun `only what is really paid goes on to our server`() {
        val waits = PlayLogic.Paid("token-waits", done = false, acknowledged = false)
        val paid = PlayLogic.Paid("token-paid", done = true, acknowledged = false)
        assertEquals("pending", JSONObject(PlayLogic.bought(listOf(waits))).getString("what"))
        assertEquals(0, JSONObject(PlayLogic.bought(listOf(waits))).getJSONArray("paid").length())
        val both = JSONObject(PlayLogic.bought(listOf(waits, paid)))
        assertEquals("bought", both.getString("what"))
        assertEquals("token-paid", both.getJSONArray("paid").getJSONObject(0).getString("token"))
        assertFalse(both.getJSONArray("paid").getJSONObject(0).getBoolean("acknowledged"))
    }

    @Test fun `closing the window is no problem, everything else is, and strange names are refused`() {
        assertEquals("cancelled", JSONObject(PlayLogic.problem(1)).getString("what"))
        assertEquals(3, JSONObject(PlayLogic.problem(3)).getInt("code"))
        assertTrue(PlayLogic.isName("offline_pos") && PlayLogic.isName("monthly-2"))
        assertFalse(PlayLogic.isName(null) || PlayLogic.isName("") || PlayLogic.isName("a&b=c") || PlayLogic.isName("a'b"))
        assertEquals("https://play.google.com/store/account/subscriptions?sku=offline_pos&package=in.vyompos.offline", PlayLogic.manageAddress("offline_pos", "in.vyompos.offline"))
    }
}
