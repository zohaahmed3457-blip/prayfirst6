import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FocusView } from '../components/FocusView';
import { OnboardingFlow } from '../components/OnboardingFlow';
import { ProfileView } from '../components/ProfileView';
import { SalahLockModal } from '../components/SalahLockModal';
import { createDefaultProfile, createEmptyPrayerHistoryDay } from './firestoreService';
import {
  createAndroidBridge,
  loadUnifiedInstalledApps,
  reconcileAutoBlockCatalogDiff,
  reconcileProtectedAppIds,
  resolveInstalledAppsResult,
} from './nativeAndroidBridge';
import { computeDailySchedule } from './prayerEngine';
import { evaluateSalahLockState, syncPendingPrayerLockState } from './salahLockEngine';

function renderToPlainText(element: React.ReactElement): string {
  const html = renderToStaticMarkup(element);
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&rsquo;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runInstalledAppsTests() {
  const deviceAppsV1 = [
    {
      id: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      name: 'YouTube',
      category: 'Video',
      iconRef: 'https://appassets.androidplatform.net/app-icon/com.google.android.youtube',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.instagram.android',
      packageName: 'com.instagram.android',
      name: 'Instagram',
      category: 'Social',
      iconRef: 'https://appassets.androidplatform.net/app-icon/com.instagram.android',
      launchable: true,
      installed: true,
    },
    // Duplicate entry must be deduplicated
    {
      id: 'com.instagram.android',
      packageName: 'com.instagram.android',
      name: 'Instagram Duplicate',
      category: 'Social',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.zhiliaoapp.musically',
      packageName: 'com.zhiliaoapp.musically',
      name: 'TikTok',
      category: 'Video',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.whatsapp',
      packageName: 'com.whatsapp',
      name: 'WhatsApp',
      category: 'Social',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.android.chrome',
      packageName: 'com.android.chrome',
      name: 'Chrome',
      category: 'Browsers',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.facebook.katana',
      packageName: 'com.facebook.katana',
      name: 'Facebook',
      category: 'Social',
      launchable: true,
      installed: true,
    },
    // Non-installed / non-launchable items must be ignored
    {
      id: 'com.reddit.frontpage',
      packageName: 'com.reddit.frontpage',
      name: 'Reddit',
      category: 'Social',
      launchable: true,
      installed: false,
    },
    {
      id: 'com.twitter.android',
      packageName: 'com.twitter.android',
      name: 'X',
      category: 'Social',
      launchable: false,
      installed: true,
    },
  ];

  let currentNativeJson = JSON.stringify(deviceAppsV1);
  const dynamicBridge = createAndroidBridge(() => ({
    getInstalledAppsJson: () => currentNativeJson,
    getPermissionStatusJson: () =>
      JSON.stringify([
        { key: 'usage_stats', granted: true },
        { key: 'display_over_apps', granted: true },
      ]),
  }));

  // 1. Native Android discovers real device apps and excludes uninstalled/non-launchable/mock apps
  const discoveredV1 = await loadUnifiedInstalledApps(dynamicBridge);
  assert.equal(discoveredV1.isDemoCatalog, false);
  assert.deepEqual(
    discoveredV1.apps.map((a) => a.name),
    ['Chrome', 'Facebook', 'Instagram', 'TikTok', 'WhatsApp', 'YouTube'],
  );
  assert.ok(!discoveredV1.apps.some((a) => ['Reddit', 'X', 'Likee', 'Roblox'].includes(a.name)));

  // 2. Onboarding Step 4 renders real installed apps and never hardcoded Reddit/X/Likee on Android
  const onboardingProfile = createDefaultProfile();
  onboardingProfile.protectedAppIds = ['com.google.android.youtube', 'com.instagram.android'];
  const onboardingText = renderToPlainText(
    React.createElement(OnboardingFlow, {
      profile: onboardingProfile,
      installedAppsResult: discoveredV1,
      initialStep: 4,
      onUpdateDraft: () => {},
      onComplete: () => {},
    }),
  );
  for (const expectedName of ['YouTube', 'Instagram', 'TikTok', 'WhatsApp', 'Chrome', 'Facebook']) {
    assert.ok(onboardingText.includes(expectedName), `Expected ${expectedName} in Onboarding Step 4`);
  }
  for (const absentName of ['Reddit', 'Likee', 'Roblox']) {
    assert.ok(!onboardingText.includes(absentName), `Did not expect uninstalled ${absentName} in Onboarding Step 4`);
  }

  // 3. Profile -> Blocked Apps uses the exact same discovered list and shows package names + counts
  const profileText = renderToPlainText(
    React.createElement(ProfileView, {
      profile: onboardingProfile,
      firebaseUser: null,
      familyLinks: [],
      installedAppsResult: discoveredV1,
      initialSection: 'apps',
      onUpdateProfile: () => {},
      onGoogleSignIn: async () => {},
      onSignOut: async () => {},
      onCreateFamilyLink: async () => {},
      onUpdateFamilyLinkStatus: async () => {},
      onDeleteAllData: async () => {},
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(profileText.includes('Installed Android Apps (6)'));
  assert.ok(profileText.includes('com.google.android.youtube'));
  assert.ok(!profileText.includes('Reddit'));
  assert.ok(!profileText.includes('Likee'));

  // 4. FocusView uses the same real installed apps (no hardcoded Reddit/X/Likee)
  const focusText = renderToPlainText(
    React.createElement(FocusView, {
      profile: onboardingProfile,
      sessions: [],
      isNativeAndroid: true,
      availableApps: discoveredV1.apps,
      now: new Date('2026-12-01T12:00:00Z'),
      onStartSession: () => {},
      onEndSession: () => {},
    }),
  );
  assert.ok(focusText.includes('YouTube'));
  assert.ok(!focusText.includes('Reddit'));
  assert.ok(!focusText.includes('Likee'));

  // 5. Newly installed app (Telegram) appears immediately after refresh
  currentNativeJson = JSON.stringify([
    ...deviceAppsV1,
    {
      id: 'org.telegram.messenger',
      packageName: 'org.telegram.messenger',
      name: 'Telegram',
      category: 'Social',
      launchable: true,
      installed: true,
    },
  ]);
  const discoveredV2 = await loadUnifiedInstalledApps(dynamicBridge);
  assert.ok(discoveredV2.apps.some((a) => a.packageName === 'org.telegram.messenger'));

  // 6. Uninstalling Instagram removes it from selectable apps & protectedAppIds while preserving YouTube
  currentNativeJson = JSON.stringify(
    deviceAppsV1.filter((app) => app.packageName !== 'com.instagram.android'),
  );
  const discoveredV3 = await loadUnifiedInstalledApps(dynamicBridge);
  assert.ok(!discoveredV3.apps.some((a) => a.packageName === 'com.instagram.android'));
  const reconciledIds = reconcileProtectedAppIds(
    ['com.google.android.youtube', 'com.instagram.android', 'com.reddit.frontpage'],
    discoveredV3,
    true,
  );
  assert.deepEqual(reconciledIds, ['com.google.android.youtube']);

  // 7. Native Android NEVER renders demo/mock catalog even if bridge failed or returned empty
  const maskedDemoOnAndroid = resolveInstalledAppsResult(
    {
      isDemoCatalog: true,
      sourceLabel: 'Demo',
      apps: [{ id: 'reddit', packageName: 'com.reddit.frontpage', name: 'Reddit', category: 'Social' }],
    },
    true,
  );
  assert.equal(maskedDemoOnAndroid.isDemoCatalog, false);
  assert.deepEqual(maskedDemoOnAndroid.apps, []);

  // 8. Empty installed-apps list handles Onboarding, Profile, Focus, and SalahLockModal safely without crashing
  const emptyNativeResult = {
    isDemoCatalog: false,
    sourceLabel: 'Installed Android Apps',
    apps: [],
  };
  const emptyOnboarding = renderToPlainText(
    React.createElement(OnboardingFlow, {
      profile: { ...onboardingProfile, protectedAppIds: [] },
      installedAppsResult: emptyNativeResult,
      initialStep: 4,
      onUpdateDraft: () => {},
      onComplete: () => {},
    }),
  );
  assert.ok(emptyOnboarding.includes('No launchable installed apps detected'));
  assert.ok(!emptyOnboarding.includes('Reddit'));

  const emptyProfile = renderToPlainText(
    React.createElement(ProfileView, {
      profile: { ...onboardingProfile, protectedAppIds: [] },
      firebaseUser: null,
      familyLinks: [],
      installedAppsResult: emptyNativeResult,
      initialSection: 'apps',
      onUpdateProfile: () => {},
      onGoogleSignIn: async () => {},
      onSignOut: async () => {},
      onCreateFamilyLink: async () => {},
      onUpdateFamilyLinkStatus: async () => {},
      onDeleteAllData: async () => {},
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(emptyProfile.includes('No launchable installed apps detected'));
  assert.ok(!emptyProfile.includes('Reddit'));

  const schedule = computeDailySchedule(
    new Date('2026-12-01T12:00:00Z'),
    onboardingProfile.location,
    onboardingProfile.prayerSettings,
    onboardingProfile.lockSettings,
  );
  const emptyModal = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: schedule.prayers[0],
      now: new Date('2026-12-01T12:00:00Z'),
      lockSettings: onboardingProfile.lockSettings,
      protectedAppIds: ['instagram'],
      availableApps: [],
      isNativeAndroid: true,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(!emptyModal.includes('Instagram'));
  assert.ok(emptyModal.includes('Protected apps (0)'));

  // 9. Auto-Block Newly Installed Apps ON vs OFF + Active Focus Mode + Active Salah Lock
  const baseProfile = createDefaultProfile();
  baseProfile.protectedAppIds = ['com.google.android.youtube', 'com.instagram.android'];
  baseProfile.lockSettings.autoBlockNewApps = true;

  const catalogWithTelegram = {
    ...discoveredV2,
    newlyAutoBlockedPackages: ['org.telegram.messenger'],
    removedPackages: [],
  };
  const autoBlockOnDiff = reconcileAutoBlockCatalogDiff({
    installedAppsResult: catalogWithTelegram,
    isNativeAndroid: true,
    autoBlockNewApps: true,
    previousKnownAppIds: discoveredV1.apps.map((a) => a.id),
    protectedAppIds: baseProfile.protectedAppIds,
    activeFocusBlockedAppIds: ['com.google.android.youtube'],
  });
  assert.deepEqual(autoBlockOnDiff.newlyAutoBlockedIds, ['org.telegram.messenger']);
  assert.ok(autoBlockOnDiff.updatedProtectedAppIds.includes('org.telegram.messenger'));
  assert.ok(autoBlockOnDiff.updatedActiveFocusBlockedAppIds?.includes('org.telegram.messenger'));

  // Verify FocusView active session displays newly auto-blocked app immediately while keeping timer intact
  const activeFocusText = renderToPlainText(
    React.createElement(FocusView, {
      profile: { ...baseProfile, protectedAppIds: autoBlockOnDiff.updatedProtectedAppIds },
      sessions: [
        {
          id: 'focus_live_1',
          userId: baseProfile.uid,
          category: 'study',
          durationMinutes: 25,
          blockedAppIds: autoBlockOnDiff.updatedActiveFocusBlockedAppIds!,
          status: 'active',
          startedAtIso: '2026-12-01T12:00:00.000Z',
          expiresAtIso: '2026-12-01T12:25:00.000Z',
        },
      ],
      isNativeAndroid: true,
      availableApps: catalogWithTelegram.apps,
      now: new Date('2026-12-01T12:05:00.000Z'),
      onStartSession: () => {},
      onEndSession: () => {},
    }),
  );
  assert.ok(activeFocusText.includes('Focus Mode ON'));
  assert.ok(activeFocusText.includes('Telegram'));

  // Auto-Block OFF shows newly installed app in catalog without blocking it
  const autoBlockOffDiff = reconcileAutoBlockCatalogDiff({
    installedAppsResult: discoveredV2,
    isNativeAndroid: true,
    autoBlockNewApps: false,
    previousKnownAppIds: discoveredV1.apps.map((a) => a.id),
    protectedAppIds: baseProfile.protectedAppIds,
    activeFocusBlockedAppIds: ['com.google.android.youtube'],
  });
  assert.deepEqual(autoBlockOffDiff.newlyAutoBlockedIds, []);
  assert.ok(!autoBlockOffDiff.updatedProtectedAppIds.includes('org.telegram.messenger'));
  assert.ok(!autoBlockOffDiff.updatedActiveFocusBlockedAppIds?.includes('org.telegram.messenger'));

  // 10. Active Salah Lock displays newly auto-blocked app and preserves pending completion behavior
  const activeSalahSlot = schedule.prayers[1];
  const salahDuringWindow = new Date(activeSalahSlot.time.getTime() + 5 * 60_000);
  const salahHistory = createEmptyPrayerHistoryDay(baseProfile.uid, schedule.dateKey, {
    fajr: schedule.prayers[0].time.toISOString(),
    dhuhr: schedule.prayers[1].time.toISOString(),
    asr: schedule.prayers[2].time.toISOString(),
    maghrib: schedule.prayers[3].time.toISOString(),
    isha: schedule.prayers[4].time.toISOString(),
  });
  const pendingSalah = syncPendingPrayerLockState({
    currentPendingLock: null,
    now: salahDuringWindow,
    profile: { ...baseProfile, protectedAppIds: autoBlockOnDiff.updatedProtectedAppIds },
    schedule,
    todayHistory: salahHistory,
    simulated: true,
  });
  const evaluatedSalah = evaluateSalahLockState({
    now: salahDuringWindow,
    profile: { ...baseProfile, protectedAppIds: autoBlockOnDiff.updatedProtectedAppIds },
    schedule,
    todayHistory: salahHistory,
    pendingLock: pendingSalah,
  });
  assert.equal(evaluatedSalah.status, 'active');

  const activeSalahModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: evaluatedSalah.activePrayer!,
      now: salahDuringWindow,
      lockSettings: baseProfile.lockSettings,
      protectedAppIds: autoBlockOnDiff.updatedProtectedAppIds,
      availableApps: catalogWithTelegram.apps,
      isNativeAndroid: true,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(activeSalahModalText.includes('Telegram'));
  assert.ok(!activeSalahModalText.includes('Reddit'));
  assert.ok(!activeSalahModalText.includes('Prime Video'));

  // 11. Toggle label ("Automatically Block Newly Installed Apps" ON/OFF) renders in Onboarding & Profile
  assert.ok(onboardingText.includes('Automatically Block Newly Installed Apps'));
  assert.ok(profileText.includes('Automatically Block Newly Installed Apps'));

  // 12. Native discovery failure renders explicit error + Retry and NEVER shows demo apps or prunes saved selections
  const failedNativeBridge = createAndroidBridge(() => ({
    getInstalledAppsResultJson: () =>
      JSON.stringify({
        success: false,
        apps: [],
        errorMessage: 'PackageManager binder failure during scan.',
        autoBlockNewApps: false,
      }),
  }));
  const failedAppsResult = await loadUnifiedInstalledApps(failedNativeBridge);
  assert.equal(failedAppsResult.discoveryFailed, true);
  assert.equal(failedAppsResult.isDemoCatalog, false);
  assert.deepEqual(failedAppsResult.apps, []);

  // Reconcile must keep existing saved selections untouched during temporary discovery failure
  const preservedAfterFailure = reconcileAutoBlockCatalogDiff({
    installedAppsResult: failedAppsResult,
    isNativeAndroid: true,
    autoBlockNewApps: true,
    previousKnownAppIds: discoveredV1.apps.map((a) => a.id),
    protectedAppIds: ['com.google.android.youtube'],
    activeFocusBlockedAppIds: ['com.google.android.youtube'],
  });
  assert.deepEqual(preservedAfterFailure.updatedProtectedAppIds, ['com.google.android.youtube']);
  assert.deepEqual(preservedAfterFailure.updatedActiveFocusBlockedAppIds, ['com.google.android.youtube']);

  const failedOnboardingText = renderToPlainText(
    React.createElement(OnboardingFlow, {
      profile: baseProfile,
      installedAppsResult: failedAppsResult,
      initialStep: 4,
      onUpdateDraft: () => {},
      onComplete: () => {},
    }),
  );
  assert.ok(failedOnboardingText.includes('Unable to load installed apps'));
  assert.ok(failedOnboardingText.includes('Retry'));
  assert.ok(!failedOnboardingText.includes('Reddit'));
  assert.ok(!failedOnboardingText.includes('Prime Video'));

  const failedProfileText = renderToPlainText(
    React.createElement(ProfileView, {
      profile: baseProfile,
      firebaseUser: null,
      familyLinks: [],
      installedAppsResult: failedAppsResult,
      initialSection: 'apps',
      onUpdateProfile: () => {},
      onGoogleSignIn: async () => {},
      onSignOut: async () => {},
      onCreateFamilyLink: async () => {},
      onUpdateFamilyLinkStatus: async () => {},
      onDeleteAllData: async () => {},
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(failedProfileText.includes('Unable to load installed apps'));
  assert.ok(failedProfileText.includes('Retry'));
  assert.ok(!failedProfileText.includes('Reddit'));
  assert.ok(!failedProfileText.includes('Prime Video'));

  const failedFocusText = renderToPlainText(
    React.createElement(FocusView, {
      profile: baseProfile,
      sessions: [],
      isNativeAndroid: true,
      availableApps: failedAppsResult.apps,
      appsError: failedAppsResult.errorMessage,
      now: new Date('2026-12-01T12:00:00Z'),
      onStartSession: () => {},
      onEndSession: () => {},
      onRetryInstalledApps: () => {},
    }),
  );
  assert.ok(failedFocusText.includes('PackageManager binder failure during scan.'));
  assert.ok(failedFocusText.includes('Retry'));
  assert.ok(!failedFocusText.includes('Reddit'));
  assert.ok(!failedFocusText.includes('Prime Video'));

  // 13. When Auto-Blocking is OFF, pending unacknowledged native additions are ignored while removed apps are still pruned
  const offWithPendingDiff = reconcileAutoBlockCatalogDiff({
    installedAppsResult: {
      isDemoCatalog: false,
      sourceLabel: 'Installed Android Apps',
      apps: [
        {
          id: 'com.google.android.youtube',
          packageName: 'com.google.android.youtube',
          name: 'YouTube',
          category: 'Video',
          launchable: true,
          installed: true,
        },
        {
          id: 'com.instagram.android',
          packageName: 'com.instagram.android',
          name: 'Instagram',
          category: 'Social',
          launchable: true,
          installed: true,
        },
      ],
      autoBlockNewApps: false,
      newlyAutoBlockedPackages: ['com.instagram.android'],
      removedPackages: ['com.whatsapp'],
    },
    isNativeAndroid: true,
    autoBlockNewApps: false,
    previousKnownAppIds: ['com.google.android.youtube', 'com.whatsapp'],
    protectedAppIds: ['com.google.android.youtube', 'com.whatsapp'],
    activeFocusBlockedAppIds: ['com.google.android.youtube', 'com.whatsapp'],
  });
  assert.deepEqual(offWithPendingDiff.newlyAutoBlockedIds, []);
  assert.deepEqual(offWithPendingDiff.updatedProtectedAppIds, ['com.google.android.youtube']);
  assert.deepEqual(offWithPendingDiff.updatedActiveFocusBlockedAppIds, ['com.google.android.youtube']);
  assert.deepEqual(offWithPendingDiff.removedIds, ['com.whatsapp']);

  console.log('All PrayFirst installed-app discovery tests passed (13 scenario suites verified).');
}

void runInstalledAppsTests();
