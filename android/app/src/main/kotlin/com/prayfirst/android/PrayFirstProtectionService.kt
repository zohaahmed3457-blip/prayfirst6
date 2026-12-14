package com.prayfirst.android

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.inputmethod.InputMethodManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.atomic.AtomicBoolean

data class NativeCatalogSyncSnapshot(
    val discoveryResult: InstalledAppsDiscoveryResult,
    val autoBlockNewApps: Boolean,
    val newlyAutoBlockedPackages: Set<String>,
    val removedPackages: Set<String>
)

object PrayFirstProtectionRuntime {
    private const val TAG = "PrayFirstProtection"
    val isServiceRunning = AtomicBoolean(false)

    @Volatile
    private var controller: PrayFirstLockController? = null

    @Volatile
    private var completionListener: ((PendingCompletionEvent) -> Unit)? = null

    @Volatile
    private var focusEventListener: ((PendingFocusEvent) -> Unit)? = null

    @Volatile
    private var catalogChangeListener: ((NativeCatalogSyncSnapshot) -> Unit)? = null

    @Volatile
    private var debugSimActive: Boolean = false

    @Volatile
    private var debugSimBaseMs: Long = 0L

    @Volatile
    private var debugSimRealAnchorMs: Long = 0L

    fun currentBootCount(context: Context): Int? {
        return try {
            Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
                .takeIf { it >= 0 }
        } catch (_: Throwable) {
            null
        }
    }

    fun ensureControllerLoaded(context: Context): PrayFirstLockController {
        val current = controller
        if (current != null) return current
        synchronized(this) {
            val existing = controller
            if (existing != null) return existing
            val appCtx = context.applicationContext
            val created = PrayFirstLockController(appCtx.packageName)
            try {
                val store = PrayFirstScheduleStore(appCtx)
                val previousHeartbeatMs = store.getLastHeartbeat()
                val pendingKeys = store.getPendingCompletionKeys()
                val pendingMissedKeys = store.getPendingMissedKeys()
                created.restoreMissedKeys(store.getMissedPrayerKeys())
                created.restorePendingLocks(store.loadPendingPrayerLocks())
                store.loadSchedule()?.let { created.syncSchedule(it, pendingKeys, pendingMissedKeys) }
                val realNowMs = System.currentTimeMillis()
                val effectiveNowMs = effectiveNowMs(realNowMs)
                created.reconcileMissedWindowsSinceLastHeartbeat(previousHeartbeatMs, effectiveNowMs)
                created.ensurePendingLockForTime(effectiveNowMs)
                store.savePendingPrayerLocks(created.getPendingLocks())

                // Restore and reconcile persisted Focus Mode session cleanly
                val elapsedNowMs = SystemClock.elapsedRealtime()
                val bootCount = currentBootCount(appCtx)
                val expiredFocus = created.restoreFocusSession(
                    store.loadFocusSession(),
                    realNowMs,
                    elapsedNowMs,
                    bootCount
                )
                if (expiredFocus != null) {
                    store.saveFocusSession(null)
                    PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(appCtx)
                    store.enqueuePendingFocusEvent(expiredFocus)
                } else {
                    val activeFocus = created.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)
                    store.saveFocusSession(activeFocus)
                    if (activeFocus != null) {
                        PrayFirstScheduleReceiver.scheduleFocusExpirationAlarm(appCtx, activeFocus, elapsedNowMs)
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "Failed to load saved protection state safely", t)
            }
            controller = created
            return created
        }
    }

    fun setDebugSimulatedClock(active: Boolean, baseSimulatedMs: Long, baseRealMs: Long) {
        if (!BuildConfig.DEBUG) return
        debugSimActive = active
        debugSimBaseMs = baseSimulatedMs
        debugSimRealAnchorMs = baseRealMs
        PrayFirstSalahLockLog.d(
            "debugClock: active=$active baseSimulatedMs=$baseSimulatedMs baseRealMs=$baseRealMs"
        )
    }

    fun isDebugSimulatedClockActive(): Boolean = BuildConfig.DEBUG && debugSimActive

    fun effectiveNowMs(realNowMs: Long = System.currentTimeMillis()): Long {
        if (!BuildConfig.DEBUG || !debugSimActive) return realNowMs
        val elapsed = (realNowMs - debugSimRealAnchorMs).coerceAtLeast(0L)
        return debugSimBaseMs + elapsed
    }

    fun setCompletionListener(listener: ((PendingCompletionEvent) -> Unit)?) {
        completionListener = listener
    }

    fun emitNativeCompletion(context: Context, event: PendingCompletionEvent) {
        try {
            PrayFirstScheduleStore(context.applicationContext).enqueuePendingCompletion(event)
            completionListener?.invoke(event)
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to emit native completion event", t)
        }
    }

    fun setFocusEventListener(listener: ((PendingFocusEvent) -> Unit)?) {
        focusEventListener = listener
    }

