package pos.allinone.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.KeyguardManager
import android.app.UiModeManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Bundle
import android.os.CancellationSignal
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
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

    // APP2: fingerprint / face / phone PIN lock (off by default per phone, never on a TV, Android 10+).
    private lateinit var cover: View
    private var unlockButton: View? = null
    private var locked = false
    private var prompting = false
    private var firstOpen = true
    private var lastPausedAt = 0L
    private val lockAvailable by lazy { AppLockLogic.available(isTv, Build.VERSION.SDK_INT) }

    // APP1b2: the "new version" bar at the top (under the lock cover).
    private lateinit var updateBar: LinearLayout
    private var updateUrl: String? = null
    private var updateChecking = false
    private var updateFirstCheck = true

    private fun lockOn(): Boolean = prefs.getBoolean("appLock", false)

    private fun lockMinutes(): Int =
        AppLockLogic.minutesOrDefault(prefs.getInt("lockAfterMinutes", AppLockLogic.DEFAULT_MINUTES))

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        // FIX14: Android 15 draws the app under the status bar and the gesture bar; pad the page by them (dark strips).
        val root = FrameLayout(this)
        root.setBackgroundColor(android.graphics.Color.BLACK)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        updateBar = newVersionBar()
        root.addView(updateBar, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        cover = lockCover()
        root.addView(cover, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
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
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, wanted: FileChooserParams) = picker.show(answer, wanted)
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread { cameraAsked(request) }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (cameraRequest === request) cameraRequest = null
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (url.startsWith(START_PAGE)) return false
                if (PrintLogic.opensInApp(url, savedUrl())) return false
                // APK3: ACTION_VIEW cannot open an intent:// link, so the printer app never opened. Parse it as an intent.
                if (url.startsWith("intent:", ignoreCase = true)) {
                    if (PrintLogic.isPrintIntent(url)) {
                        try {
                            val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                            intent.addCategory(Intent.CATEGORY_BROWSABLE)
                            intent.component = null
                            intent.selector = null
                            startActivity(intent)
                        } catch (e: Exception) { /* printer app not installed: the page shows its own message */ }
                    }
                    return true
                }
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
        web.addJavascriptInterface(AioPrinter(applicationContext, { currentUrl }, { savedUrl() }) { script -> runOnUiThread { web.evaluateJavascript(script, null) } }, "AioPrinter")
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

    // SCAN3: the camera button of the POS scans barcodes. Only the POS itself gets the camera, never the microphone, and
    // Android asks the person the first time.
    private var cameraRequest: PermissionRequest? = null
    private val picker = FilePicker(this)

    @Deprecated("The new way needs a library; this one works for all versions.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        picker.onResult(requestCode, resultCode, data)
    }

    private fun cameraAsked(request: PermissionRequest) {
        if (!CameraLogic.allowed(request.origin?.toString(), savedUrl(), request.resources)) {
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
        if (requestCode != CAMERA_ASK) return
        val request = cameraRequest ?: return
        cameraRequest = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            request.deny()
        }
    }

    // APP2: lock when the app opens and when it comes back after the chosen minutes away.
    override fun onResume() {
        super.onResume()
        val lock = AppLockLogic.shouldLock(lockOn(), isTv, Build.VERSION.SDK_INT, lastPausedAt, SystemClock.elapsedRealtime(), lockMinutes(), firstOpen)
        firstOpen = false
        checkForNewVersion()
        if (lock && !locked) {
            showLock(true)
            unlock()
        }
    }

    override fun onPause() {
        super.onPause()
        lastPausedAt = SystemClock.elapsedRealtime()
    }

    // The full-screen cover over the POS while the app is locked; Unlock asks again.
    private fun lockCover(): View {
        val lang = java.util.Locale.getDefault().language
        val box = LinearLayout(this)
        box.orientation = LinearLayout.VERTICAL
        box.gravity = Gravity.CENTER
        box.setBackgroundColor(android.graphics.Color.rgb(15, 23, 20))
        box.isClickable = true
        box.visibility = View.GONE
        val title = TextView(this)
        title.text = AppLockLogic.text(lang, "locked")
        title.textSize = 22f
        title.setTextColor(android.graphics.Color.rgb(242, 245, 243))
        title.gravity = Gravity.CENTER
        title.setPadding(32, 32, 32, 32)
        box.addView(title)
        val button = Button(this)
        button.text = AppLockLogic.text(lang, "unlock")
        button.textSize = 18f
        button.setOnClickListener { unlock() }
        box.addView(button)
        unlockButton = button
        return box
    }

    // While locked the POS is hidden too, so a keyboard cannot reach it.
    private fun showLock(on: Boolean) {
        locked = on
        cover.visibility = if (on) View.VISIBLE else View.GONE
        web.visibility = if (on) View.INVISIBLE else View.VISIBLE
        if (on) unlockButton?.requestFocus() else web.requestFocus()
    }

    private fun unlock() {
        if (prompting) return
        prompting = true
        askFingerprint({
            prompting = false
            showLock(false)
        }, { code ->
            prompting = false
            if (AppLockLogic.turnsOffOnError(code)) {
                prefs.edit().putBoolean("appLock", false).apply()
                showLock(false)
            }
        })
    }

    // APP1b2: "A new version of the app is ready. Download | Later".
    private fun newVersionBar(): LinearLayout {
        val lang = java.util.Locale.getDefault().language
        val bar = LinearLayout(this)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.setBackgroundColor(android.graphics.Color.rgb(25, 135, 84))
        bar.setPadding(24, 8, 8, 8)
        bar.visibility = View.GONE
        val text = TextView(this)
        text.text = UpdateLogic.text(lang, "newVersion")
        text.textSize = 16f
        text.setTextColor(android.graphics.Color.WHITE)
        bar.addView(text, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val download = Button(this)
        download.text = UpdateLogic.text(lang, "download")
        download.setOnClickListener { openDownload() }
        bar.addView(download)
        val later = Button(this)
        later.text = UpdateLogic.text(lang, "later")
        later.setOnClickListener { bar.visibility = View.GONE }
        bar.addView(later)
        return bar
    }

    private fun openDownload() {
        val url = updateUrl ?: return
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) { /* no browser */ }
        updateBar.visibility = View.GONE
    }

    // When the app opens, then at most once a day: ask the saved POS server which app version it has.
    private fun checkForNewVersion() {
        val base = savedUrl() ?: return
        val now = System.currentTimeMillis()
        if (updateChecking || !UpdateLogic.dueForCheck(prefs.getLong("updateCheckedAt", 0L), now, updateFirstCheck)) return
        val api = UpdateLogic.apiUrl(base) ?: return
        updateFirstCheck = false
        updateChecking = true
        prefs.edit().putLong("updateCheckedAt", now).apply()
        Thread {
            val latest = try { fetchLatest(api, base) } catch (e: Exception) { null }
            runOnUiThread {
                updateChecking = false
                if (UpdateLogic.showBar(latest, appVersion())) {
                    updateUrl = latest?.downloadUrl
                    updateBar.visibility = View.VISIBLE
                }
            }
        }.start()
    }

    private fun fetchLatest(api: String, base: String): UpdateLogic.Latest? {
        val conn = java.net.URL(api).openConnection() as java.net.HttpURLConnection
        conn.connectTimeout = 10_000
        conn.readTimeout = 10_000
        conn.instanceFollowRedirects = false
        try {
            if (conn.responseCode != 200) return null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            return UpdateLogic.parse(body.take(UpdateLogic.MAX_ANSWER), base)
        } finally {
            conn.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun appVersion(): String? =
        try { packageManager.getPackageInfo(packageName, 0).versionName } catch (e: Exception) { null }

    private fun deviceSecure(): Boolean =
        (getSystemService(KEYGUARD_SERVICE) as? KeyguardManager)?.isDeviceSecure == true

    // Android's own prompt: fingerprint, face unlock or the phone's PIN/pattern (Android 10+).
    private fun askFingerprint(onOk: () -> Unit, onFail: (Int) -> Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val lang = java.util.Locale.getDefault().language
            val builder = BiometricPrompt.Builder(this)
                .setTitle(AppLockLogic.text(lang, "promptTitle"))
                .setSubtitle(AppLockLogic.text(lang, "promptSubtitle"))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            } else {
                @Suppress("DEPRECATION")
                builder.setDeviceCredentialAllowed(true)
            }
            try {
                builder.build().authenticate(CancellationSignal(), mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = onOk()

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) = onFail(errorCode)
                })
            } catch (e: RuntimeException) {
                onFail(AppLockLogic.CANNOT_ASK)
            }
        } else {
            onFail(AppLockLogic.CANNOT_ASK)
        }
    }

    private fun tellStart(result: String) {
        if (currentUrl?.startsWith(START_PAGE) == true) {
            web.evaluateJavascript("window.aioLockSaved && window.aioLockSaved('$result')", null)
        }
    }

    @Deprecated("Back on the POS goes back; at its first page it returns to the start screen.")
    override fun onBackPressed() {
        when {
            locked -> moveTaskToBack(true)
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

        // APP2: the lock setting, read and saved only from the start screen.
        @JavascriptInterface
        fun lockInfo(): String {
            if (!onStart()) return "{}"
            return "{\"available\":$lockAvailable,\"on\":${lockOn()},\"minutes\":${lockMinutes()}}"
        }

        @JavascriptInterface
        fun setLock(on: Boolean, minutes: Int): String {
            if (!onStart() || !lockAvailable) return "error"
            val m = AppLockLogic.minutesOrDefault(minutes)
            if (!on || lockOn()) {
                prefs.edit().putBoolean("appLock", on).putInt("lockAfterMinutes", m).apply()
                return "ok"
            }
            if (!deviceSecure()) return "nolock"
            // Turning it on asks once first, so nobody locks themselves out.
            runOnUiThread {
                askFingerprint({
                    prefs.edit().putBoolean("appLock", true).putInt("lockAfterMinutes", m).apply()
                    tellStart("ok")
                }, { tellStart("cancel") })
            }
            return "asking"
        }

        // TVFIND1: looks for the shop PC on this Wi-Fi; the answer comes with window.aioShopsFound(list).
        @JavascriptInterface
        fun findShops(milliseconds: Int) {
            if (!onStart()) return
            Thread {
                val list = ShopSearch.json(ShopSearch.find(milliseconds.coerceIn(300, 5000)))
                runOnUiThread {
                    if (onStart()) web.evaluateJavascript("window.aioShopsFound && window.aioShopsFound($list)", null)
                }
            }.start()
        }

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
        private const val CAMERA_ASK = 2 // Bluetooth asks with 1
    }
}
