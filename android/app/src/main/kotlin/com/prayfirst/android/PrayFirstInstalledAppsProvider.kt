package com.prayfirst.android

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import java.io.ByteArrayOutputStream

data class RawLaunchableAppCandidate(
    val packageName: String?,
    val name: String?,
    val category: String,
    val iconRef: String?,
    val launchable: Boolean = true,
    val installed: Boolean = true,
    val enabled: Boolean = true,
    val exported: Boolean = true,
    val archived: Boolean = false
)

data class CatalogAutoBlockReconciliation(
    val nextKnownPackages: Set<String>,
    val newlyInstalledEligiblePackages: Set<String>,
    val newlyAutoBlockedPackages: Set<String>,
    val removedPackages: Set<String>,
    val updatedProtectedPackages: Set<String>,
    val updatedFocusPackages: Set<String>?
)

object PrayFirstAppDiscovery {

    private val PACKAGE_NAME_REGEX = Regex("^[a-zA-Z0-9._]+$")

    private val SYSTEM_COMPONENT_PACKAGES = setOf(
        "com.android.launcher",
        "com.android.launcher2",
        "com.android.launcher3",
        "com.google.android.apps.nexuslauncher",
        "com.sec.android.app.launcher",
        "com.miui.home",
        "com.mi.android.globallauncher",
        "com.oneplus.launcher",
        "net.oneplus.launcher",
        "com.oppo.launcher",
        "com.huawei.android.launcher",
        "com.android.provision",
        "com.google.android.setupwizard",
        "com.android.stk",
        "com.android.cellbroadcastreceiver",
        "com.google.android.cellbroadcastreceiver",
        "com.android.wallpaper",
        "com.android.wallpaper.livepicker"
    )

    fun isValidPackageName(packageName: String?): Boolean {
        if (packageName.isNullOrBlank()) return false
        val trimmed = packageName.trim()
        return trimmed.length <= 160 &&
            !trimmed.contains("..") &&
            PACKAGE_NAME_REGEX.matches(trimmed)
    }

    fun buildAppIconUrl(packageName: String): String {
        val cleaned = packageName.trim()
        return "https://${PrayFirstWebAssets.BUNDLED_ORIGIN_HOST}/app-icon/$cleaned"
    }

    fun isExcludedSystemPackage(packageName: String, ownPackageName: String): Boolean {
        val normalized = packageName.trim()
        if (normalized.equals(ownPackageName.trim(), ignoreCase = true)) return true
        if (SystemSafetyAllowlist.isAlwaysAllowed(normalized, ownPackageName)) return true
        val lower = normalized.lowercase()
        if (SYSTEM_COMPONENT_PACKAGES.contains(lower)) return true
        if (lower.startsWith("com.android.launcher")) return true
        return false
    }

    fun filterAndNormalizeCandidates(
        candidates: List<RawLaunchableAppCandidate>,
        ownPackageName: String
    ): List<InstalledAppInfo> {
        val seenPackages = HashSet<String>()
        val result = ArrayList<InstalledAppInfo>()

        for (candidate in candidates) {
            val rawPackage = candidate.packageName?.trim().orEmpty()
            if (!isValidPackageName(rawPackage)) continue
            if (!candidate.installed ||
                !candidate.launchable ||
                !candidate.enabled ||
                !candidate.exported ||
                candidate.archived
            ) {
                continue
            }
            if (isExcludedSystemPackage(rawPackage, ownPackageName)) continue

            val dedupeKey = rawPackage.lowercase()
            if (!seenPackages.add(dedupeKey)) continue

            val resolvedName = candidate.name?.trim()?.takeIf { it.isNotEmpty() } ?: rawPackage
            val resolvedCategory = candidate.category.trim().ifEmpty { "Other" }

            result.add(
                InstalledAppInfo(
                    id = rawPackage,
                    packageName = rawPackage,
                    name = resolvedName,
                    category = resolvedCategory,
                    iconRef = candidate.iconRef,
                    launchable = true,
                    installed = true
                )
            )
        }

        return result.sortedWith(
            compareBy<InstalledAppInfo> { it.name.lowercase() }
                .thenBy { it.packageName.lowercase() }
        )
    }

