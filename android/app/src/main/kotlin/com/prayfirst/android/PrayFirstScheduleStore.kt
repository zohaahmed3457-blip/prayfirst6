package com.prayfirst.android

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

class PrayFirstScheduleStore(
    private val prefs: SharedPreferences
) {
    constructor(context: Context) : this(
        context.applicationContext.getSharedPreferences(
            PREFS_NAME,
            Context.MODE_PRIVATE
        )
    )

    fun saveScheduleJson(json: String) {
        prefs.edit().putString(KEY_SCHEDULE_JSON, json).commit()
    }

    fun loadScheduleJson(): String? = prefs.getString(KEY_SCHEDULE_JSON, null)

    fun loadSchedule(): SynchronizedSchedule? = PrayFirstJsonCodec.parseScheduleJson(loadScheduleJson())

    fun saveFocusSession(session: FocusModeSession?) {
        val nextJson = session?.let { PrayFirstJsonCodec.focusSessionToJson(it) }
        val existing = prefs.getString(KEY_FOCUS_SESSION_JSON, null)
        if (existing == nextJson) return
        val editor = prefs.edit()
        if (nextJson == null) {
            editor.remove(KEY_FOCUS_SESSION_JSON)
        } else {
            editor.putString(KEY_FOCUS_SESSION_JSON, nextJson)
        }
        editor.commit()
    }

    fun loadFocusSession(): FocusModeSession? {
        return PrayFirstJsonCodec.parseFocusSessionJson(
            prefs.getString(KEY_FOCUS_SESSION_JSON, null)
        )
    }

    fun enqueuePendingFocusEvent(event: PendingFocusEvent) {
        val list = getPendingFocusEvents().toMutableList()
        if (list.none { it.sessionId == event.sessionId && it.status == event.status }) {
            list.add(event)
            prefs.edit().putString(
                KEY_PENDING_FOCUS_EVENTS,
                PrayFirstJsonCodec.pendingFocusEventsToJson(list)
            ).commit()
        }
    }

    fun getPendingFocusEvents(): List<PendingFocusEvent> {
        return PrayFirstJsonCodec.parsePendingFocusEventsJson(
            prefs.getString(KEY_PENDING_FOCUS_EVENTS, null)
        )
    }

    fun acknowledgePendingFocusEvent(eventId: String) {
        val remaining = getPendingFocusEvents().filterNot { it.eventId == eventId }
        prefs.edit().putString(
            KEY_PENDING_FOCUS_EVENTS,
            PrayFirstJsonCodec.pendingFocusEventsToJson(remaining)
        ).apply()
    }

    fun savePendingPrayerLocks(locks: List<PendingPrayerLock>) {
        val seenKeys = mutableSetOf<String>()
        val normalized = locks
            .filter { seenKeys.add(compositeKey(it.dateKey, it.prayerKey)) }
            .sortedBy { it.startMs }
        val nextListJson = if (normalized.isEmpty()) null else PrayFirstJsonCodec.pendingPrayerLocksToJson(normalized)
        val nextSingleJson = normalized.firstOrNull()?.let { PrayFirstJsonCodec.pendingPrayerLockToJson(it) }
        val existingListJson = prefs.getString(KEY_PENDING_PRAYER_LOCKS, null)
        val existingSingleJson = prefs.getString(KEY_PENDING_PRAYER_LOCK, null)
        if (existingListJson == nextListJson && existingSingleJson == nextSingleJson) return

        val editor = prefs.edit()
        if (nextListJson == null) {
            editor.remove(KEY_PENDING_PRAYER_LOCKS)
        } else {
            editor.putString(KEY_PENDING_PRAYER_LOCKS, nextListJson)
        }
        if (nextSingleJson == null) {
            editor.remove(KEY_PENDING_PRAYER_LOCK)
        } else {
            editor.putString(KEY_PENDING_PRAYER_LOCK, nextSingleJson)
        }
        editor.commit()
    }

    fun loadPendingPrayerLocks(): List<PendingPrayerLock> {
        val listRaw = prefs.getString(KEY_PENDING_PRAYER_LOCKS, null)
        if (!listRaw.isNullOrBlank()) {
            return PrayFirstJsonCodec.parsePendingPrayerLocksJson(listRaw)
        }
        val legacySingle = loadPendingPrayerLock()
        return if (legacySingle != null) listOf(legacySingle) else emptyList()
    }

    fun savePendingPrayerLock(lock: PendingPrayerLock?) {
        savePendingPrayerLocks(listOfNotNull(lock))
    }

    fun loadPendingPrayerLock(): PendingPrayerLock? {
        val listRaw = prefs.getString(KEY_PENDING_PRAYER_LOCKS, null)
        if (!listRaw.isNullOrBlank()) {
            return PrayFirstJsonCodec.parsePendingPrayerLocksJson(listRaw).firstOrNull()
        }
        return PrayFirstJsonCodec.parsePendingPrayerLockJson(
            prefs.getString(KEY_PENDING_PRAYER_LOCK, null)
        )
    }

    fun getMissedPrayerKeys(): Set<String> {
        return prefs.getStringSet(KEY_MISSED_PRAYER_KEYS, emptySet())
            ?.map { it.trim().lowercase() }
            ?.filter { it.isNotEmpty() }
            ?.toSet()
            ?: emptySet()
    }

    fun markPrayerMissedPersisted(dateKey: String, prayerKey: String) {
        val key = compositeKey(dateKey, prayerKey)
        if (key == "_") return
        val existing = getMissedPrayerKeys().toMutableSet()
        if (existing.add(key)) {
            prefs.edit().putStringSet(KEY_MISSED_PRAYER_KEYS, existing).commit()
        }
    }

    fun clearPrayerMissedPersisted(dateKey: String, prayerKey: String) {
        val key = compositeKey(dateKey, prayerKey)
        val existing = getMissedPrayerKeys().toMutableSet()
        if (existing.remove(key)) {
            prefs.edit().putStringSet(KEY_MISSED_PRAYER_KEYS, existing).commit()
        }
    }

    fun getPendingCompletionKeys(): Set<String> {
        return getPendingCompletions()
            .filter { it.outcome == PendingCompletionEvent.OUTCOME_COMPLETED }
            .map { compositeKey(it.dateKey, it.prayerKey) }
            .toSet()
    }

    fun getPendingMissedKeys(): Set<String> {
        val queuedMissed = getPendingCompletions()
            .filter { it.outcome == PendingCompletionEvent.OUTCOME_MISSED }
            .map { compositeKey(it.dateKey, it.prayerKey) }
        return getMissedPrayerKeys() + queuedMissed
    }

    fun recordGrantedPermissions(grantedKeys: Collection<String>) {
        if (grantedKeys.isEmpty()) return
        val existing = getPreviouslyGrantedPermissions().toMutableSet()
        existing.addAll(grantedKeys)
        prefs.edit().putStringSet(KEY_PREV_GRANTED_PERMS, existing).apply()
    }

    fun getPreviouslyGrantedPermissions(): Set<String> {
        return prefs.getStringSet(KEY_PREV_GRANTED_PERMS, emptySet())?.toSet() ?: emptySet()
    }

    fun saveLastHeartbeat(nowMs: Long) {
        prefs.edit().putLong(KEY_LAST_HEARTBEAT_MS, nowMs).apply()
    }

    fun getLastHeartbeat(): Long? {
        val value = prefs.getLong(KEY_LAST_HEARTBEAT_MS, -1L)
        return if (value > 0L) value else null
    }

    fun setTimeJumpFlag(detected: Boolean) {
        prefs.edit().putBoolean(KEY_TIME_JUMP_FLAG, detected).apply()
    }

    fun getTimeJumpFlag(): Boolean = prefs.getBoolean(KEY_TIME_JUMP_FLAG, false)

    fun enqueuePendingCompletion(event: PendingCompletionEvent) {
        val normalizedDate = event.dateKey.trim()
        val normalizedKey = event.prayerKey.trim().lowercase()
        val list = getPendingCompletions().toMutableList()
        if (list.none { it.dateKey.trim() == normalizedDate && it.prayerKey.trim().lowercase() == normalizedKey }) {
            list.add(event)
            savePendingCompletions(list)
        }
    }

    fun getPendingCompletions(): List<PendingCompletionEvent> {
        val raw = prefs.getString(KEY_PENDING_COMPLETIONS, null) ?: return emptyList()
        return try {
            val array = JSONArray(raw)
            val result = mutableListOf<PendingCompletionEvent>()
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                val eventId = obj.optString("eventId", "").trim()
                val prayerKey = obj.optString("prayerKey", "").trim().lowercase()
                val prayerName = obj.optString("prayerName", prayerKey).trim()
                val dateKey = obj.optString("dateKey", "").trim()
                val completedAtIso = obj.optString("completedAtIso", "").trim()
                val rawOutcome = obj.optString("outcome", PendingCompletionEvent.OUTCOME_COMPLETED).trim().lowercase()
                val outcome = if (rawOutcome == PendingCompletionEvent.OUTCOME_MISSED) {
                    PendingCompletionEvent.OUTCOME_MISSED
                } else {
                    PendingCompletionEvent.OUTCOME_COMPLETED
                }
                if (eventId.isNotEmpty() && prayerKey.isNotEmpty() && dateKey.isNotEmpty()) {
                    result.add(
                        PendingCompletionEvent(
                            eventId = eventId,
                            prayerKey = prayerKey,
                            prayerName = prayerName,
                            dateKey = dateKey,
                            completedAtIso = completedAtIso,
                            outcome = outcome
                        )
                    )
                }
            }
            result
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun acknowledgePendingCompletion(eventId: String) {
        val remaining = getPendingCompletions().filterNot { it.eventId == eventId }
        savePendingCompletions(remaining)
    }

    fun setAutoBlockNewAppsEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_AUTO_BLOCK_NEW_APPS, enabled).commit()
    }

    fun isAutoBlockNewAppsEnabled(): Boolean {
        return prefs.getBoolean(KEY_AUTO_BLOCK_NEW_APPS, false)
    }

    fun hasKnownInstalledPackagesSnapshot(): Boolean {
        return prefs.getBoolean(KEY_KNOWN_PACKAGES_INITIALIZED, false)
    }

    fun getKnownInstalledPackages(): Set<String> {
        return prefs.getStringSet(KEY_KNOWN_INSTALLED_PACKAGES, emptySet())?.toSet() ?: emptySet()
    }

    fun saveKnownInstalledPackages(packages: Set<String>) {
        prefs.edit()
            .putStringSet(KEY_KNOWN_INSTALLED_PACKAGES, packages.toSet())
            .putBoolean(KEY_KNOWN_PACKAGES_INITIALIZED, true)
            .commit()
    }

    fun recordPendingPackageDiff(
        newlyAutoBlocked: Set<String>,
        removedPackages: Set<String>
    ) {
        if (newlyAutoBlocked.isEmpty() && removedPackages.isEmpty()) return
        val nextRemoved = (getPendingRemovedPackages() - newlyAutoBlocked) + removedPackages
        val nextAdded = (getPendingAutoBlockedPackages() - removedPackages) + newlyAutoBlocked
        prefs.edit()
            .putStringSet(KEY_PENDING_AUTO_BLOCKED_PACKAGES, nextAdded)
            .putStringSet(KEY_PENDING_REMOVED_PACKAGES, nextRemoved)
            .commit()
    }

    fun getPendingAutoBlockedPackages(): Set<String> {
        return prefs.getStringSet(KEY_PENDING_AUTO_BLOCKED_PACKAGES, emptySet())?.toSet() ?: emptySet()
    }

    fun getPendingRemovedPackages(): Set<String> {
        return prefs.getStringSet(KEY_PENDING_REMOVED_PACKAGES, emptySet())?.toSet() ?: emptySet()
    }

    fun clearPendingAutoBlockedPackages() {
        prefs.edit()
            .remove(KEY_PENDING_AUTO_BLOCKED_PACKAGES)
            .commit()
    }

    fun clearPendingPackageDiff() {
        prefs.edit()
            .remove(KEY_PENDING_AUTO_BLOCKED_PACKAGES)
            .remove(KEY_PENDING_REMOVED_PACKAGES)
            .commit()
    }

    private fun savePendingCompletions(events: List<PendingCompletionEvent>) {
        val array = JSONArray()
        for (ev in events) {
            val obj = JSONObject()
            obj.put("eventId", ev.eventId)
            obj.put("prayerKey", ev.prayerKey)
            obj.put("prayerName", ev.prayerName)
            obj.put("dateKey", ev.dateKey)
            obj.put("completedAtIso", ev.completedAtIso)
            obj.put("outcome", ev.outcome)
            array.put(obj)
        }
        prefs.edit().putString(KEY_PENDING_COMPLETIONS, array.toString()).commit()
    }

    private fun compositeKey(dateKey: String, prayerKey: String): String {
        return "${dateKey.trim().lowercase()}_${prayerKey.trim().lowercase()}"
    }

    companion object {
        private const val PREFS_NAME = "prayfirst_native_lock_store"
        private const val KEY_SCHEDULE_JSON = "synced_schedule_json"
        private const val KEY_PREV_GRANTED_PERMS = "previously_granted_perms"
        private const val KEY_LAST_HEARTBEAT_MS = "last_heartbeat_ms"
        private const val KEY_TIME_JUMP_FLAG = "device_time_jump_flag"
        private const val KEY_PENDING_COMPLETIONS = "pending_completions_json"
        private const val KEY_PENDING_PRAYER_LOCK = "pending_prayer_lock_json"
        private const val KEY_PENDING_PRAYER_LOCKS = "pending_prayer_locks_json"
        private const val KEY_MISSED_PRAYER_KEYS = "missed_prayer_keys_set"
        private const val KEY_FOCUS_SESSION_JSON = "active_focus_session_json"
        private const val KEY_PENDING_FOCUS_EVENTS = "pending_focus_events_json"
        private const val KEY_AUTO_BLOCK_NEW_APPS = "auto_block_new_apps_enabled"
        private const val KEY_KNOWN_INSTALLED_PACKAGES = "known_installed_packages_set"
        private const val KEY_KNOWN_PACKAGES_INITIALIZED = "known_installed_packages_initialized"
        private const val KEY_PENDING_AUTO_BLOCKED_PACKAGES = "pending_auto_blocked_packages_set"
        private const val KEY_PENDING_REMOVED_PACKAGES = "pending_removed_packages_set"
    }
}
