package com.prayfirst.android

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom

class PrayFirstGoogleAuthTest {

    @Test
    fun `PKCE verifier and S256 challenge obey RFC 7636 format`() {
        val verifier = PrayFirstGoogleAuthProtocol.generateCodeVerifier(64, SecureRandom())
        assertEquals(64, verifier.length)
        assertTrue(verifier.matches(Regex("^[A-Za-z0-9\\-._~]+$")))

        val challenge = PrayFirstGoogleAuthProtocol.computeCodeChallengeS256(verifier)
        assertFalse(challenge.contains("="))
        assertFalse(challenge.contains("+"))
        assertFalse(challenge.contains("/"))
        assertTrue(challenge.length == 43)
        assertNotEquals(verifier, challenge)
    }

    @Test
    fun `authorization URL targets accounts google com with PKCE and PrayFirst redirect`() {
        val url = PrayFirstGoogleAuthProtocol.buildAuthorizationUrl(
            clientId = "12345.apps.googleusercontent.com",
            redirectUri = PrayFirstGoogleAuthProtocol.REDIRECT_URI,
            state = "state_abc",
            codeChallenge = "challenge_xyz",
            nonce = "nonce_123"
        )
        assertTrue(url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"))
        assertTrue(url.contains("client_id=12345.apps.googleusercontent.com"))
        assertTrue(url.contains("redirect_uri=com.prayfirst.android%3A%2Foauth2redirect"))
        assertTrue(url.contains("code_challenge=challenge_xyz"))
        assertTrue(url.contains("code_challenge_method=S256"))
        assertTrue(url.contains("state=state_abc"))
        assertTrue(url.contains("nonce=nonce_123"))
    }

    @Test
    fun `redirect URL parsing accepts valid code when state matches`() {
        val result = PrayFirstGoogleAuthProtocol.parseRedirectUrlString(
            rawUrl = "com.prayfirst.android:/oauth2redirect?code=auth_code_999&state=expected_state",
            expectedState = "expected_state"
        )
        assertEquals(OAuthRedirectParseResult.AuthorizationCode("auth_code_999"), result)
    }

    @Test
    fun `redirect URL parsing rejects mismatched CSRF state`() {
        val result = PrayFirstGoogleAuthProtocol.parseRedirectUrlString(
            rawUrl = "com.prayfirst.android:/oauth2redirect?code=auth_code_999&state=tampered_state",
            expectedState = "expected_state"
        )
        assertTrue(result is OAuthRedirectParseResult.Error)
        assertEquals("invalid_state", (result as OAuthRedirectParseResult.Error).code)
    }

    @Test
    fun `redirect URL parsing maps access_denied to user cancellation`() {
        val result = PrayFirstGoogleAuthProtocol.parseRedirectUrlString(
            rawUrl = "com.prayfirst.android:/oauth2redirect?error=access_denied&state=expected_state",
            expectedState = "expected_state"
        )
        assertTrue(result is OAuthRedirectParseResult.Cancelled)
    }

    @Test
    fun `redirect URL parsing ignores unrelated deep links`() {
        val result = PrayFirstGoogleAuthProtocol.parseRedirectUrlString(
            rawUrl = "https://example.com/other?code=abc&state=expected_state",
            expectedState = "expected_state"
        )
        assertNull(result)
    }

    @Test
    fun `credential failure mapping gives actionable message for 28444 SHA-1 error`() {
        val mapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialUnknownException",
            rawMessage = "[28444] Developer console is not set up correctly."
        )
        assertTrue(mapped is PrayFirstGoogleAuthResult.Error)
        val err = mapped as PrayFirstGoogleAuthResult.Error
        assertEquals("android_oauth_not_configured", err.code)
        assertTrue(err.message.contains("SHA-1"))
    }

    @Test
    fun `GetCredentialCancellationException with GMS reauth or blocked error is NOT treated as user cancellation`() {
        val reauthMapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "[16] Account reauth failed."
        )
        assertTrue(reauthMapped is PrayFirstGoogleAuthResult.Error)
        assertEquals("google_reauth_failed", (reauthMapped as PrayFirstGoogleAuthResult.Error).code)

