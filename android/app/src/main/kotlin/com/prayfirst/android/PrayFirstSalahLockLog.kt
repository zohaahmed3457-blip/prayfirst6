package com.prayfirst.android

import android.util.Log

/**
 * Temporary DEBUG-only Logcat logger for tracing the end-to-end Salah Lock flow
 * on physical Android devices (`adb logcat -s PrayFirstSalahLock`).
 * Completely disabled in release builds (`BuildConfig.DEBUG == false`).
 */
object PrayFirstSalahLockLog {
    private const val TAG = "PrayFirstSalahLock"

    fun d(message: String) {
        if (!BuildConfig.DEBUG) return
        try {
            Log.d(TAG, "[SalahLock] $message")
        } catch (_: Throwable) {
            // Safe no-op in JVM unit tests
        }
    }

    fun w(message: String, throwable: Throwable? = null) {
        if (!BuildConfig.DEBUG) return
        try {
            if (throwable != null) {
                Log.w(TAG, "[SalahLock] $message", throwable)
            } else {
                Log.w(TAG, "[SalahLock] $message")
            }
        } catch (_: Throwable) {
            // Safe no-op in JVM unit tests
        }
    }
}
