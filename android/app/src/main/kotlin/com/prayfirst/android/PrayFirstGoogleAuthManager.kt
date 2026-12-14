package com.prayfirst.android

import android.app.Activity
import android.content.Context
import android.net.Uri
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

sealed class PrayFirstGoogleAuthResult {
    data class Success(val idToken: String) : PrayFirstGoogleAuthResult()
    data class Cancelled(val message: String) : PrayFirstGoogleAuthResult()
    data class Error(val code: String, val message: String) : PrayFirstGoogleAuthResult()
}

sealed class OAuthRedirectParseResult {
    data class AuthorizationCode(val code: String) : OAuthRedirectParseResult()
    data class Cancelled(val message: String) : OAuthRedirectParseResult()
    data class Error(val code: String, val message: String) : OAuthRedirectParseResult()
}

object PrayFirstGoogleAuthProtocol {
    const val REDIRECT_SCHEME = "com.prayfirst.android"
    const val REDIRECT_PATH = "/oauth2redirect"
    const val REDIRECT_URI = "$REDIRECT_SCHEME:$REDIRECT_PATH"
    private const val GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
    const val GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
    private const val UNRESERVED_CHARSET =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"

    fun generateRandomUrlToken(byteLength: Int = 32, random: SecureRandom = SecureRandom()): String {
        val bytes = ByteArray(byteLength)
        random.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    fun generateCodeVerifier(length: Int = 64, random: SecureRandom = SecureRandom()): String {
        val safeLength = length.coerceIn(43, 128)
        return buildString(safeLength) {
            repeat(safeLength) {
                append(UNRESERVED_CHARSET[random.nextInt(UNRESERVED_CHARSET.length)])
            }
        }
    }

    fun computeCodeChallengeS256(codeVerifier: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(codeVerifier.toByteArray(StandardCharsets.US_ASCII))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest)
    }

    fun sha256Hex(raw: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(raw.toByteArray(StandardCharsets.UTF_8))
        return digest.joinToString(separator = "") { "%02x".format(it) }
    }

    fun buildAuthorizationUrl(
        clientId: String,
        redirectUri: String = REDIRECT_URI,
        state: String,
        codeChallenge: String,
        nonce: String
    ): String {
        val params = listOf(
            "client_id" to clientId,
            "redirect_uri" to redirectUri,
            "response_type" to "code",
            "scope" to "openid email profile",
            "state" to state,
            "code_challenge" to codeChallenge,
            "code_challenge_method" to "S256",
            "nonce" to nonce,
            "prompt" to "select_account"
        )
        val query = params.joinToString("&") { (k, v) ->
            "${urlEncode(k)}=${urlEncode(v)}"
        }
        return "$GOOGLE_AUTH_ENDPOINT?$query"
    }

    fun parseRedirectUrlString(
        rawUrl: String?,
        expectedState: String?
    ): OAuthRedirectParseResult? {
        if (rawUrl.isNullOrBlank()) return null
        val parsed = runCatching { URI(rawUrl) }.getOrNull() ?: return null
        if (!REDIRECT_SCHEME.equals(parsed.scheme, ignoreCase = true)) {
            return null
        }
        val path = parsed.path ?: parsed.rawSchemeSpecificPart?.substringBefore("?")
        if (path != REDIRECT_PATH) {
            return null
        }
        val query = parsed.rawQuery ?: parsed.rawSchemeSpecificPart
            ?.substringAfter("?", missingDelimiterValue = "")
            .orEmpty()
        val params = parseQueryParams(query)
        return validateRedirectParams(params, expectedState)
    }

    fun validateRedirectParams(
        params: Map<String, String>,
        expectedState: String?
    ): OAuthRedirectParseResult {
        val state = params["state"].orEmpty()
        if (expectedState.isNullOrBlank() || !constantTimeEquals(state, expectedState)) {
            return OAuthRedirectParseResult.Error(
                code = "invalid_state",
                message = "Sign-in response could not be verified. Please try again."
            )
        }

        val error = params["error"]?.trim().orEmpty()
        if (error.isNotEmpty()) {
            if (error == "access_denied") {
                return OAuthRedirectParseResult.Cancelled("Google Sign-In was cancelled.")
            }
            val desc = params["error_description"]?.trim().orEmpty()
            return OAuthRedirectParseResult.Error(
                code = error,
                message = if (desc.isNotEmpty()) desc else "Google Sign-In failed ($error)."
            )
        }

        val code = params["code"]?.trim().orEmpty()
        if (code.isEmpty()) {
            return OAuthRedirectParseResult.Error(
                code = "missing_code",
                message = "Google Sign-In did not return an authorization code."
            )
        }
        return OAuthRedirectParseResult.AuthorizationCode(code)
    }

