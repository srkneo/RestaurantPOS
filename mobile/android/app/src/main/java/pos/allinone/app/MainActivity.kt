package pos.allinone.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.UiModeManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.FrameLayout
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

// APP1a2: AllInOne POS app. Start screen (assets/start.html) asks for the POS address once, then the POS opens full
// screen in a WebView with window.AioPrinter for Bluetooth printing. Other sites open in the phone's browser.
class MainActivity : Activity() {
    private lateinit var web: WebView
    @Volatile private var currentUrl: String? = null
    private val prefs by lazy { getSharedPreferences("aio", MODE_PRIVATE) }
    // KDS3: Android TV or TV stick (the kitchen screen on a TV).
    private val isTv by lazy {
        (getSystemService(UI_MODE_SERVICE) as? UiModeManager)?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
    }

    private fun savedUrl(): String? = prefs.getString("posAddress", null)

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        // FIX14: Android 15 draws the app under the status bar and the gesture bar; pad the page by them (dark strips).
        val root = FrameLayout(this)
        root.setBackgroundColor(android.graphics.Color.BLACK)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        root.setOnApplyWindowInsetsListener { view, insets ->
            val pad = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                InsetsLogic.padding(InsetsLogic.Edges(i.left, i.top, i.right, i.bottom), InsetsLogic.Edges.NONE, isTv)
            } else {
                @Suppress("DEPRECATION")
                val bars = InsetsLogic.Edges(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                InsetsLogic.padding(bars, InsetsLogic.Edges.NONE, isTv)
            }
            view.setPadding(pad.left, pad.top, pad.right, pad.bottom)
            insets
        }
        if (isTv) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.databaseEnabled = true
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (url.startsWith(START_PAGE)) return false
                if (PrintLogic.opensInApp(url, savedUrl())) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) { /* no browser */ }
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                currentUrl = url
            }

            override fun onPageFinished(view: WebView, url: String?) {
                currentUrl = url
            }
        }
        web.addJavascriptInterface(AioPrinter(applicationContext, { currentUrl }, { savedUrl() }), "AioPrinter")
        web.addJavascriptInterface(StartScreen(), "AioApp")
        askBluetooth()
        web.loadUrl(START_PAGE)
    }

    private fun askBluetooth() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN), 1)
        }
    }

    @Deprecated("Back on the POS goes back; at its first page it returns to the start screen.")
    override fun onBackPressed() {
        when {
            web.canGoBack() -> web.goBack()
            currentUrl?.startsWith(START_PAGE) == false -> web.loadUrl("$START_PAGE?change=1")
            else -> super.onBackPressed()
        }
    }

    // Used only by the bundled start screen.
    inner class StartScreen {
        private fun onStart() = currentUrl?.startsWith(START_PAGE) == true

        @JavascriptInterface
        fun getAddress(): String = if (onStart()) savedUrl() ?: "" else ""

        // KDS3: the POS opens the pairing screen on a TV when nobody is signed in.
        @JavascriptInterface
        fun isTv(): Boolean = this@MainActivity.isTv

        @JavascriptInterface
        fun open(address: String?): String {
            if (!onStart()) return "error"
            val url = PrintLogic.normalizeAddress(address) ?: return "error"
            prefs.edit().putString("posAddress", url).apply()
            runOnUiThread { web.loadUrl(url) }
            return "ok"
        }
    }

    companion object {
        const val START_PAGE = "file:///android_asset/start.html"
    }
}