    fun reconcileCatalogAndAutoBlock(
        discoveredApps: List<InstalledAppInfo>,
        previousKnownPackages: Set<String>?,
        autoBlockNewApps: Boolean,
        currentProtectedPackages: Set<String>,
        activeFocusPackages: Set<String>?,
        ownPackageName: String
    ): CatalogAutoBlockReconciliation {
        val currentEligible = discoveredApps
            .asSequence()
            .filter { it.installed && it.launchable }
            .map { it.packageName.trim() }
            .filter { isValidPackageName(it) && !isExcludedSystemPackage(it, ownPackageName) }
            .toCollection(linkedSetOf())

        if (previousKnownPackages == null) {
            val cleanedProtected = currentProtectedPackages
                .asSequence()
                .map { it.trim() }
                .filter { currentEligible.contains(it) }
                .toCollection(linkedSetOf())
            val cleanedFocus = activeFocusPackages?.let { active ->
                active.asSequence()
                    .map { it.trim() }
                    .filter { currentEligible.contains(it) }
                    .toCollection(linkedSetOf())
            }
            return CatalogAutoBlockReconciliation(
                nextKnownPackages = currentEligible,
                newlyInstalledEligiblePackages = emptySet(),
                newlyAutoBlockedPackages = emptySet(),
                removedPackages = emptySet(),
                updatedProtectedPackages = cleanedProtected,
                updatedFocusPackages = cleanedFocus
            )
        }

        val normalizedPrev = previousKnownPackages
            .asSequence()
            .map { it.trim() }
            .filter { isValidPackageName(it) && !isExcludedSystemPackage(it, ownPackageName) }
            .toSet()

        val newlyInstalled = (currentEligible - normalizedPrev)
            .filter { !isExcludedSystemPackage(it, ownPackageName) }
            .toCollection(linkedSetOf())
        val removed = (normalizedPrev - currentEligible).toCollection(linkedSetOf())

        val autoBlockedAdditions = if (autoBlockNewApps) {
            newlyInstalled
        } else {
            emptySet()
        }

        val cleanedProtected = currentProtectedPackages
            .asSequence()
            .map { it.trim() }
            .filter { currentEligible.contains(it) && !removed.contains(it) }
            .toCollection(linkedSetOf())
        val updatedProtected = (cleanedProtected + autoBlockedAdditions).toCollection(linkedSetOf())

        val updatedFocus = activeFocusPackages?.let { active ->
            val cleanedActive = active
                .asSequence()
                .map { it.trim() }
                .filter { currentEligible.contains(it) && !removed.contains(it) }
                .toCollection(linkedSetOf())
            (cleanedActive + autoBlockedAdditions).toCollection(linkedSetOf())
        }

        return CatalogAutoBlockReconciliation(
            nextKnownPackages = currentEligible,
            newlyInstalledEligiblePackages = newlyInstalled,
            newlyAutoBlockedPackages = autoBlockedAdditions,
            removedPackages = removed,
            updatedProtectedPackages = updatedProtected,
            updatedFocusPackages = updatedFocus
        )
    }
}

class PrayFirstInstalledAppsProvider(private val context: Context) {

    fun discoverLaunchableInstalledAppsResult(): InstalledAppsDiscoveryResult {
        return try {
            val pm = context.packageManager
            val launcherIntent = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_LAUNCHER)
            }

            val resolveList = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(launcherIntent, PackageManager.ResolveInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(launcherIntent, 0)
            }

            val ownPkg = context.packageName
            val candidates = ArrayList<RawLaunchableAppCandidate>(resolveList.size)