    fun serializeResultToJson(result: PrayFirstGoogleAuthResult): String {
        val json = JSONObject()
        when (result) {
            is PrayFirstGoogleAuthResult.Success -> {
                json.put("status", "success")
                json.put("idToken", result.idToken)
            }
            is PrayFirstGoogleAuthResult.Cancelled -> {
                json.put("status", "cancelled")
                json.put("code", "auth/cancelled-by-user")
                json.put("message", result.message)
            }
            is PrayFirstGoogleAuthResult.Error -> {
                json.put("status", "error")
                json.put("code", result.code)
                json.put("message", result.message)
            }
        }
        return json.toString()
    }

    fun isGenuineUserCancellationMessage(rawMessage: String?): Boolean {
        val msg = rawMessage.orEmpty().trim()
        if (msg.isBlank()) return true
        val lower = msg.lowercase()

        val hasNonCancelErrorMarker = msg.contains("[") ||
            lower.contains("error") ||
            lower.contains("failed") ||
            lower.contains("fail") ||
            lower.contains("exception") ||
            lower.contains("blocked") ||
            lower.contains("too many") ||
            lower.contains("reauth") ||
            lower.contains("developer") ||
            lower.contains("invalid") ||
            lower.contains("missing") ||
            lower.contains("unavailable") ||
            lower.contains("config") ||
            lower.contains("timeout") ||
            lower.contains("network") ||
            lower.contains("28444")

        if (hasNonCancelErrorMarker) return false

        return lower.contains("activity is cancelled by the user") ||
            lower.contains("cancelled by the user") ||
            lower.contains("canceled by the user") ||
            lower.contains("cancelled by user") ||
            lower.contains("canceled by user") ||
            lower.contains("user cancelled") ||
            lower.contains("user canceled") ||
            lower.contains("user_canceled") ||
            lower == "cancelled" ||
            lower == "canceled" ||
            lower == "sign-in was cancelled." ||
            lower == "google sign-in was cancelled."
    }

    fun processGoogleIdToken(idToken: String?): PrayFirstGoogleAuthResult {
        val token = idToken?.trim().orEmpty()
        if (token.isEmpty()) {
            return PrayFirstGoogleAuthResult.Error(
                code = "empty_id_token",
                message = "Google Sign-In did not return a valid ID token."
            )
        }
        return PrayFirstGoogleAuthResult.Success(token)
    }

    fun mapCredentialFailure(
        exceptionClass: String,
        rawMessage: String?,
        errorType: String = ""
    ): PrayFirstGoogleAuthResult {
        val msg = rawMessage.orEmpty().trim()
        val lower = msg.lowercase()
        val normalizedType = errorType.trim().lowercase()

        if (msg.contains("28444") ||
            lower.contains("developer_error") ||
            lower.contains("developer console is not set up") ||
            lower.contains("caller not whitelisted") ||
            lower.contains("sha-1") ||
            lower.contains("sha1") ||
            lower.contains("[10]") ||
            lower.contains("10:")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "android_oauth_not_configured",
                message = "Android Google Sign-In needs Firebase setup for com.prayfirst.android. " +
                    "Add this build's SHA-1 and SHA-256 certificate fingerprints in Firebase Console > Project Settings."
            )
        }

