package pos.allinone.app

import org.json.JSONArray
import org.json.JSONObject

// OFFA9b: what the page hears from the Play Store, without the classes of Google, so that a test can check it.
object PlayLogic {
    data class Offer(val plan: String, val price: String, val micros: Long, val token: String, val special: Boolean)
    data class Paid(val token: String, val done: Boolean, val acknowledged: Boolean)

    // Google writes every price itself ("₹120.00"). A special offer (a cheaper start) is made in the Play Console; the page shows the normal price.
    fun plain(offers: List<Offer>): List<Offer> = offers.filter { !it.special }.distinctBy { it.plan }

    fun known(offers: List<Offer>, paid: List<Paid>): String {
        val list = JSONArray()
        plain(offers).forEach { list.put(JSONObject().put("plan", it.plan).put("price", it.price).put("micros", it.micros)) }
        return JSONObject().put("what", "known").put("offers", list).put("paid", tokens(paid)).toString()
    }

    fun bought(paid: List<Paid>): String = JSONObject().put("what", if (paid.any { it.done }) "bought" else "pending").put("paid", tokens(paid)).toString()

    // code: the number of Google's BillingResponseCode, for the error report.
    fun problem(code: Int): String = JSONObject().put("what", if (code == CANCELLED) "cancelled" else "problem").put("code", code).toString()

    // Only what is really paid; a cash payment at a shop can take days.
    private fun tokens(paid: List<Paid>) = JSONArray().also { list -> paid.filter { it.done }.forEach { list.put(JSONObject().put("token", it.token).put("acknowledged", it.acknowledged)) } }

    // The names come from our server through the page.
    fun isName(text: String?) = text != null && Regex("[a-z0-9][a-z0-9_.-]{0,62}").matches(text)

    fun manageAddress(product: String, app: String) = "https://play.google.com/store/account/subscriptions?sku=$product&package=$app"

    const val CANCELLED = 1
}
