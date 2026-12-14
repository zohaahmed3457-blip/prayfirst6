package com.prayfirst.android

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PrayFirstInstalledAppsTest {

    @Test
    fun `discovery includes only installed launchable user apps and excludes uninstalled, self, system, and duplicates`() {
        val ownPkg = "com.prayfirst.android"
        val candidates = listOf(
            RawLaunchableAppCandidate(
                packageName = "com.google.android.youtube",
                name = "YouTube",
                category = "Video",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.google.android.youtube"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            // Duplicate launcher activity for same package
            RawLaunchableAppCandidate(
                packageName = "com.google.android.youtube",
                name = "YouTube Shorts",
                category = "Video",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.google.android.youtube"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.instagram.android",
                name = "Instagram",
                category = "Social",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.instagram.android"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.zhiliaoapp.musically",
                name = "TikTok",
                category = "Video",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.zhiliaoapp.musically"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.whatsapp",
                name = "WhatsApp",
                category = "Social",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.whatsapp"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.android.chrome",
                name = "Chrome",
                category = "Browsers",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.android.chrome"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.facebook.katana",
                name = "Facebook",
                category = "Social",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.facebook.katana"),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            // Must be excluded: PrayFirst itself
            RawLaunchableAppCandidate(
                packageName = ownPkg,
                name = "PrayFirst",
                category = "Other",
                iconRef = PrayFirstAppDiscovery.buildAppIconUrl(ownPkg),
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            // Must be excluded: System settings & launcher components
            RawLaunchableAppCandidate(
                packageName = "com.android.settings",
                name = "Settings",
                category = "Other",
                iconRef = null,
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.google.android.apps.nexuslauncher",
                name = "Pixel Launcher",
                category = "Other",
                iconRef = null,
                launchable = true,
                installed = true,
                enabled = true,
                exported = true
            ),
            // Must be excluded: uninstalled / disabled / non-launchable / non-exported
            RawLaunchableAppCandidate(
                packageName = "com.reddit.frontpage",
                name = "Reddit",
                category = "Social",
                iconRef = null,
                launchable = true,
                installed = false,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.twitter.android",
                name = "X",
                category = "Social",
                iconRef = null,
                launchable = false,
                installed = true,
                enabled = true,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "video.like",
                name = "Likee",
                category = "Video",
                iconRef = null,
                launchable = true,
                installed = true,
                enabled = false,
                exported = true
            ),
            RawLaunchableAppCandidate(
                packageName = "com.internal.hidden",
                name = "Hidden Component",
                category = "Other",
                iconRef = null,
                launchable = true,
                installed = true,
                enabled = true,
                exported = false
            )
        )

        val discovered = PrayFirstAppDiscovery.filterAndNormalizeCandidates(candidates, ownPkg)
        val packages = discovered.map { it.packageName }

        assertEquals(6, discovered.size)
        assertEquals(
            listOf("Chrome", "Facebook", "Instagram", "TikTok", "WhatsApp", "YouTube"),
            discovered.map { it.name }
        )
        assertFalse(packages.contains(ownPkg))
        assertFalse(packages.contains("com.android.settings"))
        assertFalse(packages.contains("com.google.android.apps.nexuslauncher"))
        assertFalse(packages.contains("com.reddit.frontpage"))
        assertFalse(packages.contains("com.twitter.android"))
        assertFalse(packages.contains("video.like"))
        assertFalse(packages.contains("com.internal.hidden"))
        assertTrue(discovered.all { it.installed && it.launchable })
    }

    @Test
    fun `empty installed apps list returns empty JSON safely`() {
        val discovered = PrayFirstAppDiscovery.filterAndNormalizeCandidates(
            candidates = emptyList(),
            ownPackageName = "com.prayfirst.android"
        )
        assertTrue(discovered.isEmpty())
        assertEquals("[]", PrayFirstJsonCodec.installedAppsToJson(discovered))
    }

    @Test
    fun `package validation rejects path traversal and blank values`() {
        assertTrue(PrayFirstAppDiscovery.isValidPackageName("com.google.android.youtube"))
        assertFalse(PrayFirstAppDiscovery.isValidPackageName("../etc/passwd"))
        assertFalse(PrayFirstAppDiscovery.isValidPackageName(""))
        assertFalse(PrayFirstAppDiscovery.isValidPackageName("com.example app"))
    }

    @Test
    fun `installed apps JSON includes installed flag and app-icon URL`() {
        val discovered = PrayFirstAppDiscovery.filterAndNormalizeCandidates(
            candidates = listOf(
                RawLaunchableAppCandidate(
                    packageName = "com.whatsapp",
                    name = null,
                    category = "",
                    iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.whatsapp"),
                    launchable = true,
                    installed = true
                )
            ),
            ownPackageName = "com.prayfirst.android"
        )

        assertEquals(1, discovered.size)
        assertEquals("com.whatsapp", discovered[0].name)
        assertEquals("Other", discovered[0].category)

        val json = JSONArray(PrayFirstJsonCodec.installedAppsToJson(discovered))
        assertEquals(1, json.length())
        val obj = json.getJSONObject(0)
        assertEquals("com.whatsapp", obj.getString("packageName"))
        assertTrue(obj.getBoolean("installed"))
        assertTrue(obj.getBoolean("launchable"))
        assertEquals(
            "https://appassets.androidplatform.net/app-icon/com.whatsapp",
            obj.getString("iconRef")
        )
    }

    @Test
    fun `archived apps are excluded even when installed and launchable`() {
        val discovered = PrayFirstAppDiscovery.filterAndNormalizeCandidates(
            candidates = listOf(
                RawLaunchableAppCandidate(
                    packageName = "com.whatsapp",
                    name = "WhatsApp",
                    category = "Social",
                    iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.whatsapp"),
                    launchable = true,
                    installed = true,
                    archived = false
                ),
                RawLaunchableAppCandidate(
                    packageName = "com.amazon.avod.thirdpartyclient",
                    name = "Prime Video",
                    category = "Video",
                    iconRef = PrayFirstAppDiscovery.buildAppIconUrl("com.amazon.avod.thirdpartyclient"),
                    launchable = true,
                    installed = true,
                    archived = true
                )
            ),
            ownPackageName = "com.prayfirst.android"
        )
        assertEquals(listOf("com.whatsapp"), discovered.map { it.packageName })
    }

    @Test
    fun `structured discovery failure JSON reports failure and never returns demo apps`() {
        val failureResult = InstalledAppsDiscoveryResult(
            success = false,
            apps = emptyList(),
            errorMessage = "PackageManager query failed"
        )
        val obj = org.json.JSONObject(
            PrayFirstJsonCodec.installedAppsResultToJson(
                result = failureResult,
                autoBlockNewApps = false
            )
        )
        assertFalse(obj.getBoolean("success"))
        assertEquals("PackageManager query failed", obj.getString("errorMessage"))
        assertEquals(0, obj.getJSONArray("apps").length())
        assertFalse(obj.getBoolean("autoBlockNewApps"))
    }

    @Test
    fun `live install and uninstall reconciliation respects Auto-Block ON and OFF and excludes system or self apps`() {
        val initialApps = listOf(
            InstalledAppInfo("com.google.android.youtube", "com.google.android.youtube", "YouTube", "Video", null, true, true),
            InstalledAppInfo("com.instagram.android", "com.instagram.android", "Instagram", "Social", null, true, true)
        )
        val seed = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = initialApps,
            previousKnownPackages = null,
            autoBlockNewApps = true,
            currentProtectedPackages = setOf("com.google.android.youtube", "com.instagram.android"),
            activeFocusPackages = setOf("com.google.android.youtube", "com.instagram.android"),
            ownPackageName = "com.prayfirst.android"
        )
        assertEquals(setOf("com.google.android.youtube", "com.instagram.android"), seed.nextKnownPackages)
        assertTrue(seed.newlyAutoBlockedPackages.isEmpty())

        // Install Telegram + uninstall Instagram while Auto-Block = ON
        val afterInstallAndUninstall = listOf(
            InstalledAppInfo("com.google.android.youtube", "com.google.android.youtube", "YouTube", "Video", null, true, true),
            InstalledAppInfo("org.telegram.messenger", "org.telegram.messenger", "Telegram", "Social", null, true, true),
            // Defensive check even if an excluded package were passed in
            InstalledAppInfo("com.android.settings", "com.android.settings", "Settings", "Other", null, true, true),
            InstalledAppInfo("com.prayfirst.android", "com.prayfirst.android", "PrayFirst", "Other", null, true, true)
        )
        val onRec = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = afterInstallAndUninstall,
            previousKnownPackages = seed.nextKnownPackages,
            autoBlockNewApps = true,
            currentProtectedPackages = seed.updatedProtectedPackages,
            activeFocusPackages = seed.updatedFocusPackages,
            ownPackageName = "com.prayfirst.android"
        )
        assertEquals(setOf("org.telegram.messenger"), onRec.newlyAutoBlockedPackages)
        assertEquals(setOf("com.instagram.android"), onRec.removedPackages)
        assertEquals(setOf("com.google.android.youtube", "org.telegram.messenger"), onRec.updatedProtectedPackages)
        assertEquals(setOf("com.google.android.youtube", "org.telegram.messenger"), onRec.updatedFocusPackages)
        assertFalse(onRec.updatedProtectedPackages.contains("com.android.settings"))
        assertFalse(onRec.updatedProtectedPackages.contains("com.prayfirst.android"))

        // Install Signal while Auto-Block = OFF -> does NOT auto-block
        val afterSignalInstall = afterInstallAndUninstall + InstalledAppInfo(
            "org.thoughtcrime.securesms", "org.thoughtcrime.securesms", "Signal", "Social", null, true, true
        )
        val offRec = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = afterSignalInstall,
            previousKnownPackages = onRec.nextKnownPackages,
            autoBlockNewApps = false,
            currentProtectedPackages = onRec.updatedProtectedPackages,
            activeFocusPackages = onRec.updatedFocusPackages,
            ownPackageName = "com.prayfirst.android"
        )
        assertEquals(setOf("org.thoughtcrime.securesms"), offRec.newlyInstalledEligiblePackages)
        assertTrue(offRec.newlyAutoBlockedPackages.isEmpty())
        assertEquals(setOf("com.google.android.youtube", "org.telegram.messenger"), offRec.updatedProtectedPackages)
        assertEquals(setOf("com.google.android.youtube", "org.telegram.messenger"), offRec.updatedFocusPackages)
    }

    @Test
    fun `applyCatalogReconciliation immediately enforces newly auto-blocked app in active Salah Lock and Focus Mode without resetting state`() {
        val controller = PrayFirstLockController("com.prayfirst.android")
        val startMs = 1_796_124_000_000L
        val endMs = startMs + 30 * 60_000L
        controller.syncSchedule(
            SynchronizedSchedule(
                enabled = true,
                protectedPackages = setOf("com.google.android.youtube"),
                lockStyle = "standard",
                gracePeriodMinutes = 2,
                scheduleDateKey = "2026-12-01",
                timezone = "UTC",
                activePrayerKey = "asr",
                lockEndsAtMs = endMs,
                windows = listOf(
                    SynchronizedPrayerWindow("asr", "Asr", startMs, endMs, completed = false)
                )
            )
        )
        controller.startFocusSession(
            sessionId = "focus_auto_1",
            category = "study",
            durationMinutes = 30,
            protectedPackages = setOf("com.google.android.youtube"),
            wallNowMs = startMs,
            elapsedNowMs = 10_000L,
            currentBootCount = 1
        )
        val initialFocus = controller.getActiveFocusSession(startMs + 5_000L, 15_000L, 1)!!
        val originalEndWallMs = initialFocus.endWallMs
        val originalEndElapsedMs = initialFocus.endElapsedMs

        // Ensure Asr pending lock is active
        val pendingBefore = controller.ensurePendingLockForTime(startMs + 5_000L)
        assertEquals("asr", pendingBefore?.prayerKey)

        // Telegram newly installed & auto-blocked
        val mutation = controller.applyCatalogReconciliation(
            newlyAutoBlocked = setOf("org.telegram.messenger"),
            removedPackages = emptySet()
        )
        assertTrue(mutation.scheduleUpdated)
        assertTrue(mutation.focusSessionUpdated)

        // Focus timer expiration must stay identical while protecting Telegram
        val activeFocus = controller.getActiveFocusSession(startMs + 6_000L, 16_000L, 1)!!
        assertEquals(originalEndWallMs, activeFocus.endWallMs)
        assertEquals(originalEndElapsedMs, activeFocus.endElapsedMs)
        assertTrue(activeFocus.protectedPackages.contains("org.telegram.messenger"))

        // Pending Salah Lock remains unresolved past window end and now blocks Telegram too
        val overdueEval = controller.evaluateForegroundPackage(
            foregroundPackage = "org.telegram.messenger",
            nowMs = endMs + 3_600_000L,
            hasRequiredPermissions = true,
            realNowMs = startMs + 8_000L,
            elapsedNowMs = 18_000L,
            currentBootCount = 1
        )
        assertTrue(overdueEval.shouldLock)
        assertEquals(LockSource.SALAH, overdueEval.lockSource)

        // Completing Asr unlocks Salah Lock while active Focus Mode or remaining session still behaves accurately
        controller.markPrayerCompleted("asr", "2026-12-01", "Asr", endMs + 3_601_000L)
        val postSalahEval = controller.evaluateForegroundPackage(
            foregroundPackage = "org.telegram.messenger",
            nowMs = endMs + 3_602_000L,
            hasRequiredPermissions = true,
            realNowMs = startMs + 10_000L,
            elapsedNowMs = 20_000L,
            currentBootCount = 1
        )
        assertTrue(postSalahEval.shouldLock)
        assertEquals(LockSource.FOCUS, postSalahEval.lockSource)
    }

    @Test
    fun `refreshing baseline before toggling auto-block ON prevents retroactive blocking`() {
        val beforeToggle = listOf(
            InstalledAppInfo(
                id = "com.google.android.youtube",
                packageName = "com.google.android.youtube",
                name = "YouTube",
                category = "Video",
                iconRef = null,
                launchable = true,
                installed = true
            ),
            InstalledAppInfo(
                id = "com.instagram.android",
                packageName = "com.instagram.android",
                name = "Instagram",
                category = "Social",
                iconRef = null,
                launchable = true,
                installed = true
            )
        )
        // Instagram was installed while auto-block was OFF; baseline refresh captures it without adding it.
        val baselineRec = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = beforeToggle,
            previousKnownPackages = setOf("com.google.android.youtube"),
            autoBlockNewApps = false,
            currentProtectedPackages = setOf("com.google.android.youtube"),
            activeFocusPackages = null,
            ownPackageName = "com.prayfirst.android"
        )
        assertTrue(baselineRec.newlyAutoBlockedPackages.isEmpty())
        assertEquals(setOf("com.google.android.youtube"), baselineRec.updatedProtectedPackages)
        assertTrue(baselineRec.nextKnownPackages.contains("com.instagram.android"))

        // After enabling auto-block, a later install (TikTok) IS auto-blocked while Instagram stays unselected.
        val afterToggle = beforeToggle + InstalledAppInfo(
            id = "com.zhiliaoapp.musically",
            packageName = "com.zhiliaoapp.musically",
            name = "TikTok",
            category = "Video",
            iconRef = null,
            launchable = true,
            installed = true
        )
        val afterRec = PrayFirstAppDiscovery.reconcileCatalogAndAutoBlock(
            discoveredApps = afterToggle,
            previousKnownPackages = baselineRec.nextKnownPackages,
            autoBlockNewApps = true,
            currentProtectedPackages = baselineRec.updatedProtectedPackages,
            activeFocusPackages = null,
            ownPackageName = "com.prayfirst.android"
        )
        assertEquals(setOf("com.zhiliaoapp.musically"), afterRec.newlyAutoBlockedPackages)
        assertEquals(
            setOf("com.google.android.youtube", "com.zhiliaoapp.musically"),
            afterRec.updatedProtectedPackages
        )
        assertFalse(afterRec.updatedProtectedPackages.contains("com.instagram.android"))
    }
}
