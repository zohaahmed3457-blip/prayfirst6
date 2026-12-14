package com.prayfirst.android

import android.Manifest
import android.app.AlarmManager
import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class PrayFirstPermissionManager(
    private val context: Context,
    private val store: PrayFirstScheduleStore
) {
    fun hasUsageStatsPermission(): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
                ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            if (mode == AppOpsManager.MODE_DEFAULT) {
                context.checkCallingOrSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) ==
                    PackageManager.PERMISSION_GRANTED
            } else {
                mode == AppOpsManager.MODE_ALLOWED
            }
        } catch (_: Exception) {
            false
        }
    }

    fun hasOverlayPermission(): Boolean {
        return try {
            Settings.canDrawOverlays(context)
        } catch (_: Exception) {
            false
        }
    }

    fun hasExactAlarmCapability(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return try {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            alarmManager?.canScheduleExactAlarms() == true
        } catch (_: Exception) {
            false
        }
    }

    fun hasNotificationPermission(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
            } else {
                NotificationManagerCompat.from(context).areNotificationsEnabled()
            }
        } catch (_: Throwable) {
            false
        }
    }

    fun isIgnoringBatteryOptimizations(): Boolean {
        return try {
            val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            powerManager?.isIgnoringBatteryOptimizations(context.packageName) == true
        } catch (_: Throwable) {
            false
        }
    }

    fun hasLocationPermission(): Boolean {
        return try {
            val fine = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            val coarse = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            fine || coarse
        } catch (_: Throwable) {
            false
        }
    }

    fun hasRequiredBlockingPermissions(): Boolean {
        return hasUsageStatsPermission() && hasOverlayPermission()
    }

    fun getPermissionStatuses(): List<PermissionStatusItem> {
        val statuses = listOf(
            PermissionStatusItem(key = "usage_stats", granted = hasUsageStatsPermission()),
            PermissionStatusItem(key = "display_over_apps", granted = hasOverlayPermission()),
            PermissionStatusItem(key = "exact_alarms", granted = hasExactAlarmCapability()),
            PermissionStatusItem(key = "notifications", granted = hasNotificationPermission()),
            PermissionStatusItem(key = "battery_optimization", granted = isIgnoringBatteryOptimizations())
        )
        try {
            store.recordGrantedPermissions(statuses.filter { it.granted }.map { it.key })
        } catch (_: Throwable) {
            // Ignore preference write issues
        }
        return statuses
    }

    fun computeMissingBlockingPermissions(statuses: List<PermissionStatusItem>): List<String> {
        val required = setOf("usage_stats", "display_over_apps")
        return statuses.filter { required.contains(it.key) && !it.granted }.map { it.key }
    }

    fun computeRevokedBlockingPermissions(statuses: List<PermissionStatusItem>): List<String> {
        val required = setOf("usage_stats", "display_over_apps")
        val previouslyGranted = store.getPreviouslyGrantedPermissions()
        return statuses
            .filter { required.contains(it.key) && previouslyGranted.contains(it.key) && !it.granted }
            .map { it.key }
    }

    fun openPermissionSettings(permissionKey: String) {
        val candidateIntents: List<Intent> = when (permissionKey) {
            "usage_stats" -> listOf(
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                },
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS),
                appDetailsIntent()
            )
            "display_over_apps" -> listOf(
                Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${context.packageName}")
                ),
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
                appDetailsIntent()
            )
            "exact_alarms" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                listOf(
                    Intent(
                        Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:${context.packageName}")
                    ),
                    Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM),
                    appDetailsIntent()
                )
            } else {
                listOf(appDetailsIntent())
            }
            "notifications" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                listOf(
                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                        putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                    },
                    appDetailsIntent()
                )
            } else {
                listOf(appDetailsIntent())
            }
            "battery_optimization" -> listOf(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:${context.packageName}")
                ),
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                appDetailsIntent()
            )
            else -> listOf(appDetailsIntent())
        }

        for (candidate in candidateIntents) {
            try {
                candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (candidate.resolveActivity(context.packageManager) != null) {
                    PrayFirstSalahLockLog.d(
                        "permissions: opening settings key=$permissionKey action=${candidate.action} data=${candidate.data}"
                    )
                    context.startActivity(candidate)
                    return
                }
            } catch (t: Throwable) {
                PrayFirstSalahLockLog.w(
                    "permissions: candidate intent failed for key=$permissionKey action=${candidate.action}",
                    t
                )
            }
        }

        // Final unconditional fallback attempt without resolveActivity pre-check
        for (candidate in candidateIntents) {
            try {
                candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(candidate)
                return
            } catch (_: Throwable) {
                // Try next fallback
            }
        }
    }

    private fun appDetailsIntent(): Intent {
        return Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )
    }
}
