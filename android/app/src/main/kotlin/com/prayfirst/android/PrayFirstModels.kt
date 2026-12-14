package com.prayfirst.android

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

enum class LockSource {
    NONE,
    SALAH,
    FOCUS
}

data class SynchronizedPrayerWindow(
    val key: String,
    val name: String,
    val startMs: Long,
    val endMs: Long,
    val completed: Boolean,
    val missed: Boolean = false,
    val dateKey: String? = null
)

data class SynchronizedSchedule(
    val enabled: Boolean,
    val protectedPackages: Set<String>,
    val lockStyle: String,
    val gracePeriodMinutes: Int,
    val scheduleDateKey: String,
    val timezone: String?,
    val activePrayerKey: String?,
    val lockEndsAtMs: Long?,
    val windows: List<SynchronizedPrayerWindow>
)

data class FocusModeSession(
    val sessionId: String,
    val category: String,
    val durationMinutes: Int,
    val protectedPackages: Set<String>,
    val startWallMs: Long,
    val endWallMs: Long,
    val startElapsedMs: Long? = null,
    val endElapsedMs: Long? = null,
    val bootCount: Int? = null,
    val active: Boolean = true
) {
    fun isSameBoot(elapsedNowMs: Long?, currentBootCount: Int?): Boolean {
        if (startElapsedMs == null || endElapsedMs == null || elapsedNowMs == null) return false
        if (bootCount != null && currentBootCount != null && bootCount >= 0 && currentBootCount >= 0) {
            if (bootCount != currentBootCount) return false
        }
        return elapsedNowMs >= startElapsedMs
    }

    fun remainingMs(
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): Long {
        if (!active) return 0L
        if (isSameBoot(elapsedNowMs, currentBootCount) && elapsedNowMs != null && endElapsedMs != null) {
            return (endElapsedMs - elapsedNowMs).coerceAtLeast(0L)
        }
        return (endWallMs - wallNowMs).coerceAtLeast(0L)
    }

    fun isExpired(
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): Boolean {
        if (!active) return true
        return remainingMs(wallNowMs, elapsedNowMs, currentBootCount) <= 0L
    }
}

data class PendingFocusEvent(
    val eventId: String,
    val sessionId: String,
    val category: String,
    val durationMinutes: Int,
    val protectedPackages: Set<String>,
    val startedAtIso: String,
    val endedAtIso: String,
    val status: String
)

data class InstalledAppInfo(
    val id: String,
    val packageName: String,
    val name: String,
    val category: String,
    val iconRef: String?,
    val launchable: Boolean,
    val installed: Boolean = true
)

data class InstalledAppsDiscoveryResult(
    val success: Boolean,
    val apps: List<InstalledAppInfo>,
    val errorMessage: String? = null
)

data class PermissionStatusItem(
    val key: String,
    val granted: Boolean
)

data class PendingCompletionEvent(
    val eventId: String,
    val prayerKey: String,
    val prayerName: String,
    val dateKey: String,
    val completedAtIso: String,
    val outcome: String = OUTCOME_COMPLETED
) {
    companion object {
        const val OUTCOME_COMPLETED = "completed"
        const val OUTCOME_MISSED = "missed"
    }
}

data class PendingPrayerLock(
    val dateKey: String,
    val prayerKey: String,
    val prayerName: String,
    val startMs: Long,
    val endMs: Long,
    val lockedSinceMs: Long,
    val state: String = STATE_PENDING
) {
    fun toWindow(): SynchronizedPrayerWindow {
        return SynchronizedPrayerWindow(
            key = prayerKey,
            name = prayerName,
            startMs = startMs,
            endMs = endMs,
            completed = false,
            dateKey = dateKey
        )
    }

    companion object {
        const val STATE_PENDING = "PENDING"
    }
}

data class NativeHealthSnapshot(
    val androidHostAvailable: Boolean = true,
    val bridgeConnected: Boolean = true,
    val protectionServiceRunning: Boolean,
    val scheduleSynchronized: Boolean,
    val scheduleDateKey: String?,
    val lastHeartbeatMs: Long?,
    val missingPermissions: List<String>,
    val revokedPermissions: List<String>,
    val unavailableAppIds: List<String>,
    val batteryOptimizationExempt: Boolean,
    val deviceTimeJumpDetected: Boolean,
    val activePrayerKey: String?,
    val activePrayerName: String?,
    val pendingLock: PendingPrayerLock? = null,
    val pendingLocks: List<PendingPrayerLock> = emptyList()
)