            for (resolveInfo in resolveList) {
                try {
                    val activityInfo = resolveInfo.activityInfo ?: continue
                    val packageName = activityInfo.packageName?.trim() ?: continue
                    val pkgInfo = getInstalledPackageInfo(pm, packageName) ?: continue
                    val appInfo = pkgInfo.applicationInfo ?: activityInfo.applicationInfo ?: continue

                    val isInstalled = (appInfo.flags and ApplicationInfo.FLAG_INSTALLED) != 0
                    val isArchived = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                        appInfo.isArchived
                    } else {
                        false
                    }

                    val appEnabledSetting = pm.getApplicationEnabledSetting(packageName)
                    val appEnabled = when (appEnabledSetting) {
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED -> false
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
                        else -> appInfo.enabled
                    }

                    val componentEnabledSetting = pm.getComponentEnabledSetting(
                        ComponentName(packageName, activityInfo.name)
                    )
                    val componentEnabled = when (componentEnabledSetting) {
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED -> false
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
                        else -> activityInfo.enabled
                    }

                    val hasLaunchIntent = pm.getLaunchIntentForPackage(packageName) != null
                    val isExported = activityInfo.exported

                    val label = runCatching { resolveInfo.loadLabel(pm)?.toString()?.trim() }.getOrNull().orEmpty()
                        .ifEmpty { runCatching { appInfo.loadLabel(pm).toString().trim() }.getOrNull().orEmpty() }
                        .ifEmpty { packageName }

                    val category = mapAppCategory(appInfo, packageName, label)
                    val hasIcon = appInfo.icon != 0 || activityInfo.icon != 0
                    val iconRef = if (hasIcon && PrayFirstAppDiscovery.isValidPackageName(packageName)) {
                        PrayFirstAppDiscovery.buildAppIconUrl(packageName)
                    } else {
                        null
                    }

                    candidates.add(
                        RawLaunchableAppCandidate(
                            packageName = packageName,
                            name = label,
                            category = category,
                            iconRef = iconRef,
                            launchable = hasLaunchIntent,
                            installed = isInstalled,
                            enabled = appEnabled && componentEnabled,
                            exported = isExported,
                            archived = isArchived
                        )
                    )
                } catch (_: Throwable) {
                    // Skip malformed or uninstalled OEM package entry safely
                }
            }

            InstalledAppsDiscoveryResult(
                success = true,
                apps = PrayFirstAppDiscovery.filterAndNormalizeCandidates(candidates, ownPkg)
            )
        } catch (t: Throwable) {
            InstalledAppsDiscoveryResult(
                success = false,
                apps = emptyList(),
                errorMessage = "Unable to query installed Android applications (${t.javaClass.simpleName}). Tap Retry to scan again."
            )
        }
    }

    fun getLaunchableInstalledApps(): List<InstalledAppInfo> {
        return discoverLaunchableInstalledAppsResult().apps
    }

    private fun getInstalledPackageInfo(pm: PackageManager, packageName: String): PackageInfo? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
    }

    fun loadAppIconPng(packageName: String, sizePx: Int = 64): ByteArray? {
        if (!PrayFirstAppDiscovery.isValidPackageName(packageName)) return null
        return runCatching {
            val pm = context.packageManager
            val drawable = pm.getApplicationIcon(packageName.trim())
            drawableToPngBytes(drawable, sizePx)
        }.getOrNull()
    }

    private fun drawableToPngBytes(drawable: Drawable, sizePx: Int): ByteArray? {
        val targetSize = sizePx.coerceIn(32, 128)
        val bitmap = if (drawable is BitmapDrawable && drawable.bitmap != null) {
            val src = drawable.bitmap
            if (src.width == targetSize && src.height == targetSize) {
                src
            } else {
                Bitmap.createScaledBitmap(src, targetSize, targetSize, true)
            }
        } else {
            val created = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(created)
            drawable.setBounds(0, 0, canvas.width, canvas.height)
            drawable.draw(canvas)
            created
        }

        val out = ByteArrayOutputStream()
        if (!bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)) {
            return null
        }
        return out.toByteArray()
    }

    private fun mapAppCategory(
        appInfo: ApplicationInfo,
        packageName: String,
        label: String
    ): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            when (appInfo.category) {
                ApplicationInfo.CATEGORY_SOCIAL -> return "Social"
                ApplicationInfo.CATEGORY_VIDEO -> return "Video"
                ApplicationInfo.CATEGORY_GAME -> return "Games"
                ApplicationInfo.CATEGORY_AUDIO,
                ApplicationInfo.CATEGORY_NEWS -> return "Entertainment"
            }
        }

        val combined = "${packageName.lowercase()} ${label.lowercase()}"
        return when {
            combined.contains("youtube") || combined.contains("netflix") ||
                combined.contains("video") || combined.contains("twitch") -> "Video"
            combined.contains("instagram") || combined.contains("tiktok") ||
                combined.contains("facebook") || combined.contains("snapchat") ||
                combined.contains("reddit") || combined.contains("whatsapp") ||
                combined.contains("telegram") || combined.contains("discord") ||
                combined.contains("twitter") || packageName.lowercase() == "com.twitter.android" -> "Social"
            combined.contains("chrome") || combined.contains("browser") ||
                combined.contains("firefox") || combined.contains("opera") ||
                combined.contains("brave") || combined.contains("edge") -> "Browsers"
            combined.contains("game") || combined.contains("roblox") ||
                combined.contains("pubg") -> "Games"
            combined.contains("spotify") || combined.contains("music") -> "Entertainment"
            else -> "Other"
        }
    }
}
