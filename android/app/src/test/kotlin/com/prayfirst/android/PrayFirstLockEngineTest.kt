package com.prayfirst.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class PrayFirstLockEngineTest {

    private val schedulePayloadJson = """
        {
          "enabled": true,
          "protectedPackages": [
            "com.google.android.youtube",
            "com.instagram.android"
          ],
          "lockStyle": "standard",
          "gracePeriodMinutes": 2,
          "scheduleDateKey": "2026-12-01",
          "timezone": "Asia/Karachi",
          "activePrayerKey": "maghrib",
          "lockEndsAtIso": "2026-12-01T12:55:00Z",
          "windows": [
            {
              "key": "fajr",
              "name": "Fajr",
              "startIso": "2026-12-01T00:40:00Z",
              "endIso": "2026-12-01T01:10:00Z",
              "completed": true
            },
            {
              "key": "maghrib",
              "name": "Maghrib",
              "startIso": "2026-12-01T12:35:00Z",
              "endIso": "2026-12-01T12:55:00Z",
              "completed": false
            }
          ]
        }
    """.trimIndent()

    @Test
    fun `installed app discovery JSON serialization preserves launchable metadata`() {
        val apps = listOf(
            InstalledAppInfo(
                id = "com.google.android.youtube",
                packageName = "com.google.android.youtube",
                name = "YouTube",
                category = "Video",
                iconRef = "android.resource://com.google.android.youtube/2131230800",
                launchable = true
            ),
            InstalledAppInfo(
                id = "com.instagram.android",
                packageName = "com.instagram.android",
                name = "Instagram",
                category = "Social",
                iconRef = null,
                launchable = true
            )
        )
        val json = PrayFirstJsonCodec.installedAppsToJson(apps)
        assertTrue(json.contains("\"packageName\":\"com.google.android.youtube\""))
        assertTrue(json.contains("\"appName\":\"YouTube\""))
        assertTrue(json.contains("\"launchable\":true"))
    }

    @Test
    fun `selected package matching detects unavailable uninstalled packages`() {
        val controller = PrayFirstLockController()
        assertTrue(controller.syncFromJson(schedulePayloadJson))
        val unavailable = controller.computeUnavailableSelectedPackages(
            setOf("com.google.android.youtube")
        )
        assertEquals(listOf("com.instagram.android"), unavailable)
    }

    @Test
    fun `protected foreground app triggers active Salah Lock while settings and self remain allowed`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)
        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()

        val protectedEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringMaghrib,
            hasRequiredPermissions = true
        )
        assertTrue(protectedEval.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, protectedEval.outcome)
        assertEquals("maghrib", protectedEval.activeWindow?.key)

        val settingsEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.android.settings",
            nowMs = duringMaghrib,
            hasRequiredPermissions = true
        )
        assertFalse(settingsEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_SYSTEM_SAFE, settingsEval.outcome)

        val selfEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.prayfirst.android",
            nowMs = duringMaghrib,
            hasRequiredPermissions = true
        )
        assertFalse(selfEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_SYSTEM_SAFE, selfEval.outcome)
    }

    @Test
    fun `non protected foreground app is allowed during active Salah Lock`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)
        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()

        val eval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.whatsapp",
            nowMs = duringMaghrib,
            hasRequiredPermissions = true
        )
        assertFalse(eval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_UNPROTECTED_APP, eval.outcome)
    }

    @Test
    fun `inactive window and completed Salah both keep protected apps unlocked`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val beforeMaghrib = Instant.parse("2026-12-01T12:20:00Z").toEpochMilli()
        val inactiveEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = beforeMaghrib,
            hasRequiredPermissions = true
        )
        assertFalse(inactiveEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_NO_ACTIVE_WINDOW, inactiveEval.outcome)

        val duringFajrCompleted = Instant.parse("2026-12-01T00:50:00Z").toEpochMilli()
        val completedFajrEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringFajrCompleted,
            hasRequiredPermissions = true
        )
        assertFalse(completedFajrEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_PRAYER_COMPLETED, completedFajrEval.outcome)

        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        val completionEvent = controller.markPrayerCompleted("maghrib", "2026-12-01", "Maghrib", duringMaghrib)
        assertEquals("maghrib", completionEvent.prayerKey)

        val afterCompletionEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringMaghrib + 5_000L,
            hasRequiredPermissions = true
        )
        assertFalse(afterCompletionEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_PRAYER_COMPLETED, afterCompletionEval.outcome)
    }

    @Test
    fun `missing permissions fail safely without locking or crashing`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)
        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()

        val eval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringMaghrib,
            hasRequiredPermissions = false
        )
        assertFalse(eval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_MISSING_PERMISSIONS, eval.outcome)
    }

    @Test
    fun `permission revocation service stopped and time jump serialize clearly in NativeHealthSnapshot`() {
        val health = NativeHealthSnapshot(
            androidHostAvailable = true,
            bridgeConnected = true,
            protectionServiceRunning = false,
            scheduleSynchronized = true,
            scheduleDateKey = "2026-12-01",
            lastHeartbeatMs = 1796128800000L,
            missingPermissions = listOf("usage_stats"),
            revokedPermissions = listOf("usage_stats"),
            unavailableAppIds = listOf("com.instagram.android"),
            batteryOptimizationExempt = false,
            deviceTimeJumpDetected = true,
            activePrayerKey = null,
            activePrayerName = null
        )
        val json = PrayFirstJsonCodec.healthToJson(health)
        assertTrue(json.contains("\"protectionServiceRunning\":false"))
        assertTrue(json.contains("\"revokedPermissions\":[\"usage_stats\"]"))
        assertTrue(json.contains("\"deviceTimeJumpDetected\":true"))
        assertTrue(json.contains("\"batteryOptimizationExempt\":false"))
    }

    @Test
    fun `midnight rollover reboot recovery and timezone schedule updates recompute next transition`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val afterMaghribBeforeMidnight = Instant.parse("2026-12-01T18:59:00Z").toEpochMilli()
        assertNull(controller.findNextScheduledTransitionMs(afterMaghribBeforeMidnight))
        assertNull(controller.activeLockWindow(afterMaghribBeforeMidnight))

        // Simulate reboot before Maghrib -> next scheduled transition is Maghrib start
        val rebootMorning = Instant.parse("2026-12-01T08:00:00Z").toEpochMilli()
        assertEquals(
            Instant.parse("2026-12-01T12:35:00Z").toEpochMilli(),
            controller.findNextScheduledTransitionMs(rebootMorning)
        )

        // Simulate midnight rollover / timezone update schedule push from web layer
        val nyRolloverJson = """
            {
              "enabled": true,
              "protectedPackages": ["com.google.android.youtube"],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "2026-12-02",
              "timezone": "America/New_York",
              "windows": [
                {
                  "key": "fajr",
                  "name": "Fajr",
                  "startIso": "2026-12-02T10:35:00Z",
                  "endIso": "2026-12-02T11:05:00Z",
                  "completed": false
                }
              ]
            }
        """.trimIndent()
        assertTrue(controller.syncFromJson(nyRolloverJson))
        assertEquals("America/New_York", controller.getSchedule()?.timezone)
        assertNotNull(controller.activeLockWindow(Instant.parse("2026-12-02T10:40:00Z").toEpochMilli()))
    }

    @Test
    fun `malformed schedule payloads and malformed package lists are safely ignored`() {
        val controller = PrayFirstLockController()
        assertFalse(controller.syncFromJson(null))
        assertFalse(controller.syncFromJson(""))
        assertFalse(controller.syncFromJson("{bad json"))
        assertFalse(controller.syncFromJson("[]"))
        assertFalse(controller.syncFromJson("""{"enabled":true}"""))

        assertNull(PrayFirstJsonCodec.parseProtectedPackagesJson(null))
        assertNull(PrayFirstJsonCodec.parseProtectedPackagesJson("{\"not\":\"an_array\"}"))

        val sanitized = PrayFirstJsonCodec.parseProtectedPackagesJson(
            """["com.google.android.youtube", "", "   ", 123, null, "bad\npackage", "com.google.android.youtube"]"""
        )
        assertEquals(setOf("com.google.android.youtube"), sanitized)

        // Schedule with invalid window timestamps skips invalid windows without crashing
        val partialBadWindows = """
            {
              "enabled": true,
              "protectedPackages": ["com.google.android.youtube"],
              "scheduleDateKey": "2026-12-01",
              "windows": [
                {"key": "unknown", "startIso": "2026-12-01T10:00:00Z", "endIso": "2026-12-01T10:30:00Z"},
                {"key": "fajr", "startIso": "not-a-date", "endIso": "2026-12-01T06:00:00Z"},
                {"key": "dhuhr", "startIso": "2026-12-01T12:30:00Z", "endIso": "2026-12-01T12:00:00Z"},
                {"key": "asr", "name": "Asr", "startIso": "2026-12-01T11:00:00Z", "endIso": "2026-12-01T11:25:00Z"}
              ]
            }
        """.trimIndent()
        assertTrue(controller.syncFromJson(partialBadWindows))
        assertEquals(1, controller.getSchedule()?.windows?.size)
        assertEquals("asr", controller.getSchedule()?.windows?.first()?.key)
    }

    @Test
    fun `bundled web asset resolver maps entry routes MIME types and blocks traversal`() {
        assertEquals("web/index.html", PrayFirstWebAssets.resolveAssetPath("/"))
        assertEquals("web/index.html", PrayFirstWebAssets.resolveAssetPath(""))
        assertEquals("web/index.html", PrayFirstWebAssets.resolveAssetPath("/index.html?from=native#top"))
        assertEquals("web/assets/index-abc.js", PrayFirstWebAssets.resolveAssetPath("/assets/index-abc.js"))
        assertNull(PrayFirstWebAssets.resolveAssetPath("/../secret.txt"))

        assertEquals("text/html", PrayFirstWebAssets.mimeTypeForPath("web/index.html"))
        assertEquals("application/javascript", PrayFirstWebAssets.mimeTypeForPath("web/assets/index-abc.js"))
        assertEquals("text/css", PrayFirstWebAssets.mimeTypeForPath("web/assets/index-abc.css"))
        assertEquals("utf-8", PrayFirstWebAssets.encodingForMime("application/javascript"))
    }

    @Test
    fun `web schedule resync uncompletes previously completed prayer unless pending native completion exists`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)
        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()

        // User completes Maghrib natively -> unlocked
        controller.markPrayerCompleted("maghrib", "2026-12-01", "Maghrib", duringMaghrib)
        assertFalse(
            controller.evaluateForegroundPackage(
                foregroundPackage = "com.google.android.youtube",
                nowMs = duringMaghrib + 1_000L,
                hasRequiredPermissions = true
            ).shouldLock
        )

        // While native completion is still pending acknowledgement, a stale web sync must NOT re-lock
        controller.syncFromJson(schedulePayloadJson, pendingCompletionKeys = setOf("2026-12-01_maghrib"))
        assertFalse(
            controller.evaluateForegroundPackage(
                foregroundPackage = "com.google.android.youtube",
                nowMs = duringMaghrib + 2_000L,
                hasRequiredPermissions = true
            ).shouldLock
        )

        // Once acknowledged (no pending completion), web sync with completed=false re-enables lock
        controller.syncFromJson(schedulePayloadJson, pendingCompletionKeys = emptySet())
        val reLocked = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringMaghrib + 3_000L,
            hasRequiredPermissions = true
        )
        assertTrue(reLocked.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, reLocked.outcome)
    }

    @Test
    fun `debug simulated clock aligns effective time and restores real time cleanly`() {
        PrayFirstProtectionRuntime.setDebugSimulatedClock(false, 0L, 0L)
        assertFalse(PrayFirstProtectionRuntime.isDebugSimulatedClockActive())
        assertEquals(1_700_000_000_000L, PrayFirstProtectionRuntime.effectiveNowMs(1_700_000_000_000L))

        val baseSim = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        val baseReal = 1_700_000_000_000L
        PrayFirstProtectionRuntime.setDebugSimulatedClock(true, baseSim, baseReal)
        assertTrue(PrayFirstProtectionRuntime.isDebugSimulatedClockActive())
        assertEquals(baseSim + 5_000L, PrayFirstProtectionRuntime.effectiveNowMs(baseReal + 5_000L))

        PrayFirstProtectionRuntime.setDebugSimulatedClock(false, 0L, 0L)
        assertFalse(PrayFirstProtectionRuntime.isDebugSimulatedClockActive())
        assertEquals(baseReal + 10_000L, PrayFirstProtectionRuntime.effectiveNowMs(baseReal + 10_000L))
    }

    private fun buildFullDayJson(
        dateKey: String = "2026-12-01",
        asrCompleted: Boolean = false
    ): String {
        return """
            {
              "enabled": true,
              "protectedPackages": [
                "com.google.android.youtube",
                "com.instagram.android"
              ],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "$dateKey",
              "timezone": "Asia/Karachi",
              "windows": [
                {
                  "key": "asr",
                  "name": "Asr",
                  "startIso": "2026-12-01T11:06:00Z",
                  "endIso": "2026-12-01T11:31:00Z",
                  "completed": $asrCompleted
                },
                {
                  "key": "maghrib",
                  "name": "Maghrib",
                  "startIso": "2026-12-01T12:42:00Z",
                  "endIso": "2026-12-01T13:02:00Z",
                  "completed": false
                },
                {
                  "key": "isha",
                  "name": "Isha",
                  "startIso": "2026-12-01T14:03:00Z",
                  "endIso": "2026-12-01T14:33:00Z",
                  "completed": false
                }
              ]
            }
        """.trimIndent()
    }

    @Test
    fun `active prayer lock persists past window end and unlocks only after I Prayed`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        // 1. Asr starts at 4:06 PM PKT (11:06 UTC) -> selected apps locked & pending state persisted
        val asrStartMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        val atStart = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = asrStartMs,
            hasRequiredPermissions = true
        )
        assertTrue(atStart.shouldLock)
        assertEquals("asr", atStart.activeWindow?.key)
        assertNotNull(controller.getPendingLock())

        // 2. Asr window ends at 4:31 PM PKT -> check at 5:00 PM PKT -> STILL locked
        val afterAsrWindowMs = Instant.parse("2026-12-01T12:00:00Z").toEpochMilli()
        val afterWindowEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = afterAsrWindowMs,
            hasRequiredPermissions = true
        )
        assertTrue(afterWindowEval.shouldLock)
        assertEquals("asr", afterWindowEval.activeWindow?.key)

        // 3. 6 hours later (10:10 PM PKT / 17:10 UTC) -> Maghrib & Isha already passed -> STILL locked on earliest unresolved Asr
        val sixHoursLaterMs = Instant.parse("2026-12-01T17:10:00Z").toEpochMilli()
        val sixHoursEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = sixHoursLaterMs,
            hasRequiredPermissions = true
        )
        assertTrue(sixHoursEval.shouldLock)
        assertEquals("asr", sixHoursEval.activeWindow?.key)

        // Allowlist safety remains intact even while overdue lock is active
        assertFalse(
            controller.evaluateForegroundPackage("com.android.settings", sixHoursLaterMs, true).shouldLock
        )
        assertFalse(
            controller.evaluateForegroundPackage("com.prayfirst.android", sixHoursLaterMs, true).shouldLock
        )

        // 4. User taps I Prayed -> Asr transitions PENDING -> COMPLETED -> apps unlock and stay unlocked
        val event = controller.markPrayerCompleted("asr", "2026-12-01", "Asr", sixHoursLaterMs)
        assertEquals("asr", event.prayerKey)
        assertNull(controller.getPendingLock())
        assertNull(controller.activeLockWindow(sixHoursLaterMs))

        val afterPrayedEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = sixHoursLaterMs + 2_000L,
            hasRequiredPermissions = true
        )
        assertFalse(afterPrayedEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_NO_ACTIVE_WINDOW, afterPrayedEval.outcome)

        // Completed prayer does not relock when completed schedule refreshes
        controller.syncFromJson(buildFullDayJson(asrCompleted = true))
        assertFalse(
            controller.evaluateForegroundPackage(
                foregroundPackage = "com.google.android.youtube",
                nowMs = sixHoursLaterMs + 5_000L,
                hasRequiredPermissions = true
            ).shouldLock
        )
    }

    @Test
    fun `process restart and six hour power off reboot restore earliest unresolved pending lock`() {
        // Device armed before Asr, pending lock saved to persistent JSON
        val controllerBeforeShutdown = PrayFirstLockController()
        controllerBeforeShutdown.syncFromJson(buildFullDayJson())
        val asrStartMs = Instant.parse("2026-12-01T11:08:00Z").toEpochMilli()
        val persistedLock = controllerBeforeShutdown.ensurePendingLockForTime(asrStartMs)
        assertNotNull(persistedLock)
        val serializedLock = PrayFirstJsonCodec.pendingPrayerLockToJson(persistedLock!!)

        // Simulate fresh Android process / reboot 6 hours later
        val controllerAfterReboot = PrayFirstLockController()
        val restoredLock = PrayFirstJsonCodec.parsePendingPrayerLockJson(serializedLock)
        controllerAfterReboot.restorePendingLock(restoredLock)
        controllerAfterReboot.syncFromJson(buildFullDayJson())

        val sixHoursLaterMs = Instant.parse("2026-12-01T17:10:00Z").toEpochMilli()
        val rebootEval = controllerAfterReboot.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = sixHoursLaterMs,
            hasRequiredPermissions = true
        )
        assertTrue(rebootEval.shouldLock)
        assertEquals("asr", rebootEval.activeWindow?.key)
        assertEquals("2026-12-01", controllerAfterReboot.getPendingLock()?.dateKey)

        // Also verify health JSON includes activePendingLock
        val healthJson = PrayFirstJsonCodec.healthToJson(
            NativeHealthSnapshot(
                androidHostAvailable = true,
                bridgeConnected = true,
                protectionServiceRunning = true,
                scheduleSynchronized = true,
                scheduleDateKey = "2026-12-01",
                lastHeartbeatMs = sixHoursLaterMs,
                missingPermissions = emptyList(),
                revokedPermissions = emptyList(),
                unavailableAppIds = emptyList(),
                batteryOptimizationExempt = true,
                deviceTimeJumpDetected = false,
                activePrayerKey = "asr",
                activePrayerName = "Asr",
                pendingLock = controllerAfterReboot.getPendingLock()
            )
        )
        assertTrue(healthJson.contains("\"activePendingLock\":{"))
        assertTrue(healthJson.contains("\"prayerKey\":\"asr\""))
    }

    @Test
    fun `reboot heartbeat reconciliation catches missed prayer when phone powered off before window tick`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        // Phone was powered off at 4:00 PM PKT (just before Asr at 4:06 PM)
        val lastHeartbeatBeforeShutdown = Instant.parse("2026-12-01T11:00:00Z").toEpochMilli()
        // Phone turned back on 6 hours later at 10:10 PM PKT (after Asr, Maghrib, and Isha windows passed)
        val rebootNowMs = Instant.parse("2026-12-01T17:10:00Z").toEpochMilli()

        val reconciled = controller.reconcileMissedWindowsSinceLastHeartbeat(
            lastAliveMs = lastHeartbeatBeforeShutdown,
            nowMs = rebootNowMs
        )
        assertNotNull(reconciled)
        // Deterministic policy: single earliest unresolved prayer (Asr), never stacked multiple locks
        assertEquals("asr", reconciled?.prayerKey)
        assertEquals("Asr", reconciled?.prayerName)

        val eval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = rebootNowMs,
            hasRequiredPermissions = true
        )
        assertTrue(eval.shouldLock)
        assertEquals("asr", eval.activeWindow?.key)
    }

    @Test
    fun `cross midnight schedule refresh keeps prior day pending lock and stamps completion on original dateKey`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson(dateKey = "2026-12-01"))
        val asrStartMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        assertNotNull(controller.ensurePendingLockForTime(asrStartMs))

        // Next day's schedule arrives after midnight
        val dec2Schedule = """
            {
              "enabled": true,
              "protectedPackages": ["com.google.android.youtube", "com.instagram.android"],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "2026-12-02",
              "timezone": "Asia/Karachi",
              "windows": [
                {
                  "key": "fajr",
                  "name": "Fajr",
                  "startIso": "2026-12-02T00:40:00Z",
                  "endIso": "2026-12-02T01:10:00Z",
                  "completed": false
                }
              ]
            }
        """.trimIndent()
        controller.syncFromJson(dec2Schedule)

        // Prior-day uncompleted Asr still locks at 2:00 AM PKT (Dec 1 21:00 UTC)
        val nightMs = Instant.parse("2026-12-01T21:00:00Z").toEpochMilli()
        val nightEval = controller.evaluateForegroundPackage("com.google.android.youtube", nightMs, true)
        assertTrue(nightEval.shouldLock)
        assertEquals("asr", nightEval.activeWindow?.key)
        assertEquals("2026-12-01", controller.getPendingLock()?.dateKey)

        // Completing without explicit dateKey resolves from pending lock's original dateKey
        val completedEvent = controller.markPrayerCompleted("asr", "", "Asr", nightMs)
        assertEquals("2026-12-01", completedEvent.dateKey)
        assertNull(controller.getPendingLock())
        assertFalse(controller.evaluateForegroundPackage("com.google.android.youtube", nightMs + 1000L, true).shouldLock)
    }

    @Test
    fun `pressing Back from lock overlay does not bypass lock when protected app reopens from Home`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val simNow = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        val realBackMs = 1_700_000_010_000L

        // 1. Protected app opens -> lock overlay triggered
        val initialLock = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = simNow,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = realBackMs - 2_000L,
            realNowMs = realBackMs
        )
        assertTrue(initialLock.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, initialLock.outcome)

        // 2. User presses Back on PrayFirst overlay -> navigates toward Android Home
        controller.markReturningHomeFromOverlay("com.google.android.youtube", realBackMs)

        // Brief pre-Home tick with stale pre-Back event does not re-pop over Home transition
        val transientTick = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = simNow + 100L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = realBackMs - 2_000L,
            realNowMs = realBackMs + 100L
        )
        assertFalse(transientTick.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_TRANSIENT_HOME_RETURN, transientTick.outcome)

        // 3. Home Launcher becomes foreground
        val homeEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.apps.nexuslauncher",
            nowMs = simNow + 250L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = realBackMs + 220L,
            realNowMs = realBackMs + 250L
        )
        assertFalse(homeEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_UNPROTECTED_APP, homeEval.outcome)

        // 4. User reopens the SAME blocked app from Home -> MUST lock again immediately (even inside old 2m grace window)
        val reopenImmediate = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = simNow + 500L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = realBackMs + 480L,
            realNowMs = realBackMs + 500L
        )
        assertTrue(reopenImmediate.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, reopenImmediate.outcome)
        assertEquals("maghrib", reopenImmediate.activeWindow?.key)

        // 5. Repeat Back -> fast reopen even before Launcher event arrives (detected via fresh resume timestamp OR 1.2s timeout)
        val secondBackMs = realBackMs + 1_000L
        controller.markReturningHomeFromOverlay("com.google.android.youtube", secondBackMs)
        val freshReopen = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = simNow + 1_300L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = secondBackMs + 250L,
            realNowMs = secondBackMs + 300L
        )
        assertTrue(freshReopen.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, freshReopen.outcome)

        val thirdBackMs = realBackMs + 2_000L
        controller.markReturningHomeFromOverlay("com.google.android.youtube", thirdBackMs)
        val timeoutRelock = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = simNow + 3_500L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = null,
            realNowMs = thirdBackMs + 1_500L
        )
        assertTrue(timeoutRelock.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, timeoutRelock.outcome)
    }

    @Test
    fun `pressing Back does not complete the prayer or clear active pending lock`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        assertTrue(
            controller.evaluateForegroundPackage(
                foregroundPackage = "com.instagram.android",
                nowMs = duringMaghrib,
                hasRequiredPermissions = true
            ).shouldLock
        )

        controller.markReturningHomeFromOverlay("com.instagram.android", duringMaghrib + 500L)

        // Pending lock remains active and Maghrib stays incomplete
        val pending = controller.getPendingLock()
        assertNotNull(pending)
        assertEquals("maghrib", pending?.prayerKey)
        val maghribWindow = controller.getSchedule()?.windows?.firstOrNull { it.key == "maghrib" }
        assertNotNull(maghribWindow)
        assertFalse(maghribWindow!!.completed)
        assertNotNull(controller.activeLockWindow(duringMaghrib + 2_000L))
    }

    @Test
    fun `I Prayed after Back press still completes prayer and unlocks protected apps`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        assertTrue(
            controller.evaluateForegroundPackage("com.google.android.youtube", duringMaghrib, true).shouldLock
        )

        // Back -> Home -> Reopen YouTube -> still locked
        controller.markReturningHomeFromOverlay("com.google.android.youtube", duringMaghrib + 500L)
        controller.evaluateForegroundPackage("com.google.android.apps.nexuslauncher", duringMaghrib + 800L, true)
        assertTrue(
            controller.evaluateForegroundPackage("com.google.android.youtube", duringMaghrib + 1_200L, true).shouldLock
        )

        // User taps I Prayed -> unlocks and stays unlocked
        val event = controller.markPrayerCompleted("maghrib", "2026-12-01", "Maghrib", duringMaghrib + 1_500L)
        assertEquals("maghrib", event.prayerKey)
        assertNull(controller.getPendingLock())

        val afterCompletion = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = duringMaghrib + 2_000L,
            hasRequiredPermissions = true
        )
        assertFalse(afterCompletion.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_PRAYER_COMPLETED, afterCompletion.outcome)
    }

    @Test
    fun `unprotected apps and system allowlisted apps remain unaffected before and after Back press`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val duringMaghrib = Instant.parse("2026-12-01T12:40:00Z").toEpochMilli()
        assertTrue(
            controller.evaluateForegroundPackage("com.google.android.youtube", duringMaghrib, true).shouldLock
        )
        controller.markReturningHomeFromOverlay("com.google.android.youtube", duringMaghrib + 200L)

        // Unprotected app (WhatsApp), Settings, and PrayFirst itself must stay allowed
        val whatsappEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.whatsapp",
            nowMs = duringMaghrib + 500L,
            hasRequiredPermissions = true
        )
        assertFalse(whatsappEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_UNPROTECTED_APP, whatsappEval.outcome)

        val settingsEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.android.settings",
            nowMs = duringMaghrib + 700L,
            hasRequiredPermissions = true
        )
        assertFalse(settingsEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_SYSTEM_SAFE, settingsEval.outcome)

        val selfEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.prayfirst.android",
            nowMs = duringMaghrib + 900L,
            hasRequiredPermissions = true
        )
        assertFalse(selfEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_SYSTEM_SAFE, selfEval.outcome)
    }

    @Test
    fun `overdue persistent lock still blocks Back Home reopen bypass until I Prayed`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        // Asr enters at 4:06 PM PKT
        val asrStartMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        assertNotNull(controller.ensurePendingLockForTime(asrStartMs))

        // Six hours later (10:10 PM PKT) Asr is still pending/overdue
        val sixHoursLaterMs = Instant.parse("2026-12-01T17:10:00Z").toEpochMilli()
        val lockedEval = controller.evaluateForegroundPackage("com.google.android.youtube", sixHoursLaterMs, true)
        assertTrue(lockedEval.shouldLock)
        assertEquals("asr", lockedEval.activeWindow?.key)

        // Back -> Home -> Reopen YouTube -> still locked on overdue Asr
        controller.markReturningHomeFromOverlay("com.google.android.youtube", sixHoursLaterMs + 100L)
        controller.evaluateForegroundPackage("com.google.android.apps.nexuslauncher", sixHoursLaterMs + 400L, true)
        val reopenedOverdue = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = sixHoursLaterMs + 800L,
            hasRequiredPermissions = true
        )
        assertTrue(reopenedOverdue.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, reopenedOverdue.outcome)
        assertEquals("asr", reopenedOverdue.activeWindow?.key)

        // Only I Prayed clears overdue pending lock
        controller.markPrayerCompleted("asr", "2026-12-01", "Asr", sixHoursLaterMs + 1_200L)
        assertFalse(
            controller.evaluateForegroundPackage("com.google.android.youtube", sixHoursLaterMs + 1_500L, true).shouldLock
        )
    }

    @Test
    fun `prayer-boundary monitoring transitions from idle to active lead and clamps to exact prayer start`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(schedulePayloadJson)

        val maghribStartMs = Instant.parse("2026-12-01T12:35:00Z").toEpochMilli()

        // 1. Far from prayer (60s before Maghrib): uses 3500ms idle interval
        assertEquals(
            PrayFirstLockController.DEFAULT_IDLE_POLL_MS,
            controller.computeNextMonitorDelayMs(maghribStartMs - 60_000L, isInteractive = true)
        )

        // 2. Inside 15s pre-boundary lead window (10s before Maghrib): switches to 500ms active monitoring
        assertEquals(
            PrayFirstLockController.DEFAULT_ACTIVE_POLL_MS,
            controller.computeNextMonitorDelayMs(maghribStartMs - 10_000L, isInteractive = true)
        )

        // 3. Final tick before boundary (320ms before Maghrib): clamps sleep to exact 320ms so it fires at T+0ms
        assertEquals(
            320L,
            controller.computeNextMonitorDelayMs(maghribStartMs - 320L, isInteractive = true)
        )

        // 4. Screen off pauses polling completely (returns null) to avoid background CPU burn
        assertNull(controller.computeNextMonitorDelayMs(maghribStartMs - 320L, isInteractive = false))

        // 5. At the exact millisecond Maghrib starts while YouTube is already open -> immediate LOCK_REQUIRED
        val atBoundaryEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = maghribStartMs,
            hasRequiredPermissions = true
        )
        assertTrue(atBoundaryEval.shouldLock)
        assertEquals(LockSource.SALAH, atBoundaryEval.lockSource)
        assertEquals("maghrib", atBoundaryEval.activeWindow?.key)

        // Active window keeps 500ms responsive polling while screen is on
        assertEquals(
            PrayFirstLockController.DEFAULT_ACTIVE_POLL_MS,
            controller.computeNextMonitorDelayMs(maghribStartMs, isInteractive = true)
        )
    }

    @Test
    fun `boundary planner skips already-resolved prayers and handles YouTube, Instagram, and TikTok interruption`() {
        val multiAppJson = """
            {
              "enabled": true,
              "protectedPackages": [
                "com.google.android.youtube",
                "com.instagram.android",
                "com.zhiliaoapp.musically"
              ],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "2026-12-01",
              "timezone": "Asia/Karachi",
              "windows": [
                {
                  "key": "asr",
                  "name": "Asr",
                  "startIso": "2026-12-01T11:06:00Z",
                  "endIso": "2026-12-01T11:31:00Z",
                  "completed": true
                },
                {
                  "key": "maghrib",
                  "name": "Maghrib",
                  "startIso": "2026-12-01T12:42:00Z",
                  "endIso": "2026-12-01T13:02:00Z",
                  "completed": false
                },
                {
                  "key": "isha",
                  "name": "Isha",
                  "startIso": "2026-12-01T14:03:00Z",
                  "endIso": "2026-12-01T14:33:00Z",
                  "completed": false
                }
              ]
            }
        """.trimIndent()

        val controller = PrayFirstLockController()
        assertTrue(controller.syncFromJson(multiAppJson))

        val beforeAsrMs = Instant.parse("2026-12-01T11:05:55Z").toEpochMilli()
        val maghribStartMs = Instant.parse("2026-12-01T12:42:00Z").toEpochMilli()
        val ishaStartMs = Instant.parse("2026-12-01T14:03:00Z").toEpochMilli()

        // Asr is already completed -> planner targets Maghrib, staying in idle poll right before Asr
        assertEquals(maghribStartMs, controller.findNextUnresolvedWindowStartMs(beforeAsrMs))
        assertEquals(
            PrayFirstLockController.DEFAULT_IDLE_POLL_MS,
            controller.computeNextMonitorDelayMs(beforeAsrMs, isInteractive = true)
        )

        // Exact Maghrib start interrupts YouTube, Instagram, and TikTok immediately
        for (pkg in listOf("com.google.android.youtube", "com.instagram.android", "com.zhiliaoapp.musically")) {
            val eval = controller.evaluateForegroundPackage(pkg, maghribStartMs, hasRequiredPermissions = true)
            assertTrue("Expected immediate lock for $pkg", eval.shouldLock)
            assertEquals(LockSource.SALAH, eval.lockSource)
            assertEquals("maghrib", eval.activeWindow?.key)
        }

        // Resolving Maghrib via I Didn't Pray unlocks apps and advances planner to Isha
        controller.markPrayerMissed("maghrib", "2026-12-01", "Maghrib", maghribStartMs + 21 * 60_000L)
        assertFalse(
            controller.evaluateForegroundPackage("com.zhiliaoapp.musically", maghribStartMs + 22 * 60_000L, true).shouldLock
        )
        assertEquals(ishaStartMs, controller.findNextUnresolvedWindowStartMs(maghribStartMs + 22 * 60_000L))
        assertEquals(
            PrayFirstLockController.DEFAULT_IDLE_POLL_MS,
            controller.computeNextMonitorDelayMs(maghribStartMs + 22 * 60_000L, isInteractive = true)
        )
    }

    @Test
    fun `multi-day synced windows trigger Day 2 prayers across midnight and stamp per-window dateKey`() {
        val multiDayJson = """
            {
              "enabled": true,
              "protectedPackages": [
                "com.instagram.android",
                "com.google.android.youtube"
              ],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "2026-12-01",
              "timezone": "Asia/Karachi",
              "windows": [
                {
                  "key": "isha",
                  "name": "Isha",
                  "dateKey": "2026-12-01",
                  "startIso": "2026-12-01T14:03:00Z",
                  "endIso": "2026-12-01T14:33:00Z",
                  "completed": true
                },
                {
                  "key": "fajr",
                  "name": "Fajr",
                  "dateKey": "2026-12-02",
                  "startIso": "2026-12-02T00:40:00Z",
                  "endIso": "2026-12-02T01:10:00Z",
                  "completed": false
                },
                {
                  "key": "asr",
                  "name": "Asr",
                  "dateKey": "2026-12-02",
                  "startIso": "2026-12-02T11:07:00Z",
                  "endIso": "2026-12-02T11:32:00Z",
                  "completed": false
                }
              ]
            }
        """.trimIndent()

        val controller = PrayFirstLockController()
        assertTrue(controller.syncFromJson(multiDayJson))

        // After Isha on Day 1, scheduler finds Day 2 Fajr across midnight without needing app reopen
        val lateNightDay1Ms = Instant.parse("2026-12-01T18:30:00Z").toEpochMilli()
        val day2FajrStartMs = Instant.parse("2026-12-02T00:40:00Z").toEpochMilli()
        assertEquals(day2FajrStartMs, controller.findNextScheduledTransitionMs(lateNightDay1Ms))
        assertEquals(day2FajrStartMs, controller.findNextUnresolvedWindowStartMs(lateNightDay1Ms))

        // Round-trip serialization preserves per-window dateKey
        val roundTripJson = PrayFirstJsonCodec.scheduleToJson(controller.getSchedule()!!)
        assertTrue(roundTripJson.contains("\"dateKey\":\"2026-12-02\""))

        // User is watching Instagram Reels when Day 2 Fajr starts -> immediate Salah Lock with Day 2 dateKey
        val evalAtDay2Fajr = controller.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = day2FajrStartMs,
            hasRequiredPermissions = true
        )
        assertTrue(evalAtDay2Fajr.shouldLock)
        assertEquals("fajr", evalAtDay2Fajr.activeWindow?.key)
        assertEquals("2026-12-02", evalAtDay2Fajr.activeWindow?.dateKey)
        assertEquals("2026-12-02", controller.getPendingLock()?.dateKey)

        // Completing Day 2 Fajr stamps 2026-12-02 (not stale 2026-12-01 scheduleDateKey)
        val completionEvent = controller.markPrayerCompleted("fajr", "", "Fajr", day2FajrStartMs + 5_000L)
        assertEquals("2026-12-02", completionEvent.dateKey)
        assertNull(controller.getPendingLock())
    }

    @Test
    fun `transient system and IME packages are ignored so Instagram and YouTube remain detected`() {
        val deviceImes = setOf("com.google.android.inputmethod.latin", "com.sec.android.inputmethod")

        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("com.android.systemui", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("com.google.android.gms", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("com.google.android.gsf", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("android", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("com.google.android.inputmethod.latin", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage("com.samsung.android.honeyboard", deviceImes))
        assertTrue(ForegroundPackageFilter.isTransientNoisePackage(" ", deviceImes))

        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.instagram.android", deviceImes))
        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.google.android.youtube", deviceImes))
        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.zhiliaoapp.musically", deviceImes))
        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.android.vending", deviceImes))
        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.android.settings", deviceImes))
        assertFalse(ForegroundPackageFilter.isTransientNoisePackage("com.prayfirst.android", deviceImes))
    }
}
