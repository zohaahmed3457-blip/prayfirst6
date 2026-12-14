package com.prayfirst.android

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.annotation.RequiresApi
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.ceil

class PrayFirstLockOverlay(
    private val context: Context,
    private val onCompleteSalah: (SynchronizedPrayerWindow) -> Unit,
    private val onBackPressed: (SynchronizedPrayerWindow) -> Unit,
    private val onFocusContinue: ((FocusModeSession) -> Unit)? = null,
    private val onFocusFinishConfirmed: ((FocusModeSession) -> Unit)? = null,
    private val onMissedSalah: ((SynchronizedPrayerWindow) -> Unit)? = null
) {
    private val windowManager: WindowManager? =
        context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager

    private var overlayView: View? = null
    private var currentMode: LockSource = LockSource.NONE
    private var currentBlockedPackage: String? = null
    private var currentSalahWindow: SynchronizedPrayerWindow? = null
    private var activeDecisionKey: String? = null
    private var lastBoundSignature: String? = null
    private var decisionSubmitted: Boolean = false
    private var backPressDispatched: Boolean = false
    private var backCallback: Any? = null

    fun isShowing(): Boolean = overlayView?.isAttachedToWindow == true

    fun getCurrentBlockedPackage(): String? = currentBlockedPackage

    @JvmOverloads
    fun show(
        window: SynchronizedPrayerWindow,
        blockedAppLabel: String?,
        blockedPackageName: String,
        nowMs: Long,
        prayerDateKey: String? = null
    ): Boolean {
        if (!Settings.canDrawOverlays(context)) {
            PrayFirstSalahLockLog.w("package blocked failed: canDrawOverlays=false pkg=$blockedPackageName")
            dismiss()
            return false
        }

        val wm = windowManager ?: run {
            PrayFirstSalahLockLog.w("package blocked failed: WindowManager unavailable")
            return false
        }
        val isOverdue = nowMs >= window.endMs
        val remainingText = if (isOverdue) {
            "Prayer window ended · Confirm below to unlock"
        } else {
            val remainingMinutes = ceil((window.endMs - nowMs).coerceAtLeast(0L) / 60_000.0).toInt().coerceAtLeast(1)
            if (remainingMinutes == 1) {
                "1 min remaining in protection window"
            } else {
                "$remainingMinutes min remaining in protection window"
            }
        }
        val nextSignature = "${prayerDateKey.orEmpty()}|${window.key}|$isOverdue|$blockedPackageName|${blockedAppLabel.orEmpty()}|$remainingText"

        val existing = overlayView
        if (existing != null && existing.isAttachedToWindow && currentMode == LockSource.SALAH) {
            currentSalahWindow = window
            currentBlockedPackage = blockedPackageName
            if (lastBoundSignature != nextSignature) {
                bindView(
                    view = existing,
                    window = window,
                    blockedAppLabel = blockedAppLabel,
                    blockedPackageName = blockedPackageName,
                    remainingText = remainingText,
                    isOverdue = isOverdue,
                    prayerDateKey = prayerDateKey,
                    attachHandlers = false
                )
                lastBoundSignature = nextSignature
            }
            return true
        } else if (existing != null) {
            dismiss()
        }

        return try {
            val themedContext = ContextThemeWrapper(context, R.style.Theme_PrayFirst)
            val view = LayoutInflater.from(themedContext).inflate(R.layout.overlay_salah_lock, null)
            currentSalahWindow = window
            backPressDispatched = false
            bindView(
                view = view,
                window = window,
                blockedAppLabel = blockedAppLabel,
                blockedPackageName = blockedPackageName,
                remainingText = remainingText,
                isOverdue = isOverdue,
                prayerDateKey = prayerDateKey,
                attachHandlers = true
            )
            applyWindowInsets(view)

            wm.addView(view, buildOverlayLayoutParams())
            overlayView = view
            currentMode = LockSource.SALAH
            lastBoundSignature = nextSignature
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                backCallback = BackInvokedHelper.register(view) {
                    triggerSalahBack()
                }
            }
            view.requestFocus()
            PrayFirstSalahLockLog.d(
                "package blocked: overlay displayed pkg=$blockedPackageName prayer=${window.key} overdue=$isOverdue label=${blockedAppLabel ?: blockedPackageName}"
            )
            true
        } catch (t: Throwable) {
            PrayFirstSalahLockLog.w(
                "package blocked failed: WindowManager.addView threw for pkg=$blockedPackageName",
                t
            )
            overlayView = null
            currentMode = LockSource.NONE
            currentSalahWindow = null
            lastBoundSignature = null
            backCallback = null
            false
        }
    }

    fun showFocus(
        session: FocusModeSession,
        blockedAppLabel: String?,
        blockedPackageName: String,
        remainingMs: Long
    ): Boolean {
        if (!Settings.canDrawOverlays(context)) {
            PrayFirstSalahLockLog.w("focus block failed: canDrawOverlays=false pkg=$blockedPackageName")
            dismiss()
            return false
        }

        val wm = windowManager ?: return false
        val remainingFormatted = formatRemainingDuration(remainingMs)

        val existing = overlayView
        if (existing != null && existing.isAttachedToWindow && currentMode == LockSource.FOCUS) {
            bindFocusView(existing, session, blockedAppLabel, blockedPackageName, remainingFormatted, resetConfirm = false)
            return true
        } else if (existing != null) {
            dismiss()
        }

        return try {
            val themedContext = ContextThemeWrapper(context, R.style.Theme_PrayFirst)
            val view = LayoutInflater.from(themedContext).inflate(R.layout.overlay_focus_lock, null)
            bindFocusView(view, session, blockedAppLabel, blockedPackageName, remainingFormatted, resetConfirm = true)
            applyWindowInsets(view)

            wm.addView(view, buildOverlayLayoutParams())
            overlayView = view
            currentMode = LockSource.FOCUS
            PrayFirstSalahLockLog.d(
                "focus blocked: overlay displayed pkg=$blockedPackageName session=${session.sessionId}"
            )
            true
        } catch (t: Throwable) {
            PrayFirstSalahLockLog.w(
                "focus block failed: WindowManager.addView threw for pkg=$blockedPackageName",
                t
            )
            overlayView = null
            currentMode = LockSource.NONE
            false
        }
    }

    private fun applyWindowInsets(view: View) {
        runCatching {
            val baseLeft = view.paddingLeft
            val baseTop = view.paddingTop
            val baseRight = view.paddingRight
            val baseBottom = view.paddingBottom
            ViewCompat.setOnApplyWindowInsetsListener(view) { v, insets ->
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
                v.setPadding(
                    baseLeft + bars.left,
                    baseTop + bars.top,
                    baseRight + bars.right,
                    baseBottom + bars.bottom
                )
                WindowInsetsCompat.CONSUMED
            }
        }
    }

    private fun buildOverlayLayoutParams(): WindowManager.LayoutParams {
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.OPAQUE
        ).apply {
            gravity = Gravity.CENTER
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun bindView(
        view: View,
        window: SynchronizedPrayerWindow,
        blockedAppLabel: String?,
        blockedPackageName: String,
        remainingText: String,
        isOverdue: Boolean,
        prayerDateKey: String?,
        attachHandlers: Boolean
    ) {
        currentBlockedPackage = blockedPackageName
        currentSalahWindow = window
        val decisionKey = "${prayerDateKey.orEmpty()}|${window.key}|$isOverdue"
        val decisionKeyChanged = activeDecisionKey != decisionKey
        val decisionBtnComplete = view.findViewById<Button>(R.id.overlay_complete_button)
        val decisionBtnMissed = view.findViewById<Button>(R.id.overlay_missed_button)
        if (decisionKeyChanged) {
            activeDecisionKey = decisionKey
            decisionSubmitted = false
            decisionBtnComplete?.isEnabled = true
            decisionBtnMissed?.isEnabled = true
        }

        view.findViewById<TextView>(R.id.overlay_kicker)?.text = if (isOverdue) {
            context.getString(R.string.salah_lock_pending_kicker)
        } else {
            context.getString(R.string.salah_lock_kicker)
        }
        view.findViewById<TextView>(R.id.overlay_prayer_name)?.text = window.name

        val dateView = view.findViewById<TextView>(R.id.overlay_prayer_date)
        if (isOverdue && !prayerDateKey.isNullOrBlank()) {
            dateView?.text = formatPrayerDateLabel(prayerDateKey)
            dateView?.visibility = View.VISIBLE
        } else {
            dateView?.visibility = View.GONE
        }

        view.findViewById<TextView>(R.id.overlay_status)?.text = if (isOverdue) {
            "Did you pray ${window.name}?"
        } else {
            context.getString(R.string.salah_lock_active_subtitle)
        }
        view.findViewById<TextView>(R.id.overlay_prompt)?.text = if (isOverdue) {
            context.getString(R.string.salah_lock_pending_prompt)
        } else {
            context.getString(R.string.salah_lock_prompt)
        }

        view.findViewById<TextView>(R.id.overlay_blocked_app)?.text =
            if (!blockedAppLabel.isNullOrBlank()) {
                "$blockedAppLabel is paused during ${window.name}."
            } else {
                "$blockedPackageName is paused during ${window.name}."
            }
        view.findViewById<TextView>(R.id.overlay_remaining)?.text = remainingText

        decisionBtnComplete?.text = if (isOverdue) {
            context.getString(R.string.salah_lock_i_prayed_cta)
        } else {
            context.getString(R.string.salah_lock_complete_cta)
        }
        if (attachHandlers || decisionKeyChanged) {
            decisionBtnComplete?.setOnClickListener {
                val activeWindow = currentSalahWindow ?: window
                if (decisionSubmitted) return@setOnClickListener
                decisionSubmitted = true
                decisionBtnComplete.isEnabled = false
                decisionBtnMissed?.isEnabled = false
                onCompleteSalah(activeWindow)
            }

            if (isOverdue) {
                decisionBtnMissed?.visibility = View.VISIBLE
                decisionBtnMissed?.text = context.getString(R.string.salah_lock_i_didnt_pray_cta)
                decisionBtnMissed?.setOnClickListener {
                    val activeWindow = currentSalahWindow ?: window
                    if (decisionSubmitted) return@setOnClickListener
                    decisionSubmitted = true
                    decisionBtnComplete?.isEnabled = false
                    decisionBtnMissed.isEnabled = false
                    onMissedSalah?.invoke(activeWindow)
                }
            } else {
                decisionBtnMissed?.visibility = View.GONE
                decisionBtnMissed?.setOnClickListener(null)
            }
        }

        if (attachHandlers) {
            view.findViewById<Button>(R.id.overlay_back_button)?.setOnClickListener {
                triggerSalahBack()
            }

            view.isClickable = true
            view.isFocusable = true
            view.isFocusableInTouchMode = true
            view.setOnTouchListener { _, _ -> true }
            view.setOnKeyListener { _, keyCode, event ->
                if (keyCode == KeyEvent.KEYCODE_BACK) {
                    if (event.action == KeyEvent.ACTION_UP) {
                        triggerSalahBack()
                    }
                    true
                } else {
                    false
                }
            }
            ViewCompat.addOnUnhandledKeyEventListener(
                view,
                ViewCompat.OnUnhandledKeyEventListenerCompat { _, event ->
                    if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                        if (event.action == KeyEvent.ACTION_UP) {
                            triggerSalahBack()
                        }
                        true
                    } else {
                        false
                    }
                }
            )
        }
    }

    private fun triggerSalahBack() {
        if (backPressDispatched) return
        val activeWindow = currentSalahWindow ?: return
        backPressDispatched = true
        onBackPressed(activeWindow)
        navigateToHomeScreen()
    }

    private fun formatPrayerDateLabel(dateKey: String): String {
        val trimmed = dateKey.trim()
        return try {
            val parsed = LocalDate.parse(trimmed)
            val formatted = parsed.format(DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.US))
            "$formatted ($trimmed)"
        } catch (_: Exception) {
            trimmed
        }
    }

    private fun bindFocusView(
        view: View,
        session: FocusModeSession,
        blockedAppLabel: String?,
        blockedPackageName: String,
        remainingFormatted: String,
        resetConfirm: Boolean
    ) {
        currentBlockedPackage = blockedPackageName
        val displayApp = blockedAppLabel?.takeIf { it.isNotBlank() } ?: blockedPackageName
        view.findViewById<TextView>(R.id.focus_overlay_blocked_app)?.text =
            "$displayApp is blocked right now."
        view.findViewById<TextView>(R.id.focus_overlay_remaining)?.text =
            "$remainingFormatted remaining"

        val confirmBackdrop = view.findViewById<View>(R.id.focus_confirm_backdrop)
        if (resetConfirm) {
            confirmBackdrop?.visibility = View.GONE
        }

        view.findViewById<Button>(R.id.focus_overlay_continue_button)?.setOnClickListener {
            onFocusContinue?.invoke(session)
            navigateToHomeScreen()
        }

        view.findViewById<Button>(R.id.focus_overlay_finish_button)?.setOnClickListener {
            confirmBackdrop?.visibility = View.VISIBLE
        }

        view.findViewById<Button>(R.id.focus_confirm_keep_button)?.setOnClickListener {
            confirmBackdrop?.visibility = View.GONE
        }

        view.findViewById<Button>(R.id.focus_confirm_finish_button)?.setOnClickListener {
            confirmBackdrop?.visibility = View.GONE
            onFocusFinishConfirmed?.invoke(session)
        }

        view.isFocusableInTouchMode = true
        view.requestFocus()
        view.setOnKeyListener { _, keyCode, event ->
            if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
                if (confirmBackdrop?.visibility == View.VISIBLE) {
                    confirmBackdrop.visibility = View.GONE
                } else {
                    onFocusContinue?.invoke(session)
                    navigateToHomeScreen()
                }
                true
            } else {
                false
            }
        }
    }

    private fun formatRemainingDuration(remainingMs: Long): String {
        val totalSeconds = ceil(remainingMs.coerceAtLeast(0L) / 1000.0).toLong().coerceAtLeast(0L)
        val hours = totalSeconds / 3600L
        val minutes = (totalSeconds % 3600L) / 60L
        val seconds = totalSeconds % 60L
        return if (hours > 0L) {
            String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
        } else {
            String.format(Locale.US, "%02d:%02d", minutes, seconds)
        }
    }

    fun dismiss() {
        currentBlockedPackage = null
        currentSalahWindow = null
        currentMode = LockSource.NONE
        activeDecisionKey = null
        lastBoundSignature = null
        decisionSubmitted = false
        backPressDispatched = false
        val registeredCallback = backCallback
        backCallback = null
        val view = overlayView ?: return
        overlayView = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && registeredCallback != null) {
            runCatching { BackInvokedHelper.unregister(view, registeredCallback) }
        }
        try {
            if (view.isAttachedToWindow) {
                windowManager?.removeViewImmediate(view)
            }
            PrayFirstSalahLockLog.d("lock overlay dismissed")
        } catch (t: Throwable) {
            PrayFirstSalahLockLog.w("lock overlay dismiss warning", t)
        }
    }

    private fun navigateToHomeScreen() {
        try {
            val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(homeIntent)
        } catch (_: Exception) {
            // Ignore if home intent cannot be launched
        }
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private object BackInvokedHelper {
        fun register(view: View, onBack: () -> Unit): Any? {
            val dispatcher = view.findOnBackInvokedDispatcher() ?: return null
            val callback = OnBackInvokedCallback { onBack() }
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
            return callback
        }

        fun unregister(view: View, callbackObj: Any) {
            val callback = callbackObj as? OnBackInvokedCallback ?: return
            view.findOnBackInvokedDispatcher()?.unregisterOnBackInvokedCallback(callback)
        }
    }
}
