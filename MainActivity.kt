package com.emara.app

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import java.io.File

/**
 * The editors' app: the web app bundled inside the APK (assets/www), shown in a WebView,
 * plus what a web page can't do alone — saving files, sending the receipt image on WhatsApp,
 * taking a receipt photo with the camera, and the fingerprint lock.
 */
class MainActivity : AppCompatActivity() {

    private companion object {
        const val WA = "com.whatsapp"
        const val WA_BIZ = "com.whatsapp.w4b"
    }

    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraUri: Uri? = null
    private var unlocked = false
    private var leftAt = 0L

    private val prefs by lazy { getSharedPreferences("emara", Context.MODE_PRIVATE) }

    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = fileCallback ?: return@registerForActivityResult
        fileCallback = null
        val data = res.data
        val uri: Uri? = when {
            res.resultCode != RESULT_OK -> null
            data?.data != null -> data.data
            data?.clipData != null && data.clipData!!.itemCount > 0 -> data.clipData!!.getItemAt(0).uri
            cameraUri != null && (File(cacheDir, "camera/photo.jpg").length() > 0) -> cameraUri
            else -> null
        }
        cb.onReceiveValue(if (uri != null) arrayOf(uri) else null)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        @Suppress("DEPRECATION")
        window.statusBarColor = 0xFF1F4E79.toInt()
        web = WebView(this)
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = true
            textZoom = 100
        }
        web.addJavascriptInterface(Bridge(), "AndroidBridge")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                openExternal(u.toString())
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                openChooser()
                return true
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })
        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    // ------------------------------------------------------------------ fingerprint lock
    override fun onResume() {
        super.onResume()
        val away = leftAt > 0 && SystemClock.elapsedRealtime() - leftAt > 30_000
        if (prefs.getBoolean("lock", false) && (!unlocked || away)) askUnlock() else web.visibility = View.VISIBLE
    }

    override fun onPause() {
        super.onPause()
        leftAt = SystemClock.elapsedRealtime()
    }

    private fun askUnlock() {
        unlocked = false
        web.visibility = View.INVISIBLE
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                unlocked = true
                leftAt = 0
                web.visibility = View.VISIBLE
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                // Phone has no lock set up at all: don't trap the user out of his own data.
                if (errorCode == BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL || errorCode == BiometricPrompt.ERROR_HW_NOT_PRESENT ||
                    errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS && Build.VERSION.SDK_INT < 30) {
                    unlocked = true
                    web.visibility = View.VISIBLE
                } else {
                    finish()
                }
            }
        })
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("اتحاد العمارة")
            .setSubtitle("افتح بالبصمة أو رمز الموبايل")
        if (Build.VERSION.SDK_INT >= 30) {
            info.setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
        } else {
            @Suppress("DEPRECATION")
            info.setDeviceCredentialAllowed(true)
        }
        prompt.authenticate(info.build())
    }

    // ------------------------------------------------------------------ receipt photo: camera or gallery
    private fun openChooser() {
        val gallery = Intent(Intent.ACTION_GET_CONTENT).apply {
            type = "image/*"
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        val intents = mutableListOf<Intent>()
        try {
            val dir = File(cacheDir, "camera").apply { mkdirs() }
            val f = File(dir, "photo.jpg").apply { if (exists()) delete() }
            cameraUri = FileProvider.getUriForFile(this, "$packageName.files", f)
            intents += Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, cameraUri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: Exception) {
            cameraUri = null
        }
        val chooser = Intent.createChooser(gallery, "صورة الإيصال").apply {
            putExtra(Intent.EXTRA_INITIAL_INTENTS, intents.toTypedArray())
        }
        try {
            pickFile.launch(chooser)
        } catch (_: Exception) {
            fileCallback?.onReceiveValue(null)
            fileCallback = null
        }
    }

    // ------------------------------------------------------------------ helpers
    private fun openExternal(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            toast("مفيش تطبيق يفتح اللينك ده")
        }
    }

    private fun toast(msg: String) = runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }

    private fun shareFile(f: File, mime: String, text: String?, pkg: String?, phone: String?): Boolean {
        val uri = FileProvider.getUriForFile(this, "$packageName.files", f)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            if (!text.isNullOrBlank()) putExtra(Intent.EXTRA_TEXT, text)
            if (!phone.isNullOrBlank()) putExtra("jid", "$phone@s.whatsapp.net")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (pkg != null) setPackage(pkg)
        }
        return try {
            startActivity(if (pkg != null) send else Intent.createChooser(send, "مشاركة"))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun installed(pkg: String) = try {
        packageManager.getPackageInfo(pkg, 0); true
    } catch (_: Exception) {
        false
    }

    /** Saves into Downloads/اتحاد العمارة so the user finds his reports and daily backups in the Files app. */
    private fun saveToDownloads(name: String, mime: String, bytes: ByteArray): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/اتحاد العمارة")
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return false
                contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
            } else {
                val dir = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "اتحاد العمارة").apply { mkdirs() }
                File(dir, name).writeBytes(bytes)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    // ------------------------------------------------------------------ WhatsApp: the user picks which one sends
    private fun chooseWhatsApp(then: (String?) -> Unit) {
        val hasWa = installed(WA)
        val hasBiz = installed(WA_BIZ)
        val choice = prefs.getString("waApp", "ask")
        when {
            choice == "whatsapp" && hasWa -> then(WA)
            choice == "business" && hasBiz -> then(WA_BIZ)
            hasWa && hasBiz -> {
                val names = arrayOf("واتساب", "واتساب بيزنس")
                android.app.AlertDialog.Builder(this)
                    .setTitle("ابعت من")
                    .setItems(names) { _, which -> then(if (which == 0) WA else WA_BIZ) }
                    .setNegativeButton("رجوع", null)
                    .show()
            }
            hasWa -> then(WA)
            hasBiz -> then(WA_BIZ)
            else -> then(null)
        }
    }

    private fun sendWhatsApp(pkg: String?, phoneIntl: String, text: String, pngB64: String) {
        if (pngB64.isNotBlank()) {
            val dir = File(cacheDir, "share").apply { mkdirs() }
            val f = File(dir, "receipt.png").apply { writeBytes(Base64.decode(pngB64, Base64.DEFAULT)) }
            if (shareFile(f, "image/png", text, pkg, phoneIntl.ifBlank { null })) return
            if (shareFile(f, "image/png", text, null, null)) return
        }
        val url = "https://wa.me/" + phoneIntl + "?text=" + Uri.encode(text)
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply { if (pkg != null) setPackage(pkg) }
        try {
            startActivity(i)
        } catch (_: Exception) {
            openExternal(url)
        }
    }

    // ------------------------------------------------------------------ what the web app can call
    inner class Bridge {
        @JavascriptInterface
        fun saveFile(name: String, mime: String, b64: String, share: Boolean) {
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val quiet = name.endsWith(".json") && !share
            if (share) {
                val dir = File(cacheDir, "share").apply { mkdirs() }
                val f = File(dir, name).apply { writeBytes(bytes) }
                runOnUiThread { if (!shareFile(f, mime, null, null, null)) toast("مقدرتش أفتح المشاركة") }
            }
            val ok = saveToDownloads(name, mime, bytes)
            if (!quiet && !share) toast(if (ok) "اتحفظ في التنزيلات ← اتحاد العمارة" else "مقدرتش أحفظ الملف")
        }

        @JavascriptInterface
        fun shareWhatsApp(phoneIntl: String, text: String, pngB64: String) {
            runOnUiThread { chooseWhatsApp { pkg -> sendWhatsApp(pkg, phoneIntl, text, pngB64) } }
        }

        /** Which WhatsApp sends: "ask" (default), "whatsapp" or "business". */
        @JavascriptInterface
        fun getWaApps(): String =
            "{\"whatsapp\":${installed(WA)},\"business\":${installed(WA_BIZ)},\"choice\":\"${prefs.getString("waApp", "ask")}\"}"

        @JavascriptInterface
        fun setWaApp(choice: String) {
            prefs.edit().putString("waApp", if (choice in listOf("ask", "whatsapp", "business")) choice else "ask").apply()
        }

        @JavascriptInterface
        fun openUrl(url: String) = runOnUiThread { openExternal(url) }

        @JavascriptInterface
        fun copy(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("اتحاد العمارة", text))
            }
        }

        @JavascriptInterface
        fun setLock(on: Boolean) {
            prefs.edit().putBoolean("lock", on).apply()
            if (on) unlocked = true
        }

        @JavascriptInterface
        fun getLock(): Boolean = prefs.getBoolean("lock", false)
    }
}