        if (lower.contains("too many canceled") ||
            lower.contains("too many cancelled") ||
            lower.contains("temporarily blocked")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "sign_in_temporarily_blocked",
                message = "Google Sign-In prompts were temporarily paused by Google Play Services. " +
                    "Wait a moment and try again, or verify your device Google account."
            )
        }

        if (msg.contains("[16]") ||
            lower.startsWith("16:") ||
            lower.contains(" 16:") ||
            lower.contains("reauth") ||
            lower.contains("cannot find a matching credential")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "google_reauth_failed",
                message = "Google could not verify sign-in for that account on this device. " +
                    "Check your Google account in Android Settings and ensure this app's SHA-1/SHA-256 fingerprint is registered in Firebase Console."
            )
        }

        if (exceptionClass.contains("NoCredential", ignoreCase = true) ||
            normalizedType.contains("type_no_credential")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "no_credential",
                message = "No Google account is ready for PrayFirst on this device. " +
                    "Check that a Google account is signed in on Android and that this APK's SHA-1/SHA-256 fingerprint is registered in Firebase Console."
            )
        }

        if (exceptionClass.contains("ProviderConfiguration", ignoreCase = true) ||
            exceptionClass.contains("Unsupported", ignoreCase = true) ||
            normalizedType.contains("type_provider_configuration") ||
            normalizedType.contains("type_unsupported")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "provider_unavailable",
                message = "Google Play Services Credential Manager is unavailable on this device."
            )
        }

        if (exceptionClass.contains("Interrupted", ignoreCase = true) ||
            normalizedType.contains("type_interrupted")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "credential_interrupted",
                message = if (msg.isNotBlank()) msg else "Google Sign-In was interrupted. Please try again."
            )
        }

        if (lower.contains("network") ||
            lower.contains("timeout") ||
            lower.contains("connection") ||
            lower.contains("unreachable") ||
            lower.contains("unable to resolve host")
        ) {
            return PrayFirstGoogleAuthResult.Error(
                code = "network_error",
                message = "Network connection failed during Google Sign-In. Please check your internet connection."
            )
        }

        val isUnknownType = exceptionClass.contains("Unknown", ignoreCase = true) ||
            exceptionClass.contains("Custom", ignoreCase = true) ||
            normalizedType.contains("type_unknown")
        val isCancellationException = !isUnknownType && (
            exceptionClass.contains("Cancellation", ignoreCase = true) ||
                normalizedType.contains("type_user_canceled")
            )
        if ((isCancellationException && isGenuineUserCancellationMessage(msg)) ||
            (!isCancellationException && !isUnknownType && msg.isNotBlank() && isGenuineUserCancellationMessage(msg))
        ) {
            return PrayFirstGoogleAuthResult.Cancelled("Google Sign-In was cancelled.")
        }

        return PrayFirstGoogleAuthResult.Error(
            code = "native_auth_error",
            message = if (msg.isNotBlank()) msg else "Google Sign-In failed on Android."
        )
    }

    private fun parseQueryParams(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (pair in query.split("&")) {
            if (pair.isEmpty()) continue
            val idx = pair.indexOf('=')
            val rawKey = if (idx >= 0) pair.substring(0, idx) else pair
            val rawVal = if (idx >= 0) pair.substring(idx + 1) else ""
            val key = URLDecoder.decode(rawKey, StandardCharsets.UTF_8.name())
            val value = URLDecoder.decode(rawVal, StandardCharsets.UTF_8.name())
            out[key] = value
        }
        return out
    }

    private fun urlEncode(value: String): String {
        return URLEncoder.encode(value, StandardCharsets.UTF_8.name())
    }

    private fun constantTimeEquals(a: String, b: String): Boolean {
        val aBytes = a.toByteArray(StandardCharsets.UTF_8)
        val bBytes = b.toByteArray(StandardCharsets.UTF_8)
        return MessageDigest.isEqual(aBytes, bBytes)
    }
}

class PrayFirstGoogleAuthManager {

    private data class PendingCustomTabSession(
        val clientId: String,
        val state: String,
        val codeVerifier: String
    )

