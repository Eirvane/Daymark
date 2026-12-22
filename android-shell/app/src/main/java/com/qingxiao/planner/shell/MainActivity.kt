package com.qingxiao.planner.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.UiModeManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * 纯套壳 Activity：
 * - 页面通过 WebViewAssetLoader 从 assets/www 以 https://appassets.androidplatform.net 加载，
 *   因此能拿到「安全上下文」，IndexedDB / ServiceWorker 等能力与线上站点一致；
 * - Edge-to-Edge：系统栏透明，安全区数值由原生以 CSS 变量注入，Web 端零硬编码；
 * - 返回键：先交给前端 __handleAndroidBack()，前端返回 false（已在概览页二次确认）才退出。
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var bridge: WebAppBridge
    private lateinit var assetLoader: WebViewAssetLoader
    private var lastInsets: Pair<Int, Int> = 0 to 0

    /** SAF 导出：待写入的内容在等待用户选择位置期间暂存 */
    private var pendingExportJson: String? = null
    private var pendingExportName: String = "planner-backup.json"

    /** Android 13+ 通知运行时权限：仅用于计划到点提醒 */
    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            Log.d(TAG, "POST_NOTIFICATIONS granted=$granted")
        }

    private val createDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
            val json = pendingExportJson
            pendingExportJson = null
            if (uri == null || json == null) {
                toast("已取消导出")
                return@registerForActivityResult
            }
            runCatching {
                contentResolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            }.onSuccess {
                toast("已导出到所选位置")
            }.onFailure {
                Log.w(TAG, "export failed", it)
                toast("导出失败：${it.message ?: "无法写入"}")
            }
        }

    private val openDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri == null) {
                callbackImport("")
                return@registerForActivityResult
            }
            val text = runCatching {
                contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) }
            }.getOrNull()
            callbackImport(text ?: "")
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }

        val root = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(androidx.core.content.ContextCompat.getColor(this@MainActivity, R.color.shell_surface))
        }
        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        root.addView(webView)
        setContentView(root)

        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_DOMAIN)
            // assets/www/index.html → https://appassets.androidplatform.net/assets/www/index.html
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        bridge = WebAppBridge(this)
        configureWebView()

        webView.loadUrl(startUrl())

        handleBackNavigation()
        applyWindowInsets(root)
        setupReminders()
    }

    /** 提醒初始化：建通知渠道 + Android 13+ 申请通知权限 */
    private fun setupReminders() {
        Reminders.ensureChannel(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            runCatching { notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) }
        }
    }

    /** 供 WebAppBridge 调用：预约 / 覆盖一条提醒 */
    fun scheduleReminder(id: String, title: String, triggerAtMillis: Long) {
        runCatching { Reminders.schedule(applicationContext, id, title, triggerAtMillis) }
            .onFailure { Log.w(TAG, "scheduleReminder failed", it) }
    }

    /** 供 WebAppBridge 调用：取消一条提醒 */
    fun cancelReminder(id: String) {
        runCatching { Reminders.cancel(applicationContext, id) }
            .onFailure { Log.w(TAG, "cancelReminder failed", it) }
    }

    /** 供 WebAppBridge 调用：提醒权限诊断快照 */
    fun reminderPermissionStatus(): String {
        val notifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        val exactAlarm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runCatching {
                getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() ?: true
            }.getOrDefault(true)
        } else {
            true
        }
        return runCatching {
            JSONObject()
                .put("notifications", notifications)
                .put("exactAlarm", exactAlarm)
                .put("sdk", Build.VERSION.SDK_INT)
                .toString()
        }.getOrDefault("""{"notifications":$notifications,"exactAlarm":$exactAlarm}""")
    }

    /** 供 WebAppBridge 调用：打开本应用的系统通知设置页 */
    fun openNotificationSettings() {
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS
        } else {
            android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS
        }
        val ok = openSystemSettings(action) { intent ->
            intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
        }
        if (!ok) openAppDetailsSettings()
    }

    /** 供 WebAppBridge 调用：打开系统「闹钟和提醒（精确闹钟）」设置页 */
    fun openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            openAppDetailsSettings()
            return
        }
        val ok = openSystemSettings(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM) { intent ->
            intent.data = Uri.fromParts("package", packageName, null)
        }
        if (!ok) openAppDetailsSettings()
    }

    /** 供 WebAppBridge 调用：3 秒后弹出一条真实系统测试通知 */
    fun sendTestReminder() {
        runCatching { Reminders.sendTestReminder(applicationContext) }
            .onFailure { Log.w(TAG, "sendTestReminder failed", it) }
    }

    private fun openSystemSettings(action: String, adjust: (Intent) -> Unit = {}): Boolean {
        return runCatching {
            val intent = Intent(action).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                adjust(this)
            }
            runOnUiThread { startActivity(intent) }
            true
        }.getOrElse { error ->
            Log.w(TAG, "open settings failed: $action", error)
            false
        }
    }

    private fun openAppDetailsSettings() {
        val ok = openSystemSettings(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS) { intent ->
            intent.data = Uri.fromParts("package", packageName, null)
        }
        if (!ok) toast("无法打开系统设置，请手动前往应用信息页")
    }

    private fun startUrl(): String {
        // 调试：adb shell am start -n com.qingxiao.planner/.shell.MainActivity --es webUrl http://127.0.0.1:5190/
        if (BuildConfig.DEBUG) {
            intent?.getStringExtra("webUrl")?.takeIf { it.startsWith("http") }?.let { return it }
        }
        return "https://$APP_DOMAIN/assets/www/index.html"
    }

    private fun configureWebView() {
        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.textZoom = 100
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setGeolocationEnabled(false)
        settings.userAgentString = settings.userAgentString + " PlannerShell/2.0"
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            settings.safeBrowsingEnabled = true
        }

        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.overScrollMode = WebView.OVER_SCROLL_NEVER

        webView.addJavascriptInterface(bridge, "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                injectSafeArea(lastInsets.first, lastInsets.second)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                Log.d(TAG, "[web] ${message.message()} @${message.lineNumber()}")
                return true
            }
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    }

    private fun handleBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // 前端消费：关浮层 / 回概览 / 双击退出提示；返回 false 表示可以退出
                webView.evaluateJavascript(BACK_SCRIPT) { result ->
                    if (result != "true") finish()
                }
            }
        })
    }

    private fun applyWindowInsets(root: FrameLayout) {
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val topDp = (bars.top / resources.displayMetrics.density).toInt()
            val bottomDp = (bars.bottom / resources.displayMetrics.density).toInt()
            lastInsets = topDp to bottomDp
            injectSafeArea(topDp, bottomDp)
            insets
        }
        ViewCompat.requestApplyInsets(root)
    }

    /**
     * 安全区注入：CSS px 在 WebView 里等于 dp，
     * 因此把系统栏高度换算成 dp 后写进 --safe-area-top / --safe-area-bottom。
     */
    private fun injectSafeArea(topDp: Int, bottomDp: Int) {
        if (!::webView.isInitialized) return
        val js = "document.documentElement.style.setProperty('--safe-area-top','${topDp}px');" +
            "document.documentElement.style.setProperty('--safe-area-bottom','${bottomDp}px');"
        webView.evaluateJavascript(js, null)
    }

    /** 供 WebAppBridge 调用：SAF 导出 */
    fun requestExport(fileName: String, json: String) {
        runOnUiThread {
            pendingExportJson = json
            pendingExportName = fileName.ifBlank { pendingExportName }
            try {
                createDocumentLauncher.launch(pendingExportName)
            } catch (e: ActivityNotFoundException) {
                pendingExportJson = null
                toast("系统没有可用的文件选择器")
            }
        }
    }

    /** 供 WebAppBridge 调用：SAF 导入 */
    fun requestImport() {
        runOnUiThread {
            try {
                openDocumentLauncher.launch(arrayOf("application/json", "text/plain", "application/octet-stream"))
            } catch (e: ActivityNotFoundException) {
                callbackImport("")
            }
        }
    }

    /** 把选择结果回投给 Web：空串代表取消 */
    fun callbackImport(payload: String) {
        val arg = if (payload.isEmpty()) "''" else quoteForJs(payload)
        webView.evaluateJavascript("window.__plannerImportResult && window.__plannerImportResult($arg)", null)
    }

    fun applySystemBarTheme(isDark: Boolean) {
        runOnUiThread {
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = !isDark
            controller.isAppearanceLightNavigationBars = !isDark
            // 深色模式：让 WebView 内部的系统日期 / 时间选择器、下拉与滚动条跟随暗色。
            // 网页本身已由 CSS 变量完整主题化，这里只影响原生控件层。
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                runCatching { window.decorView.setForceDarkAllowed(false) }
            }
            runCatching { WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true) }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Android 12+：按应用维度切换夜间资源，使 AlertDialog / DatePicker 等系统弹窗呈现暗色
                runCatching {
                    val uiMode = getSystemService(UiModeManager::class.java)
                    uiMode?.setApplicationNightMode(
                        if (isDark) UiModeManager.MODE_NIGHT_YES else UiModeManager.MODE_NIGHT_NO
                    )
                }.onFailure { Log.d(TAG, "setApplicationNightMode skipped: ${it.message}") }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                @Suppress("DEPRECATION")
                runCatching {
                    webView.settings.forceDark = WebSettings.FORCE_DARK_OFF
                }
            }
        }
    }

    fun vibrate(kind: String) {
        runCatching { Haptics.tap(this, kind) }
    }

    fun toast(text: String) {
        runOnUiThread { Toast.makeText(this, text, Toast.LENGTH_SHORT).show() }
    }

    fun versionName(): String = runCatching {
        packageManager.getPackageInfo(packageName, 0).versionName ?: "2.0"
    }.getOrDefault("2.0")

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("AndroidBridge")
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    companion object {
        private const val TAG = "PlannerShell"
        private const val APP_DOMAIN = "appassets.androidplatform.net"

        /** JS 侧同步返回 true 表示「已消费返回事件」 */
        private const val BACK_SCRIPT =
            "(function(){try{return window.__handleAndroidBack ? window.__handleAndroidBack() === true : false}catch(e){return false}})()"
    }
}

