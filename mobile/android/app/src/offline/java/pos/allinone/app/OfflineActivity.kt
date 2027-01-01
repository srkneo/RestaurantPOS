package pos.allinone.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import java.io.ByteArrayInputStream
import java.io.IOException

// OFFA2b (owner, 28 Dec 2026): AllInOne POS Offline, the POS on one phone without a PC and without internet. The pages come from the app itself
// and their /api calls are answered by the engine in the page (src/phone) with the data in ShopDb. No page of the internet opens in here.
class OfflineActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var engine: EngineCall
    @Volatile private var currentUrl: String? = null
    private var cameraRequest: PermissionRequest? = null
    private var shop: ShopDb? = null
    private var files: ShopFiles? = null
    private var kitchen: KitchenBridge? = null
    private var play: PlayBridge? = null
    private val picker = FilePicker(this)
    private val finger = FingerOpen(this) { result -> web.evaluateJavascript("window.aioFinger && window.aioFinger('$result')", null) }
    private val clock = android.os.Handler(android.os.Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        if (LocalPages.tooOld(WebView.getCurrentWebViewPackage()?.versionName) || LocalPages.stopsAgain(stopped)) {
            setContentView(updateNeeded())
            return
        }
        engine = EngineCall({ script -> web.evaluateJavascript(script, null) })
        setContentView(insideTheBars(web))
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        // WhatsApp and UPI open from the bill also when the page first saves a number.
        web.settings.javaScriptCanOpenWindowsAutomatically = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = runOnUiThread { cameraAsked(request) }
            override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, wanted: FileChooserParams) = picker.show(answer, wanted)
            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (cameraRequest === request) cameraRequest = null
            }
        }
        web.webViewClient = Pages()
        val onOurPage = { LocalPages.isLocal(currentUrl) }
        val opened = ShopDb(ShopDb.open(applicationContext), onOurPage).also { shop = it }
        web.addJavascriptInterface(opened, "AioDb")
        val keeper = ShopFiles(this, opened, onOurPage) { event -> runOnUiThread { web.evaluateJavascript("window.aioFiles && window.aioFiles($event)", null) } }
        files = keeper
        web.addJavascriptInterface(keeper, "AioFiles")
        clock.postDelayed(object : Runnable {
            override fun run() {
                keeper.backupWhenOlder(HOUR)
                clock.postDelayed(this, HOUR / 4)
            }
        }, HOUR / 60)
        web.addJavascriptInterface(engine, "AioEngine")
        web.addJavascriptInterface(AioPrinter(applicationContext, { currentUrl }, { LocalPages.ROOT }) { script -> runOnUiThread { web.evaluateJavascript(script, null) } }, "AioPrinter")
        web.addJavascriptInterface(Owner(), "AioPhone")
        val kitchenScreen = KitchenBridge(this, engine, onOurPage) { runOnUiThread { web.evaluateJavascript("window.aioKitchen && window.aioKitchen()", null) } }
        kitchen = kitchenScreen
        web.addJavascriptInterface(kitchenScreen, "AioKitchen")
        kitchenScreen.startWhenOn()
        val playStore = PlayBridge(this, onOurPage) { event -> runOnUiThread { web.evaluateJavascript("window.aioPlay && window.aioPlay($event)", null) } }
        play = playStore
        web.addJavascriptInterface(playStore, "AioPlay")
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(LocalPages.ROOT)
    }

    private inner class Pages : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (LocalPages.isLocal(url)) return false
            if (LocalPages.mayOpenOutside(url)) {
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) { /* no app for it */ }
            }
            return true
        }

        // Runs on a thread of the WebView, not on the main thread, so it may wait for the engine.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            if (!LocalPages.isLocal(url)) return null
            val path = request.url.path ?: "/"
            if (LocalPages.isApi(path)) {
                val answer = engine.ask(request.method, path + (request.url.encodedQuery?.let { "?$it" } ?: ""))
                return page(answer.status, answer.type, answer.bytes())
            }
            val asset = LocalPages.assetFor(path) ?: return page(404, "text/plain", ByteArray(0))
            return try {
                WebResourceResponse(LocalPages.typeOf(asset), "utf-8", assets.open(asset))
            } catch (e: IOException) {
                page(404, "text/plain", ByteArray(0))
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) { currentUrl = url }
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) { currentUrl = url }

        // Android can stop the page's process when memory is short: start it again instead of closing the app. The data is in ShopDb.
        override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail?): Boolean {
            stopped = (stopped + android.os.SystemClock.elapsedRealtime()).takeLast(3)
            recreate()
            return true
        }
    }

    // OFFA3: somebody forgot the PIN. Android asks for the fingerprint or the lock of the phone; only then the page may choose a new PIN.
    inner class Owner {
        // OFFA8: asked when somebody opens the printer page, not at the first start. "phone-bluetooth" tells the page the answer.
        @JavascriptInterface
        fun allowBluetooth(): String {
            if (!LocalPages.isLocal(currentUrl) || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "ok"
            if (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) return "ok"
            runOnUiThread { requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN), BLUETOOTH_ASK) }
            return "asking"
        }

        @JavascriptInterface
        fun openBluetooth() {
            if (!LocalPages.isLocal(currentUrl)) return
            runOnUiThread { try { startActivity(Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS)) } catch (e: Exception) { /* no such page on this phone */ } }
        }

        // FINGER1: may the page offer the finger, and ask for it. The answer comes with window.aioFinger: ok, cancel, many or failed.
        @JavascriptInterface
        fun fingerReady(): Boolean = LocalPages.isLocal(currentUrl) && finger.ready()

        @JavascriptInterface
        fun askFinger(title: String?, usePin: String?) {
            if (!LocalPages.isLocal(currentUrl) || title.isNullOrBlank() || usePin.isNullOrBlank()) return
            runOnUiThread { finger.ask(title, usePin) }
        }

        // OFFA9: the licence needs the version, a fingerprint of the phone (one free trial for a phone) and whether the app came from the Play Store.
        @JavascriptInterface
        fun about(): String = if (LocalPages.isLocal(currentUrl)) PhoneAbout.text(this@OfflineActivity) else "{}"

        @JavascriptInterface
        fun confirmOwner(): String {
            if (!LocalPages.isLocal(currentUrl)) return "error"
            val keyguard = getSystemService(android.app.KeyguardManager::class.java)
            if (keyguard?.isDeviceSecure != true) return "nolock"
            @Suppress("DEPRECATION")
            val ask = keyguard.createConfirmDeviceCredentialIntent("AllInOne POS Offline", null) ?: return "nolock"
            @Suppress("DEPRECATION")
            runOnUiThread { startActivityForResult(ask, OWNER_ASK) }
            return "asking"
        }
    }

    @Deprecated("The new way needs a library; this one works for all versions.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (picker.onResult(requestCode, resultCode, data)) return
        if (files?.onResult(requestCode, resultCode, data) == true) return
        if (requestCode == OWNER_ASK && resultCode == RESULT_OK) web.evaluateJavascript("window.aioOwnerConfirmed && window.aioOwnerConfirmed()", null)
    }

    private fun page(status: Int, type: String, body: ByteArray): WebResourceResponse {
        val reason = if (status < 400) "OK" else "Refused"
        // Android does not take a redirect or a 1xx here.
        return WebResourceResponse(type, "utf-8", if (status in 300..399 || status < 200) 500 else status, reason, mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(body))
    }

    private fun insideTheBars(view: WebView): FrameLayout {
        val root = FrameLayout(this)
        root.setBackgroundColor(android.graphics.Color.BLACK)
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.setOnApplyWindowInsetsListener { box, insets ->
            val pad = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                InsetsLogic.Edges(i.left, i.top, i.right, i.bottom)
            } else {
                @Suppress("DEPRECATION")
                InsetsLogic.Edges(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            box.setPadding(pad.left, pad.top, pad.right, pad.bottom)
            insets
        }
        return root
    }

    // The camera button scans a barcode. Android asks the first time; the microphone is never given.
    private fun cameraAsked(request: PermissionRequest) {
        if (!CameraLogic.allowed(request.origin?.toString(), LocalPages.ROOT, request.resources)) {
            request.deny()
        } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            cameraRequest = request
            requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_ASK)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == BLUETOOTH_ASK) web.evaluateJavascript("window.dispatchEvent(new Event('phone-bluetooth'))", null)
        val request = cameraRequest ?: return
        if (requestCode != CAMERA_ASK) return
        cameraRequest = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        if (shop != null) web.saveState(state)
    }

    override fun onStop() {
        super.onStop()
        files?.backupWhenOlder(HOUR)
    }

    override fun onDestroy() {
        clock.removeCallbacksAndMessages(null)
        finger.close()
        kitchen?.close()
        play?.close()
        web.destroy()
        shop?.close()
        super.onDestroy()
    }

    // The pages need a browser part that is not older than 2023. It is an app of its own (Android System WebView) and updates in the Play Store.
    private fun updateNeeded(): android.view.View {
        val box = android.widget.LinearLayout(this)
        box.orientation = android.widget.LinearLayout.VERTICAL
        box.gravity = android.view.Gravity.CENTER
        box.setPadding(48, 48, 48, 48)
        val words = android.widget.TextView(this)
        words.text = LocalPages.updateText(java.util.Locale.getDefault().language)
        words.textSize = 18f
        val open = android.widget.Button(this)
        open.text = "Play Store"
        open.setOnClickListener {
            stopped = emptyList()
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview"))) } catch (e: Exception) { /* no Play Store */ }
        }
        box.addView(words)
        box.addView(open)
        return box
    }

    // Back goes back in the pages; on the first one the app goes to the background and stays open.
    @Deprecated("Android 13 has a new way; this one still works for all versions.")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
    }

    private companion object {
        const val CAMERA_ASK = 2
        const val OWNER_ASK = 3
        const val BLUETOOTH_ASK = 4
        const val HOUR = 3_600_000L

        // When the page's process stopped, for as long as the app is open.
        var stopped: List<Long> = emptyList()
    }
}