    fun emitNativeFocusEvent(context: Context, event: PendingFocusEvent) {
        try {
            PrayFirstScheduleStore(context.applicationContext).enqueuePendingFocusEvent(event)
            focusEventListener?.invoke(event)
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to emit native focus event", t)
        }
    }

    fun setCatalogChangeListener(listener: ((NativeCatalogSyncSnapshot) -> Unit)?) {
        catalogChangeListener = listener
    }

    @Synchronized
    fun reconcileInstalledApps(
        context: Context,
        notifyWebView: Boolean = false
    ): NativeCatalogSyncSnapshot {
        val appCtx = context.applicationContext
        val store = PrayFirstScheduleStore(appCtx)
        val loadedController = ensureControllerLoaded(appCtx)
        val discovery = PrayFirstInstalledAppsProvider(appCtx).discoverLaunchableInstalledAppsResult()
        val autoBlockEnabled = store.isAutoBlockNewAppsEnabled()

        if (!discovery.success) {
            val failedSnapshot = NativeCatalogSyncSnapshot(
                discoveryResult = discovery,
                autoBlockNewApps = autoBlockEnabled,
                newlyAutoBlockedPackages = store.getPendingAutoBlockedPackages(),
                removedPackages = store.getPendingRemovedPackages()
            )
            if (notifyWebView) {
                catalogChangeListener?.invoke(failedSnapshot)
            }
            return failedSnapshot
        }

        val previousKnown = if (store.hasKnownInstalledPackagesSnapshot()) {
            store.getKnownInstalledPackages()
        } else {
            null
        }

        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = currentBootCount(appCtx)
        val activeFocus = loadedController.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)
        val currentSchedule = loadedController.getSchedule() ?: store.loadSchedule()

        val reconciliation = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = discovery.apps,
            previousKnownPackages = previousKnown,
            autoBlockNewApps = autoBlockEnabled,
            currentProtectedPackages = currentSchedule?.protectedPackages ?: emptySet(),
            activeFocusPackages = activeFocus?.protectedPackages,
            ownPackageName = appCtx.packageName
        )

        store.saveKnownInstalledPackages(reconciliation.nextKnownPackages)

        val mutation = loadedController.applyCatalogReconciliation(
            newlyAutoBlocked = reconciliation.newlyAutoBlockedPackages,
            removedPackages = reconciliation.removedPackages
        )

        if (mutation.scheduleUpdated && mutation.updatedSchedule != null) {
            store.saveScheduleJson(PrayFirstJsonCodec.scheduleToJson(mutation.updatedSchedule))
        }
        if (mutation.focusSessionUpdated) {
            store.saveFocusSession(mutation.updatedFocusSession)
        }
        if (reconciliation.newlyAutoBlockedPackages.isNotEmpty() || reconciliation.removedPackages.isNotEmpty()) {
            store.recordPendingPackageDiff(
                newlyAutoBlocked = reconciliation.newlyAutoBlockedPackages,
                removedPackages = reconciliation.removedPackages
            )
        }

        if (mutation.scheduleUpdated || mutation.focusSessionUpdated) {
            val permManager = PrayFirstPermissionManager(appCtx, store)
            if (permManager.hasRequiredBlockingPermissions()) {
                val needsSalah = mutation.updatedSchedule?.let {
                    it.enabled && it.protectedPackages.isNotEmpty()
                } ?: false
                val needsFocus = mutation.updatedFocusSession != null
                if (needsSalah || needsFocus) {
                    PrayFirstProtectionService.startOrUpdate(appCtx)
                }
            }
        }

        val snapshot = NativeCatalogSyncSnapshot(
            discoveryResult = discovery,
            autoBlockNewApps = autoBlockEnabled,
            newlyAutoBlockedPackages = store.getPendingAutoBlockedPackages(),
            removedPackages = store.getPendingRemovedPackages()
        )
        if (notifyWebView) {
            catalogChangeListener?.invoke(snapshot)
        }
        return snapshot
    }

    fun registerPackageChangeReceiver(
        context: Context,
        onPackageChanged: () -> Unit
    ): BroadcastReceiver {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                val action = intent?.action ?: return
                val isReplacing = intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)
                if (action == Intent.ACTION_PACKAGE_REMOVED && isReplacing) {
                    return
                }
                val pkg = intent.data?.schemeSpecificPart?.trim().orEmpty()
                if (pkg.isNotEmpty() && pkg.equals(context.packageName, ignoreCase = true)) {
                    return
                }
                PrayFirstSalahLockLog.d("package change broadcast action=$action pkg=$pkg")
                onPackageChanged()
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_FULLY_REMOVED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addAction(Intent.ACTION_PACKAGE_REPLACED)
            addDataScheme("package")
        }
        ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED)
        return receiver
    }

    fun unregisterPackageChangeReceiver(context: Context, receiver: BroadcastReceiver?) {
        if (receiver == null) return
        runCatching { context.unregisterReceiver(receiver) }
    }
}