/** JSON 字符串转 JS 字面量（避免注入与转义错误） */
internal fun quoteForJs(raw: String): String {
    val sb = StringBuilder(raw.length + 16)
    sb.append('\'')
    for (ch in raw) {
        when (ch) {
            '\\' -> sb.append("\\\\")
            '\'' -> sb.append("\\'")
            '\n' -> sb.append("\\n")
            '\r' -> sb.append("\\r")
            '\u2028' -> sb.append("\\u2028")
            '\u2029' -> sb.append("\\u2029")
            else -> sb.append(ch)
        }
    }
    sb.append('\'')
    return sb.toString()
}

internal object Haptics {
    fun tap(activity: MainActivity, kind: String) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return
        val vibrator = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
            val manager = activity.getSystemService(android.os.VibratorManager::class.java)
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            activity.getSystemService(android.content.Context.VIBRATOR_SERVICE) as? android.os.Vibrator
        } ?: return
        if (!vibrator.hasVibrator()) return
        val millis = when (kind) {
            "success" -> 18L
            "medium" -> 12L
            else -> 8L
        }
        val effect = android.os.VibrationEffect.createOneShot(
            millis,
            if (kind == "light") 90 else android.os.VibrationEffect.DEFAULT_AMPLITUDE
        )
        vibrator.vibrate(effect)
    }
}