enum class LockDecisionOutcome {
    LOCK_REQUIRED,
    ALLOW_LOCK_DISABLED,
    ALLOW_MISSING_PERMISSIONS,
    ALLOW_SYSTEM_SAFE,
    ALLOW_NO_SELECTED_PACKAGES,
    ALLOW_UNPROTECTED_APP,
    ALLOW_NO_ACTIVE_WINDOW,
    ALLOW_PRAYER_COMPLETED,
    ALLOW_GRACE_PAUSED,
    ALLOW_TRANSIENT_HOME_RETURN
}

data class ForegroundEvaluationResult(
    val outcome: LockDecisionOutcome,
    val shouldLock: Boolean,
    val activeWindow: SynchronizedPrayerWindow? = null,
    val targetPackage: String? = null,
    val lockSource: LockSource = if (shouldLock) LockSource.SALAH else LockSource.NONE,
    val activeFocusSession: FocusModeSession? = null
)

object SystemSafetyAllowlist {
    private val PROTECTED_SYSTEM_PACKAGES = setOf(
        "com.android.settings",
        "com.android.systemui",
        "com.android.phone",
        "com.android.server.telecom",
        "com.android.dialer",
        "com.google.android.dialer",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.miui.securitycenter"
    )

    fun isAlwaysAllowed(packageName: String?, ownPackageName: String): Boolean {
        if (packageName.isNullOrBlank()) return true
        val normalized = packageName.trim()
        if (normalized == ownPackageName) return true
        return PROTECTED_SYSTEM_PACKAGES.contains(normalized)
    }
}

object PrayFirstJsonCodec {
    private val VALID_PRAYER_KEYS = setOf("fajr", "dhuhr", "asr", "maghrib", "isha")
    private val VALID_FOCUS_CATEGORIES = setOf("quran", "study", "work", "reading", "sleep")
    private const val MAX_PROTECTED_PACKAGES = 250
    private const val MAX_WINDOWS = 20

