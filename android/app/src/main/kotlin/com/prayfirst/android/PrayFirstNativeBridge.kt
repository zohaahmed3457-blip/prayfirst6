package com.prayfirst.android

import android.content.Context
import android.os.SystemClock
import android.util.Log
import android.webkit.JavascriptInterface
import java.lang.ref.WeakReference

class PrayFirstNativeBridge(context: Context) {

    private val appContext = context.applicationContext
    private val store by lazy { PrayFirstScheduleStore(appContext) }
    private val appsProvider by lazy { PrayFirstInstalledAppsProvider(appContext) }
    private val permissionManager by lazy { PrayFirstPermissionManager(appContext, store) }
    private val controller: PrayFirstLockController
        get() = PrayFirstProtectionRuntime.ensureControllerLoaded(appContext)

    @Volatile
    private var hostActivityRef: WeakReference<PrayFirstActivity>? = null

    fun attachActivity(activity: PrayFirstActivity?) {
        hostActivityRef = activity?.let { WeakReference(it) }
    }

    @JavascriptInterface
    fun isDebugBuild(): Boolean {
        return BuildConfig.DEBUG
    }

    @JavascriptInterface
    fun startGoogleSignIn() {
        try {
            val activity = hostActivityRef?.get()
            if (activity == null || activity.isFinishing || activity.isDestroyed) {
                Log.w(TAG, "startGoogleSignIn called while host activity is unavailable")
                return
            }
            activity.startNativeGoogleSignIn()
        } catch (t: Throwable) {
            Log.e(TAG, "startGoogleSignIn failed safely", t)
        }
    }

    @JavascriptInterface
    fun signOutNativeGoogle() {
        try {
            val activity = hostActivityRef?.get()
            if (activity != null) {
                activity.signOutNativeGoogle()
            } else {
                PrayFirstGoogleAuthManager().clearSignInState(appContext)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "signOutNativeGoogle failed safely", t)
        }
    }

    @JavascriptInterface
    fun hasLocationPermission(): Boolean {
        return try {
            permissionManager.hasLocationPermission()
        } catch (t: Throwable) {
            Log.e(TAG, "hasLocationPermission failed safely", t)
            false
        }
    }

    @JavascriptInterface
    fun requestCurrentLocation() {
        try {
            val activity = hostActivityRef?.get()
            if (activity == null || activity.isFinishing || activity.isDestroyed) {
                Log.w(TAG, "requestCurrentLocation called while host activity is unavailable")
                return
            }
            activity.startNativeLocationRequest()
        } catch (t: Throwable) {
            Log.e(TAG, "requestCurrentLocation failed safely", t)
        }
    }

