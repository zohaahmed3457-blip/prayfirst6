package com.prayfirst.android

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.IOException

object PrayFirstWebAssets {
    const val BUNDLED_ORIGIN_HOST = "appassets.androidplatform.net"
    const val BUNDLED_ENTRY_URL = "https://$BUNDLED_ORIGIN_HOST/index.html"
    private const val ASSET_ROOT = "web"
    private const val TAG = "PrayFirstWebAssets"
    private val BUNDLED_HEADERS = mapOf(
        "Access-Control-Allow-Origin" to "*",
        "Cache-Control" to "no-cache"
    )

    fun resolveAssetPath(rawPath: String?): String? {
        val cleaned = rawPath
            ?.substringBefore('?')
            ?.substringBefore('#')
            ?.trim()
            ?.trimStart('/')
            .orEmpty()

        if (cleaned.contains("..")) {
            return null
        }

        val target = if (cleaned.isEmpty() || cleaned == "/") {
            "index.html"
        } else {
            cleaned
        }
        return "$ASSET_ROOT/$target"
    }

    fun mimeTypeForPath(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".ttf") -> "font/ttf"
            lower.endsWith(".ico") -> "image/x-icon"
            else -> "application/octet-stream"
        }
    }

    fun encodingForMime(mimeType: String): String? {
        return if (mimeType.startsWith("text/") ||
            mimeType == "application/javascript" ||
            mimeType == "application/json" ||
            mimeType == "image/svg+xml"
        ) {
            "utf-8"
        } else {
            null
        }
    }

    fun isBundledUri(uri: Uri?): Boolean {
        if (uri == null) return false
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(BUNDLED_ORIGIN_HOST, ignoreCase = true)
    }

    fun extractAppIconPackage(uri: Uri?): String? {
        if (!isBundledUri(uri)) return null
        val path = uri?.encodedPath?.trimStart('/') ?: return null
        if (!path.startsWith("app-icon/")) return null
        val candidate = Uri.decode(path.removePrefix("app-icon/")).trim()
        return candidate.takeIf { PrayFirstAppDiscovery.isValidPackageName(it) }
    }

    fun buildAppIconResponse(pngBytes: ByteArray?): WebResourceResponse {
        if (pngBytes == null || pngBytes.isEmpty()) {
            return emptyNotFoundResponse()
        }
        return WebResourceResponse(
            "image/png",
            null,
            200,
            "OK",
            mapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to "public, max-age=3600"
            ),
            ByteArrayInputStream(pngBytes)
        )
    }

    fun buildAssetLoader(context: Context): WebViewAssetLoader {
        val appContext = context.applicationContext
        val handler = WebViewAssetLoader.PathHandler { path ->
            openAssetResponse(appContext, path)
        }
        return WebViewAssetLoader.Builder()
            .setDomain(BUNDLED_ORIGIN_HOST)
            .setHttpAllowed(false)
            .addPathHandler("/", handler)
            .build()
    }

    private fun openAssetResponse(context: Context, path: String): WebResourceResponse? {
        val candidatePath = resolveAssetPath(path) ?: return emptyNotFoundResponse()
        val assets = context.assets

        try {
            val stream = assets.open(candidatePath)
            val mime = mimeTypeForPath(candidatePath)
            return WebResourceResponse(
                mime,
                encodingForMime(mime),
                200,
                "OK",
                BUNDLED_HEADERS,
                stream
            )
        } catch (_: IOException) {
            // Fall through for SPA client routes without file extensions
        }

        val looksLikeStaticAsset = candidatePath.substringAfterLast('/', "").contains('.')
        if (!looksLikeStaticAsset) {
            return try {
                val fallbackStream = assets.open("$ASSET_ROOT/index.html")
                WebResourceResponse(
                    "text/html",
                    "utf-8",
                    200,
                    "OK",
                    BUNDLED_HEADERS,
                    fallbackStream
                )
            } catch (e: IOException) {
                Log.e(TAG, "Missing bundled PrayFirst entrypoint $ASSET_ROOT/index.html", e)
                null
            }
        }

        Log.d(TAG, "Missing optional bundled static asset (returning 404 locally): $candidatePath")
        return emptyNotFoundResponse()
    }

    private fun emptyNotFoundResponse(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            BUNDLED_HEADERS,
            ByteArrayInputStream(ByteArray(0))
        )
    }
}
