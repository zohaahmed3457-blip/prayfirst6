package com.prayfirst.android

import java.time.Instant
import java.util.UUID

class PrayFirstLockController(
    private val ownPackageName: String = "com.prayfirst.android"
) {
    private var currentSchedule: SynchronizedSchedule? = null
    private val locallyCompletedKeys = mutableSetOf<String>()
    private val locallyMissedKeys = mutableSetOf<String>()
    private val pendingPrayerLocks = mutableListOf<PendingPrayerLock>()
    private var activeFocusSession: FocusModeSession? = null
    private var gracePausedUntilMs: Long? = null
    private var lastHeartbeatMs: Long? = null
    private var homeReturnPackage: String? = null
    private var homeReturnStartedRealMs: Long = 0L

    @Synchronized
    fun restoreMissedKeys(keys: Collection<String>) {
        locallyMissedKeys.clear()
        keys.map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .forEach { locallyMissedKeys.add(it) }
    }

    @Synchronized
    fun getMissedKeys(): Set<String> = locallyMissedKeys.toSet()

    @Synchronized
    fun restorePendingLocks(locks: List<PendingPrayerLock>) {
        pendingPrayerLocks.clear()
        val seenKeys = mutableSetOf<String>()
        val schedule = currentSchedule
        val filtered = locks
            .filter { lock ->
                val composite = completionCompositeKey(lock.dateKey, lock.prayerKey)
                val resolvedByLocal = locallyCompletedKeys.contains(composite) ||
                    locallyMissedKeys.contains(composite)
                val resolvedBySchedule = schedule != null && isPendingLockResolved(schedule, lock)
                !resolvedByLocal && !resolvedBySchedule && seenKeys.add(composite)
            }
            .sortedBy { it.startMs }
        pendingPrayerLocks.addAll(filtered)
    }

    @Synchronized
    fun restorePendingLock(lock: PendingPrayerLock?) {
        restorePendingLocks(listOfNotNull(lock))
    }

    @Synchronized
    fun getPendingLock(): PendingPrayerLock? = pendingPrayerLocks.firstOrNull()

    @Synchronized
    fun getPendingLocks(): List<PendingPrayerLock> = pendingPrayerLocks.toList()

    @JvmOverloads
    fun restoreFocusSession(
        session: FocusModeSession?,
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): PendingFocusEvent? {
        if (session == null || !session.active) {
            activeFocusSession = null
            return null
        }
        if (session.isExpired(wallNowMs, elapsedNowMs, currentBootCount)) {
            activeFocusSession = null
            return PendingFocusEvent(
                eventId = "focus_evt_${session.sessionId}_${UUID.randomUUID().toString().take(8)}",
                sessionId = session.sessionId,
                category = session.category,
                durationMinutes = session.durationMinutes,
                protectedPackages = session.protectedPackages,
                startedAtIso = Instant.ofEpochMilli(session.startWallMs).toString(),
                endedAtIso = Instant.ofEpochMilli(session.endWallMs).toString(),
                status = "completed"
            )
        }
        activeFocusSession = if (!session.isSameBoot(elapsedNowMs, currentBootCount) && elapsedNowMs != null) {
            val remainingMs = (session.endWallMs - wallNowMs).coerceAtLeast(0L)
            session.copy(
                startElapsedMs = elapsedNowMs,
                endElapsedMs = elapsedNowMs + remainingMs,
                bootCount = currentBootCount
            )
        } else {
            session
        }
        return null
    }

    @JvmOverloads
    fun startFocusSession(
        sessionId: String,
        category: String,
        durationMinutes: Int,
        protectedPackages: Set<String>,
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): FocusModeSession? {
        val trimmedId = sessionId.trim()
        if (trimmedId.isEmpty() || durationMinutes !in 1..480) return null
        val sanitizedPackages = protectedPackages
            .map { it.trim() }
            .filter { it.isNotEmpty() && !SystemSafetyAllowlist.isAlwaysAllowed(it, ownPackageName) }
            .toSet()
        if (sanitizedPackages.isEmpty()) return null

        val durationMs = durationMinutes * 60_000L
        val session = FocusModeSession(
            sessionId = trimmedId,
            category = category.trim().lowercase().ifEmpty { "quran" },
            durationMinutes = durationMinutes,
            protectedPackages = sanitizedPackages,
            startWallMs = wallNowMs,
            endWallMs = wallNowMs + durationMs,
            startElapsedMs = elapsedNowMs,
            endElapsedMs = elapsedNowMs?.let { it + durationMs },
            bootCount = currentBootCount,
            active = true
        )
        activeFocusSession = session
        return session
    }

    @JvmOverloads
    fun finishFocusSession(
        expectedSessionId: String? = null,
        reason: String = "cancelled",
        wallNowMs: Long = System.currentTimeMillis()
    ): PendingFocusEvent? {
        val current = activeFocusSession ?: return null
        val normalizedExpected = expectedSessionId?.trim().orEmpty()
        if (normalizedExpected.isNotEmpty() && normalizedExpected != current.sessionId) {
            return null
        }
        activeFocusSession = null
        clearHomeReturnGuard()
        val effectiveStatus = if (reason == "completed") "completed" else "cancelled"
        val endedAtMs = if (effectiveStatus == "completed") {
            minOf(wallNowMs, current.endWallMs)
        } else {
            wallNowMs
        }
        return PendingFocusEvent(
            eventId = "focus_evt_${current.sessionId}_${UUID.randomUUID().toString().take(8)}",
            sessionId = current.sessionId,
            category = current.category,
            durationMinutes = current.durationMinutes,
            protectedPackages = current.protectedPackages,
            startedAtIso = Instant.ofEpochMilli(current.startWallMs).toString(),
            endedAtIso = Instant.ofEpochMilli(endedAtMs).toString(),
            status = effectiveStatus
        )
    }

    @JvmOverloads
    fun reconcileFocusExpiration(
        wallNowMs: Long,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null,
        expectedSessionId: String? = null
    ): PendingFocusEvent? {
        val current = activeFocusSession ?: return null
        val normalizedExpected = expectedSessionId?.trim().orEmpty()
        if (normalizedExpected.isNotEmpty() && normalizedExpected != current.sessionId) {
            return null
        }
        if (!current.isExpired(wallNowMs, elapsedNowMs, currentBootCount)) {
            return null
        }
        activeFocusSession = null
        clearHomeReturnGuard()
        return PendingFocusEvent(
            eventId = "focus_evt_${current.sessionId}_${UUID.randomUUID().toString().take(8)}",
            sessionId = current.sessionId,
            category = current.category,
            durationMinutes = current.durationMinutes,
            protectedPackages = current.protectedPackages,
            startedAtIso = Instant.ofEpochMilli(current.startWallMs).toString(),
            endedAtIso = Instant.ofEpochMilli(current.endWallMs).toString(),
            status = "completed"
        )
    }

    @JvmOverloads
    fun getActiveFocusSession(
        wallNowMs: Long = System.currentTimeMillis(),
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): FocusModeSession? {
        val current = activeFocusSession ?: return null
        if (!current.active || current.isExpired(wallNowMs, elapsedNowMs, currentBootCount)) {
            return null
        }
        return current
    }

    @Synchronized
    @JvmOverloads
    fun syncSchedule(
        schedule: SynchronizedSchedule,
        pendingCompletionKeys: Set<String> = emptySet(),
        pendingMissedKeys: Set<String> = emptySet()
    ) {
        val normalizedPendingComp = pendingCompletionKeys.map { it.trim().lowercase() }.toSet()
        val normalizedPendingMissed = pendingMissedKeys.map { it.trim().lowercase() }.toSet()

        val reconciledWindows = schedule.windows.map { window ->
            val windowDateKey = resolveWindowDateKey(schedule, window)
            val compositeKey = completionCompositeKey(windowDateKey, window.key)
            val hasPendingComp = normalizedPendingComp.contains(compositeKey)
            val hasPendingMissed = normalizedPendingMissed.contains(compositeKey)

            when {
                hasPendingComp && !hasPendingMissed -> {
                    locallyCompletedKeys.add(compositeKey)
                    locallyMissedKeys.remove(compositeKey)
                    if (!window.completed || window.missed) {
                        window.copy(completed = true, missed = false)
                    } else {
                        window
                    }
                }
                hasPendingMissed && !hasPendingComp -> {
                    locallyMissedKeys.add(compositeKey)
                    locallyCompletedKeys.remove(compositeKey)
                    if (window.completed || !window.missed) {
                        window.copy(completed = false, missed = true)
                    } else {
                        window
                    }
                }
                hasPendingComp && hasPendingMissed -> {
                    locallyCompletedKeys.add(compositeKey)
                    locallyMissedKeys.remove(compositeKey)
                    if (!window.completed || window.missed) {
                        window.copy(completed = true, missed = false)
                    } else {
                        window
                    }
                }
                window.completed -> {
                    locallyCompletedKeys.add(compositeKey)
                    locallyMissedKeys.remove(compositeKey)
                    window
                }
                window.missed -> {
                    locallyMissedKeys.add(compositeKey)
                    locallyCompletedKeys.remove(compositeKey)
                    window
                }
                else -> {
                    locallyCompletedKeys.remove(compositeKey)
                    locallyMissedKeys.remove(compositeKey)
                    window
                }
            }
        }

        val reconciledSchedule = if (reconciledWindows != schedule.windows) {
            schedule.copy(windows = reconciledWindows)
        } else {
            schedule
        }
        currentSchedule = reconciledSchedule

        if (!reconciledSchedule.enabled || reconciledSchedule.protectedPackages.isEmpty()) {
            pendingPrayerLocks.clear()
            if (activeFocusSession == null) {
                clearHomeReturnGuard()
            }
            return
        }

        pruneResolvedPendingLocks(reconciledSchedule, normalizedPendingComp, normalizedPendingMissed)
    }

    @Synchronized
    @JvmOverloads
    fun syncFromJson(
        json: String?,
        pendingCompletionKeys: Set<String> = emptySet(),
        pendingMissedKeys: Set<String> = emptySet()
    ): Boolean {
        val parsed = PrayFirstJsonCodec.parseScheduleJson(json) ?: return false
        syncSchedule(parsed, pendingCompletionKeys, pendingMissedKeys)
        return true
    }

    @Synchronized
    fun getSchedule(): SynchronizedSchedule? = currentSchedule

    data class CatalogPackageMutationResult(
        val scheduleUpdated: Boolean,
        val focusSessionUpdated: Boolean,
        val updatedSchedule: SynchronizedSchedule?,
        val updatedFocusSession: FocusModeSession?
    )

    fun applyCatalogReconciliation(
        newlyAutoBlocked: Set<String>,
        removedPackages: Set<String>
    ): CatalogPackageMutationResult {
        val safeAutoBlocked = newlyAutoBlocked
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !PrayFirstAppDiscovery.isExcludedSystemPackage(it, ownPackageName) }
            .toSet()
        val normalizedRemoved = removedPackages
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toSet()

        var scheduleUpdated = false
        val sched = currentSchedule
        if (sched != null) {
            val nextPackages = ((sched.protectedPackages - normalizedRemoved) + safeAutoBlocked).toSet()
            if (nextPackages != sched.protectedPackages) {
                currentSchedule = sched.copy(protectedPackages = nextPackages)
                scheduleUpdated = true
            }
        }

        var focusUpdated = false
        val focus = activeFocusSession
        if (focus != null && focus.active) {
            val nextFocusPackages = ((focus.protectedPackages - normalizedRemoved) + safeAutoBlocked).toSet()
            if (nextFocusPackages != focus.protectedPackages) {
                if (nextFocusPackages.isEmpty()) {
                    activeFocusSession = null
                } else {
                    activeFocusSession = focus.copy(protectedPackages = nextFocusPackages)
                }
                focusUpdated = true
            }
        }

        return CatalogPackageMutationResult(
            scheduleUpdated = scheduleUpdated,
            focusSessionUpdated = focusUpdated,
            updatedSchedule = currentSchedule,
            updatedFocusSession = activeFocusSession
        )
    }

    fun recordHeartbeat(nowMs: Long) {
        lastHeartbeatMs = nowMs
    }

    fun getLastHeartbeatMs(): Long? = lastHeartbeatMs

    fun startGracePause(durationMinutes: Int, nowMs: Long) {
        val clamped = durationMinutes.coerceIn(1, 15)
        gracePausedUntilMs = nowMs + clamped * 60_000L
    }

    fun clearGracePause() {
        gracePausedUntilMs = null
    }

    fun markReturningHomeFromOverlay(blockedPackage: String?, realNowMs: Long) {
        val normalized = blockedPackage?.trim().orEmpty()
        if (normalized.isEmpty()) {
            clearHomeReturnGuard()
            return
        }
        homeReturnPackage = normalized
        homeReturnStartedRealMs = realNowMs
    }

    fun clearHomeReturnGuard() {
        homeReturnPackage = null
        homeReturnStartedRealMs = 0L
    }

    @Synchronized
    fun ensurePendingLockForTime(nowMs: Long): PendingPrayerLock? {
        val schedule = currentSchedule ?: return pendingPrayerLocks.firstOrNull()
        if (!schedule.enabled || schedule.protectedPackages.isEmpty()) {
            pendingPrayerLocks.clear()
            return null
        }

        pruneResolvedPendingLocks(schedule)

        val currentWindow = findWindowAt(nowMs)
        if (currentWindow != null && !isWindowResolved(schedule, currentWindow)) {
            val windowDateKey = resolveWindowDateKey(schedule, currentWindow)
            appendPendingLockIfAbsent(
                PendingPrayerLock(
                    dateKey = windowDateKey,
                    prayerKey = currentWindow.key,
                    prayerName = currentWindow.name,
                    startMs = currentWindow.startMs,
                    endMs = currentWindow.endMs,
                    lockedSinceMs = nowMs,
                    state = PendingPrayerLock.STATE_PENDING
                )
            )
        }
        return pendingPrayerLocks.firstOrNull()
    }

    @Synchronized
    fun reconcileMissedWindowsSinceLastHeartbeat(
        lastAliveMs: Long?,
        nowMs: Long
    ): PendingPrayerLock? {
        val schedule = currentSchedule ?: return pendingPrayerLocks.firstOrNull()
        if (!schedule.enabled || schedule.protectedPackages.isEmpty()) {
            pendingPrayerLocks.clear()
            return null
        }

        pruneResolvedPendingLocks(schedule)

        if (lastAliveMs != null && lastAliveMs > 0L && nowMs > lastAliveMs) {
            val missedWindows = schedule.windows
                .sortedBy { it.startMs }
                .filter { window ->
                    window.startMs <= nowMs &&
                        window.endMs > lastAliveMs &&
                        !isWindowResolved(schedule, window)
                }
            for (window in missedWindows) {
                val windowDateKey = resolveWindowDateKey(schedule, window)
                appendPendingLockIfAbsent(
                    PendingPrayerLock(
                        dateKey = windowDateKey,
                        prayerKey = window.key,
                        prayerName = window.name,
                        startMs = window.startMs,
                        endMs = window.endMs,
                        lockedSinceMs = window.startMs,
                        state = PendingPrayerLock.STATE_PENDING
                    )
                )
            }
        }

        return pendingPrayerLocks.firstOrNull()
    }

    @Synchronized
    @JvmOverloads
    fun markPrayerCompleted(
        prayerKey: String,
        dateKey: String,
        prayerName: String? = null,
        nowMs: Long = System.currentTimeMillis()
    ): PendingCompletionEvent {
        return resolvePendingPrayerDecision(
            prayerKey = prayerKey,
            dateKey = dateKey,
            prayerName = prayerName,
            outcome = PendingCompletionEvent.OUTCOME_COMPLETED,
            nowMs = nowMs
        )
    }

    @Synchronized
    @JvmOverloads
    fun markPrayerMissed(
        prayerKey: String,
        dateKey: String,
        prayerName: String? = null,
        nowMs: Long = System.currentTimeMillis()
    ): PendingCompletionEvent {
        return resolvePendingPrayerDecision(
            prayerKey = prayerKey,
            dateKey = dateKey,
            prayerName = prayerName,
            outcome = PendingCompletionEvent.OUTCOME_MISSED,
            nowMs = nowMs
        )
    }

    private fun resolvePendingPrayerDecision(
        prayerKey: String,
        dateKey: String,
        prayerName: String?,
        outcome: String,
        nowMs: Long
    ): PendingCompletionEvent {
        val normalizedKey = prayerKey.lowercase().trim()
        val effectiveDateKey = dateKey.trim().ifEmpty {
            pendingPrayerLocks.firstOrNull { it.prayerKey == normalizedKey }?.dateKey
                ?: findWindowAt(nowMs)?.let { win -> currentSchedule?.let { resolveWindowDateKey(it, win) } }
                ?: currentSchedule?.scheduleDateKey
                ?: ""
        }
        val composite = completionCompositeKey(effectiveDateKey, normalizedKey)
        if (outcome == PendingCompletionEvent.OUTCOME_MISSED) {
            locallyMissedKeys.add(composite)
            locallyCompletedKeys.remove(composite)
        } else {
            locallyCompletedKeys.add(composite)
            locallyMissedKeys.remove(composite)
        }

        gracePausedUntilMs = null
        clearHomeReturnGuard()

        pendingPrayerLocks.removeAll { pending ->
            pending.prayerKey == normalizedKey &&
                (effectiveDateKey.isEmpty() || pending.dateKey.trim() == effectiveDateKey)
        }

        val resolvedName = prayerName?.trim()?.takeIf { it.isNotEmpty() }
            ?: currentSchedule?.let { sched ->
                sched.windows.firstOrNull {
                    it.key == normalizedKey &&
                        (effectiveDateKey.isEmpty() || resolveWindowDateKey(sched, it) == effectiveDateKey)
                }?.name ?: sched.windows.firstOrNull { it.key == normalizedKey }?.name
            }
            ?: normalizedKey.replaceFirstChar { it.uppercase() }

        currentSchedule?.let { sched ->
            val updatedWindows = sched.windows.map { w ->
                val wDateKey = resolveWindowDateKey(sched, w)
                if (w.key == normalizedKey && (effectiveDateKey.isEmpty() || wDateKey == effectiveDateKey)) {
                    if (outcome == PendingCompletionEvent.OUTCOME_MISSED) {
                        w.copy(completed = false, missed = true)
                    } else {
                        w.copy(completed = true, missed = false)
                    }
                } else {
                    w
                }
            }
            currentSchedule = sched.copy(
                windows = updatedWindows,
                activePrayerKey = if (sched.activePrayerKey == normalizedKey) null else sched.activePrayerKey
            )
        }

        return PendingCompletionEvent(
            eventId = "native_${outcome}_${effectiveDateKey}_${normalizedKey}_${UUID.randomUUID().toString().take(8)}",
            prayerKey = normalizedKey,
            prayerName = resolvedName,
            dateKey = effectiveDateKey,
            completedAtIso = Instant.ofEpochMilli(nowMs).toString(),
            outcome = outcome
        )
    }

    @Synchronized
    fun findWindowAt(nowMs: Long): SynchronizedPrayerWindow? {
        val schedule = currentSchedule ?: return null
        return schedule.windows.firstOrNull { window ->
            nowMs >= window.startMs && nowMs < window.endMs
        }
    }

    private fun resolveWindowDateKey(schedule: SynchronizedSchedule, window: SynchronizedPrayerWindow): String {
        return window.dateKey?.trim()?.takeIf { it.isNotEmpty() } ?: schedule.scheduleDateKey.trim()
    }

    fun isWindowCompleted(schedule: SynchronizedSchedule, window: SynchronizedPrayerWindow): Boolean {
        val windowDateKey = resolveWindowDateKey(schedule, window)
        return window.completed ||
            locallyCompletedKeys.contains(completionCompositeKey(windowDateKey, window.key))
    }

    fun isWindowMissed(schedule: SynchronizedSchedule, window: SynchronizedPrayerWindow): Boolean {
        val windowDateKey = resolveWindowDateKey(schedule, window)
        return window.missed ||
            locallyMissedKeys.contains(completionCompositeKey(windowDateKey, window.key))
    }

    fun isWindowResolved(schedule: SynchronizedSchedule, window: SynchronizedPrayerWindow): Boolean {
        return isWindowCompleted(schedule, window) || isWindowMissed(schedule, window)
    }

    private fun isPendingLockResolved(
        schedule: SynchronizedSchedule,
        pending: PendingPrayerLock,
        pendingCompletionKeys: Set<String> = emptySet(),
        pendingMissedKeys: Set<String> = emptySet()
    ): Boolean {
        val composite = completionCompositeKey(pending.dateKey, pending.prayerKey)
        if (locallyCompletedKeys.contains(composite) ||
            locallyMissedKeys.contains(composite) ||
            pendingCompletionKeys.contains(composite) ||
            pendingMissedKeys.contains(composite)
        ) {
            return true
        }
        val matchingWindow = schedule.windows.firstOrNull { w ->
            w.key == pending.prayerKey && resolveWindowDateKey(schedule, w) == pending.dateKey.trim()
        }
        return matchingWindow != null && (matchingWindow.completed || matchingWindow.missed)
    }

    private fun pruneResolvedPendingLocks(
        schedule: SynchronizedSchedule,
        pendingCompletionKeys: Set<String> = emptySet(),
        pendingMissedKeys: Set<String> = emptySet()
    ) {
        pendingPrayerLocks.removeAll { pending ->
            isPendingLockResolved(schedule, pending, pendingCompletionKeys, pendingMissedKeys)
        }
        pendingPrayerLocks.sortBy { it.startMs }
    }

    private fun appendPendingLockIfAbsent(lock: PendingPrayerLock) {
        val composite = completionCompositeKey(lock.dateKey, lock.prayerKey)
        if (pendingPrayerLocks.none { completionCompositeKey(it.dateKey, it.prayerKey) == composite }) {
            pendingPrayerLocks.add(lock)
            pendingPrayerLocks.sortBy { it.startMs }
        }
    }

    @Synchronized
    fun activeLockWindow(nowMs: Long): SynchronizedPrayerWindow? {
        val schedule = currentSchedule ?: return null
        if (!schedule.enabled || schedule.protectedPackages.isEmpty()) return null
        val pending = pendingPrayerLocks.firstOrNull { !isPendingLockResolved(schedule, it) }
        if (pending != null) {
            return pending.toWindow().copy(dateKey = pending.dateKey)
        }
        val window = findWindowAt(nowMs) ?: return null
        return if (isWindowResolved(schedule, window)) null else window
    }

    @Synchronized
    fun findNextScheduledTransitionMs(nowMs: Long): Long? {
        val schedule = currentSchedule ?: return null
        if (!schedule.enabled) return null
        val candidates = mutableListOf<Long>()
        for (window in schedule.windows) {
            if (window.startMs > nowMs) candidates.add(window.startMs)
            if (window.endMs > nowMs) candidates.add(window.endMs)
        }
        return candidates.minOrNull()
    }

    @Synchronized
    fun findNextUnresolvedWindowStartMs(nowMs: Long): Long? {
        val schedule = currentSchedule ?: return null
        if (!schedule.enabled || schedule.protectedPackages.isEmpty()) return null
        return schedule.windows
            .asSequence()
            .filter { it.startMs > nowMs && !isWindowResolved(schedule, it) }
            .map { it.startMs }
            .minOrNull()
    }

    @Synchronized
    @JvmOverloads
    fun computeNextMonitorDelayMs(
        nowMs: Long,
        isInteractive: Boolean,
        activePollMs: Long = DEFAULT_ACTIVE_POLL_MS,
        idlePollMs: Long = DEFAULT_IDLE_POLL_MS,
        preBoundaryLeadMs: Long = DEFAULT_PRE_BOUNDARY_LEAD_MS,
        realNowMs: Long = nowMs,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): Long? {
        val schedule = currentSchedule
        val salahEnabled = schedule != null && schedule.enabled && schedule.protectedPackages.isNotEmpty()
        val activeFocus = getActiveFocusSession(realNowMs, elapsedNowMs, currentBootCount)
        if (!salahEnabled && activeFocus == null) {
            return null
        }
        if (!isInteractive) {
            return null
        }

        val activeWindow = if (salahEnabled) activeLockWindow(nowMs) else null
        val nextWindowStartMs = if (salahEnabled) findNextUnresolvedWindowStartMs(nowMs) else null

        if (activeWindow != null || activeFocus != null) {
            var delay = activePollMs
            if (activeWindow != null && nowMs < activeWindow.endMs) {
                delay = minOf(delay, (activeWindow.endMs - nowMs).coerceAtLeast(1L))
            }
            if (activeFocus != null) {
                val focusRemaining = activeFocus.remainingMs(realNowMs, elapsedNowMs, currentBootCount).coerceAtLeast(1L)
                delay = minOf(delay, focusRemaining)
            }
            if (nextWindowStartMs != null) {
                delay = minOf(delay, (nextWindowStartMs - nowMs).coerceAtLeast(1L))
            }
            return delay.coerceAtLeast(1L)
        }

        if (nextWindowStartMs != null) {
            val untilStartMs = (nextWindowStartMs - nowMs).coerceAtLeast(1L)
            if (untilStartMs <= preBoundaryLeadMs) {
                return minOf(activePollMs, untilStartMs).coerceAtLeast(1L)
            }
            return minOf(idlePollMs, untilStartMs).coerceAtLeast(1L)
        }

        return idlePollMs.coerceAtLeast(1L)
    }

    @Synchronized
    @JvmOverloads
    fun evaluateForegroundPackage(
        foregroundPackage: String?,
        nowMs: Long,
        hasRequiredPermissions: Boolean,
        foregroundEventTimestampMs: Long? = null,
        realNowMs: Long = nowMs,
        elapsedNowMs: Long? = null,
        currentBootCount: Int? = null
    ): ForegroundEvaluationResult {
        reconcileFocusExpiration(realNowMs, elapsedNowMs, currentBootCount)
        val focusSession = getActiveFocusSession(realNowMs, elapsedNowMs, currentBootCount)
        val schedule = currentSchedule

        if (schedule == null && focusSession == null) {
            clearHomeReturnGuard()
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_NO_ACTIVE_WINDOW,
                shouldLock = false
            )
        }

        if (schedule != null && !schedule.enabled && focusSession == null) {
            clearHomeReturnGuard()
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_LOCK_DISABLED,
                shouldLock = false
            )
        }

        if (!hasRequiredPermissions) {
            clearHomeReturnGuard()
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_MISSING_PERMISSIONS,
                shouldLock = false,
                activeFocusSession = focusSession
            )
        }

        val returningPkg = homeReturnPackage
        if (returningPkg != null) {
            val normalizedForeground = foregroundPackage?.trim().orEmpty()
            val switchedToAnotherPackage = normalizedForeground.isNotEmpty() && normalizedForeground != returningPkg
            val hasFreshReopenEvent = foregroundEventTimestampMs != null &&
                foregroundEventTimestampMs > homeReturnStartedRealMs + HOME_RETURN_EVENT_GRACE_MS
            val timedOut = realNowMs - homeReturnStartedRealMs >= HOME_RETURN_TRANSITION_TIMEOUT_MS

            if (switchedToAnotherPackage || hasFreshReopenEvent || timedOut) {
                clearHomeReturnGuard()
            } else {
                val activePendingOrWindow = if (schedule != null && schedule.enabled) {
                    pendingPrayerLocks
                        .firstOrNull { !isPendingLockResolved(schedule, it) }
                        ?.toWindow()
                        ?: findWindowAt(nowMs)?.takeIf { !isWindowResolved(schedule, it) }
                } else {
                    null
                }
                return ForegroundEvaluationResult(
                    outcome = LockDecisionOutcome.ALLOW_TRANSIENT_HOME_RETURN,
                    shouldLock = false,
                    activeWindow = activePendingOrWindow,
                    targetPackage = normalizedForeground.ifEmpty { null },
                    lockSource = LockSource.NONE,
                    activeFocusSession = focusSession
                )
            }
        }

        if (SystemSafetyAllowlist.isAlwaysAllowed(foregroundPackage, ownPackageName)) {
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_SYSTEM_SAFE,
                shouldLock = false,
                targetPackage = foregroundPackage,
                activeFocusSession = focusSession
            )
        }

        val normalizedPkg = foregroundPackage?.trim().orEmpty()
        val salahHasPackages = schedule != null && schedule.enabled && schedule.protectedPackages.isNotEmpty()
        val focusProtectsPkg = focusSession != null && focusSession.protectedPackages.contains(normalizedPkg)
        val salahProtectsPkg = salahHasPackages && schedule!!.protectedPackages.contains(normalizedPkg)

        // Check Salah Lock first when enabled and protecting this package
        if (salahProtectsPkg && schedule != null) {
            val pending = ensurePendingLockForTime(nowMs)
            if (pending != null) {
                val activePendingWindow = pending.toWindow()
                val graceUntil = gracePausedUntilMs
                if (graceUntil != null && nowMs < graceUntil) {
                    if (focusProtectsPkg) {
                        return ForegroundEvaluationResult(
                            outcome = LockDecisionOutcome.LOCK_REQUIRED,
                            shouldLock = true,
                            activeWindow = null,
                            targetPackage = normalizedPkg,
                            lockSource = LockSource.FOCUS,
                            activeFocusSession = focusSession
                        )
                    }
                    return ForegroundEvaluationResult(
                        outcome = LockDecisionOutcome.ALLOW_GRACE_PAUSED,
                        shouldLock = false,
                        activeWindow = activePendingWindow,
                        targetPackage = normalizedPkg
                    )
                }
                return ForegroundEvaluationResult(
                    outcome = LockDecisionOutcome.LOCK_REQUIRED,
                    shouldLock = true,
                    activeWindow = activePendingWindow,
                    targetPackage = normalizedPkg,
                    lockSource = LockSource.SALAH,
                    activeFocusSession = focusSession
                )
            }

            val currentWindow = findWindowAt(nowMs)
            if (currentWindow != null && !isWindowResolved(schedule, currentWindow)) {
                val graceUntil = gracePausedUntilMs
                if (graceUntil != null && nowMs < graceUntil) {
                    if (focusProtectsPkg) {
                        return ForegroundEvaluationResult(
                            outcome = LockDecisionOutcome.LOCK_REQUIRED,
                            shouldLock = true,
                            activeWindow = null,
                            targetPackage = normalizedPkg,
                            lockSource = LockSource.FOCUS,
                            activeFocusSession = focusSession
                        )
                    }
                    return ForegroundEvaluationResult(
                        outcome = LockDecisionOutcome.ALLOW_GRACE_PAUSED,
                        shouldLock = false,
                        activeWindow = currentWindow,
                        targetPackage = normalizedPkg
                    )
                }

                return ForegroundEvaluationResult(
                    outcome = LockDecisionOutcome.LOCK_REQUIRED,
                    shouldLock = true,
                    activeWindow = currentWindow,
                    targetPackage = normalizedPkg,
                    lockSource = LockSource.SALAH,
                    activeFocusSession = focusSession
                )
            }

            // Salah did not require a lock (no active window or already completed/missed).
            // Check Focus Mode independently before returning Salah's allow outcome.
            if (focusProtectsPkg) {
                return ForegroundEvaluationResult(
                    outcome = LockDecisionOutcome.LOCK_REQUIRED,
                    shouldLock = true,
                    activeWindow = null,
                    targetPackage = normalizedPkg,
                    lockSource = LockSource.FOCUS,
                    activeFocusSession = focusSession
                )
            }

            if (currentWindow == null) {
                return ForegroundEvaluationResult(
                    outcome = LockDecisionOutcome.ALLOW_NO_ACTIVE_WINDOW,
                    shouldLock = false,
                    targetPackage = normalizedPkg
                )
            }

            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_PRAYER_COMPLETED,
                shouldLock = false,
                activeWindow = currentWindow,
                targetPackage = normalizedPkg
            )
        }

        // Focus Mode protects this package even when Salah Lock is disabled, unconfigured, or doesn't include it
        if (focusProtectsPkg) {
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.LOCK_REQUIRED,
                shouldLock = true,
                activeWindow = null,
                targetPackage = normalizedPkg,
                lockSource = LockSource.FOCUS,
                activeFocusSession = focusSession
            )
        }

        if (schedule != null && schedule.enabled && schedule.protectedPackages.isEmpty() && focusSession == null) {
            return ForegroundEvaluationResult(
                outcome = LockDecisionOutcome.ALLOW_NO_SELECTED_PACKAGES,
                shouldLock = false,
                targetPackage = foregroundPackage
            )
        }

        return ForegroundEvaluationResult(
            outcome = LockDecisionOutcome.ALLOW_UNPROTECTED_APP,
            shouldLock = false,
            targetPackage = normalizedPkg,
            activeFocusSession = focusSession
        )
    }

    fun computeUnavailableSelectedPackages(installedPackages: Set<String>): List<String> {
        val schedule = currentSchedule ?: return emptyList()
        return schedule.protectedPackages.filter { !installedPackages.contains(it) }
    }

    private fun completionCompositeKey(dateKey: String, prayerKey: String): String {
        return "${dateKey.trim().lowercase()}_${prayerKey.trim().lowercase()}"
    }

    companion object {
        const val DEFAULT_ACTIVE_POLL_MS = 500L
        const val DEFAULT_IDLE_POLL_MS = 3_500L
        const val DEFAULT_PRE_BOUNDARY_LEAD_MS = 15_000L
        private const val HOME_RETURN_EVENT_GRACE_MS = 150L
        private const val HOME_RETURN_TRANSITION_TIMEOUT_MS = 1200L
    }
}

object ForegroundPackageFilter {
    private val TRANSIENT_NOISE_PACKAGES = setOf(
        "android",
        "com.android.systemui",
        "com.google.android.gms",
        "com.google.android.gsf"
    )

    fun isTransientNoisePackage(
        packageName: String?,
        imePackages: Set<String> = emptySet()
    ): Boolean {
        if (packageName.isNullOrBlank()) return true
        val normalized = packageName.trim().lowercase()
        if (TRANSIENT_NOISE_PACKAGES.contains(normalized)) return true
        if (imePackages.any { it.trim().equals(normalized, ignoreCase = true) }) return true
        if (normalized.contains(".inputmethod") ||
            normalized == "com.samsung.android.honeyboard" ||
            normalized.contains("gboard") ||
            normalized.contains("swiftkey")
        ) {
            return true
        }
        return false
    }
}