    @JavascriptInterface
    fun setDebugSimulatedClock(active: Boolean, baseSimulatedMs: Double, baseRealMs: Double) {
        if (!BuildConfig.DEBUG) return
        try {
            PrayFirstSalahLockLog.d(
                "bridge call: setDebugSimulatedClock active=$active baseSimulatedMs=${baseSimulatedMs.toLong()}"
            )
            val wasSimActive = PrayFirstProtectionRuntime.isDebugSimulatedClockActive()
            PrayFirstProtectionRuntime.setDebugSimulatedClock(
                active = active,
                baseSimulatedMs = baseSimulatedMs.toLong(),
                baseRealMs = baseRealMs.toLong()
            )
            if (wasSimActive && !active) {
                controller.restorePendingLocks(emptyList())
            }
            val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs()
            controller.ensurePendingLockForTime(effectiveNowMs)
            store.savePendingPrayerLocks(controller.getPendingLocks())

            val schedule = controller.getSchedule() ?: store.loadSchedule()
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
            val needsProtection = (schedule != null &&
                schedule.enabled &&
                schedule.protectedPackages.isNotEmpty()) ||
                controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) != null
            if (needsProtection && permissionManager.hasRequiredBlockingPermissions()) {
                PrayFirstProtectionService.startOrUpdate(appContext)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "setDebugSimulatedClock failed safely", t)
        }
    }

    @JavascriptInterface
    fun getInstalledAppsJson(): String {
        return try {
            val snapshot = PrayFirstProtectionRuntime.reconcileInstalledApps(appContext, notifyWebView = false)
            PrayFirstSalahLockLog.d(
                "bridge call: getInstalledAppsJson success=${snapshot.discoveryResult.success} count=${snapshot.discoveryResult.apps.size}"
            )
            PrayFirstJsonCodec.installedAppsToJson(snapshot.discoveryResult.apps)
        } catch (t: Throwable) {
            Log.e(TAG, "getInstalledAppsJson failed safely", t)
            "[]"
        }
    }

    @JavascriptInterface
    fun getInstalledAppsResultJson(): String {
        return try {
            val snapshot = PrayFirstProtectionRuntime.reconcileInstalledApps(appContext, notifyWebView = false)
            PrayFirstSalahLockLog.d(
                "bridge call: getInstalledAppsResultJson success=${snapshot.discoveryResult.success} " +
                    "count=${snapshot.discoveryResult.apps.size} autoBlock=${snapshot.autoBlockNewApps} " +
                    "added=${snapshot.newlyAutoBlockedPackages.size} removed=${snapshot.removedPackages.size}"
            )
            PrayFirstJsonCodec.installedAppsResultToJson(
                result = snapshot.discoveryResult,
                autoBlockNewApps = snapshot.autoBlockNewApps,
                newlyAutoBlockedPackages = snapshot.newlyAutoBlockedPackages,
                removedPackages = snapshot.removedPackages
            )
        } catch (t: Throwable) {
            Log.e(TAG, "getInstalledAppsResultJson failed safely", t)
            PrayFirstJsonCodec.installedAppsResultToJson(
                result = InstalledAppsDiscoveryResult(
                    success = false,
                    apps = emptyList(),
                    errorMessage = "Unable to inspect installed Android applications right now. Tap Retry to scan again."
                ),
                autoBlockNewApps = runCatching { store.isAutoBlockNewAppsEnabled() }.getOrDefault(false)
            )
        }
    }

    @JavascriptInterface
    fun isAutoBlockNewAppsEnabled(): Boolean {
        return try {
            store.isAutoBlockNewAppsEnabled()
        } catch (t: Throwable) {
            Log.e(TAG, "isAutoBlockNewAppsEnabled failed safely", t)
            false
        }
    }

    @JavascriptInterface
    fun setAutoBlockNewApps(enabled: Boolean): Boolean {
        return try {
            val wasEnabled = store.isAutoBlockNewAppsEnabled()
            if (enabled && !wasEnabled) {
                // Capture current installed apps baseline BEFORE enabling auto-block so apps
                // installed while Auto-Blocking was OFF are never retroactively auto-blocked.
                store.setAutoBlockNewAppsEnabled(false)
                store.clearPendingAutoBlockedPackages()
                PrayFirstProtectionRuntime.reconcileInstalledApps(appContext, notifyWebView = false)
                store.setAutoBlockNewAppsEnabled(true)
            } else if (!enabled) {
                store.setAutoBlockNewAppsEnabled(false)
                store.clearPendingAutoBlockedPackages()
            } else if (!store.hasKnownInstalledPackagesSnapshot()) {
                PrayFirstProtectionRuntime.reconcileInstalledApps(appContext, notifyWebView = false)
            }
            PrayFirstSalahLockLog.d("bridge call: setAutoBlockNewApps enabled=$enabled")
            store.isAutoBlockNewAppsEnabled()
        } catch (t: Throwable) {
            Log.e(TAG, "setAutoBlockNewApps failed safely", t)
            false
        }
    }

    @JavascriptInterface
    fun acknowledgeInstalledAppsDiff() {
        try {
            store.clearPendingPackageDiff()
        } catch (t: Throwable) {
            Log.e(TAG, "acknowledgeInstalledAppsDiff failed safely", t)
        }
    }

    @JavascriptInterface
    fun getPermissionStatusJson(): String {
        return try {
            val statuses = permissionManager.getPermissionStatuses()
            PrayFirstSalahLockLog.d(
                "bridge call: getPermissionStatusJson permissions=${statuses.joinToString { "${it.key}=${it.granted}" }}"
            )
            PrayFirstJsonCodec.permissionsToJson(statuses)
        } catch (t: Throwable) {
            Log.e(TAG, "getPermissionStatusJson failed safely", t)
            "[]"
        }
    }

    @JavascriptInterface
    fun getProtectionHealthJson(): String {
        return try {
            val statuses = permissionManager.getPermissionStatuses()
            val missing = permissionManager.computeMissingBlockingPermissions(statuses)
            val revoked = permissionManager.computeRevokedBlockingPermissions(statuses)
            val batteryExempt = statuses.firstOrNull { it.key == "battery_optimization" }?.granted ?: false

            val installedIds = appsProvider.getLaunchableInstalledApps().map { it.id }.toSet()
            val unavailable = controller.computeUnavailableSelectedPackages(installedIds)
            val schedule = controller.getSchedule() ?: store.loadSchedule()
            val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs()
            val activeWindow = controller.activeLockWindow(effectiveNowMs)
            val running = PrayFirstProtectionRuntime.isServiceRunning.get()

            PrayFirstSalahLockLog.d(
                "bridge call: getProtectionHealthJson serviceRunning=$running missing=$missing revoked=$revoked " +
                    "scheduleSync=${schedule != null} activeWindow=${activeWindow?.key ?: "none"}"
            )

            val health = NativeHealthSnapshot(
                androidHostAvailable = true,
                bridgeConnected = true,
                protectionServiceRunning = running,
                scheduleSynchronized = schedule != null,
                scheduleDateKey = schedule?.scheduleDateKey,
                lastHeartbeatMs = controller.getLastHeartbeatMs() ?: store.getLastHeartbeat(),
                missingPermissions = missing,
                revokedPermissions = revoked,
                unavailableAppIds = unavailable,
                batteryOptimizationExempt = batteryExempt,
                deviceTimeJumpDetected = store.getTimeJumpFlag(),
                activePrayerKey = activeWindow?.key,
                activePrayerName = activeWindow?.name,
                pendingLock = controller.getPendingLock(),
                pendingLocks = controller.getPendingLocks()
            )
            PrayFirstJsonCodec.healthToJson(health)
        } catch (t: Throwable) {
            Log.e(TAG, "getProtectionHealthJson failed safely", t)
            "{}"
        }
    }

    @JavascriptInterface
    fun isProtectionServiceRunning(): Boolean {
        return try {
            val running = PrayFirstProtectionRuntime.isServiceRunning.get()
            PrayFirstSalahLockLog.d("bridge call: isProtectionServiceRunning=$running")
            running
        } catch (t: Throwable) {
            Log.e(TAG, "isProtectionServiceRunning failed safely", t)
            false
        }
    }

    @JavascriptInterface
    fun restartProtectionService(): Boolean {
        return try {
            val hasPerms = permissionManager.hasRequiredBlockingPermissions()
            PrayFirstSalahLockLog.d("bridge call: restartProtectionService hasRequiredPermissions=$hasPerms")
            if (!hasPerms) {
                return false
            }
            val schedule = controller.getSchedule() ?: store.loadSchedule()
            if (schedule != null) {
                PrayFirstScheduleReceiver.rescheduleAlarms(
                    appContext,
                    schedule,
                    PrayFirstProtectionRuntime.effectiveNowMs()
                )
            }
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
            controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)?.let { activeFocus ->
                PrayFirstScheduleReceiver.scheduleFocusExpirationAlarm(appContext, activeFocus, elapsedNowMs)
            }
            PrayFirstProtectionService.startOrUpdate(appContext)
        } catch (t: Throwable) {
            Log.e(TAG, "restartProtectionService failed safely", t)
            false
        }
    }

    @JavascriptInterface
    fun openPermissionSettings(permissionKey: String?) {
        try {
            val key = permissionKey?.trim().orEmpty()
            PrayFirstSalahLockLog.d("bridge call: openPermissionSettings key=$key")
            if (key.isEmpty()) return
            permissionManager.openPermissionSettings(key)
        } catch (t: Throwable) {
            Log.e(TAG, "openPermissionSettings failed safely", t)
        }
    }

    @JavascriptInterface
    fun syncSchedule(jsonPayload: String?) {
        try {
            val parsedRaw = PrayFirstJsonCodec.parseScheduleJson(jsonPayload) ?: return
            val pendingAdded = if (store.isAutoBlockNewAppsEnabled()) {
                store.getPendingAutoBlockedPackages()
                    .filter { !PrayFirstAppDiscovery.isExcludedSystemPackage(it, appContext.packageName) }
                    .toSet()
            } else {
                emptySet()
            }
            val pendingRemoved = store.getPendingRemovedPackages()
            val mergedPackages = ((parsedRaw.protectedPackages - pendingRemoved) + pendingAdded).toSet()
            val parsed = if (mergedPackages != parsedRaw.protectedPackages) {
                parsedRaw.copy(protectedPackages = mergedPackages)
            } else {
                parsedRaw
            }
            if (parsed !== parsedRaw) {
                store.saveScheduleJson(PrayFirstJsonCodec.scheduleToJson(parsed))
            } else if (!jsonPayload.isNullOrBlank()) {
                store.saveScheduleJson(jsonPayload)
            }
            store.setTimeJumpFlag(false)
            controller.restoreMissedKeys(store.getMissedPrayerKeys())
            controller.syncSchedule(parsed, store.getPendingCompletionKeys(), store.getPendingMissedKeys())

            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
            val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs(realNowMs)
            controller.ensurePendingLockForTime(effectiveNowMs)
            store.savePendingPrayerLocks(controller.getPendingLocks())
            PrayFirstScheduleReceiver.rescheduleAlarms(appContext, parsed, effectiveNowMs)

            val hasRequiredPerms = permissionManager.hasRequiredBlockingPermissions()
            val focusActive = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) != null
            PrayFirstSalahLockLog.d(
                "bridge call: syncSchedule enabled=${parsed.enabled} dateKey=${parsed.scheduleDateKey} " +
                    "packages=${parsed.protectedPackages.size} ${parsed.protectedPackages} " +
                    "windows=${parsed.windows.size} activeWindow=${controller.activeLockWindow(effectiveNowMs)?.key ?: "none"} " +
                    "focusActive=$focusActive hasRequiredPermissions=$hasRequiredPerms"
            )

            val needsSalah = parsed.enabled && parsed.protectedPackages.isNotEmpty()
            if ((needsSalah || focusActive) && hasRequiredPerms) {
                PrayFirstProtectionService.startOrUpdate(appContext)
            } else if (!needsSalah && !focusActive) {
                PrayFirstProtectionService.stop(appContext)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "syncSchedule failed safely", t)
        }
    }

    @JavascriptInterface
    fun startFocusSession(jsonPayload: String?): String {
        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
        return try {
            val payload = PrayFirstJsonCodec.parseStartFocusPayloadJson(jsonPayload)
                ?: return PrayFirstJsonCodec.focusStateResponseToJson(
                    session = null,
                    wallNowMs = realNowMs,
                    errorCode = "invalid_focus_request",
                    errorMessage = "Choose a valid duration and at least one app to start Focus Mode."
                )

            if (!permissionManager.hasRequiredBlockingPermissions()) {
                return PrayFirstJsonCodec.focusStateResponseToJson(
                    session = null,
                    wallNowMs = realNowMs,
                    errorCode = "missing_permissions",
                    errorMessage = "Grant Usage Access and Display Over Other Apps to block apps during Focus Mode."
                )
            }

            val installedPackages = appsProvider.getLaunchableInstalledApps()
                .filter { it.installed && it.launchable }
                .map { it.packageName }
                .toSet()
            val validPackages = payload.protectedPackages
                .filter { installedPackages.contains(it) }
                .toSet()

            if (validPackages.isEmpty()) {
                return PrayFirstJsonCodec.focusStateResponseToJson(
                    session = null,
                    wallNowMs = realNowMs,
                    errorCode = "no_installed_apps",
                    errorMessage = "Select at least one installed app on this device to protect."
                )
            }

            val started = controller.startFocusSession(
                sessionId = payload.sessionId,
                category = payload.category,
                durationMinutes = payload.durationMinutes,
                protectedPackages = validPackages,
                wallNowMs = realNowMs,
                elapsedNowMs = elapsedNowMs,
                currentBootCount = bootCount
            ) ?: return PrayFirstJsonCodec.focusStateResponseToJson(
                session = null,
                wallNowMs = realNowMs,
                errorCode = "invalid_focus_request",
                errorMessage = "Unable to validate Focus Mode parameters."
            )

            store.saveFocusSession(started)
            PrayFirstScheduleReceiver.scheduleFocusExpirationAlarm(appContext, started, elapsedNowMs)
            val serviceStarted = PrayFirstProtectionService.startOrUpdate(appContext)
            if (!serviceStarted) {
                controller.finishFocusSession(started.sessionId, "cancelled", realNowMs)
                store.saveFocusSession(null)
                PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(appContext)
                return PrayFirstJsonCodec.focusStateResponseToJson(
                    session = null,
                    wallNowMs = realNowMs,
                    errorCode = "service_start_failed",
                    errorMessage = "Android background protection could not start. Check app permissions and try again."
                )
            }

            PrayFirstSalahLockLog.d(
                "bridge call: startFocusSession id=${started.sessionId} min=${started.durationMinutes} pkgs=${started.protectedPackages}"
            )
            PrayFirstJsonCodec.focusStateResponseToJson(started, realNowMs, elapsedNowMs, bootCount)
        } catch (t: Throwable) {
            Log.e(TAG, "startFocusSession failed safely", t)
            PrayFirstJsonCodec.focusStateResponseToJson(
                session = null,
                wallNowMs = realNowMs,
                errorCode = "bridge_error",
                errorMessage = "Unable to start Focus Mode protection right now."
            )
        }
    }

    @JavascriptInterface
    fun stopFocusSession(sessionId: String?, reason: String?): String {
        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
        return try {
            val effectiveReason = if (reason?.trim() == "completed") "completed" else "cancelled"
            val event = controller.finishFocusSession(
                expectedSessionId = sessionId,
                reason = effectiveReason,
                wallNowMs = realNowMs
            )
            if (controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) == null) {
                store.saveFocusSession(null)
                PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(appContext)
            }
            if (event != null) {
                PrayFirstSalahLockLog.d("bridge call: stopFocusSession id=${event.sessionId} reason=$effectiveReason")
            }

            val schedule = controller.getSchedule() ?: store.loadSchedule()
            val needsSalah = schedule != null &&
                schedule.enabled &&
                schedule.protectedPackages.isNotEmpty() &&
                permissionManager.hasRequiredBlockingPermissions()
            val focusStillActive = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) != null

            if (needsSalah || focusStillActive) {
                PrayFirstProtectionService.startOrUpdate(appContext)
            } else {
                PrayFirstProtectionService.stop(appContext)
            }

            PrayFirstJsonCodec.focusStateResponseToJson(
                session = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount),
                wallNowMs = realNowMs,
                elapsedNowMs = elapsedNowMs,
                currentBootCount = bootCount
            )
        } catch (t: Throwable) {
            Log.e(TAG, "stopFocusSession failed safely", t)
            PrayFirstJsonCodec.focusStateResponseToJson(null, realNowMs)
        }
    }

    @JavascriptInterface
    fun getFocusSessionStateJson(): String {
        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = PrayFirstProtectionRuntime.currentBootCount(appContext)
        return try {
            val expiredEvent = controller.reconcileFocusExpiration(realNowMs, elapsedNowMs, bootCount)
            if (expiredEvent != null) {
                store.saveFocusSession(null)
                PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(appContext)
                PrayFirstProtectionRuntime.emitNativeFocusEvent(appContext, expiredEvent)
            }
            val active = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)
            PrayFirstJsonCodec.focusStateResponseToJson(active, realNowMs, elapsedNowMs, bootCount)
        } catch (t: Throwable) {
            Log.e(TAG, "getFocusSessionStateJson failed safely", t)
            PrayFirstJsonCodec.focusStateResponseToJson(null, realNowMs)
        }
    }

    @JavascriptInterface
    fun getPendingFocusEventsJson(): String {
        return try {
            PrayFirstJsonCodec.pendingFocusEventsToJson(store.getPendingFocusEvents())
        } catch (t: Throwable) {
            Log.e(TAG, "getPendingFocusEventsJson failed safely", t)
            "[]"
        }
    }

    @JavascriptInterface
    fun acknowledgePendingFocusEvent(eventId: String?) {
        try {
            val id = eventId?.trim().orEmpty()
            if (id.isNotEmpty()) {
                store.acknowledgePendingFocusEvent(id)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "acknowledgePendingFocusEvent failed safely", t)
        }
    }

    @JavascriptInterface
    fun getPendingCompletionsJson(): String {
        return try {
            val pending = store.getPendingCompletions()
            PrayFirstJsonCodec.pendingCompletionsToJson(pending)
        } catch (t: Throwable) {
            Log.e(TAG, "getPendingCompletionsJson failed safely", t)
            "[]"
        }
    }

    @JavascriptInterface
    fun acknowledgePendingCompletion(eventId: String?) {
        try {
            val id = eventId?.trim().orEmpty()
            if (id.isNotEmpty()) {
                store.acknowledgePendingCompletion(id)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "acknowledgePendingCompletion failed safely", t)
        }
    }

    @JavascriptInterface
    fun markPrayerCompleted(prayerKey: String?, dateKey: String?) {
        try {
            val key = prayerKey?.trim()?.lowercase().orEmpty()
            val date = dateKey?.trim().orEmpty()
            PrayFirstSalahLockLog.d("bridge call: markPrayerCompleted key=$key date=$date")
            if (key.isEmpty() || date.isEmpty()) return

            controller.markPrayerCompleted(
                prayerKey = key,
                dateKey = date,
                nowMs = PrayFirstProtectionRuntime.effectiveNowMs()
            )
            store.clearPrayerMissedPersisted(date, key)
            store.savePendingPrayerLocks(controller.getPendingLocks())
            if (PrayFirstProtectionRuntime.isServiceRunning.get()) {
                PrayFirstProtectionService.startOrUpdate(appContext)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "markPrayerCompleted failed safely", t)
        }
    }

    @JavascriptInterface
    fun markPrayerMissed(prayerKey: String?, dateKey: String?) {
        try {
            val key = prayerKey?.trim()?.lowercase().orEmpty()
            val date = dateKey?.trim().orEmpty()
            PrayFirstSalahLockLog.d("bridge call: markPrayerMissed key=$key date=$date")
            if (key.isEmpty() || date.isEmpty()) return

            controller.markPrayerMissed(
                prayerKey = key,
                dateKey = date,
                nowMs = PrayFirstProtectionRuntime.effectiveNowMs()
            )
            store.markPrayerMissedPersisted(date, key)
            store.savePendingPrayerLocks(controller.getPendingLocks())
            if (PrayFirstProtectionRuntime.isServiceRunning.get()) {
                PrayFirstProtectionService.startOrUpdate(appContext)
            }
        } catch (t: Throwable) {
            Log.e(TAG, "markPrayerMissed failed safely", t)
        }
    }

    companion object {
        private const val TAG = "PrayFirstNativeBridge"
    }
}