class PrayFirstProtectionService : Service() {

    private lateinit var store: PrayFirstScheduleStore
    private lateinit var permissionManager: PrayFirstPermissionManager
    private lateinit var appsProvider: PrayFirstInstalledAppsProvider
    private lateinit var controller: PrayFirstLockController
    private var lockOverlay: PrayFirstLockOverlay? = null
    private var packageChangeReceiver: BroadcastReceiver? = null
    private var screenStateReceiver: BroadcastReceiver? = null

    private val handler = Handler(Looper.getMainLooper())
    private var lastForegroundPackage: String? = null
    private var lastForegroundEventTimestampMs: Long? = null
    private var lastUsageQueryEndMs: Long = 0L
    private var forceFullUsageScan: Boolean = true
    private var lastPersistedHeartbeatMs: Long = 0L
    private var cachedAppLabels: Map<String, String> = emptyMap()
    private var cachedLaunchablePackages: Set<String> = emptySet()
    private var cachedHomePackages: Set<String> = emptySet()
    private var cachedImePackages: Set<String> = emptySet()
    private var lastCatalogRefreshMs: Long = 0L
    private var lastForegroundFilterRefreshMs: Long = 0L
    private var lastLoggedTickSignature: String? = null
    private var lastLoggedHeartbeatSec: Long = 0L
    private var initialCatalogReconciled: Boolean = false

    private val monitorRunnable = object : Runnable {
        override fun run() {
            runMonitorCycle()
        }
    }

    private fun runMonitorCycle() {
        handler.removeCallbacks(monitorRunnable)
        val shouldContinue = try {
            evaluateTick()
        } catch (t: Throwable) {
            Log.w(TAG, "Monitor tick error recovered safely", t)
            PrayFirstSalahLockLog.w("monitor tick error", t)
            true
        }
        if (!shouldContinue) return

        val delay = try {
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(this)
            val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs(realNowMs)
            val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val isInteractive = powerManager?.isInteractive != false
            controller.computeNextMonitorDelayMs(
                nowMs = effectiveNowMs,
                isInteractive = isInteractive,
                activePollMs = ACTIVE_POLL_INTERVAL_MS,
                idlePollMs = IDLE_POLL_INTERVAL_MS,
                preBoundaryLeadMs = PRE_BOUNDARY_ACTIVE_LEAD_MS,
                realNowMs = realNowMs,
                elapsedNowMs = elapsedNowMs,
                currentBootCount = bootCount
            )
        } catch (_: Throwable) {
            IDLE_POLL_INTERVAL_MS
        }
        if (delay != null) {
            handler.postDelayed(monitorRunnable, delay)
        }
    }

