package pos.allinone.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingFlowParams.ProductDetailsParams.SubscriptionProductReplacementParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams

// OFFA9b (owner, 31 Dec 2026): the page asks the Play Store for the prices and opens its payment window. The answer comes with window.aioPlay.
// The page sends the number of the payment to our server; only our server says how long the app is paid. Nothing of this starts before the page asks.
class PlayBridge(private val activity: Activity, private val onOurPage: () -> Boolean, private val tell: (String) -> Unit) {
    private var client: BillingClient? = null
    private var details: ProductDetails? = null
    private var current: Purchase? = null

    // The prices of the subscription, and what this Google account has already paid.
    @JavascriptInterface
    fun ask(product: String?) {
        if (!onOurPage() || !PlayLogic.isName(product)) return
        activity.runOnUiThread { withStore { store -> look(store, product!!) } }
    }

    @JavascriptInterface
    fun buy(product: String?, plan: String?) {
        if (!onOurPage() || !PlayLogic.isName(product) || !PlayLogic.isName(plan)) return
        activity.runOnUiThread {
            withStore { store ->
                val known = details?.takeIf { it.productId == product }
                if (known != null) open(store, known, plan!!) else look(store, product!!) { open(store, it, plan!!) }
            }
        }
    }

    // To stop it or to change the card.
    @JavascriptInterface
    fun manage(product: String?) {
        if (!onOurPage() || !PlayLogic.isName(product)) return
        activity.runOnUiThread {
            try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PlayLogic.manageAddress(product!!, activity.packageName)))) } catch (e: Exception) { tell(PlayLogic.problem(BillingResponseCode.BILLING_UNAVAILABLE)) }
        }
    }

    fun close() {
        client?.endConnection()
        client = null
    }

    private fun withStore(then: (BillingClient) -> Unit) {
        client?.takeIf { it.isReady }?.let { return then(it) }
        client?.endConnection()
        val store = BillingClient.newBuilder(activity.applicationContext)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .setListener { result, list -> activity.runOnUiThread { answered(result, list) } }
            .enableAutoServiceReconnection()
            .build()
        client = store
        var first = true
        store.startConnection(object : BillingClientStateListener {
            // It comes again after every new connection; the page asked once.
            override fun onBillingSetupFinished(result: BillingResult) = activity.runOnUiThread {
                if (first) {
                    first = false
                    if (result.responseCode == BillingResponseCode.OK) then(store) else tell(PlayLogic.problem(result.responseCode))
                }
            }
            override fun onBillingServiceDisconnected() { /* it connects again by itself */ }
        })
    }

    private fun look(store: BillingClient, product: String, then: ((ProductDetails) -> Unit)? = null) {
        val ask = QueryProductDetailsParams.newBuilder()
            .setProductList(listOf(QueryProductDetailsParams.Product.newBuilder().setProductId(product).setProductType(BillingClient.ProductType.SUBS).build())).build()
        store.queryProductDetailsAsync(ask) { result, found ->
            val mine = found.productDetailsList.firstOrNull { it.productId == product }
            store.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()) { paid, list ->
                activity.runOnUiThread {
                    if (mine != null) details = mine
                    if (paid.responseCode == BillingResponseCode.OK) current = list.firstOrNull { of(it, product)?.isAutoRenewing == true && it.purchaseState == Purchase.PurchaseState.PURCHASED }
                    if (result.responseCode != BillingResponseCode.OK) tell(PlayLogic.problem(result.responseCode))
                    else if (mine != null && then != null) then(mine)
                    // Without the subscription (not active yet in the Play Console) the page hears an empty list.
                    else tell(PlayLogic.known(mine?.let { offers(it) } ?: emptyList(), list.filter { of(it, product) != null }.map { paid(it) }))
                }
            }
        }
    }

    private fun of(purchase: Purchase, product: String) = purchase.productsList.firstOrNull { it.productId == product }

    private fun offers(details: ProductDetails) = (details.subscriptionOfferDetails ?: emptyList()).map { offer ->
        val price = offer.pricingPhases.pricingPhaseList.last()
        PlayLogic.Offer(offer.basePlanId, price.formattedPrice, price.priceAmountMicros, offer.offerToken, offer.offerId != null)
    }

    private fun paid(purchase: Purchase) = PlayLogic.Paid(purchase.purchaseToken, purchase.purchaseState == Purchase.PurchaseState.PURCHASED, purchase.isAcknowledged)

    private fun open(store: BillingClient, details: ProductDetails, plan: String) {
        val offer = PlayLogic.plain(offers(details)).firstOrNull { it.plan == plan } ?: return tell(PlayLogic.problem(BillingResponseCode.ITEM_UNAVAILABLE))
        val wanted = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details).setOfferToken(offer.token)
        val flow = BillingFlowParams.newBuilder()
        // From a month to a year: Google counts the days that are left.
        current?.let {
            wanted.setSubscriptionProductReplacementParams(SubscriptionProductReplacementParams.newBuilder().setOldProductId(details.productId)
                .setReplacementMode(SubscriptionProductReplacementParams.ReplacementMode.WITH_TIME_PRORATION).build())
            flow.setSubscriptionUpdateParams(BillingFlowParams.SubscriptionUpdateParams.newBuilder().setOldPurchaseToken(it.purchaseToken).build())
        }
        val result = store.launchBillingFlow(activity, flow.setProductDetailsParamsList(listOf(wanted.build())).build())
        if (result.responseCode != BillingResponseCode.OK) tell(PlayLogic.problem(result.responseCode))
    }

    private fun answered(result: BillingResult, list: List<Purchase>?) {
        if (result.responseCode != BillingResponseCode.OK || list == null) return tell(PlayLogic.problem(result.responseCode))
        list.firstOrNull { it.purchaseState == Purchase.PurchaseState.PURCHASED }?.let { current = it }
        tell(PlayLogic.bought(list.map { paid(it) }))
    }
}