    private class AuthAttempt(
        val onComplete: (PrayFirstGoogleAuthResult) -> Unit,
        val delivered: AtomicBoolean = AtomicBoolean(false)
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val signInInFlight = AtomicBoolean(false)

    @Volatile
    private var activeAttempt: AuthAttempt? = null

    @Volatile
    private var activeCancellationSignal: CancellationSignal? = null

    @Volatile
    private var pendingCustomTabSession: PendingCustomTabSession? = null

    @Volatile
    private var awaitingCustomTabReturn: Boolean = false

    fun startSignIn(
        activity: Activity,
        onComplete: (PrayFirstGoogleAuthResult) -> Unit
    ) {
        if (!signInInFlight.compareAndSet(false, true)) {
            onComplete(
                PrayFirstGoogleAuthResult.Error(
                    code = "sign_in_in_progress",
                    message = "Google Sign-In is already in progress."
                )
            )
            return
        }

        val attempt = AuthAttempt(onComplete)
        activeAttempt = attempt
        val webClientId = BuildConfig.FIREBASE_WEB_CLIENT_ID.trim()
        val androidOAuthClientId = BuildConfig.ANDROID_OAUTH_CLIENT_ID.trim()

        if (webClientId.isEmpty() && androidOAuthClientId.isEmpty()) {
            deliverResult(
                attempt,
                PrayFirstGoogleAuthResult.Error(
                    code = "missing_oauth_client_id",
                    message = "Google OAuth client ID is not configured for this build."
                )
            )
            return
        }

        if (webClientId.isEmpty() && androidOAuthClientId.isNotEmpty()) {
            launchCustomTabOAuth(activity, androidOAuthClientId)
            return
        }

        launchGoogleIdCredentialFlow(
            activity = activity,
            webClientId = webClientId,
            androidOAuthClientId = androidOAuthClientId,
            attempt = attempt
        )
    }

    private fun launchGoogleIdCredentialFlow(
        activity: Activity,
        webClientId: String,
        androidOAuthClientId: String,
        attempt: AuthAttempt
    ) {
        if (activity.isFinishing || activity.isDestroyed) {
            Log.w(TAG, "Skipping GoogleIdOption credential flow: host activity is finishing or destroyed")
            deliverResult(
                attempt,
                PrayFirstGoogleAuthResult.Error(
                    code = "activity_unavailable",
                    message = "Google Sign-In could not start because the screen is no longer active."
                )
            )
            return
        }

        var credentialManager: CredentialManager? = null
        try {
            val manager = CredentialManager.create(activity)
            credentialManager = manager
            val googleIdOption = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setAutoSelectEnabled(false)
                .setServerClientId(webClientId)
                .build()
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()

            val signal = CancellationSignal()
            activeCancellationSignal = signal

            manager.getCredentialAsync(
                activity,
                request,
                signal,
                ContextCompat.getMainExecutor(activity),
                object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                    override fun onResult(result: GetCredentialResponse) {
                        activeCancellationSignal = null
                        if (attempt.delivered.get()) return
                        handleCredentialResponse(result, attempt)
                    }

                    override fun onError(e: GetCredentialException) {
                        activeCancellationSignal = null
                        if (attempt.delivered.get()) return
                        val detail = e.message ?: e.errorMessage?.toString()
                        Log.w(TAG, "GoogleIdOption credential request failed: ${e.javaClass.simpleName} (${e.type}): ${detail.orEmpty()}")

                        val mapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
                            exceptionClass = e.javaClass.simpleName,
                            rawMessage = detail,
                            errorType = e.type
                        )
                        if (mapped is PrayFirstGoogleAuthResult.Cancelled) {
                            deliverResult(attempt, mapped)
                            return
                        }

                        if (e is NoCredentialException ||
                            e is GetCredentialUnsupportedException ||
                            e is GetCredentialProviderConfigurationException
                        ) {
                            launchSignInWithGoogleSheetFallback(
                                activity = activity,
                                credentialManager = manager,
                                webClientId = webClientId,
                                androidOAuthClientId = androidOAuthClientId,
                                primaryError = e,
                                attempt = attempt
                            )
                            return
                        }

                        deliverResult(attempt, mapped)
                    }
                }
            )
        } catch (t: Throwable) {
            Log.e(TAG, "GoogleIdOption Credential Manager launch failed: ${t.javaClass.simpleName}", t)
            launchSignInWithGoogleSheetFallback(
                activity = activity,
                credentialManager = credentialManager,
                webClientId = webClientId,
                androidOAuthClientId = androidOAuthClientId,
                primaryError = null,
                primaryThrowable = t,
                attempt = attempt
            )
        }
    }

    private fun launchSignInWithGoogleSheetFallback(
        activity: Activity,
        credentialManager: CredentialManager?,
        webClientId: String,
        androidOAuthClientId: String,
        primaryError: GetCredentialException?,
        primaryThrowable: Throwable? = null,
        attempt: AuthAttempt
    ) {
        if (attempt.delivered.get()) return
        mainHandler.post {
            if (attempt.delivered.get()) return@post
            if (activity.isFinishing || activity.isDestroyed) {
                Log.w(TAG, "Skipping Sign in with Google fallback: host activity is finishing or destroyed")
                deliverResult(
                    attempt,
                    PrayFirstGoogleAuthResult.Error(
                        code = "activity_unavailable",
                        message = "Google Sign-In was interrupted because the screen closed. Please try again."
                    )
                )
                return@post
            }

            val fallbackStartElapsedMs = SystemClock.elapsedRealtime()
            val primarySummary = when {
                primaryError != null -> "${primaryError.javaClass.simpleName} (${primaryError.type})"
                primaryThrowable != null -> primaryThrowable.javaClass.simpleName
                else -> "none"
            }

            try {
                val manager = credentialManager ?: CredentialManager.create(activity)
                val signInWithGoogleOption = GetSignInWithGoogleOption.Builder(webClientId)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(signInWithGoogleOption)
                    .build()

                val signal = CancellationSignal()
                activeCancellationSignal = signal

                manager.getCredentialAsync(
                    activity,
                    request,
                    signal,
                    ContextCompat.getMainExecutor(activity),
                    object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                        override fun onResult(result: GetCredentialResponse) {
                            activeCancellationSignal = null
                            if (attempt.delivered.get()) return
                            handleCredentialResponse(result, attempt)
                        }

                        override fun onError(e: GetCredentialException) {
                            activeCancellationSignal = null
                            if (attempt.delivered.get()) return
                            val elapsedMs = (SystemClock.elapsedRealtime() - fallbackStartElapsedMs).coerceAtLeast(0L)
                            val detail = e.message ?: e.errorMessage?.toString()
                            Log.w(
                                TAG,
                                "Sign in with Google fallback failed after ${elapsedMs}ms " +
                                    "(primary=$primarySummary): ${e.javaClass.simpleName} (${e.type}): ${detail.orEmpty()}"
                            )

                            val mapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
                                exceptionClass = e.javaClass.simpleName,
                                rawMessage = detail ?: primaryError?.message ?: primaryError?.errorMessage?.toString(),
                                errorType = e.type
                            )
                            if (mapped is PrayFirstGoogleAuthResult.Cancelled) {
                                // Play Services already reported a primary error before GetSignInWithGoogleOption ran;
                                // if GetSignInIntent returns bare RESULT_CANCELED due to missing SHA-1/OAuth config or
                                // provider unavailability, preserve the original primary error instead of masking it as
                                // a manual user cancellation.
                                when {
                                    primaryError is NoCredentialException ||
                                        primaryError is GetCredentialUnsupportedException ||
                                        primaryError is GetCredentialProviderConfigurationException -> {
                                        deliverResult(
                                            attempt,
                                            PrayFirstGoogleAuthProtocol.mapCredentialFailure(
                                                exceptionClass = primaryError.javaClass.simpleName,
                                                rawMessage = primaryError.message ?: primaryError.errorMessage?.toString(),
                                                errorType = primaryError.type
                                            )
                                        )
                                    }
                                    primaryThrowable != null -> {
                                        deliverResult(
                                            attempt,
                                            PrayFirstGoogleAuthProtocol.mapCredentialFailure(
                                                exceptionClass = primaryThrowable.javaClass.simpleName,
                                                rawMessage = primaryThrowable.message,
                                                errorType = ""
                                            )
                                        )
                                    }
                                    else -> {
                                        deliverResult(attempt, mapped)
                                    }
                                }
                                return
                            }
                            if (androidOAuthClientId.isNotEmpty()) {
                                launchCustomTabOAuth(activity, androidOAuthClientId)
                            } else {
                                deliverResult(attempt, mapped)
                            }
                        }
                    }
                )
            } catch (t: Throwable) {
                val elapsedMs = (SystemClock.elapsedRealtime() - fallbackStartElapsedMs).coerceAtLeast(0L)
                Log.e(TAG, "Sign in with Google fallback threw after ${elapsedMs}ms (primary=$primarySummary)", t)
                if (androidOAuthClientId.isNotEmpty()) {
                    launchCustomTabOAuth(activity, androidOAuthClientId)
                } else {
                    deliverResult(
                        attempt,
                        PrayFirstGoogleAuthProtocol.mapCredentialFailure(
                            exceptionClass = (primaryError ?: primaryThrowable ?: t).javaClass.simpleName,
                            rawMessage = primaryError?.message ?: primaryThrowable?.message ?: t.message,
                            errorType = primaryError?.type.orEmpty()
                        )
                    )
                }
            }
        }
    }

    private fun handleCredentialResponse(result: GetCredentialResponse, attempt: AuthAttempt) {
        val credential = result.credential
        val idToken = when {
            credential is GoogleIdTokenCredential -> credential.idToken
            credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL -> {
                try {
                    GoogleIdTokenCredential.createFrom(credential.data).idToken
                } catch (t: Throwable) {
                    Log.e(TAG, "Failed to parse GoogleIdTokenCredential: ${t.javaClass.simpleName}")
                    deliverResult(
                        attempt,
                        PrayFirstGoogleAuthResult.Error(
                            code = "invalid_google_credential",
                            message = "Unable to read Google sign-in credential."
                        )
                    )
                    return
                }
            }
            else -> {
                Log.w(TAG, "Unexpected credential type: ${credential.javaClass.simpleName} (${credential.type})")
                deliverResult(
                    attempt,
                    PrayFirstGoogleAuthResult.Error(
                        code = "unexpected_credential_type",
                        message = "Unexpected credential type returned by Android."
                    )
                )
                return
            }
        }

        val tokenResult = PrayFirstGoogleAuthProtocol.processGoogleIdToken(idToken)
        if (tokenResult is PrayFirstGoogleAuthResult.Success) {
            Log.i(TAG, "Native Google ID token obtained cleanly")
        }
        deliverResult(attempt, tokenResult)
    }

    private fun launchCustomTabOAuth(activity: Activity, androidOAuthClientId: String) {
        try {
            val state = PrayFirstGoogleAuthProtocol.generateRandomUrlToken(24)
            val codeVerifier = PrayFirstGoogleAuthProtocol.generateCodeVerifier()
            val codeChallenge = PrayFirstGoogleAuthProtocol.computeCodeChallengeS256(codeVerifier)
            val nonce = PrayFirstGoogleAuthProtocol.generateRandomUrlToken(24)

            pendingCustomTabSession = PendingCustomTabSession(
                clientId = androidOAuthClientId,
                state = state,
                codeVerifier = codeVerifier
            )
            awaitingCustomTabReturn = true

            val authUrl = PrayFirstGoogleAuthProtocol.buildAuthorizationUrl(
                clientId = androidOAuthClientId,
                redirectUri = PrayFirstGoogleAuthProtocol.REDIRECT_URI,
                state = state,
                codeChallenge = codeChallenge,
                nonce = nonce
            )
            val customTabsIntent = CustomTabsIntent.Builder()
                .setShowTitle(true)
                .build()
            customTabsIntent.launchUrl(activity, Uri.parse(authUrl))
            Log.i(TAG, "Launched Chrome Custom Tabs for Google OAuth")
        } catch (t: Throwable) {
            pendingCustomTabSession = null
            awaitingCustomTabReturn = false
            Log.e(TAG, "Failed to open Chrome Custom Tabs for Google Sign-In", t)
            deliverResult(
                PrayFirstGoogleAuthResult.Error(
                    code = "custom_tabs_launch_failed",
                    message = "Unable to open a secure browser tab for Google Sign-In."
                )
            )
        }
    }

    fun handleRedirectUri(uri: Uri?): Boolean {
        val raw = uri?.toString()
        val session = pendingCustomTabSession ?: return false
        val parsed = PrayFirstGoogleAuthProtocol.parseRedirectUrlString(raw, session.state) ?: return false

        awaitingCustomTabReturn = false
        pendingCustomTabSession = null

        when (parsed) {
            is OAuthRedirectParseResult.AuthorizationCode -> {
                exchangeAuthorizationCode(session, parsed.code)
            }
            is OAuthRedirectParseResult.Cancelled -> {
                deliverResult(PrayFirstGoogleAuthResult.Cancelled(parsed.message))
            }
            is OAuthRedirectParseResult.Error -> {
                deliverResult(PrayFirstGoogleAuthResult.Error(parsed.code, parsed.message))
            }
        }
        return true
    }

    fun onActivityResumedWithoutRedirect() {
        if (awaitingCustomTabReturn && pendingCustomTabSession != null) {
            awaitingCustomTabReturn = false
            pendingCustomTabSession = null
            deliverResult(PrayFirstGoogleAuthResult.Cancelled("Google Sign-In was cancelled."))
        }
    }

    private fun exchangeAuthorizationCode(session: PendingCustomTabSession, code: String) {
        ioExecutor.execute {
            var connection: HttpURLConnection? = null
            try {
                val url = URL(PrayFirstGoogleAuthProtocol.GOOGLE_TOKEN_ENDPOINT)
                connection = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 15_000
                    readTimeout = 15_000
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                }

                val body = listOf(
                    "code" to code,
                    "client_id" to session.clientId,
                    "code_verifier" to session.codeVerifier,
                    "redirect_uri" to PrayFirstGoogleAuthProtocol.REDIRECT_URI,
                    "grant_type" to "authorization_code"
                ).joinToString("&") { (k, v) ->
                    "${URLEncoder.encode(k, StandardCharsets.UTF_8.name())}=${URLEncoder.encode(v, StandardCharsets.UTF_8.name())}"
                }

                OutputStreamWriter(connection.outputStream, StandardCharsets.UTF_8).use { writer ->
                    writer.write(body)
                    writer.flush()
                }

                val status = connection.responseCode
                val stream = if (status in 200..299) connection.inputStream else connection.errorStream
                val responseText = stream?.let {
                    BufferedReader(InputStreamReader(it, StandardCharsets.UTF_8)).use { reader ->
                        reader.readText()
                    }
                }.orEmpty()

                val json = runCatching { JSONObject(responseText) }.getOrNull()
                if (status !in 200..299) {
                    val errDesc = json?.optString("error_description")?.takeIf { it.isNotBlank() }
                        ?: json?.optString("error")?.takeIf { it.isNotBlank() }
                        ?: "Token exchange failed (HTTP $status)."
                    deliverResult(PrayFirstGoogleAuthResult.Error("token_exchange_failed", errDesc))
                    return@execute
                }

                val idToken = json?.optString("id_token").orEmpty()
                if (idToken.isBlank()) {
                    deliverResult(
                        PrayFirstGoogleAuthResult.Error(
                            code = "missing_id_token",
                            message = "Google OAuth response did not contain an ID token."
                        )
                    )
                } else {
                    deliverResult(PrayFirstGoogleAuthResult.Success(idToken))
                }
            } catch (t: Throwable) {
                Log.e(TAG, "OAuth token exchange error", t)
                deliverResult(
                    PrayFirstGoogleAuthResult.Error(
                        code = "token_exchange_network_error",
                        message = "Network error completing Google Sign-In. Please try again."
                    )
                )
            } finally {
                connection?.disconnect()
            }
        }
    }

    fun clearSignInState(context: Context) {
        try {
            val credentialManager = CredentialManager.create(context.applicationContext)
            credentialManager.clearCredentialStateAsync(
                ClearCredentialStateRequest(),
                null,
                ContextCompat.getMainExecutor(context),
                object : CredentialManagerCallback<Void?, ClearCredentialException> {
                    override fun onResult(result: Void?) {
                        Log.i(TAG, "Cleared Android credential manager state")
                    }

                    override fun onError(e: ClearCredentialException) {
                        Log.w(TAG, "Unable to clear credential manager state: ${e.javaClass.simpleName}")
                    }
                }
            )
        } catch (t: Throwable) {
            Log.w(TAG, "clearSignInState skipped safely", t)
        }
    }

    fun cancelPending() {
        try {
            activeCancellationSignal?.cancel()
        } catch (_: Throwable) {
            // Ignore cancellation cleanup errors
        }
        activeCancellationSignal = null
        pendingCustomTabSession = null
        awaitingCustomTabReturn = false
        activeAttempt?.delivered?.set(true)
        activeAttempt = null
        signInInFlight.set(false)
    }

    private fun deliverResult(result: PrayFirstGoogleAuthResult) {
        deliverResult(activeAttempt, result)
    }

    private fun deliverResult(attempt: AuthAttempt?, result: PrayFirstGoogleAuthResult) {
        if (attempt == null) {
            signInInFlight.set(false)
            return
        }
        if (!attempt.delivered.compareAndSet(false, true)) {
            return
        }
        if (activeAttempt === attempt) {
            activeAttempt = null
        }
        signInInFlight.set(false)
        if (Looper.myLooper() == Looper.getMainLooper()) {
            attempt.onComplete(result)
        } else {
            mainHandler.post {
                attempt.onComplete(result)
            }
        }
    }

    internal fun runSingleDeliveryGuardTest(
        first: PrayFirstGoogleAuthResult,
        second: PrayFirstGoogleAuthResult,
        onComplete: (PrayFirstGoogleAuthResult) -> Unit
    ) {
        val attempt = AuthAttempt(onComplete)
        activeAttempt = attempt
        signInInFlight.set(true)
        deliverResult(attempt, first)
        deliverResult(attempt, second)
    }

    companion object {
        private const val TAG = "PrayFirstGoogleAuth"
    }
}
