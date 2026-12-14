package com.prayfirst.android

import android.content.Context
import android.content.SharedPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class PrayFirstPendingDecisionTest {

    private fun buildFullDayJson(
        dateKey: String = "2026-12-01",
        asrCompleted: Boolean = false,
        asrMissed: Boolean = false,
        maghribCompleted: Boolean = false,
        maghribMissed: Boolean = false
    ): String {
        return """
            {
              "enabled": true,
              "protectedPackages": ["com.google.android.youtube", "com.instagram.android"],
              "lockStyle": "standard",
              "gracePeriodMinutes": 2,
              "scheduleDateKey": "$dateKey",
              "timezone": "Asia/Karachi",
              "windows": [
                {
                  "key": "fajr",
                  "name": "Fajr",
                  "startIso": "2026-12-01T00:39:00Z",
                  "endIso": "2026-12-01T01:09:00Z",
                  "completed": true
                },
                {
                  "key": "dhuhr",
                  "name": "Dhuhr",
                  "startIso": "2026-12-01T07:22:00Z",
                  "endIso": "2026-12-01T07:47:00Z",
                  "completed": true
                },
                {
                  "key": "asr",
                  "name": "Asr",
                  "startIso": "2026-12-01T11:06:00Z",
                  "endIso": "2026-12-01T11:31:00Z",
                  "completed": $asrCompleted,
                  "missed": $asrMissed
                },
                {
                  "key": "maghrib",
                  "name": "Maghrib",
                  "startIso": "2026-12-01T12:42:00Z",
                  "endIso": "2026-12-01T13:02:00Z",
                  "completed": $maghribCompleted,
                  "missed": $maghribMissed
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
    fun `scenario 1 - I Prayed marks prayer completed closes pending lock and unlocks protected apps`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        val asrDuringMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        assertTrue(controller.evaluateForegroundPackage("com.google.android.youtube", asrDuringMs, true).shouldLock)
        assertNotNull(controller.getPendingLock())

        val afterAsrMs = Instant.parse("2026-12-01T12:00:00Z").toEpochMilli()
        assertTrue(controller.evaluateForegroundPackage("com.google.android.youtube", afterAsrMs, true).shouldLock)

        val event = controller.markPrayerCompleted("asr", "2026-12-01", "Asr", afterAsrMs)
        assertEquals(PendingCompletionEvent.OUTCOME_COMPLETED, event.outcome)
        assertEquals("asr", event.prayerKey)
        assertEquals("2026-12-01", event.dateKey)
        assertNull(controller.getPendingLock())

        val asrWindow = controller.getSchedule()?.windows?.firstOrNull { it.key == "asr" }
        assertTrue(asrWindow?.completed == true)
        assertFalse(asrWindow?.missed == true)

        val unlocked = controller.evaluateForegroundPackage("com.google.android.youtube", afterAsrMs + 1_000L, true)
        assertFalse(unlocked.shouldLock)
    }

    @Test
    fun `scenario 2 - I Didnt Pray marks prayer missed closes pending lock and unlocks protected apps`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        val asrDuringMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        assertNotNull(controller.ensurePendingLockForTime(asrDuringMs))

        val afterAsrMs = Instant.parse("2026-12-01T12:00:00Z").toEpochMilli()
        assertTrue(controller.evaluateForegroundPackage("com.instagram.android", afterAsrMs, true).shouldLock)

        val missedEvent = controller.markPrayerMissed("asr", "2026-12-01", "Asr", afterAsrMs)
        assertEquals(PendingCompletionEvent.OUTCOME_MISSED, missedEvent.outcome)
        assertEquals("asr", missedEvent.prayerKey)
        assertEquals("2026-12-01", missedEvent.dateKey)
        assertNull(controller.getPendingLock())

        val asrWindow = controller.getSchedule()?.windows?.firstOrNull { it.key == "asr" }
        assertFalse(asrWindow?.completed == true)
        assertTrue(asrWindow?.missed == true)

        val afterMissed = controller.evaluateForegroundPackage("com.instagram.android", afterAsrMs + 1_000L, true)
        assertFalse(afterMissed.shouldLock)
    }

    @Test
    fun `scenario 3 - pending prayer survives app force close`() {
        val store = createInMemoryStore()
        val beforeForceClose = PrayFirstLockController()
        val json = buildFullDayJson()
        store.saveScheduleJson(json)
        beforeForceClose.syncFromJson(json)

        val asrDuringMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        beforeForceClose.ensurePendingLockForTime(asrDuringMs)
        store.savePendingPrayerLocks(beforeForceClose.getPendingLocks())

        // Recreate controller after simulated force-close (empty memory state, reload from SharedPreferences store)
        val afterForceClose = PrayFirstLockController()
        afterForceClose.restoreMissedKeys(store.getMissedPrayerKeys())
        afterForceClose.restorePendingLocks(store.loadPendingPrayerLocks())
        afterForceClose.syncFromJson(
            store.loadScheduleJson(),
            store.getPendingCompletionKeys(),
            store.getPendingMissedKeys()
        )

        val afterWindowMs = Instant.parse("2026-12-01T12:15:00Z").toEpochMilli()
        assertEquals(1, afterForceClose.getPendingLocks().size)
        assertEquals("asr", afterForceClose.getPendingLock()?.prayerKey)
        assertTrue(afterForceClose.evaluateForegroundPackage("com.google.android.youtube", afterWindowMs, true).shouldLock)
    }

    @Test
    fun `scenario 4 - pending prayer and missed state survive phone reboot`() {
        val store = createInMemoryStore()
        val controllerBeforeReboot = PrayFirstLockController()
        val scheduleJson = buildFullDayJson()
        store.saveScheduleJson(scheduleJson)
        controllerBeforeReboot.syncFromJson(scheduleJson)

        val dhuhrMissedEvent = controllerBeforeReboot.markPrayerMissed("dhuhr", "2026-12-01", "Dhuhr")
        store.markPrayerMissedPersisted("2026-12-01", "dhuhr")
        store.enqueuePendingCompletion(dhuhrMissedEvent)

        val asrMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        controllerBeforeReboot.ensurePendingLockForTime(asrMs)
        store.savePendingPrayerLocks(controllerBeforeReboot.getPendingLocks())

        // Cold boot with persisted JSON only
        val rebootedController = PrayFirstLockController()
        rebootedController.restoreMissedKeys(store.getMissedPrayerKeys())
        rebootedController.restorePendingLocks(store.loadPendingPrayerLocks())
        rebootedController.syncFromJson(
            store.loadScheduleJson(),
            store.getPendingCompletionKeys(),
            store.getPendingMissedKeys()
        )

        val afterRebootMs = Instant.parse("2026-12-01T12:20:00Z").toEpochMilli()
        assertEquals("asr", rebootedController.getPendingLock()?.prayerKey)
        assertTrue(rebootedController.getMissedKeys().contains("2026-12-01_dhuhr"))
        assertTrue(rebootedController.evaluateForegroundPackage("com.google.android.youtube", afterRebootMs, true).shouldLock)
    }

    @Test
    fun `scenario 5 - prayer window ending while phone switched off is queued for decision`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        // Phone switched off before Asr (3:50 PM PKT / 10:50 UTC), switched on at 5:15 PM PKT (12:15 UTC)
        val offlineBeforeAsrMs = Instant.parse("2026-12-01T10:50:00Z").toEpochMilli()
        val bootAfterAsrMs = Instant.parse("2026-12-01T12:15:00Z").toEpochMilli()

        val pending = controller.reconcileMissedWindowsSinceLastHeartbeat(offlineBeforeAsrMs, bootAfterAsrMs)
        assertNotNull(pending)
        assertEquals("asr", pending?.prayerKey)
        assertEquals(1, controller.getPendingLocks().size)
        assertTrue(controller.evaluateForegroundPackage("com.instagram.android", bootAfterAsrMs, true).shouldLock)
    }

    @Test
    fun `scenario 6 - multiple pending prayers are preserved chronologically without overwriting older records`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        // Asr starts, user doesn't resolve; later Maghrib starts too (both unpaid)
        val asrMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        val maghribMs = Instant.parse("2026-12-01T12:45:00Z").toEpochMilli()
        controller.ensurePendingLockForTime(asrMs)
        controller.ensurePendingLockForTime(maghribMs)

        val queued = controller.getPendingLocks()
        assertEquals(2, queued.size)
        assertEquals("asr", queued[0].prayerKey)
        assertEquals("maghrib", queued[1].prayerKey)

        // JSON roundtrip preserves chronological multi-pending queue
        val serialized = PrayFirstJsonCodec.pendingPrayerLocksToJson(queued)
        val parsed = PrayFirstJsonCodec.parsePendingPrayerLocksJson(serialized)
        assertEquals(2, parsed.size)
        assertEquals("asr", parsed[0].prayerKey)
        assertEquals("maghrib", parsed[1].prayerKey)

        // Also test multi-window offline catch-up preserves both Asr and Maghrib chronologically
        val offlineController = PrayFirstLockController()
        offlineController.syncFromJson(buildFullDayJson())
        val beforeAsrMs = Instant.parse("2026-12-01T10:55:00Z").toEpochMilli()
        val afterMaghribMs = Instant.parse("2026-12-01T13:30:00Z").toEpochMilli()
        offlineController.reconcileMissedWindowsSinceLastHeartbeat(beforeAsrMs, afterMaghribMs)
        assertEquals(listOf("asr", "maghrib"), offlineController.getPendingLocks().map { it.prayerKey })
    }

    @Test
    fun `scenario 7 - resolving one pending prayer does not erase another`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        val asrMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        val maghribMs = Instant.parse("2026-12-01T12:45:00Z").toEpochMilli()
        val afterMaghribMs = Instant.parse("2026-12-01T13:20:00Z").toEpochMilli()

        controller.ensurePendingLockForTime(asrMs)
        controller.ensurePendingLockForTime(maghribMs)
        assertEquals(2, controller.getPendingLocks().size)

        // Resolve Asr via "I Prayed" -> Maghrib must remain pending and keep apps locked
        controller.markPrayerCompleted("asr", "2026-12-01", "Asr", afterMaghribMs)
        assertEquals(listOf("maghrib"), controller.getPendingLocks().map { it.prayerKey })
        assertEquals("maghrib", controller.getPendingLock()?.prayerKey)
        assertTrue(controller.evaluateForegroundPackage("com.google.android.youtube", afterMaghribMs, true).shouldLock)

        // Now resolve Maghrib via "I Didn't Pray" -> queue empties and apps unlock
        controller.markPrayerMissed("maghrib", "2026-12-01", "Maghrib", afterMaghribMs + 1_000L)
        assertTrue(controller.getPendingLocks().isEmpty())
        assertFalse(controller.evaluateForegroundPackage("com.google.android.youtube", afterMaghribMs + 2_000L, true).shouldLock)
    }

    @Test
    fun `scenario 8 - next prayer window activates Salah Lock normally after earlier missed or completed prayer`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        val asrMs = Instant.parse("2026-12-01T11:10:00Z").toEpochMilli()
        controller.ensurePendingLockForTime(asrMs)
        controller.markPrayerMissed("asr", "2026-12-01", "Asr", asrMs + 60_000L)

        // Between Asr and Maghrib -> unlocked
        val betweenMs = Instant.parse("2026-12-01T12:15:00Z").toEpochMilli()
        assertFalse(controller.evaluateForegroundPackage("com.google.android.youtube", betweenMs, true).shouldLock)

        // Maghrib begins -> Salah Lock activates normally
        val maghribMs = Instant.parse("2026-12-01T12:45:00Z").toEpochMilli()
        val maghribEval = controller.evaluateForegroundPackage("com.google.android.youtube", maghribMs, true)
        assertTrue(maghribEval.shouldLock)
        assertEquals(LockSource.SALAH, maghribEval.lockSource)
        assertEquals("maghrib", maghribEval.activeWindow?.key)
    }

    @Test
    fun `scenario 9 - active Focus Mode remains protected after resolving Salah Lock via I Prayed or I Didnt Pray`() {
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())

        val asrEndPlusMs = Instant.parse("2026-12-01T11:45:00Z").toEpochMilli()
        controller.ensurePendingLockForTime(Instant.parse("2026-12-01T11:10:00Z").toEpochMilli())

        // Start Focus Mode covering Instagram only (while Salah Lock covers YouTube & Instagram)
        val focusSession = controller.startFocusSession(
            sessionId = "focus_test_1",
            category = "study",
            durationMinutes = 45,
            protectedPackages = setOf("com.instagram.android"),
            wallNowMs = asrEndPlusMs
        )
        assertNotNull(focusSession)

        // Resolve overdue Asr with I Didn't Pray
        controller.markPrayerMissed("asr", "2026-12-01", "Asr", asrEndPlusMs + 5_000L)

        // Salah-only app (YouTube) unlocks, while Focus-protected app (Instagram) remains locked under FOCUS
        val youtubeEval = controller.evaluateForegroundPackage("com.google.android.youtube", asrEndPlusMs + 6_000L, true)
        assertFalse(youtubeEval.shouldLock)

        val instagramEval = controller.evaluateForegroundPackage("com.instagram.android", asrEndPlusMs + 6_000L, true)
        assertTrue(instagramEval.shouldLock)
        assertEquals(LockSource.FOCUS, instagramEval.lockSource)
        assertEquals("focus_test_1", instagramEval.activeFocusSession?.sessionId)
        assertNotNull(controller.getActiveFocusSession(asrEndPlusMs + 6_000L))
    }

    @Test
    fun `scenario 10 - duplicate taps do not create duplicate completion or missed history records`() {
        val store = createInMemoryStore()
        val controller = PrayFirstLockController()
        controller.syncFromJson(buildFullDayJson())
        controller.ensurePendingLockForTime(Instant.parse("2026-12-01T11:10:00Z").toEpochMilli())

        // Simulate duplicate rapid taps of I Didn't Pray for the same prayer/date
        val firstEvent = controller.markPrayerMissed("asr", "2026-12-01", "Asr", 1_796_128_000_000L)
        val secondEvent = controller.markPrayerMissed("asr", "2026-12-01", "Asr", 1_796_128_000_050L)

        store.enqueuePendingCompletion(firstEvent)
        store.enqueuePendingCompletion(secondEvent)

        val queued = store.getPendingCompletions()
        assertEquals(1, queued.size)
        assertEquals(PendingCompletionEvent.OUTCOME_MISSED, queued.first().outcome)
        assertEquals("asr", queued.first().prayerKey)
        assertTrue(store.getPendingCompletionKeys().isEmpty())

        // Calling markPrayerCompleted cleanly replaces outcome without duplicating store queue if same key
        val storeCompleted = createInMemoryStore()
        val c1 = controller.markPrayerCompleted("maghrib", "2026-12-01", "Maghrib", 1_796_130_000_000L)
        val c2 = controller.markPrayerCompleted("maghrib", "2026-12-01", "Maghrib", 1_796_130_000_050L)
        storeCompleted.enqueuePendingCompletion(c1)
        storeCompleted.enqueuePendingCompletion(c2)
        assertEquals(1, storeCompleted.getPendingCompletions().size)
        assertEquals(setOf("2026-12-01_maghrib"), storeCompleted.getPendingCompletionKeys())
    }

    @Test
    fun `scenario 11 - persisted missed and completion decisions override conflicting stale schedule window flags`() {
        val controller = PrayFirstLockController()
        val staleConflictJson = buildFullDayJson(
            asrCompleted = false,
            asrMissed = true
        )

        assertTrue(
            controller.syncFromJson(
                json = staleConflictJson,
                pendingCompletionKeys = setOf("2026-12-01_asr"),
                pendingMissedKeys = setOf("2026-12-01_dhuhr")
            )
        )

        val schedule = controller.getSchedule()!!
        val dhuhrWindow = schedule.windows.first { it.key == "dhuhr" }
        val asrWindow = schedule.windows.first { it.key == "asr" }

        assertTrue(controller.getMissedKeys().contains("2026-12-01_dhuhr"))
        assertFalse(controller.getMissedKeys().contains("2026-12-01_asr"))

        assertFalse(dhuhrWindow.completed)
        assertTrue(dhuhrWindow.missed)
        assertFalse(controller.isWindowCompleted(schedule, dhuhrWindow))
        assertTrue(controller.isWindowMissed(schedule, dhuhrWindow))

        assertTrue(asrWindow.completed)
        assertFalse(asrWindow.missed)
        assertTrue(controller.isWindowCompleted(schedule, asrWindow))
        assertFalse(controller.isWindowMissed(schedule, asrWindow))
    }

    private fun createInMemoryStore(): PrayFirstScheduleStore {
        return PrayFirstScheduleStore(InMemorySharedPreferences())
    }

    private class InMemorySharedPreferences : SharedPreferences {
        private val data = mutableMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = data.toMutableMap()
        override fun getString(key: String?, defValue: String?): String? =
            (data[key] as? String) ?: defValue
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            @Suppress("UNCHECKED_CAST")
            (data[key] as? Set<String>)?.toMutableSet() ?: defValues
        override fun getInt(key: String?, defValue: Int): Int = (data[key] as? Int) ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = (data[key] as? Long) ?: defValue
        override fun getFloat(key: String?, defValue: Float): Float = (data[key] as? Float) ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean = (data[key] as? Boolean) ?: defValue
        override fun contains(key: String?): Boolean = data.containsKey(key)
        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val pending = mutableMapOf<String, Any?>()
            private var clearAll = false

            override fun putString(key: String?, value: String?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }
            override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = values?.toSet()
            }
            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }
            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }
            override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }
            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }
            override fun remove(key: String?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = null
            }
            override fun clear(): SharedPreferences.Editor = apply { clearAll = true }
            override fun commit(): Boolean {
                apply()
                return true
            }
            override fun apply() {
                if (clearAll) data.clear()
                for ((k, v) in pending) {
                    if (v == null) data.remove(k) else data[k] = v
                }
            }
        }
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}
    }
}