        val blockedMapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "Caller has been temporarily blocked due to too many canceled sign-in prompts."
        )
        assertTrue(blockedMapped is PrayFirstGoogleAuthResult.Error)
        assertEquals("sign_in_temporarily_blocked", (blockedMapped as PrayFirstGoogleAuthResult.Error).code)

        val sha1CancellationMapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "[28444] Developer console is not set up correctly."
        )
        assertTrue(sha1CancellationMapped is PrayFirstGoogleAuthResult.Error)
        assertEquals("android_oauth_not_configured", (sha1CancellationMapped as PrayFirstGoogleAuthResult.Error).code)

        val unknownCancellationMapped = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "Sign-in request failed during provider handshake"
        )
        assertTrue(unknownCancellationMapped is PrayFirstGoogleAuthResult.Error)
        assertEquals("native_auth_error", (unknownCancellationMapped as PrayFirstGoogleAuthResult.Error).code)
    }

    @Test
    fun `genuine user cancellation is still mapped to Cancelled`() {
        val activityDismissed = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "activity is cancelled by the user.",
            errorType = "android.credentials.GetCredentialException.TYPE_USER_CANCELED"
        )
        assertTrue(activityDismissed is PrayFirstGoogleAuthResult.Cancelled)

        val blankCancellation = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialCancellationException",
            rawMessage = "",
            errorType = "android.credentials.GetCredentialException.TYPE_USER_CANCELED"
        )
        assertTrue(blankCancellation is PrayFirstGoogleAuthResult.Cancelled)
    }

    @Test
    fun `valid Google ID token selection succeeds and is not cancelled`() {
        val result = PrayFirstGoogleAuthProtocol.processGoogleIdToken("  header.payload.signature  ")
        assertTrue(result is PrayFirstGoogleAuthResult.Success)
        assertEquals("header.payload.signature", (result as PrayFirstGoogleAuthResult.Success).idToken)
    }

    @Test
    fun `missing or blank Google ID token produces explicit error rather than cancellation`() {
        val blankResult = PrayFirstGoogleAuthProtocol.processGoogleIdToken("   ")
        assertTrue(blankResult is PrayFirstGoogleAuthResult.Error)
        assertEquals("empty_id_token", (blankResult as PrayFirstGoogleAuthResult.Error).code)

        val nullResult = PrayFirstGoogleAuthProtocol.processGoogleIdToken(null)
        assertTrue(nullResult is PrayFirstGoogleAuthResult.Error)
        assertEquals("empty_id_token", (nullResult as PrayFirstGoogleAuthResult.Error).code)
    }

    @Test
    fun `missing credential and interrupted credential errors are distinct from cancellation`() {
        val noCred = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "NoCredentialException",
            rawMessage = "No credentials available",
            errorType = "android.credentials.GetCredentialException.TYPE_NO_CREDENTIAL"
        )
        assertTrue(noCred is PrayFirstGoogleAuthResult.Error)
        assertEquals("no_credential", (noCred as PrayFirstGoogleAuthResult.Error).code)

        val interrupted = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialInterruptedException",
            rawMessage = "activity is cancelled by the user.",
            errorType = "android.credentials.GetCredentialException.TYPE_INTERRUPTED"
        )
        assertTrue(interrupted is PrayFirstGoogleAuthResult.Error)
        assertEquals("credential_interrupted", (interrupted as PrayFirstGoogleAuthResult.Error).code)

        val unknownBlank = PrayFirstGoogleAuthProtocol.mapCredentialFailure(
            exceptionClass = "GetCredentialUnknownException",
            rawMessage = "",
            errorType = "android.credentials.GetCredentialException.TYPE_UNKNOWN"
        )
        assertTrue(unknownBlank is PrayFirstGoogleAuthResult.Error)
        assertEquals("native_auth_error", (unknownBlank as PrayFirstGoogleAuthResult.Error).code)
    }

    @Test
    fun `native auth manager guarantees callback is never processed twice per attempt`() {
        val manager = PrayFirstGoogleAuthManager()
        val received = mutableListOf<PrayFirstGoogleAuthResult>()
        manager.runSingleDeliveryGuardTest(
            first = PrayFirstGoogleAuthResult.Success("token-first"),
            second = PrayFirstGoogleAuthResult.Cancelled("Google Sign-In was cancelled.")
        ) { result ->
            received.add(result)
        }
        assertEquals(1, received.size)
        assertTrue(received[0] is PrayFirstGoogleAuthResult.Success)
        assertEquals("token-first", (received[0] as PrayFirstGoogleAuthResult.Success).idToken)
    }

    @Test
    fun `auth result serialization outputs structured JSON for WebView callback`() {
        val jsonStr = PrayFirstGoogleAuthProtocol.serializeResultToJson(
            PrayFirstGoogleAuthResult.Success("sample.jwt.token")
        )
        val parsed = JSONObject(jsonStr)
        assertEquals("success", parsed.getString("status"))
        assertEquals("sample.jwt.token", parsed.getString("idToken"))
    }
}