    override fun onCreate() {
        super.onCreate()
        store = PrayFirstScheduleStore(this)
        permissionManager = PrayFirstPermissionManager(this, store)
        appsProvider = PrayFirstInstalledAppsProvider(this)
        controller = PrayFirstProtectionRuntime.ensureControllerLoaded(this)

        lockOverlay = try {
            PrayFirstLockOverlay(
                context = this,
                onCompleteSalah = { window ->
                    val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs()
                    val dateKey = window.dateKey?.trim()?.takeIf { it.isNotEmpty() }
                        ?: controller.getPendingLocks()
                            .firstOrNull { it.prayerKey == window.key }
                            ?.dateKey
                        ?: controller.getSchedule()?.scheduleDateKey
                        ?: ""
                    val event = controller.markPrayerCompleted(
                        prayerKey = window.key,
                        dateKey = dateKey,
                        prayerName = window.name,
                        nowMs = effectiveNowMs
                    )
                    store.clearPrayerMissedPersisted(dateKey, window.key)
                    store.savePendingPrayerLocks(controller.getPendingLocks())
                    lockOverlay?.dismiss()
                    PrayFirstProtectionRuntime.emitNativeCompletion(this, event)
                    PrayFirstSalahLockLog.d(
                        "current prayer state: user completed prayer=${window.key} dateKey=$dateKey -> lock inactive"
                    )
                    updateServiceNotification()
                    runMonitorCycle()
                },
                onBackPressed = { window ->
                    val realNowMs = System.currentTimeMillis()
                    val leavingPkg = lockOverlay?.getCurrentBlockedPackage() ?: lastForegroundPackage
                    lastForegroundPackage = null
                    lastForegroundEventTimestampMs = null
                    lastUsageQueryEndMs = realNowMs
                    forceFullUsageScan = false
                    controller.markReturningHomeFromOverlay(leavingPkg, realNowMs)
                    PrayFirstSalahLockLog.d(
                        "lock back pressed -> returning home (protection remains active): prayer=${window.key} pkg=${leavingPkg ?: "none"}"
                    )
                    lockOverlay?.dismiss()
                    updateServiceNotification()
                },
                onFocusContinue = { session ->
                    val realNowMs = System.currentTimeMillis()
                    val leavingPkg = lockOverlay?.getCurrentBlockedPackage() ?: lastForegroundPackage
                    lastForegroundPackage = null
                    lastForegroundEventTimestampMs = null
                    lastUsageQueryEndMs = realNowMs
                    forceFullUsageScan = false
                    controller.markReturningHomeFromOverlay(leavingPkg, realNowMs)
                    PrayFirstSalahLockLog.d(
                        "focus continue pressed -> returning home (focus active): session=${session.sessionId} pkg=${leavingPkg ?: "none"}"
                    )
                    lockOverlay?.dismiss()
                    updateServiceNotification()
                },
                onFocusFinishConfirmed = { session ->
                    val realNowMs = System.currentTimeMillis()
                    val event = controller.finishFocusSession(
                        expectedSessionId = session.sessionId,
                        reason = "cancelled",
                        wallNowMs = realNowMs
                    )
                    store.saveFocusSession(null)
                    PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(this)
                    if (event != null) {
                        PrayFirstProtectionRuntime.emitNativeFocusEvent(this, event)
                    }
                    lockOverlay?.dismiss()
                    PrayFirstSalahLockLog.d(
                        "focus finished early by user: session=${session.sessionId}"
                    )
                    val schedule = controller.getSchedule() ?: store.loadSchedule()
                    val salahActive = schedule != null && schedule.enabled && schedule.protectedPackages.isNotEmpty()
                    updateServiceNotification()
                    if (!salahActive) {
                        stopSelf()
                    } else {
                        runMonitorCycle()
                    }
                },
                onMissedSalah = { window ->
                    val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs()
                    val dateKey = window.dateKey?.trim()?.takeIf { it.isNotEmpty() }
                        ?: controller.getPendingLocks()
                            .firstOrNull { it.prayerKey == window.key }
                            ?.dateKey
                        ?: controller.getSchedule()?.scheduleDateKey
                        ?: ""
                    val event = controller.markPrayerMissed(
                        prayerKey = window.key,
                        dateKey = dateKey,
                        prayerName = window.name,
                        nowMs = effectiveNowMs
                    )
                    store.markPrayerMissedPersisted(dateKey, window.key)
                    store.savePendingPrayerLocks(controller.getPendingLocks())
                    lockOverlay?.dismiss()
                    PrayFirstProtectionRuntime.emitNativeCompletion(this, event)
                    PrayFirstSalahLockLog.d(
                        "current prayer state: user marked missed prayer=${window.key} dateKey=$dateKey -> lock session closed"
                    )
                    updateServiceNotification()
                    runMonitorCycle()
                }
            )
        } catch (t: Throwable) {
            Log.w(TAG, "Overlay manager initialization skipped safely", t)
            PrayFirstSalahLockLog.w("overlay manager initialization failed", t)
            null
        }

        createNotificationChannel()
        packageChangeReceiver = runCatching {
            PrayFirstProtectionRuntime.registerPackageChangeReceiver(this) {
                handler.post {
                    PrayFirstProtectionRuntime.reconcileInstalledApps(this, notifyWebView = true)
                    lastCatalogRefreshMs = 0L
                    refreshAppLabelsIfNeeded(System.currentTimeMillis())
                    updateServiceNotification()
                    runCatching { runMonitorCycle() }
                }
            }
        }.getOrNull()

        screenStateReceiver = runCatching {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    when (intent?.action) {
                        Intent.ACTION_SCREEN_OFF -> {
                            handler.removeCallbacks(monitorRunnable)
                            lockOverlay?.dismiss()
                            runCatching { evaluateTick() }
                        }
                        Intent.ACTION_SCREEN_ON,
                        Intent.ACTION_USER_PRESENT -> {
                            forceFullUsageScan = true
                            runMonitorCycle()
                        }
                    }
                }
            }
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_EXPORTED)
            receiver
        }.getOrNull()

        PrayFirstSalahLockLog.d("service state: onCreate complete")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                buildNotification("App protection is ready"),
                fgType
            )
            PrayFirstProtectionRuntime.isServiceRunning.set(true)
            PrayFirstSalahLockLog.d(
                "service started: foreground active action=${intent?.action} simClock=${PrayFirstProtectionRuntime.isDebugSimulatedClockActive()}"
            )
        } catch (t: Throwable) {
            PrayFirstProtectionRuntime.isServiceRunning.set(false)
            PrayFirstSalahLockLog.w("service state: startForeground failed", t)
            stopSelf()
            return START_NOT_STICKY
        }

        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = PrayFirstProtectionRuntime.currentBootCount(this)
        val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs(realNowMs)
        val previousHeartbeatMs = store.getLastHeartbeat()
        if (controller.getSchedule() == null) {
            controller.restoreMissedKeys(store.getMissedPrayerKeys())
            controller.restorePendingLocks(store.loadPendingPrayerLocks())
            store.loadSchedule()?.let {
                controller.syncSchedule(it, store.getPendingCompletionKeys(), store.getPendingMissedKeys())
            }
            controller.reconcileMissedWindowsSinceLastHeartbeat(previousHeartbeatMs, effectiveNowMs)
        }
        if (controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) == null) {
            val expiredEvent = controller.restoreFocusSession(store.loadFocusSession(), realNowMs, elapsedNowMs, bootCount)
            if (expiredEvent != null) {
                store.saveFocusSession(null)
                PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(this)
                PrayFirstProtectionRuntime.emitNativeFocusEvent(this, expiredEvent)
            }
        }
        controller.ensurePendingLockForTime(effectiveNowMs)
        store.savePendingPrayerLocks(controller.getPendingLocks())
        controller.recordHeartbeat(realNowMs)
        store.saveLastHeartbeat(realNowMs)
        lastPersistedHeartbeatMs = realNowMs
        updateServiceNotification()

        if (!initialCatalogReconciled) {
            initialCatalogReconciled = true
            val appCtx = applicationContext
            Thread(
                {
                    runCatching {
                        PrayFirstProtectionRuntime.reconcileInstalledApps(appCtx, notifyWebView = true)
                        handler.post {
                            lastCatalogRefreshMs = 0L
                            refreshAppLabelsIfNeeded(System.currentTimeMillis())
                            updateServiceNotification()
                        }
                    }
                },
                "PrayFirstCatalogReconcile"
            ).start()
        }

        forceFullUsageScan = true
        runMonitorCycle()

        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        try {
            val schedule = controller.getSchedule() ?: store.loadSchedule()
            val salahActive = schedule != null && schedule.enabled && schedule.protectedPackages.isNotEmpty()
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(this)
            val focusActive = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount) != null
            if ((salahActive || focusActive) && permissionManager.hasRequiredBlockingPermissions()) {
                PrayFirstSalahLockLog.d("service state: onTaskRemoved -> scheduling protection restart alarm")
                PrayFirstScheduleReceiver.scheduleServiceRestartAlarm(applicationContext)
            }
        } catch (t: Throwable) {
            PrayFirstSalahLockLog.w("onTaskRemoved restart scheduling failed safely", t)
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        handler.removeCallbacks(monitorRunnable)
        PrayFirstProtectionRuntime.unregisterPackageChangeReceiver(this, packageChangeReceiver)
        packageChangeReceiver = null
        screenStateReceiver?.let { receiver ->
            runCatching { unregisterReceiver(receiver) }
        }
        screenStateReceiver = null
        lockOverlay?.dismiss()
        PrayFirstProtectionRuntime.isServiceRunning.set(false)
        PrayFirstSalahLockLog.d("service state: onDestroy")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun evaluateTick(): Boolean {
        val realNowMs = System.currentTimeMillis()
        val elapsedNowMs = SystemClock.elapsedRealtime()
        val bootCount = PrayFirstProtectionRuntime.currentBootCount(this)
        val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs(realNowMs)
        controller.recordHeartbeat(realNowMs)

        // Check Focus Mode auto-expiration deterministically on every tick
        val expiredFocus = controller.reconcileFocusExpiration(realNowMs, elapsedNowMs, bootCount)
        if (expiredFocus != null) {
            store.saveFocusSession(null)
            PrayFirstScheduleReceiver.cancelFocusExpirationAlarm(this)
            PrayFirstProtectionRuntime.emitNativeFocusEvent(this, expiredFocus)
            updateServiceNotification()
        }

        val activeFocus = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)

        val schedule = controller.getSchedule() ?: store.loadSchedule()?.also {
            controller.restoreMissedKeys(store.getMissedPrayerKeys())
            controller.restorePendingLocks(store.loadPendingPrayerLocks())
            controller.syncSchedule(it, store.getPendingCompletionKeys(), store.getPendingMissedKeys())
        }

        val salahEnabled = schedule != null && schedule.enabled && schedule.protectedPackages.isNotEmpty()
        if (schedule != null && !salahEnabled && controller.getPendingLocks().isNotEmpty()) {
            controller.syncSchedule(schedule, store.getPendingCompletionKeys(), store.getPendingMissedKeys())
            store.savePendingPrayerLocks(controller.getPendingLocks())
        }

        if (!salahEnabled && activeFocus == null) {
            logStateChangeIfNeeded("service state: idle no active Salah or Focus protection")
            store.saveLastHeartbeat(realNowMs)
            lastPersistedHeartbeatMs = realNowMs
            lockOverlay?.dismiss()
            stopSelf()
            return false
        }

        // Persist any active or newly entered prayer lock BEFORE checking screen-off pause
        // so that an unattended prayer window survives immediate power-off/reboot.
        if (salahEnabled) {
            val previousPending = controller.getPendingLocks()
            controller.ensurePendingLockForTime(effectiveNowMs)
            val currentPending = controller.getPendingLocks()
            if (currentPending != previousPending) {
                store.savePendingPrayerLocks(currentPending)
            }
        }

        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isInteractive = powerManager?.isInteractive != false
        if (!isInteractive || realNowMs - lastPersistedHeartbeatMs >= HEARTBEAT_PERSIST_INTERVAL_MS) {
            store.saveLastHeartbeat(realNowMs)
            lastPersistedHeartbeatMs = realNowMs
        }

        if (!isInteractive) {
            if (lockOverlay?.isShowing() == true) {
                lockOverlay?.dismiss()
            }
            logStateChangeIfNeeded("service state: screen off -> overlay paused")
            return true
        }

        val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (keyguardManager?.isKeyguardLocked == true) {
            if (lockOverlay?.isShowing() == true) {
                lockOverlay?.dismiss()
            }
            logStateChangeIfNeeded("service state: keyguard locked -> waiting for unlock")
            return true
        }

        val usageGranted = permissionManager.hasUsageStatsPermission()
        val overlayGranted = permissionManager.hasOverlayPermission()
        val hasPermissions = usageGranted && overlayGranted

        val detected = detectForegroundPackage(realNowMs)
        val foregroundPkg = detected?.packageName ?: lastForegroundPackage
        val foregroundEventTs = detected?.eventTimestampMs ?: lastForegroundEventTimestampMs

        val activeWindow = controller.activeLockWindow(effectiveNowMs)
        val evaluation = controller.evaluateForegroundPackage(
            foregroundPackage = foregroundPkg,
            nowMs = effectiveNowMs,
            hasRequiredPermissions = hasPermissions,
            foregroundEventTimestampMs = foregroundEventTs,
            realNowMs = realNowMs,
            elapsedNowMs = elapsedNowMs,
            currentBootCount = bootCount
        )

        val isProtectedPkg = foregroundPkg != null && (
            (salahEnabled && schedule!!.protectedPackages.contains(foregroundPkg.trim())) ||
                (activeFocus != null && activeFocus.protectedPackages.contains(foregroundPkg.trim()))
            )
        val prayerStateSummary = if (activeWindow != null) {
            val overdue = effectiveNowMs >= activeWindow.endMs
            "active window=${activeWindow.key} overdue=$overdue sim=${PrayFirstProtectionRuntime.isDebugSimulatedClockActive()}"
        } else {
            val currentWindow = controller.findWindowAt(effectiveNowMs)
            if (schedule != null && currentWindow != null && controller.isWindowResolved(schedule, currentWindow)) {
                "lock inactive (resolved=${currentWindow.key})"
            } else {
                "lock inactive (outside prayer window)"
            }
        }

        logStateChangeIfNeeded(
            "salahEnabled=$salahEnabled focusActive=${activeFocus != null} permissions=(usage=$usageGranted,overlay=$overlayGranted) " +
                "current prayer state=[$prayerStateSummary] foregroundPkg=${foregroundPkg ?: "none"} " +
                "protected=$isProtectedPkg source=${evaluation.lockSource} outcome=${evaluation.outcome} shouldLock=${evaluation.shouldLock}",
            realNowMs
        )

        if (evaluation.shouldLock && evaluation.targetPackage != null) {
            refreshAppLabelsIfNeeded(realNowMs)
            val appLabel = cachedAppLabels[evaluation.targetPackage]
            val wasShowing = lockOverlay?.isShowing() == true
            if (evaluation.lockSource == LockSource.SALAH && evaluation.activeWindow != null) {
                val windowDateKey = evaluation.activeWindow.dateKey?.trim()?.takeIf { it.isNotEmpty() }
                    ?: controller.getPendingLocks()
                        .firstOrNull { it.prayerKey == evaluation.activeWindow.key }
                        ?.dateKey
                    ?: schedule?.scheduleDateKey
                val shown = lockOverlay?.show(
                    window = evaluation.activeWindow,
                    blockedAppLabel = appLabel,
                    blockedPackageName = evaluation.targetPackage,
                    nowMs = effectiveNowMs,
                    prayerDateKey = windowDateKey
                ) ?: false
                if (shown && !wasShowing) {
                    updateServiceNotification("Salah Lock Active · ${evaluation.activeWindow.name}")
                }
            } else if (evaluation.lockSource == LockSource.FOCUS && evaluation.activeFocusSession != null) {
                val remainingMs = evaluation.activeFocusSession.remainingMs(realNowMs, elapsedNowMs, bootCount)
                val shown = lockOverlay?.showFocus(
                    session = evaluation.activeFocusSession,
                    blockedAppLabel = appLabel,
                    blockedPackageName = evaluation.targetPackage,
                    remainingMs = remainingMs
                ) ?: false
                if (shown && !wasShowing) {
                    updateServiceNotification("Focus Mode Active · ${evaluation.activeFocusSession.durationMinutes} min")
                }
            }
        } else {
            if (lockOverlay?.isShowing() == true) {
                lockOverlay?.dismiss()
                updateServiceNotification()
            }
        }
        return true
    }

    private fun logStateChangeIfNeeded(signature: String, realNowMs: Long = System.currentTimeMillis()) {
        if (!BuildConfig.DEBUG) return
        val nowSec = realNowMs / 15_000L
        if (signature != lastLoggedTickSignature || nowSec != lastLoggedHeartbeatSec) {
            lastLoggedTickSignature = signature
            lastLoggedHeartbeatSec = nowSec
            PrayFirstSalahLockLog.d(signature)
        }
    }

    private data class DetectedForegroundPackage(
        val packageName: String,
        val eventTimestampMs: Long?
    )

    private fun detectForegroundPackage(realNowMs: Long): DetectedForegroundPackage? {
        return try {
            val usageStatsManager = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
                ?: return null
            refreshForegroundFilterCachesIfNeeded(realNowMs)

            val fullBeginTime = (realNowMs - INITIAL_USAGE_LOOKBACK_MS).coerceAtLeast(0L)
            val beginTime = if (forceFullUsageScan ||
                lastUsageQueryEndMs <= 0L ||
                lastForegroundPackage == null ||
                realNowMs < lastUsageQueryEndMs
            ) {
                fullBeginTime
            } else {
                maxOf(fullBeginTime, lastUsageQueryEndMs - USAGE_INCREMENTAL_OVERLAP_MS)
            }
            val events = usageStatsManager.queryEvents(beginTime, realNowMs)

            var latestPackage: String? = null
            var latestTimestamp = 0L

            if (events != null) {
                val event = UsageEvents.Event()
                while (events.hasNextEvent()) {
                    events.getNextEvent(event)
                    val isForegroundResume = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        event.eventType == UsageEvents.Event.ACTIVITY_RESUMED
                    } else {
                        @Suppress("DEPRECATION")
                        event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
                    }

                    val eventPkg = event.packageName
                    if (isForegroundResume &&
                        event.timeStamp >= latestTimestamp &&
                        !eventPkg.isNullOrBlank() &&
                        !ForegroundPackageFilter.isTransientNoisePackage(eventPkg, cachedImePackages)
                    ) {
                        latestTimestamp = event.timeStamp
                        latestPackage = eventPkg
                    }
                }
            }

            lastUsageQueryEndMs = realNowMs
            forceFullUsageScan = false

            if (latestPackage != null) {
                val resolvedTs = if (latestTimestamp > 0L) latestTimestamp else null
                lastForegroundPackage = latestPackage
                lastForegroundEventTimestampMs = resolvedTs
                return DetectedForegroundPackage(
                    packageName = latestPackage!!,
                    eventTimestampMs = resolvedTs
                )
            }

            val cachedPkg = lastForegroundPackage
            if (cachedPkg != null) {
                return DetectedForegroundPackage(
                    packageName = cachedPkg,
                    eventTimestampMs = lastForegroundEventTimestampMs
                )
            }

            val statsBegin = (realNowMs - STATS_FALLBACK_LOOKBACK_MS).coerceAtLeast(0L)
            val stats = usageStatsManager.queryUsageStats(
                UsageStatsManager.INTERVAL_DAILY,
                statsBegin,
                realNowMs
            )
            val protectedPackages = controller.getSchedule()?.protectedPackages ?: emptySet()
            var latestUsedMs = 0L
            stats?.forEach { item ->
                val pkg = item.packageName
                if (!pkg.isNullOrBlank() &&
                    item.lastTimeUsed > latestUsedMs &&
                    item.lastTimeUsed >= statsBegin &&
                    !ForegroundPackageFilter.isTransientNoisePackage(pkg, cachedImePackages)
                ) {
                    val isEligibleForeground = pkg == packageName ||
                        cachedLaunchablePackages.contains(pkg) ||
                        cachedHomePackages.contains(pkg) ||
                        protectedPackages.contains(pkg) ||
                        SystemSafetyAllowlist.isAlwaysAllowed(pkg, packageName)
                    if (isEligibleForeground) {
                        latestUsedMs = item.lastTimeUsed
                        latestPackage = pkg
                    }
                }
            }

            val fallbackPkg = latestPackage ?: return null
            lastForegroundPackage = fallbackPkg
            lastForegroundEventTimestampMs = null
            DetectedForegroundPackage(
                packageName = fallbackPkg,
                eventTimestampMs = null
            )
        } catch (t: Throwable) {
            PrayFirstSalahLockLog.w("detectForegroundPackage failed", t)
            null
        }
    }

    private fun refreshForegroundFilterCachesIfNeeded(nowMs: Long) {
        if (lastForegroundFilterRefreshMs > 0L &&
            nowMs - lastForegroundFilterRefreshMs < CATALOG_REFRESH_INTERVAL_MS &&
            (cachedLaunchablePackages.isNotEmpty() || cachedHomePackages.isNotEmpty())
        ) {
            return
        }
        try {
            val pm = packageManager
            val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
            }
            val homeResolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(homeIntent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(homeIntent, 0)
            }
            cachedHomePackages = homeResolved
                .mapNotNull { it.activityInfo?.packageName?.trim()?.takeIf { pkg -> pkg.isNotEmpty() } }
                .toSet()

            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            cachedImePackages = imm?.enabledInputMethodList
                ?.mapNotNull { it.packageName?.trim()?.takeIf { pkg -> pkg.isNotEmpty() } }
                ?.toSet()
                ?: emptySet()

            refreshAppLabelsIfNeeded(nowMs)
            lastForegroundFilterRefreshMs = nowMs
        } catch (_: Throwable) {
            // Keep prior cached filter sets safely
        }
    }

    private fun refreshAppLabelsIfNeeded(nowMs: Long) {
        if (cachedAppLabels.isNotEmpty() && nowMs - lastCatalogRefreshMs < CATALOG_REFRESH_INTERVAL_MS) {
            return
        }
        try {
            val apps = appsProvider.getLaunchableInstalledApps()
            cachedAppLabels = apps.associate { it.packageName to it.name }
            cachedLaunchablePackages = apps.map { it.packageName }.toSet()
            lastCatalogRefreshMs = nowMs
        } catch (_: Throwable) {
            // Keep prior cached labels safely
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    getString(R.string.protection_channel_name),
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = getString(R.string.protection_channel_desc)
                    setShowBadge(false)
                }
                nm.createNotificationChannel(channel)
            } catch (t: Throwable) {
                Log.w(TAG, "Unable to create notification channel", t)
            }
        }
    }

    private fun updateServiceNotification(customText: String? = null) {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val realNowMs = System.currentTimeMillis()
            val elapsedNowMs = SystemClock.elapsedRealtime()
            val bootCount = PrayFirstProtectionRuntime.currentBootCount(this)
            val effectiveNowMs = PrayFirstProtectionRuntime.effectiveNowMs(realNowMs)
            val activeWindow = controller.activeLockWindow(effectiveNowMs)
            val activeFocus = controller.getActiveFocusSession(realNowMs, elapsedNowMs, bootCount)
            val contentText = customText
                ?: when {
                    activeWindow != null -> "Salah Lock Active · ${activeWindow.name}"
                    activeFocus != null -> "Focus Mode Active · ${activeFocus.durationMinutes} min"
                    else -> "Ready for your next prayer"
                }
            nm.notify(NOTIFICATION_ID, buildNotification(contentText))
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to update service notification", t)
        }
    }

    private fun buildNotification(contentText: String): Notification {
        val launchIntent = Intent(this, PrayFirstActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_prayfirst_notification)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(contentText)
            .setContentIntent(contentPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    companion object {
        private const val TAG = "PrayFirstProtectionSvc"
        private const val CHANNEL_ID = "prayfirst_salah_lock_channel"
        private const val NOTIFICATION_ID = 1001
        private const val ACTIVE_POLL_INTERVAL_MS = PrayFirstLockController.DEFAULT_ACTIVE_POLL_MS
        private const val IDLE_POLL_INTERVAL_MS = PrayFirstLockController.DEFAULT_IDLE_POLL_MS
        private const val PRE_BOUNDARY_ACTIVE_LEAD_MS = PrayFirstLockController.DEFAULT_PRE_BOUNDARY_LEAD_MS
        private const val INITIAL_USAGE_LOOKBACK_MS = 12 * 60 * 60_000L
        private const val USAGE_INCREMENTAL_OVERLAP_MS = 2_000L
        private const val STATS_FALLBACK_LOOKBACK_MS = 12 * 60 * 60_000L
        private const val HEARTBEAT_PERSIST_INTERVAL_MS = 15_000L
        private const val CATALOG_REFRESH_INTERVAL_MS = 60_000L
        private const val ACTION_REFRESH_EVALUATION = "com.prayfirst.android.ACTION_REFRESH_EVALUATION"

        fun startOrUpdate(context: Context): Boolean {
            return try {
                PrayFirstSalahLockLog.d("service state: startOrUpdate requested")
                val intent = Intent(context.applicationContext, PrayFirstProtectionService::class.java).apply {
                    action = ACTION_REFRESH_EVALUATION
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.applicationContext.startForegroundService(intent)
                } else {
                    context.applicationContext.startService(intent)
                }
                true
            } catch (t: Throwable) {
                Log.w(TAG, "Unable to start foreground protection service safely", t)
                PrayFirstSalahLockLog.w("service state: startOrUpdate failed", t)
                false
            }
        }

        fun stop(context: Context) {
            try {
                PrayFirstSalahLockLog.d("service state: stop requested")
                context.applicationContext.stopService(
                    Intent(context.applicationContext, PrayFirstProtectionService::class.java)
                )
            } catch (_: Throwable) {
                // Ignore stop failures
            }
        }
    }
}
