package com.prayfirst.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class PrayFirstFocusModeTest {

    private val salahScheduleJson = """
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
          "windows": [
            {
              "key": "asr",
              "name": "Asr",
              "startIso": "2026-12-01T11:00:00Z",
              "endIso": "2026-12-01T11:30:00Z",
              "completed": false
            }
          ]
        }
    """.trimIndent()

    @Test
    fun `1_2_3_focus mode starts protects selected apps and allows unselected apps`() {
        val controller = PrayFirstLockController()
        val startWall = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val startElapsed = 1_000_000L

        val session = controller.startFocusSession(
            sessionId = "focus_1",
            category = "quran",
            durationMinutes = 25,
            protectedPackages = setOf("com.zhiliaoapp.musically", "com.prayfirst.android", "com.android.settings"),
            wallNowMs = startWall,
            elapsedNowMs = startElapsed,
            currentBootCount = 1
        )
        assertNotNull(session)
        // Own package & system settings must never be locked even if passed
        assertEquals(setOf("com.zhiliaoapp.musically"), session!!.protectedPackages)
        assertEquals(startWall + 25 * 60_000L, session.endWallMs)

        // Selected app is blocked with LockSource.FOCUS
        val blockedEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.zhiliaoapp.musically",
            nowMs = startWall + 60_000L,
            hasRequiredPermissions = true,
            realNowMs = startWall + 60_000L,
            elapsedNowMs = startElapsed + 60_000L,
            currentBootCount = 1
        )
        assertTrue(blockedEval.shouldLock)
        assertEquals(LockDecisionOutcome.LOCK_REQUIRED, blockedEval.outcome)
        assertEquals(LockSource.FOCUS, blockedEval.lockSource)
        assertEquals("focus_1", blockedEval.activeFocusSession?.sessionId)

        // Unselected app remains accessible
        val allowedEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.whatsapp",
            nowMs = startWall + 60_000L,
            hasRequiredPermissions = true,
            realNowMs = startWall + 60_000L,
            elapsedNowMs = startElapsed + 60_000L,
            currentBootCount = 1
        )
        assertFalse(allowedEval.shouldLock)
        assertEquals(LockDecisionOutcome.ALLOW_UNPROTECTED_APP, allowedEval.outcome)
    }

    @Test
    fun `4_5_13_continue focus and back home reopen never bypass active focus protection`() {
        val controller = PrayFirstLockController()
        val startWall = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val startElapsed = 500_000L

        controller.startFocusSession(
            sessionId = "focus_antibypass",
            category = "study",
            durationMinutes = 30,
            protectedPackages = setOf("com.google.android.youtube"),
            wallNowMs = startWall,
            elapsedNowMs = startElapsed,
            currentBootCount = 2
        )

        val t1 = startWall + 120_000L
        val e1 = startElapsed + 120_000L
        val firstBlock = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = t1,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = t1 - 50L,
            realNowMs = t1,
            elapsedNowMs = e1,
            currentBootCount = 2
        )
        assertTrue(firstBlock.shouldLock)
        assertEquals(LockSource.FOCUS, firstBlock.lockSource)

        // User taps Continue Focus or Android Back -> transient return home guard set; session still active with unchanged expiry
        controller.markReturningHomeFromOverlay("com.google.android.youtube", t1)
        val activeAfterContinue = controller.getActiveFocusSession(t1, e1, 2)
        assertNotNull(activeAfterContinue)
        assertEquals(startWall + 30 * 60_000L, activeAfterContinue!!.endWallMs)

        // Home launcher opens
        val launcherEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.apps.nexuslauncher",
            nowMs = t1 + 200L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = t1 + 180L,
            realNowMs = t1 + 200L,
            elapsedNowMs = e1 + 200L,
            currentBootCount = 2
        )
        assertFalse(launcherEval.shouldLock)

        // User reopens YouTube from Home / Recents / Notification shade -> immediately blocked again!
        val reopenEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = t1 + 400L,
            hasRequiredPermissions = true,
            foregroundEventTimestampMs = t1 + 380L,
            realNowMs = t1 + 400L,
            elapsedNowMs = e1 + 400L,
            currentBootCount = 2
        )
        assertTrue(reopenEval.shouldLock)
        assertEquals(LockSource.FOCUS, reopenEval.lockSource)
    }

    @Test
    fun `7_confirming finish focus unlocks apps early cleanly`() {
        val controller = PrayFirstLockController()
        val startWall = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val startElapsed = 200_000L

        controller.startFocusSession(
            sessionId = "focus_finish",
            category = "work",
            durationMinutes = 45,
            protectedPackages = setOf("com.instagram.android"),
            wallNowMs = startWall,
            elapsedNowMs = startElapsed,
            currentBootCount = 1
        )

        val finishWall = startWall + 10 * 60_000L
        val event = controller.finishFocusSession("focus_finish", "cancelled", finishWall)
        assertNotNull(event)
        assertEquals("cancelled", event?.status)
        assertNull(controller.getActiveFocusSession(finishWall, startElapsed + 10 * 60_000L, 1))

        val evalAfterFinish = controller.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = finishWall + 1_000L,
            hasRequiredPermissions = true,
            realNowMs = finishWall + 1_000L,
            elapsedNowMs = startElapsed + 10 * 60_000L + 1_000L,
            currentBootCount = 1
        )
        assertFalse(evalAfterFinish.shouldLock)
    }

    @Test
    fun `8_9_twenty five minute session expires automatically and unlocks apps`() {
        val controller = PrayFirstLockController()
        val startWall = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val startElapsed = 100_000L

        controller.startFocusSession(
            sessionId = "focus_25m",
            category = "quran",
            durationMinutes = 25,
            protectedPackages = setOf("com.google.android.youtube"),
            wallNowMs = startWall,
            elapsedNowMs = startElapsed,
            currentBootCount = 3
        )

        // At 4:24:59 PM (even if wall clock is shifted backward artificially, elapsed clock still protects)
        val beforeExpiryElapsed = startElapsed + 24 * 60_000L + 59_000L
        val stillLocked = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = startWall + 1_000L,
            hasRequiredPermissions = true,
            realNowMs = startWall + 1_000L,
            elapsedNowMs = beforeExpiryElapsed,
            currentBootCount = 3
        )
        assertTrue(stillLocked.shouldLock)
        assertEquals(LockSource.FOCUS, stillLocked.lockSource)

        // At 4:25:00 PM (elapsed = +25m) -> automatically expires & unlocks
        val atExpiryWall = startWall + 25 * 60_000L
        val atExpiryElapsed = startElapsed + 25 * 60_000L
        val afterExpiry = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = atExpiryWall,
            hasRequiredPermissions = true,
            realNowMs = atExpiryWall,
            elapsedNowMs = atExpiryElapsed,
            currentBootCount = 3
        )
        assertFalse(afterExpiry.shouldLock)
        assertNull(controller.getActiveFocusSession(atExpiryWall, atExpiryElapsed, 3))
    }

    @Test
    fun `10_11_12_process restart and reboot recovery restore unexpired or clear expired sessions safely`() {
        val startWall = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val startElapsed = 5_000_000L
        val original = FocusModeSession(
            sessionId = "focus_persist",
            category = "reading",
            durationMinutes = 60,
            protectedPackages = setOf("com.instagram.android"),
            startWallMs = startWall,
            endWallMs = startWall + 60 * 60_000L,
            startElapsedMs = startElapsed,
            endElapsedMs = startElapsed + 60 * 60_000L,
            bootCount = 10,
            active = true
        )
        val serialized = PrayFirstJsonCodec.focusSessionToJson(original)
        val deserialized = PrayFirstJsonCodec.parseFocusSessionJson(serialized)
        assertNotNull(deserialized)

        // 10. Process restart on same boot after 20 minutes -> restores exact remaining 40 minutes
        val controllerAfterProcessDeath = PrayFirstLockController()
        val expiredOnSameBoot = controllerAfterProcessDeath.restoreFocusSession(
            session = deserialized,
            wallNowMs = startWall + 20 * 60_000L,
            elapsedNowMs = startElapsed + 20 * 60_000L,
            currentBootCount = 10
        )
        assertNull(expiredOnSameBoot)
        val restored = controllerAfterProcessDeath.getActiveFocusSession(
            wallNowMs = startWall + 20 * 60_000L,
            elapsedNowMs = startElapsed + 20 * 60_000L,
            currentBootCount = 10
        )
        assertNotNull(restored)
        assertEquals(startWall + 60 * 60_000L, restored!!.endWallMs)
        assertEquals(40 * 60_000L, restored.remainingMs(startWall + 20 * 60_000L, startElapsed + 20 * 60_000L, 10))

        // 12a. Device reboots at +30m (before 60m expiry): bootCount=11, elapsed resets to 12_000L
        // Must rebase monotonic timer to ONLY remaining 30m (never extend to 60m!)
        val controllerAfterUnexpiredReboot = PrayFirstLockController()
        val rebootBeforeExpiryWall = startWall + 30 * 60_000L
        val rebootBeforeExpiryElapsed = 12_000L
        val earlyRebootEvent = controllerAfterUnexpiredReboot.restoreFocusSession(
            session = deserialized,
            wallNowMs = rebootBeforeExpiryWall,
            elapsedNowMs = rebootBeforeExpiryElapsed,
            currentBootCount = 11
        )
        assertNull(earlyRebootEvent)
        val rebased = controllerAfterUnexpiredReboot.getActiveFocusSession(
            wallNowMs = rebootBeforeExpiryWall,
            elapsedNowMs = rebootBeforeExpiryElapsed,
            currentBootCount = 11
        )
        assertNotNull(rebased)
        assertEquals(30 * 60_000L, rebased!!.remainingMs(rebootBeforeExpiryWall, rebootBeforeExpiryElapsed, 11))
        assertEquals(rebootBeforeExpiryElapsed + 30 * 60_000L, rebased.endElapsedMs)

        // 11 & 12b. Device reboots or app reopens AFTER expiration (wall = +75m, new bootCount=12, elapsed=5_000L)
        // Must NOT restart session even though 5_000L < original endElapsedMs!
        val controllerAfterExpiredReboot = PrayFirstLockController()
        val rebootAfterExpiryWall = startWall + 75 * 60_000L
        val expiredEvent = controllerAfterExpiredReboot.restoreFocusSession(
            session = deserialized,
            wallNowMs = rebootAfterExpiryWall,
            elapsedNowMs = 5_000L,
            currentBootCount = 12
        )
        assertNotNull(expiredEvent)
        assertEquals("completed", expiredEvent?.status)
        assertNull(controllerAfterExpiredReboot.getActiveFocusSession(rebootAfterExpiryWall, 5_000L, 12))
    }

    @Test
    fun `14_15_salah lock and focus mode overlap safely and ending focus never disables salah lock`() {
        val controller = PrayFirstLockController()
        assertTrue(controller.syncFromJson(salahScheduleJson))

        // Start Asr Salah Lock (11:05 AM) protecting YouTube & Instagram
        val asrNow = Instant.parse("2026-12-01T11:05:00Z").toEpochMilli()
        val pendingAsr = controller.ensurePendingLockForTime(asrNow)
        assertNotNull(pendingAsr)
        assertEquals("asr", pendingAsr?.prayerKey)

        // Start overlapping Focus Mode protecting Instagram & TikTok
        val focusElapsed = 300_000L
        assertNotNull(
            controller.startFocusSession(
                sessionId = "focus_overlap",
                category = "quran",
                durationMinutes = 25,
                protectedPackages = setOf("com.instagram.android", "com.zhiliaoapp.musically"),
                wallNowMs = asrNow,
                elapsedNowMs = focusElapsed,
                currentBootCount = 1
            )
        )

        // TikTok is locked ONLY by Focus Mode
        val tiktokEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.zhiliaoapp.musically",
            nowMs = asrNow + 5_000L,
            hasRequiredPermissions = true,
            realNowMs = asrNow + 5_000L,
            elapsedNowMs = focusElapsed + 5_000L,
            currentBootCount = 1
        )
        assertTrue(tiktokEval.shouldLock)
        assertEquals(LockSource.FOCUS, tiktokEval.lockSource)

        // Instagram is protected by both -> Salah Lock takes priority
        val instaBothEval = controller.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = asrNow + 5_000L,
            hasRequiredPermissions = true,
            realNowMs = asrNow + 5_000L,
            elapsedNowMs = focusElapsed + 5_000L,
            currentBootCount = 1
        )
        assertTrue(instaBothEval.shouldLock)
        assertEquals(LockSource.SALAH, instaBothEval.lockSource)

        // End Focus Mode early -> TikTok unlocks, Focus session ends, BUT Salah Lock & pending Asr remain intact!
        val endedFocus = controller.finishFocusSession("focus_overlap", "cancelled", asrNow + 10_000L)
        assertNotNull(endedFocus)
        assertNotNull(controller.getPendingLock())
        assertEquals("asr", controller.getPendingLock()?.prayerKey)

        val tiktokAfterFocusEnd = controller.evaluateForegroundPackage(
            foregroundPackage = "com.zhiliaoapp.musically",
            nowMs = asrNow + 12_000L,
            hasRequiredPermissions = true,
            realNowMs = asrNow + 12_000L,
            elapsedNowMs = focusElapsed + 12_000L,
            currentBootCount = 1
        )
        assertFalse(tiktokAfterFocusEnd.shouldLock)

        // Instagram & YouTube MUST STILL be locked by Asr Salah Lock!
        val instaAfterFocusEnd = controller.evaluateForegroundPackage(
            foregroundPackage = "com.instagram.android",
            nowMs = asrNow + 12_000L,
            hasRequiredPermissions = true,
            realNowMs = asrNow + 12_000L,
            elapsedNowMs = focusElapsed + 12_000L,
            currentBootCount = 1
        )
        assertTrue(instaAfterFocusEnd.shouldLock)
        assertEquals(LockSource.SALAH, instaAfterFocusEnd.lockSource)

        val ytAfterFocusEnd = controller.evaluateForegroundPackage(
            foregroundPackage = "com.google.android.youtube",
            nowMs = asrNow + 12_000L,
            hasRequiredPermissions = true,
            realNowMs = asrNow + 12_000L,
            elapsedNowMs = focusElapsed + 12_000L,
            currentBootCount = 1
        )
        assertTrue(ytAfterFocusEnd.shouldLock)
        assertEquals(LockSource.SALAH, ytAfterFocusEnd.lockSource)
    }

    @Test
    fun `16_stale focus expiration timer or old stop call cannot terminate newer session`() {
        val controller = PrayFirstLockController()
        val t0 = Instant.parse("2026-12-01T16:00:00Z").toEpochMilli()
        val e0 = 1_000_000L

        // Start session 1, cancel it, then immediately start session 2
        assertNotNull(
            controller.startFocusSession("focus_old", "study", 15, setOf("com.google.android.youtube"), t0, e0, 1)
        )
        assertNotNull(controller.finishFocusSession("focus_old", "cancelled", t0 + 10_000L))
        assertNotNull(
            controller.startFocusSession("focus_new", "quran", 45, setOf("com.google.android.youtube"), t0 + 15_000L, e0 + 15_000L, 1)
        )

        // Stale alarm from focus_old fires later -> MUST NOT end focus_new
        val staleExpireResult = controller.reconcileFocusExpiration(
            wallNowMs = t0 + 16 * 60_000L,
            elapsedNowMs = e0 + 16 * 60_000L,
            currentBootCount = 1,
            expectedSessionId = "focus_old"
        )
        assertNull(staleExpireResult)
        assertNull(controller.finishFocusSession("focus_old", "cancelled", t0 + 16 * 60_000L))

        val current = controller.getActiveFocusSession(t0 + 16 * 60_000L, e0 + 16 * 60_000L, 1)
        assertNotNull(current)
        assertEquals("focus_new", current?.sessionId)
    }
}
