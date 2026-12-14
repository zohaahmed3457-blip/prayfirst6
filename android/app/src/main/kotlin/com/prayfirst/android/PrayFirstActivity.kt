package com.prayfirst.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

class PrayFirstActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private var webView: WebView? = null
    private var fallbackContainer: LinearLayout? = null
    private var nativeBridge: PrayFirstNativeBridge? = null
    private var assetLoader: WebViewAssetLoader? = null
    private val googleAuthManager = PrayFirstGoogleAuthManager()
    private val installedAppsProvider by lazy { PrayFirstInstalledAppsProvider(applicationContext) }
    private val locationManager by lazy { PrayFirstLocationManager(applicationContext) }
    private var packageChangeReceiver: BroadcastReceiver? = null

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            locationManager.hasLocationPermission()
        if (granted) {
            fetchAndDeliverNativeLocation()
        } else {
            deliverNativeLocationResult(
                NativeLocationResult.error(
                    code = "permission_denied",
                    message = "Location permission denied. Allow location access or choose your city manually."
                )
            )
        }
    }

    private val allowedHost: String by lazy {
        Uri.parse(BuildConfig.PRAYFIRST_WEB_URL).host.orEmpty()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Log.i(TAG, "Starting PrayFirstActivity (webUrl=${BuildConfig.PRAYFIRST_WEB_URL})")

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#FAF9F6"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        setContentView(rootContainer)

        try {
            ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
                val insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
                WindowInsetsCompat.CONSUMED
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Window insets listener setup skipped safely", t)
        }

        try {
            nativeBridge = PrayFirstNativeBridge(applicationContext).apply {
                attachActivity(this@PrayFirstActivity)
            }
            assetLoader = PrayFirstWebAssets.buildAssetLoader(applicationContext)
        } catch (t: Throwable) {
            Log.e(TAG, "Failed to initialize PrayFirst WebView helpers safely", t)
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    try {
                        val activeWebView = webView
                        if (activeWebView != null && activeWebView.canGoBack()) {
                            activeWebView.goBack()
                        } else {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                        }
                    } catch (t: Throwable) {
                        Log.w(TAG, "Back navigation warning", t)
                        isEnabled = false
                        finish()
                    }
                }
            }
        )

        try {
            PrayFirstProtectionRuntime.setCompletionListener { event ->
                val payloadJson = PrayFirstJsonCodec.pendingCompletionToJson(event)
                val quotedPayload = JSONObject.quote(payloadJson)
                runOnUiThread {
                    try {
                        webView?.evaluateJavascript(
                            "window.__prayFirstOnNativePrayerCompleted && window.__prayFirstOnNativePrayerCompleted($quotedPayload);",
                            null
                        )
                    } catch (t: Throwable) {
                        Log.w(TAG, "Failed to dispatch native prayer completion to WebView", t)
                    }
                }
            }
            PrayFirstProtectionRuntime.setFocusEventListener { event ->
                val payloadJson = PrayFirstJsonCodec.pendingFocusEventToJson(event)
                val quotedPayload = JSONObject.quote(payloadJson)
                runOnUiThread {
                    try {
                        webView?.evaluateJavascript(
                            "window.__prayFirstOnNativeFocusEvent && window.__prayFirstOnNativeFocusEvent($quotedPayload);",
                            null
                        )
                    } catch (t: Throwable) {
                        Log.w(TAG, "Failed to dispatch native focus event to WebView", t)
                    }
                }
            }
            PrayFirstProtectionRuntime.setCatalogChangeListener { snapshot ->
                val payloadJson = PrayFirstJsonCodec.installedAppsResultToJson(
                    result = snapshot.discoveryResult,
                    autoBlockNewApps = snapshot.autoBlockNewApps,
                    newlyAutoBlockedPackages = snapshot.newlyAutoBlockedPackages,
                    removedPackages = snapshot.removedPackages
                )
                val quotedPayload = JSONObject.quote(payloadJson)
                runOnUiThread {
                    try {
                        webView?.evaluateJavascript(
                            "window.__prayFirstOnInstalledAppsChanged && window.__prayFirstOnInstalledAppsChanged($quotedPayload);",
                            null
                        )
                    } catch (t: Throwable) {
                        Log.w(TAG, "Failed to dispatch installed-apps change event to WebView", t)
                    }
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Completion listener registration skipped safely", t)
        }

        packageChangeReceiver = runCatching {
            PrayFirstProtectionRuntime.registerPackageChangeReceiver(applicationContext) {
                runOnUiThread {
                    PrayFirstProtectionRuntime.reconcileInstalledApps(
                        applicationContext,
                        notifyWebView = true
                    )
                }
            }
        }.getOrNull()

        initializeWebView(savedInstanceState)
        intent?.data?.let { googleAuthManager.handleRedirectUri(it) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        googleAuthManager.handleRedirectUri(intent.data)
    }

    fun startNativeGoogleSignIn() {
        runOnUiThread {
            googleAuthManager.startSignIn(this) { authResult ->
                val payloadJson = PrayFirstGoogleAuthProtocol.serializeResultToJson(authResult)
                val quotedPayload = JSONObject.quote(payloadJson)
                runOnUiThread {
                    try {
                        webView?.evaluateJavascript(
                            "window.__prayFirstOnNativeGoogleAuthResult && window.__prayFirstOnNativeGoogleAuthResult($quotedPayload);",
                            null
                        )
                    } catch (t: Throwable) {
                        Log.w(TAG, "Failed to deliver native Google auth result to WebView", t)
                    }
                }
            }
        }
    }

    fun signOutNativeGoogle() {
        googleAuthManager.clearSignInState(this)
    }

    fun startNativeLocationRequest() {
        runOnUiThread {
            if (isFinishing || isDestroyed) return@runOnUiThread
            if (locationManager.hasLocationPermission()) {
                fetchAndDeliverNativeLocation()
            } else {
                try {
                    locationPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                } catch (t: Throwable) {
                    Log.w(TAG, "Failed to launch location permission prompt", t)
                    deliverNativeLocationResult(
                        NativeLocationResult.error(
                            code = "unavailable",
                            message = "Unable to request location permission on this device."
                        )
                    )
                }
            }
        }
    }

    private fun fetchAndDeliverNativeLocation() {
        locationManager.fetchCurrentLocation { result ->
            deliverNativeLocationResult(result)
        }
    }

    private fun deliverNativeLocationResult(result: NativeLocationResult) {
        val payloadJson = PrayFirstLocationProtocol.resultToJson(result)
        val quotedPayload = JSONObject.quote(payloadJson)
        runOnUiThread {
            try {
                webView?.evaluateJavascript(
                    "window.__prayFirstOnNativeLocationResult && window.__prayFirstOnNativeLocationResult($quotedPayload);",
                    null
                )
            } catch (t: Throwable) {
                Log.w(TAG, "Failed to deliver native location result to WebView", t)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun initializeWebView(savedInstanceState: Bundle?) {
        try {
            val createdWebView = WebView(this).apply {
                setBackgroundColor(Color.parseColor("#FAF9F6"))
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    @Suppress("DEPRECATION")
                    databaseEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    @Suppress("DEPRECATION")
                    allowFileAccessFromFileURLs = false
                    @Suppress("DEPRECATION")
                    allowUniversalAccessFromFileURLs = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    mediaPlaybackRequiresUserGesture = true
                }

                nativeBridge?.let { addJavascriptInterface(it, BRIDGE_OBJECT_NAME) }
                webChromeClient = buildWebChromeClient()
                webViewClient = buildWebViewClient()
            }

            rootContainer.removeAllViews()
            fallbackContainer = null
            webView = createdWebView
            rootContainer.addView(createdWebView)

            val restored = if (savedInstanceState != null) {
                try {
                    createdWebView.restoreState(savedInstanceState) != null
                } catch (t: Throwable) {
                    Log.w(TAG, "Failed to restore WebView state; loading entry URL instead", t)
                    false
                }
            } else {
                false
            }

            if (!restored) {
                val targetUrl = BuildConfig.PRAYFIRST_WEB_URL.ifBlank {
                    PrayFirstWebAssets.BUNDLED_ENTRY_URL
                }
                Log.i(TAG, "Loading PrayFirst entrypoint: $targetUrl")
                createdWebView.loadUrl(targetUrl)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "Critical WebView startup failure on device", t)
            webView = null
            showFallbackError(
                title = "PrayFirst couldn't open its screen",
                detail = "Android System WebView failed to start (${t.javaClass.simpleName}). " +
                    "Please make sure Android System WebView is enabled or retry.",
                showBundledOption = false,
                retryUrl = BuildConfig.PRAYFIRST_WEB_URL
            )
        }
    }

    private fun buildWebChromeClient(): WebChromeClient {
        return object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null) {
                    val level = consoleMessage.messageLevel()
                    val msg = "${consoleMessage.sourceId()}:${consoleMessage.lineNumber()} ${consoleMessage.message()}"
                    when (level) {
                        ConsoleMessage.MessageLevel.ERROR -> Log.e(WEB_LOG_TAG, msg)
                        ConsoleMessage.MessageLevel.WARNING -> Log.w(WEB_LOG_TAG, msg)
                        else -> Log.d(WEB_LOG_TAG, msg)
                    }
                }
                return super.onConsoleMessage(consoleMessage)
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                val uri = origin?.let { runCatching { Uri.parse(it) }.getOrNull() }
                val allowed = PrayFirstWebAssets.isBundledUri(uri) ||
                    (!allowedHost.isEmpty() && uri?.host.equals(allowedHost, ignoreCase = true))
                callback?.invoke(origin, allowed, false)
            }
        }
    }

    private fun buildWebViewClient(): WebViewClient {
        return object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                val iconPackage = PrayFirstWebAssets.extractAppIconPackage(url)
                if (iconPackage != null) {
                    return PrayFirstWebAssets.buildAppIconResponse(
                        installedAppsProvider.loadAppIconPng(iconPackage)
                    )
                }
                if (PrayFirstWebAssets.isBundledUri(url)) {
                    return assetLoader?.shouldInterceptRequest(url)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                val scheme = uri.scheme?.lowercase().orEmpty()
                val host = uri.host?.lowercase().orEmpty()

                val isAllowedLocalDebug = BuildConfig.ALLOW_LOCALHOST_WEBVIEW &&
                    scheme == "http" &&
                    (host == "10.0.2.2" || host == "localhost" || host == "127.0.0.1")

                if (scheme != "https" && !isAllowedLocalDebug) {
                    Log.w(TAG, "Blocked non-HTTPS navigation: $uri")
                    return true
                }

                val trustedHosts = buildSet {
                    add(PrayFirstWebAssets.BUNDLED_ORIGIN_HOST)
                    if (allowedHost.isNotBlank()) add(allowedHost.lowercase())
                    add("accounts.google.com")
                    add("apis.google.com")
                }

                if (host.isEmpty() || !trustedHosts.contains(host)) {
                    Log.w(TAG, "Blocked untrusted host navigation: $host")
                    return true
                }

                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                Log.i(TAG, "PrayFirst page loaded: $url")
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame != true) return

                val failedUrl = request.url?.toString().orEmpty()
                val description = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    "${error?.errorCode}: ${error?.description}"
                } else {
                    "Unknown WebView error"
                }
                Log.e(TAG, "Main-frame WebView load error for $failedUrl -> $description")

                showFallbackError(
                    title = "Unable to connect to PrayFirst",
                    detail = "Could not load $failedUrl ($description). " +
                        "You can retry or open the built-in offline PrayFirst app.",
                    showBundledOption = !PrayFirstWebAssets.isBundledUri(request.url),
                    retryUrl = failedUrl.ifBlank { PrayFirstWebAssets.BUNDLED_ENTRY_URL }
                )
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                if (request?.isForMainFrame != true) return
                val statusCode = errorResponse?.statusCode ?: 0
                if (statusCode < 400) return

                val failedUrl = request.url?.toString().orEmpty()
                Log.e(TAG, "Main-frame HTTP $statusCode error for $failedUrl")
                showFallbackError(
                    title = "PrayFirst page unavailable (HTTP $statusCode)",
                    detail = "The configured URL ($failedUrl) returned HTTP $statusCode. " +
                        "You can retry or switch to the built-in PrayFirst app.",
                    showBundledOption = !PrayFirstWebAssets.isBundledUri(request.url),
                    retryUrl = failedUrl.ifBlank { PrayFirstWebAssets.BUNDLED_ENTRY_URL }
                )
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                val crashed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    detail?.didCrash() ?: true
                } else {
                    true
                }
                Log.e(TAG, "WebView render process exited (didCrash=$crashed); recovering gracefully")
                try {
                    view?.let {
                        rootContainer.removeView(it)
                        it.destroy()
                    }
                } catch (t: Throwable) {
                    Log.w(TAG, "Error cleaning up crashed WebView", t)
                }
                webView = null
                initializeWebView(null)
                return true
            }
        }
    }

    private fun showFallbackError(
        title: String,
        detail: String,
        showBundledOption: Boolean,
        retryUrl: String
    ) {
        runOnUiThread {
            try {
                webView?.visibility = View.GONE
                fallbackContainer?.let { rootContainer.removeView(it) }

                val padPx = TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP,
                    24f,
                    resources.displayMetrics
                ).toInt()

                val container = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER_VERTICAL
                    setBackgroundColor(Color.parseColor("#FAF9F6"))
                    setPadding(padPx, padPx, padPx, padPx)
                    layoutParams = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                }

                val brandView = TextView(this).apply {
                    text = getString(R.string.app_name)
                    setTextColor(Color.parseColor("#1B4D3E"))
                    textSize = 15f
                    setPadding(0, 0, 0, 24)
                }

                val titleView = TextView(this).apply {
                    text = title
                    setTextColor(Color.parseColor("#1C1D1B"))
                    textSize = 20f
                    setPadding(0, 0, 0, 12)
                }

                val detailView = TextView(this).apply {
                    text = detail
                    setTextColor(Color.parseColor("#5B5E58"))
                    textSize = 14f
                    setPadding(0, 0, 0, 28)
                }

                val retryButton = Button(this).apply {
                    text = "Retry"
                    setAllCaps(false)
                    setTextColor(Color.WHITE)
                    setBackgroundColor(Color.parseColor("#1B4D3E"))
                    setOnClickListener {
                        if (webView == null) {
                            initializeWebView(null)
                        } else {
                            fallbackContainer?.let { rootContainer.removeView(it) }
                            fallbackContainer = null
                            webView?.visibility = View.VISIBLE
                            webView?.loadUrl(retryUrl.ifBlank { PrayFirstWebAssets.BUNDLED_ENTRY_URL })
                        }
                    }
                }

                container.addView(brandView)
                container.addView(titleView)
                container.addView(detailView)
                container.addView(retryButton)

                if (showBundledOption) {
                    val offlineButton = Button(this).apply {
                        text = "Open Built-in PrayFirst"
                        setAllCaps(false)
                        setTextColor(Color.parseColor("#1C1D1B"))
                        setBackgroundColor(Color.parseColor("#EAE8E1"))
                        val lp = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        ).apply {
                            topMargin = 16
                        }
                        layoutParams = lp
                        setOnClickListener {
                            if (webView == null) {
                                initializeWebView(null)
                            } else {
                                fallbackContainer?.let { rootContainer.removeView(it) }
                                fallbackContainer = null
                                webView?.visibility = View.VISIBLE
                                webView?.loadUrl(PrayFirstWebAssets.BUNDLED_ENTRY_URL)
                            }
                        }
                    }
                    container.addView(offlineButton)
                }

                fallbackContainer = container
                rootContainer.addView(container)
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to render fallback error view", t)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        googleAuthManager.onActivityResumedWithoutRedirect()
        try {
            webView?.onResume()
        } catch (t: Throwable) {
            Log.w(TAG, "WebView onResume warning", t)
        }

        try {
            val store = PrayFirstScheduleStore(applicationContext)
            val controller = PrayFirstProtectionRuntime.ensureControllerLoaded(applicationContext)
            val savedSchedule = controller.getSchedule() ?: store.loadSchedule()
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(applicationContext)
            val expiredFocus = controller.reconcileFocusExpiration(realNowMs, elapsedNowMs, bootCount)
            if (expiredFocus != null) {
                store.saveFocusSession(null)
                PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(applicationContext)
                PrayFirstProtectionRuntime.emitNativeFocusEvent(applicationContext, expiredFocus)
            }
            val activeFocus = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)
            val perms = PrayFirstPermissionManager(applicationContext, store)
            val hasPerms = perms.hasRequiredBlockingPermissions()
            val needsSalah = savedSchedule != null && savedSchedule.enabled && savedSchedule.protectedPackages.isNotEmpty()
            PrayFirstSalahLockLog.d(
                "activity onResume: salahEnabled=${savedSchedule?.enabled ?: false} " +
                    "packages=${savedSchedule?.protectedPackages?.size ?: 0} focusActive=${activeFocus != null} hasRequiredPerms=$hasPerms"
            )
            if ((needsSalah || activeFocus != null) && hasPerms) {
                PrayFirstProtectionService.startOrUpdate(applicationContext)
            }
            PrayFirstProtectionRuntime.reconcileInstalledApps(
                applicationContext,
                notifyWebView = true
            )
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to refresh protection service on resume", t)
        }
    }

    override fun onPause() {
        try {
            webView?.onPause()
        } catch (t: Throwable) {
            Log.w(TAG, "WebView onPause warning", t)
        }
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        try {
            webView?.saveState(outState)
        } catch (t: Throwable) {
            Log.w(TAG, "WebView saveState warning", t)
        }
    }

    override fun onDestroy() {
        googleAuthManager.cancelPending()
        locationManager.cancelOngoing()
        PrayFirstProtectionRuntime.unregisterPackageChangeReceiver(applicationContext, packageChangeReceiver)
        packageChangeReceiver = null
        nativeBridge?.attachActivity(null)
        PrayFirstProtectionRuntime.setCompletionListener(null)
        PrayFirstProtectionRuntime.setFocusEventListener(null)
        PrayFirstProtectionRuntime.setCatalogChangeListener(null)
        try {
            webView?.let {
                it.removeJavascriptInterface(BRIDGE_OBJECT_NAME)
                rootContainer.removeView(it)
                it.destroy()
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Error destroying WebView", t)
        } finally {
            webView = null
        }
        super.onDestroy()
    }

    companion object {
        private const val TAG = "PrayFirstActivity"
        private const val WEB_LOG_TAG = "PrayFirstWeb"
        private const val BRIDGE_OBJECT_NAME = "PrayFirstNative"
    }
}
