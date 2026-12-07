package com.vscoderoid.pro

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.Gravity
import android.view.KeyEvent
import android.view.inputmethod.InputMethodManager
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.view.View
import android.os.Message
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts

class MainActivity : ComponentActivity() {

    companion object { const val EXTRA_PICK_FOLDER = "pick_folder" }

    private lateinit var paths: Paths
    private lateinit var ws: WorkspaceStore
    private lateinit var setup: SetupManager

    private lateinit var statusPane: LinearLayout
    private lateinit var webPane: LinearLayout
    private lateinit var title: TextView
    private lateinit var message: TextView
    private lateinit var bar: ProgressBar
    private lateinit var action: Button
    private lateinit var folder: Button
    private lateinit var web: IdeWebView
    private lateinit var previewWeb: WebView

    private var setupRunning = false
    private var userStopped = false
    private var askedNotifications = false
    private var loadedToken = ""

    private val pickFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) onFolderPicked(uri)
    }
    private val ideListener: (IdeService.Status, String?) -> Unit = { s, m -> runOnUiThread { onIdeStatus(s, m) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        paths = Paths(this); ws = WorkspaceStore(this)
        setup = SetupManager(this, paths, ProotRunner(paths, ws))
        buildUi()
        IdeService.listeners.add(ideListener)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    previewWeb.visibility == View.VISIBLE ->            // back from a preview returns to the IDE, never leaves the app
                        if (previewWeb.canGoBack()) previewWeb.goBack() else closePreview()
                    else -> moveTaskToBack(true)                         // keep the IDE server running in background
                }
            }
        })
    }

    override fun onResume() { super.onResume(); proceed(); handleIntent(intent) }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); handleIntent(intent) }

    private fun handleIntent(i: Intent?) {
        if (i?.getBooleanExtra(EXTRA_PICK_FOLDER, false) == true && hasStorageAccess()) {
            i.removeExtra(EXTRA_PICK_FOLDER)
            pickFolder.launch(null)
        }
    }

    override fun onDestroy() {
        IdeService.listeners.remove(ideListener)
        web.destroy(); previewWeb.destroy()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- flow

    private fun hasStorageAccess() = Environment.isExternalStorageManager()

    private fun proceed() {
        if (!hasStorageAccess()) {
            showStatus("Storage access needed",
                "VScoderoid Pro keeps your projects in ${Config.DEFAULT_WORKSPACE}. Allow \"All files access\" to continue.",
                "Grant access") {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
            }
            return
        }
        if (Build.VERSION.SDK_INT >= 33 && !askedNotifications &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askedNotifications = true
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        when (IdeService.status) {
            IdeService.Status.READY -> showWeb()
            IdeService.Status.STARTING -> showStatus("Starting IDE", "Please wait...", indeterminate = true)
            IdeService.Status.FAILED -> {}                       // error screen stays until the user retries
            IdeService.Status.STOPPED -> if (!setupRunning && !userStopped) beginSetupOrStart()
        }
    }

    private fun beginSetupOrStart() {
        userStopped = false
        if (setup.isComplete()) { startIde(); return }
        setupRunning = true
        Thread {
            val ok = setup.run { p -> runOnUiThread { showProgress(p) } }
            runOnUiThread { setupRunning = false; if (ok) startIde() }
        }.start()
    }

    private fun startIde() {
        ws.ensure().onFailure {
            showStatus("Workspace problem", it.message ?: "Cannot open workspace", "Choose folder") { pickFolder.launch(null) }
            return
        }
        showStatus("Starting IDE", "Please wait...", indeterminate = true)
        IdeService.start(this)
    }

    private fun onIdeStatus(s: IdeService.Status, msg: String?) {
        when (s) {
            IdeService.Status.READY -> showWeb()
            IdeService.Status.STARTING -> showStatus("Starting IDE", "Please wait...", indeterminate = true)
            IdeService.Status.FAILED -> showStatus("IDE failed", msg ?: "Unknown error", "Retry") { startIde() }
            IdeService.Status.STOPPED -> {
                userStopped = true; loadedToken = ""
                showStatus("IDE stopped", "The IDE server is not running.", "Start IDE") { userStopped = false; startIde() }
            }
        }
    }

    private fun onFolderPicked(uri: Uri) {
        val p = WorkspaceStore.uriToPath(uri)
        if (p == null) { Toast.makeText(this, "Could not resolve that folder to a path", Toast.LENGTH_LONG).show(); return }
        ws.path = p
        ws.ensure().onFailure { Toast.makeText(this, it.message, Toast.LENGTH_LONG).show(); return }
        Toast.makeText(this, "Workspace: $p", Toast.LENGTH_SHORT).show()
        if (IdeService.status == IdeService.Status.STOPPED || IdeService.status == IdeService.Status.FAILED) startIde()
        else { loadedToken = ""; IdeService.restart(this) }
    }

    // ---------------------------------------------------------------- UI

    private fun showProgress(p: SetupManager.Progress) {
        if (p.error != null) {
            showStatus("Setup failed", p.error, "Retry") { if (!setupRunning) beginSetupOrStart() }
        } else {
            showStatus(p.step?.label ?: "Setup", p.message, fraction = p.fraction)
        }
    }

    private fun showStatus(
        t: String, m: String, btn: String? = null,
        indeterminate: Boolean = false, fraction: Float? = null,
        onBtn: (() -> Unit)? = null          // last parameter so a trailing lambda { ... } binds to it
    ) {
        if (::previewWeb.isInitialized) previewWeb.visibility = View.GONE
        webPane.visibility = View.GONE
        statusPane.visibility = View.VISIBLE
        title.text = t; message.text = m
        bar.visibility = if (indeterminate || fraction != null) View.VISIBLE else View.GONE
        bar.isIndeterminate = indeterminate || fraction == null
        if (fraction != null) { bar.isIndeterminate = false; bar.max = 1000; bar.progress = (fraction * 1000).toInt() }
        action.visibility = if (btn != null) View.VISIBLE else View.GONE
        action.text = btn
        action.setOnClickListener { onBtn?.invoke() }
        folder.visibility = if (hasStorageAccess()) View.VISIBLE else View.GONE
    }

    private fun showWeb() {
        statusPane.visibility = View.GONE
        webPane.visibility = View.VISIBLE
        if (loadedToken != IdeService.token) {
            loadedToken = IdeService.token
            web.loadUrl("http://127.0.0.1:${Config.IDE_PORT}/?tkn=${IdeService.token}&folder=/workspace&sbh=${Config.STATUSBAR_PX}")
        }
    }

    // ---------------------------------------------------------------- keyboard

    /** Volume-down toggles the soft keyboard while the IDE is on screen (opening it by tapping can be slow in a WebView). */
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN && webPane.visibility == View.VISIBLE && previewWeb.visibility != View.VISIBLE) {
            if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) toggleKeyboard()
            return true
        }
        return super.dispatchKeyEvent(e)
    }

    private fun toggleKeyboard() {
        val imm = getSystemService(InputMethodManager::class.java)
        val shown = ViewCompat.getRootWindowInsets(window.decorView)?.isVisible(WindowInsetsCompat.Type.ime()) == true
        if (shown) {
            imm.hideSoftInputFromWindow(web.windowToken, 0)
        } else {
            web.requestFocus()
            // put the caret in the focused editor (or the first one) so the keyboard has a text target
            web.evaluateJavascript("(function(){var t=document.querySelector('.monaco-editor.focused textarea.inputarea')||" +
                "document.querySelector('.monaco-editor textarea.inputarea');if(t)t.focus();})()", null)
            web.postDelayed({ imm.showSoftInput(web, InputMethodManager.SHOW_IMPLICIT) }, 60)
        }
    }

    // ---------------------------------------------------------------- previews / links

    private fun isLocal(u: Uri) = u.host == "127.0.0.1" || u.host == "localhost"

    /** Decides where a link goes: IDE stays in the IDE, local dev servers open in the preview overlay, the web opens externally. */
    private fun routeUrl(u: Uri) {
        when {
            u.scheme != "http" && u.scheme != "https" -> {}
            isLocal(u) && u.port == Config.IDE_PORT -> web.loadUrl(u.toString())
            isLocal(u) -> openPreview(u.toString())
            else -> try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) {}
        }
    }

    private fun openPreview(url: String) {
        previewWeb.visibility = View.VISIBLE
        previewWeb.loadUrl(url)
    }

    private fun closePreview() {
        previewWeb.visibility = View.GONE
        previewWeb.loadUrl("about:blank")
        previewWeb.clearHistory()
    }

    /** The dev server (e.g. Live Server) was not reachable: serve the same path from the workspace with the built-in server. */
    private fun previewFallback(failed: Uri) {
        if (failed.port == Config.PREVIEW_PORT || PreviewServer.token.isEmpty()) return
        val path = failed.encodedPath?.takeIf { it.isNotEmpty() } ?: "/"
        Toast.makeText(this, "Dev server not reachable - showing the file from the built-in preview server", Toast.LENGTH_LONG).show()
        previewWeb.loadUrl("http://127.0.0.1:${Config.PREVIEW_PORT}$path?pt=${PreviewServer.token}")
    }

    private fun buildKeyBar(): View {
        val on = Color.parseColor("#1E5FD0"); val off = Color.parseColor("#3C3C3C")
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(Color.parseColor("#252526")) }
        val toggles = mutableMapOf<Int, Button>()
        fun refresh() { toggles.forEach { (m, b) -> b.setBackgroundColor(if (web.mods.has(m)) on else off) } }
        web.onModsChanged = { runOnUiThread { refresh() } }
        fun key(label: String, click: () -> Unit): Button = Button(this).apply {
            text = label; isAllCaps = false; textSize = 14f; minWidth = 0; minimumWidth = dp(44)
            setTextColor(Color.WHITE); setBackgroundColor(off); setPadding(dp(8), 0, dp(8), 0)
            isFocusable = false; isFocusableInTouchMode = false       // never steal focus from the editor
            setOnClickListener { click() }
        }.also { row.addView(it, LinearLayout.LayoutParams(-2, dp(44)).apply { setMargins(dp(2), dp(2), dp(2), dp(2)) }) }
        fun toggle(label: String, m: Int) { toggles[m] = key(label) { web.mods.toggle(m); refresh() } }

        key("Esc") { web.press(KeyEvent.KEYCODE_ESCAPE) }
        key("Tab") { web.press(KeyEvent.KEYCODE_TAB) }
        toggle("Ctrl", KeyEvent.META_CTRL_ON)
        toggle("Alt", KeyEvent.META_ALT_ON)
        toggle("Shift", KeyEvent.META_SHIFT_ON)
        key("F1") { web.press(KeyEvent.KEYCODE_F1) }                  // opens the VS Code Command Palette
        key("\u2190") { web.press(KeyEvent.KEYCODE_DPAD_LEFT) }
        key("\u2191") { web.press(KeyEvent.KEYCODE_DPAD_UP) }
        key("\u2193") { web.press(KeyEvent.KEYCODE_DPAD_DOWN) }
        key("\u2192") { web.press(KeyEvent.KEYCODE_DPAD_RIGHT) }
        key("Home") { web.press(KeyEvent.KEYCODE_MOVE_HOME) }
        key("End") { web.press(KeyEvent.KEYCODE_MOVE_END) }
        key("PgUp") { web.press(KeyEvent.KEYCODE_PAGE_UP) }
        key("PgDn") { web.press(KeyEvent.KEYCODE_PAGE_DOWN) }
        for (c in "{}()[]<>/\\|~`'\"$-_=+*&!#%;:") key(c.toString()) { web.typeChar(c) }
        return HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(row) }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#1E1E1E")) }

        statusPane = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(24), dp(24), dp(24), dp(24))
        }
        title = TextView(this).apply { textSize = 22f; setTextColor(Color.WHITE); gravity = Gravity.CENTER }
        message = TextView(this).apply { textSize = 15f; setTextColor(Color.LTGRAY); gravity = Gravity.CENTER; setPadding(0, dp(12), 0, dp(12)) }
        bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        action = Button(this)
        folder = Button(this).apply { text = "Choose workspace folder"; setOnClickListener { pickFolder.launch(null) } }
        listOf(title, message, bar, action, folder).forEach { statusPane.addView(it, LinearLayout.LayoutParams(-1, -2)) }

        webPane = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }

        web = IdeWebView(this).apply {
            settings.apply {
                javaScriptEnabled = true; domStorageEnabled = true
                allowFileAccess = false; allowContentAccess = false
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                setSupportMultipleWindows(true); javaScriptCanOpenWindowsAutomatically = true
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false            // iframes (VS Code webviews) must keep loading
                    val u = request.url
                    if (u.scheme != "http" && u.scheme != "https") return false
                    if (isLocal(u) && u.port == Config.IDE_PORT) return false
                    routeUrl(u)                                          // preview / external browser; the IDE page is never replaced
                    return true
                }
                override fun onPageFinished(view: WebView, url: String?) {
                    if (url != null && url.startsWith("http://127.0.0.1:${Config.IDE_PORT}")) view.evaluateJavascript(Inject.JS, null)
                }
            }
            // window.open() / "Open in browser" from the IDE (Live Server, Simple Browser...) lands here
            webChromeClient = object : WebChromeClient() {
                override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                    val tmp = WebView(this@MainActivity)
                    var routed = false
                    fun go(u: Uri?) { if (!routed && u != null && u.scheme?.startsWith("http") == true) { routed = true; routeUrl(u); tmp.post { tmp.destroy() } } }
                    tmp.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { go(r.url); return true }
                        override fun onPageStarted(v: WebView, url: String?, f: android.graphics.Bitmap?) { go(url?.let { Uri.parse(it) }) }
                    }
                    (resultMsg.obj as WebView.WebViewTransport).webView = tmp
                    resultMsg.sendToTarget()
                    return true
                }
            }
        }

        previewWeb = WebView(this).apply {
            visibility = View.GONE
            setBackgroundColor(Color.WHITE)
            settings.apply {
                javaScriptEnabled = true; domStorageEnabled = true
                allowFileAccess = false; allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false
                    val u = request.url
                    if (u.scheme != "http" && u.scheme != "https") return false
                    if (isLocal(u) && u.port != Config.IDE_PORT) return false
                    routeUrl(u); return true
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame && isLocal(request.url)) previewFallback(request.url)
                }
            }
        }
        webPane.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        webPane.addView(buildKeyBar(), LinearLayout.LayoutParams(-1, -2))

        root.addView(statusPane, FrameLayout.LayoutParams(-1, -1))
        root.addView(webPane, FrameLayout.LayoutParams(-1, -1))
        root.addView(previewWeb, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)
    }
}