    fun parseScheduleJson(json: String?): SynchronizedSchedule? {
        if (json.isNullOrBlank()) return null
        return try {
            val root = JSONObject(json)
            if (!root.has("scheduleDateKey")) return null

            val dateKey = root.optString("scheduleDateKey", "").trim()
            if (dateKey.isEmpty()) return null

            val enabled = root.optBoolean("enabled", true)
            val lockStyle = when (root.optString("lockStyle", "standard")) {
                "gentle", "standard", "strict" -> root.optString("lockStyle", "standard")
                else -> "standard"
            }
            val graceMinutes = root.optInt("gracePeriodMinutes", 2).coerceIn(0, 15)
            val timezone = root.optString("timezone", "").trim().ifEmpty { null }
            val activePrayerKey = root.optString("activePrayerKey", "").trim().ifEmpty { null }
            val lockEndsAtIso = root.optString("lockEndsAtIso", "").trim().ifEmpty { null }
            val lockEndsAtMs = lockEndsAtIso?.let { parseIsoMillis(it) }

            val packages = parseProtectedPackagesArray(root.optJSONArray("protectedPackages"))
            val windows = parseWindowsArray(root.optJSONArray("windows"))

            SynchronizedSchedule(
                enabled = enabled,
                protectedPackages = packages,
                lockStyle = lockStyle,
                gracePeriodMinutes = graceMinutes,
                scheduleDateKey = dateKey,
                timezone = timezone,
                activePrayerKey = activePrayerKey,
                lockEndsAtMs = lockEndsAtMs,
                windows = windows
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parseProtectedPackagesJson(json: String?): Set<String>? {
        if (json.isNullOrBlank()) return null
        return try {
            val array = JSONArray(json)
            parseProtectedPackagesArray(array)
        } catch (_: Exception) {
            null
        }
    }

    private fun parseProtectedPackagesArray(array: JSONArray?): Set<String> {
        if (array == null) return emptySet()
        val result = linkedSetOf<String>()
        val limit = minOf(array.length(), MAX_PROTECTED_PACKAGES)
        for (i in 0 until limit) {
            val raw = array.opt(i)
            if (raw is String) {
                val trimmed = raw.trim()
                if (trimmed.isNotEmpty() && !trimmed.contains('\n') && trimmed.length <= 160) {
                    result.add(trimmed)
                }
            }
        }
        return result
    }

    private fun parseWindowsArray(array: JSONArray?): List<SynchronizedPrayerWindow> {
        if (array == null) return emptyList()
        val windows = mutableListOf<SynchronizedPrayerWindow>()
        val limit = minOf(array.length(), MAX_WINDOWS)
        for (i in 0 until limit) {
            val item = array.optJSONObject(i) ?: continue
            val key = item.optString("key", "").trim().lowercase()
            if (!VALID_PRAYER_KEYS.contains(key)) continue
            val name = item.optString("name", key.replaceFirstChar { it.uppercase() }).trim()
            val startMs = parseIsoMillis(item.optString("startIso", "")) ?: continue
            val endMs = parseIsoMillis(item.optString("endIso", "")) ?: continue
            if (endMs <= startMs) continue
            val completed = item.optBoolean("completed", false)
            val missed = item.optBoolean("missed", false)
            val windowDateKey = item.optString("dateKey", "").trim().ifEmpty { null }
            windows.add(
                SynchronizedPrayerWindow(
                    key = key,
                    name = name.ifEmpty { key },
                    startMs = startMs,
                    endMs = endMs,
                    completed = completed,
                    missed = missed,
                    dateKey = windowDateKey
                )
            )
        }
        return windows
    }

    data class StartFocusPayload(
        val sessionId: String,
        val category: String,
        val durationMinutes: Int,
        val protectedPackages: Set<String>
    )

    fun parseStartFocusPayloadJson(json: String?): StartFocusPayload? {
        if (json.isNullOrBlank()) return null
        return try {
            val root = JSONObject(json)
            val sessionId = root.optString("sessionId", "").trim()
            val rawCategory = root.optString("category", "quran").trim().lowercase()
            val category = if (VALID_FOCUS_CATEGORIES.contains(rawCategory)) rawCategory else "quran"
            val durationMinutes = root.optInt("durationMinutes", -1)
            if (sessionId.isEmpty() || durationMinutes !in 1..480) return null
            val packages = parseProtectedPackagesArray(
                root.optJSONArray("protectedPackages") ?: root.optJSONArray("blockedAppIds")
            )
            if (packages.isEmpty()) return null
            StartFocusPayload(
                sessionId = sessionId,
                category = category,
                durationMinutes = durationMinutes,
                protectedPackages = packages
            )
        } catch (_: Exception) {
            null
        }
    }

    fun focusSessionToJson(session: FocusModeSession): String {
        val obj = JSONObject()
        obj.put("sessionId", session.sessionId)
        obj.put("category", session.category)
        obj.put("durationMinutes", session.durationMinutes)
        obj.put("protectedPackages", JSONArray(session.protectedPackages.toList()))
        obj.put("startWallMs", session.startWallMs)
        obj.put("endWallMs", session.endWallMs)
        if (session.startElapsedMs != null) obj.put("startElapsedMs", session.startElapsedMs)
        if (session.endElapsedMs != null) obj.put("endElapsedMs", session.endElapsedMs)
        if (session.bootCount != null) obj.put("bootCount", session.bootCount)
        obj.put("active", session.active)
        return obj.toString()
    }

    fun parseFocusSessionJson(json: String?): FocusModeSession? {
        if (json.isNullOrBlank()) return null
        return try {
            val obj = JSONObject(json)
            val sessionId = obj.optString("sessionId", "").trim()
            val rawCategory = obj.optString("category", "quran").trim().lowercase()
            val category = if (VALID_FOCUS_CATEGORIES.contains(rawCategory)) rawCategory else "quran"
            val durationMinutes = obj.optInt("durationMinutes", -1)
            val startWallMs = obj.optLong("startWallMs", -1L)
            val endWallMs = obj.optLong("endWallMs", -1L)
            val active = obj.optBoolean("active", true)
            if (sessionId.isEmpty() || durationMinutes !in 1..480 || startWallMs <= 0L || endWallMs <= startWallMs) {
                return null
            }
            val packages = parseProtectedPackagesArray(obj.optJSONArray("protectedPackages"))
            if (packages.isEmpty()) return null
            val startElapsedMs = if (obj.has("startElapsedMs")) obj.optLong("startElapsedMs", -1L).takeIf { it >= 0L } else null
            val endElapsedMs = if (obj.has("endElapsedMs")) obj.optLong("endElapsedMs", -1L).takeIf { it >= 0L } else null
            val bootCount = if (obj.has("bootCount")) obj.optInt("bootCount", -1).takeIf { it >= 0 } else null
            FocusModeSession(
                sessionId = sessionId,
                category = category,
                durationMinutes = durationMinutes,
                protectedPackages = packages,
                startWallMs = startWallMs,
                endWallMs = endWallMs,
                startElapsedMs = startElapsedMs,
                endElapsedMs = endElapsedMs,
                bootCount = bootCount,
                active = active
            )
        } catch (_: Exception) {
            null
        }
    }

    fun focusStateResponseToJson(
        session: FocusModeSession?,
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null,
        errorCode: String? = null,
        errorMessage: String? = null
    ): String {
        val obj = JSONObject()
        obj.put("nativeAvailable", true)
        if (errorCode != null) obj.put("errorCode", errorCode)
        if (errorMessage != null) obj.put("errorMessage", errorMessage)
        if (session == null || !session.active) {
            obj.put("active", false)
            return obj.toString()
        }
        val remainingMs = session.remainingMs(wallNowMs, elapsedNowMs, currentBootCount)
        obj.put("active", remainingMs > 0L)
        obj.put("sessionId", session.sessionId)
        obj.put("category", session.category)
        obj.put("durationMinutes", session.durationMinutes)
        obj.put("protectedPackages", JSONArray(session.protectedPackages.toList()))
        obj.put("startedAtIso", Instant.ofEpochMilli(session.startWallMs).toString())
        obj.put("expiresAtIso", Instant.ofEpochMilli(session.endWallMs).toString())
        obj.put("startedAtMs", session.startWallMs)
        obj.put("expiresAtMs", session.endWallMs)
        obj.put("remainingMs", remainingMs)
        return obj.toString()
    }

    fun pendingFocusEventToJson(event: PendingFocusEvent): String {
        val obj = JSONObject()
        obj.put("eventId", event.eventId)
        obj.put("sessionId", event.sessionId)
        obj.put("category", event.category)
        obj.put("durationMinutes", event.durationMinutes)
        obj.put("blockedAppIds", JSONArray(event.protectedPackages.toList()))
        obj.put("startedAtIso", event.startedAtIso)
        obj.put("endedAtIso", event.endedAtIso)
        obj.put("status", event.status)
        return obj.toString()
    }

    fun pendingFocusEventsToJson(events: List<PendingFocusEvent>): String {
        val array = JSONArray()
        for (event in events) {
            array.put(JSONObject(pendingFocusEventToJson(event)))
        }
        return array.toString()
    }

    fun parsePendingFocusEventsJson(json: String?): List<PendingFocusEvent> {
        if (json.isNullOrBlank()) return emptyList()
        return try {
            val array = JSONArray(json)
            val result = mutableListOf<PendingFocusEvent>()
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                val eventId = obj.optString("eventId", "").trim()
                val sessionId = obj.optString("sessionId", "").trim()
                val category = obj.optString("category", "quran").trim()
                val durationMinutes = obj.optInt("durationMinutes", 25)
                val packages = parseProtectedPackagesArray(obj.optJSONArray("blockedAppIds"))
                val startedAtIso = obj.optString("startedAtIso", "").trim()
                val endedAtIso = obj.optString("endedAtIso", "").trim()
                val status = obj.optString("status", "").trim()
                if (eventId.isNotEmpty() && sessionId.isNotEmpty() && (status == "completed" || status == "cancelled")) {
                    result.add(
                        PendingFocusEvent(
                            eventId = eventId,
                            sessionId = sessionId,
                            category = category,
                            durationMinutes = durationMinutes,
                            protectedPackages = packages,
                            startedAtIso = startedAtIso,
                            endedAtIso = endedAtIso,
                            status = status
                        )
                    )
                }
            }
            result
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun parseIsoMillis(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        return try {
            Instant.parse(iso.trim()).toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }

    fun installedAppsToJson(apps: List<InstalledAppInfo>): String {
        return installedAppsToJsonArray(apps).toString()
    }

    private fun installedAppsToJsonArray(apps: List<InstalledAppInfo>): JSONArray {
        val array = JSONArray()
        for (app in apps) {
            val obj = JSONObject()
            obj.put("id", app.id)
            obj.put("packageName", app.packageName)
            obj.put("name", app.name)
            obj.put("appName", app.name)
            obj.put("category", app.category)
            obj.put("launchable", app.launchable)
            obj.put("installed", app.installed)
            if (app.iconRef != null) {
                obj.put("iconRef", app.iconRef)
            }
            array.put(obj)
        }
        return array
    }

    fun installedAppsResultToJson(
        result: InstalledAppsDiscoveryResult,
        autoBlockNewApps: Boolean = false,
        newlyAutoBlockedPackages: Set<String> = emptySet(),
        removedPackages: Set<String> = emptySet()
    ): String {
        val obj = JSONObject()
        obj.put("success", result.success)
        obj.put("apps", installedAppsToJsonArray(result.apps))
        if (!result.errorMessage.isNullOrBlank()) {
            obj.put("errorMessage", result.errorMessage)
        }
        obj.put("autoBlockNewApps", autoBlockNewApps)
        obj.put("newlyAutoBlockedPackages", JSONArray(newlyAutoBlockedPackages.toList()))
        obj.put("removedPackages", JSONArray(removedPackages.toList()))
        return obj.toString()
    }

    fun scheduleToJson(schedule: SynchronizedSchedule): String {
        val obj = JSONObject()
        obj.put("enabled", schedule.enabled)
        obj.put("protectedPackages", JSONArray(schedule.protectedPackages.toList()))
        obj.put("lockStyle", schedule.lockStyle)
        obj.put("gracePeriodMinutes", schedule.gracePeriodMinutes)
        obj.put("scheduleDateKey", schedule.scheduleDateKey)
        if (schedule.timezone != null) {
            obj.put("timezone", schedule.timezone)
        }
        if (schedule.activePrayerKey != null) {
            obj.put("activePrayerKey", schedule.activePrayerKey)
        }
        if (schedule.lockEndsAtMs != null) {
            obj.put("lockEndsAtIso", Instant.ofEpochMilli(schedule.lockEndsAtMs).toString())
        }
        val windowsArray = JSONArray()
        for (w in schedule.windows) {
            val wObj = JSONObject()
            wObj.put("key", w.key)
            wObj.put("name", w.name)
            wObj.put("startIso", Instant.ofEpochMilli(w.startMs).toString())
            wObj.put("endIso", Instant.ofEpochMilli(w.endMs).toString())
            wObj.put("completed", w.completed)
            wObj.put("missed", w.missed)
            if (!w.dateKey.isNullOrBlank()) {
                wObj.put("dateKey", w.dateKey)
            }
            windowsArray.put(wObj)
        }
        obj.put("windows", windowsArray)
        return obj.toString()
    }

    fun permissionsToJson(statuses: List<PermissionStatusItem>): String {
        val array = JSONArray()
        for (item in statuses) {
            val obj = JSONObject()
            obj.put("key", item.key)
            obj.put("granted", item.granted)
            array.put(obj)
        }
        return array.toString()
    }

    fun pendingCompletionsToJson(events: List<PendingCompletionEvent>): String {
        val array = JSONArray()
        for (event in events) {
            val obj = JSONObject()
            obj.put("eventId", event.eventId)
            obj.put("prayerKey", event.prayerKey)
            obj.put("prayerName", event.prayerName)
            obj.put("dateKey", event.dateKey)
            obj.put("completedAtIso", event.completedAtIso)
            obj.put("outcome", event.outcome)
            obj.put("source", "native_overlay")
            array.put(obj)
        }
        return array.toString()
    }

    fun pendingCompletionToJson(event: PendingCompletionEvent): String {
        val obj = JSONObject()
        obj.put("eventId", event.eventId)
        obj.put("prayerKey", event.prayerKey)
        obj.put("prayerName", event.prayerName)
        obj.put("dateKey", event.dateKey)
        obj.put("completedAtIso", event.completedAtIso)
        obj.put("outcome", event.outcome)
        obj.put("source", "native_overlay")
        return obj.toString()
    }

    private fun pendingPrayerLockToJsonObject(lock: PendingPrayerLock): JSONObject {
        val obj = JSONObject()
        obj.put("dateKey", lock.dateKey)
        obj.put("prayerKey", lock.prayerKey)
        obj.put("prayerName", lock.prayerName)
        obj.put("startMs", lock.startMs)
        obj.put("endMs", lock.endMs)
        obj.put("lockedSinceMs", lock.lockedSinceMs)
        obj.put("state", lock.state)
        return obj
    }

    fun pendingPrayerLockToJson(lock: PendingPrayerLock): String {
        return pendingPrayerLockToJsonObject(lock).toString()
    }

    fun pendingPrayerLocksToJson(locks: List<PendingPrayerLock>): String {
        val array = JSONArray()
        for (lock in locks) {
            array.put(pendingPrayerLockToJsonObject(lock))
        }
        return array.toString()
    }

    private fun parsePendingPrayerLockObject(obj: JSONObject?): PendingPrayerLock? {
        if (obj == null) return null
        val dateKey = obj.optString("dateKey", "").trim()
        val prayerKey = obj.optString("prayerKey", "").trim().lowercase()
        if (dateKey.isEmpty() || !VALID_PRAYER_KEYS.contains(prayerKey)) return null
        val prayerName = obj.optString("prayerName", prayerKey.replaceFirstChar { it.uppercase() }).trim()
        val startMs = obj.optLong("startMs", -1L)
        val endMs = obj.optLong("endMs", -1L)
        val lockedSinceMs = obj.optLong("lockedSinceMs", startMs)
        val state = obj.optString("state", PendingPrayerLock.STATE_PENDING).trim()
        if (startMs <= 0L || endMs <= startMs || state != PendingPrayerLock.STATE_PENDING) return null
        return PendingPrayerLock(
            dateKey = dateKey,
            prayerKey = prayerKey,
            prayerName = prayerName.ifEmpty { prayerKey.replaceFirstChar { it.uppercase() } },
            startMs = startMs,
            endMs = endMs,
            lockedSinceMs = if (lockedSinceMs > 0L) lockedSinceMs else startMs,
            state = state
        )
    }

    fun parsePendingPrayerLockJson(json: String?): PendingPrayerLock? {
        if (json.isNullOrBlank()) return null
        return try {
            parsePendingPrayerLockObject(JSONObject(json))
        } catch (_: Exception) {
            null
        }
    }

    fun parsePendingPrayerLocksJson(json: String?): List<PendingPrayerLock> {
        if (json.isNullOrBlank()) return emptyList()
        return try {
            val array = JSONArray(json)
            val result = mutableListOf<PendingPrayerLock>()
            val seenKeys = mutableSetOf<String>()
            for (i in 0 until array.length()) {
                val parsed = parsePendingPrayerLockObject(array.optJSONObject(i)) ?: continue
                val key = "${parsed.dateKey.trim()}_${parsed.prayerKey.trim().lowercase()}"
                if (seenKeys.add(key)) {
                    result.add(parsed)
                }
            }
            result.sortedBy { it.startMs }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun pendingLockToHealthJsonObject(pending: PendingPrayerLock): JSONObject {
        val pendingObj = JSONObject()
        pendingObj.put("dateKey", pending.dateKey)
        pendingObj.put("prayerKey", pending.prayerKey)
        pendingObj.put("prayerName", pending.prayerName)
        pendingObj.put("startIso", Instant.ofEpochMilli(pending.startMs).toString())
        pendingObj.put("endIso", Instant.ofEpochMilli(pending.endMs).toString())
        pendingObj.put("lockedSinceIso", Instant.ofEpochMilli(pending.lockedSinceMs).toString())
        pendingObj.put("state", pending.state)
        return pendingObj
    }

    fun healthToJson(health: NativeHealthSnapshot): String {
        val obj = JSONObject()
        obj.put("androidHostAvailable", health.androidHostAvailable)
        obj.put("bridgeConnected", health.bridgeConnected)
        obj.put("protectionServiceRunning", health.protectionServiceRunning)
        obj.put("scheduleSynchronized", health.scheduleSynchronized)
        if (health.scheduleDateKey != null) obj.put("scheduleDateKey", health.scheduleDateKey)
        if (health.lastHeartbeatMs != null) obj.put("lastHeartbeatMs", health.lastHeartbeatMs)
        obj.put("missingPermissions", JSONArray(health.missingPermissions))
        obj.put("revokedPermissions", JSONArray(health.revokedPermissions))
        obj.put("unavailableAppIds", JSONArray(health.unavailableAppIds))
        obj.put("batteryOptimizationExempt", health.batteryOptimizationExempt)
        obj.put("deviceTimeJumpDetected", health.deviceTimeJumpDetected)
        if (health.activePrayerKey != null) obj.put("activePrayerKey", health.activePrayerKey)
        if (health.activePrayerName != null) obj.put("activePrayerName", health.activePrayerName)
        val primaryPending = health.pendingLock ?: health.pendingLocks.firstOrNull()
        primaryPending?.let { pending ->
            obj.put("activePendingLock", pendingLockToHealthJsonObject(pending))
        }
        val allPending = if (health.pendingLocks.isNotEmpty()) {
            health.pendingLocks
        } else {
            listOfNotNull(health.pendingLock)
        }
        val locksArray = JSONArray()
        for (pending in allPending) {
            locksArray.put(pendingLockToHealthJsonObject(pending))
        }
        obj.put("activePendingLocks", locksArray)
        return obj.toString()
    }
}
