import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

process.env.PRAYFIRST_DEV_SIMULATOR = '1';

import { HomeView } from '../components/HomeView.tsx';
import { PendingPrayerDecisionModal } from '../components/PendingPrayerDecisionModal.tsx';
import { ProfileView } from '../components/ProfileView.tsx';
import { SalahLockModal } from '../components/SalahLockModal.tsx';
import { SalahView } from '../components/SalahView.tsx';
import { appClock } from './clockService.ts';
import {
  applyMissedFlagsToHistoryMap,
  createDefaultQuranProgress,
} from './firestoreService.ts';
import { createAndroidBridge, type ProtectionHealthSnapshot } from './nativeAndroidBridge.ts';
import { computeDailySchedule } from './prayerEngine.ts';
import {
  evaluateSalahLockState,
  formatRemainingLockMinutes,
  getOverduePendingPrayerLocks,
  syncPendingPrayerLockQueue,
  syncPendingPrayerLockState,
} from './salahLockEngine.ts';
import type {
  PrayerHistoryDay,
  PrayerKey,
  SalahLockRuntimeState,
  UserProfile,
} from '../types/prayfirst.ts';

function buildProfile(overrides?: Partial<UserProfile>): UserProfile {
  return {
    uid: 'salah-lock-test-user',
    displayName: 'Test Believer',
    onboardingCompleted: true,
    theme: 'light',
    language: 'en',
    location: {
      mode: 'manual',
      label: 'Karachi, Pakistan',
      latitude: 24.8607,
      longitude: 67.0011,
      timezone: 'Asia/Karachi',
    },
    prayerSettings: {
      method: 'karachi',
      madhab: 'hanafi',
      adjustments: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
      notificationsEnabled: true,
      notifyBeforeMinutes: 10,
      notifyAtStart: true,
      notifyLockActive: true,
      notifyLockEnding: false,
    },
    lockSettings: {
      enabled: true,
      lockStyle: 'standard',
      completionMode: 'honor',
      gracePeriodMinutes: 2,
      durations: { fajr: 30, dhuhr: 25, asr: 25, maghrib: 20, isha: 30 },
      jumuahModeEnabled: true,
      antiBypassWarnings: true,
    },
    protectedAppIds: ['com.google.android.youtube', 'com.instagram.android'],
    ramadanSettings: {
      enabled: false,
      suhoorReminderMinutes: 30,
      iftarReminderMinutes: 10,
      dailyQuranPagesGoal: 4,
      lastTenNightsMode: false,
    },
    subscriptionTier: 'free',
    ...overrides,
  };
}

function buildHistory(
  uid: string,
  dateKey: string,
  prayers: { key: PrayerKey; time: Date }[],
  completedKey?: PrayerKey,
): PrayerHistoryDay {
  const byKey = Object.fromEntries(
    prayers.map((p) => [
      p.key,
      {
        completed: p.key === completedKey,
        completedAtIso: p.key === completedKey ? p.time.toISOString() : '',
        method: p.key === completedKey ? ('honor' as const) : ('none' as const),
        scheduledTimeIso: p.time.toISOString(),
      },
    ]),
  ) as PrayerHistoryDay['prayers'];

  return {
    userId: uid,
    dateKey,
    prayers: byKey,
    protectedMinutes: completedKey ? 25 : 0,
    distractionsBlocked: completedKey ? 2 : 0,
  };
}

function renderToPlainText(element: React.ReactElement): string {
  return renderToStaticMarkup(element)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderHome(
  profile: UserProfile,
  completedKey?: PrayerKey,
  health?: ProtectionHealthSnapshot,
): { state: SalahLockRuntimeState; text: string } {
  const now = appClock.now();
  const effectiveLoc = {
    ...profile.location,
    timezone: appClock.getCurrentTimezone(profile.location.timezone),
  };
  const schedule = computeDailySchedule(
    now,
    effectiveLoc,
    profile.prayerSettings,
    profile.lockSettings,
  );
  const todayHistory = buildHistory(profile.uid, schedule.dateKey, schedule.prayers, completedKey);
  const state = evaluateSalahLockState({
    now,
    profile,
    schedule,
    todayHistory,
    health:
      health ?? {
        isNativeAndroid: false,
        protectionServiceRunning: false,
        permissions: [],
        missingPermissions: [],
        revokedPermissions: [],
        unavailableAppIds: [],
        deviceTimeJumpDetected: false,
      },
  });
  const noop = () => {};
  const text = renderToPlainText(
    React.createElement(HomeView, {
      profile,
      schedule,
      todayHistory,
      allHistory: { [schedule.dateKey]: todayHistory },
      salahLockState: state,
      onNavigateTab: noop,
      onOpenProtectedApps: noop,
      onTriggerLockPreview: noop,
      onTogglePrayerComplete: noop,
    }),
  );
  return { state, text };
}

async function runSalahLockTests() {
  // 1. Lock disabled -> stays disabled even during prayer window
  appClock.setSimulatedDateTime('2026-12-01', '12:25', 'Asia/Karachi');
  const disabledProfile = buildProfile({
    lockSettings: {
      ...buildProfile().lockSettings,
      enabled: false,
    },
  });
  const disabledRes = renderHome(disabledProfile);
  assert.equal(disabledRes.state.status, 'disabled');
  assert.equal(disabledRes.state.canUnlock, false);
  assert.ok(disabledRes.text.includes('Turn on Salah Lock in Settings'));
  assert.ok(!disabledRes.text.includes('Salah Lock Active'));

  // 2. No selected apps -> prompts user to select apps, does not activate lock
  const noAppsProfile = buildProfile({ protectedAppIds: [] });
  const noAppsRes = renderHome(noAppsProfile);
  assert.equal(noAppsRes.state.status, 'no_apps');
  assert.equal(noAppsRes.state.canUnlock, false);
  assert.ok(noAppsRes.text.includes('Select Protected Apps'));
  assert.ok(!noAppsRes.text.includes('Salah Lock Active'));

  // 3. Selected apps outside prayer lock window -> inactive ("Ready for your next prayer")
  appClock.setSimulatedDateTime('2026-12-01', '10:30', 'Asia/Karachi');
  const standardProfile = buildProfile();
  const inactiveRes = renderHome(standardProfile);
  assert.equal(inactiveRes.state.status, 'inactive');
  assert.ok(inactiveRes.text.includes('Salah Lock'));
  assert.ok(inactiveRes.text.includes('Ready for your next prayer'));

  // 3b. Daily progression from Before Fajr -> During Fajr -> Completed Fajr -> Before Dhuhr -> During Dhuhr -> After Isha
  appClock.setSimulatedDateTime('2026-12-01', '05:00', 'Asia/Karachi');
  const beforeFajrRes = renderHome(standardProfile);
  assert.equal(beforeFajrRes.state.status, 'inactive');
  assert.ok(beforeFajrRes.text.includes('Before Fajr'));

  appClock.setSimulatedDateTime('2026-12-01', '05:45', 'Asia/Karachi');
  const duringFajrRes = renderHome(standardProfile);
  assert.equal(duringFajrRes.state.status, 'active');
  assert.equal(duringFajrRes.state.activePrayer?.key, 'fajr');

  const completedFajrRes = renderHome(standardProfile, 'fajr');
  assert.equal(completedFajrRes.state.status, 'completed');
  assert.ok(completedFajrRes.text.includes('Your selected apps are unlocked'));

  appClock.setSimulatedDateTime('2026-12-01', '11:30', 'Asia/Karachi');
  const beforeDhuhrRes = renderHome(standardProfile, 'fajr');
  assert.equal(beforeDhuhrRes.state.status, 'inactive');

  // 4. Prayer starts (Dhuhr begins 12:22 PM, 25m lock -> at 12:25 PM lock is ACTIVE)
  appClock.setSimulatedDateTime('2026-12-01', '12:25', 'Asia/Karachi');
  const activeRes = renderHome(standardProfile);
  assert.equal(activeRes.state.status, 'active');
  assert.equal(activeRes.state.activePrayer?.key, 'dhuhr');
  assert.equal(activeRes.state.canUnlock, true);
  assert.ok(activeRes.state.remaining !== null);
  const remLabel = formatRemainingLockMinutes(activeRes.state.remaining);
  assert.ok(remLabel.includes('min remaining'));
  assert.ok(activeRes.text.includes('Salah Lock Active'));
  assert.ok(activeRes.text.includes('Complete your prayer to unlock'));
  assert.ok(activeRes.text.includes('Dhuhr · Prayer time'));

  // 5. Completion during active prayer window -> unlocks ("Salah completed" / "Your selected apps are unlocked")
  const completedRes = renderHome(standardProfile, 'dhuhr');
  assert.equal(completedRes.state.status, 'completed');
  assert.equal(completedRes.state.canUnlock, false);
  assert.ok(completedRes.text.includes('Salah completed'));
  assert.ok(completedRes.text.includes('Your selected apps are unlocked'));

  // 6. Prayer lock window ends (Dhuhr 12:22 PM + 25m = 12:47 PM -> at 12:50 PM lock ends)
  appClock.setSimulatedDateTime('2026-12-01', '12:50', 'Asia/Karachi');
  const endedRes = renderHome(standardProfile);
  assert.equal(endedRes.state.status, 'inactive');
  assert.equal(endedRes.state.activePrayer, null);
  assert.ok(endedRes.text.includes('Ready for your next prayer'));

  // After Isha -> next prayer is tomorrow Fajr, lock inactive once Isha window finishes
  appClock.setSimulatedDateTime('2026-12-01', '22:30', 'Asia/Karachi');
  const afterIshaRes = renderHome(standardProfile);
  assert.equal(afterIshaRes.state.status, 'inactive');
  assert.ok(afterIshaRes.text.includes('After Isha · Before Fajr'));
  assert.ok(afterIshaRes.text.includes('Next Prayer Fajr Tomorrow · 5:40 AM'));

  // 7. Timezone changes -> New York Dhuhr (~11:51 AM EST on Dec 1, 2026)
  appClock.setSimulatedDateTime('2026-12-01', '11:55', 'America/New_York');
  const nyProfile = buildProfile({
    location: {
      mode: 'manual',
      label: 'New York, USA',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
    },
    prayerSettings: {
      ...buildProfile().prayerSettings,
      method: 'isna',
      madhab: 'shafi',
    },
  });
  const nyRes = renderHome(nyProfile);
  assert.equal(nyRes.state.status, 'active');
  assert.equal(nyRes.state.activePrayer?.key, 'dhuhr');
  assert.ok(nyRes.text.includes('Salah Lock Active'));

  // 8. Midnight transition & Next-day Fajr
  appClock.setSimulatedDateTime('2026-12-01', '23:59', 'Asia/Karachi');
  const beforeMidnight = renderHome(standardProfile);
  assert.equal(beforeMidnight.state.status, 'inactive');

  appClock.setSimulatedDateTime('2026-12-02', '00:01', 'Asia/Karachi');
  const afterMidnight = renderHome(standardProfile);
  assert.equal(afterMidnight.state.status, 'inactive');

  // Next-day Fajr starts at ~5:40 AM Dec 2, 2026 -> active at 5:45 AM
  appClock.setSimulatedDateTime('2026-12-02', '05:45', 'Asia/Karachi');
  const nextFajrRes = renderHome(standardProfile);
  assert.equal(nextFajrRes.state.status, 'active');
  assert.equal(nextFajrRes.state.activePrayer?.key, 'fajr');
  assert.ok(nextFajrRes.text.includes('Fajr · Prayer time'));

  // 9. Exiting simulated time restores real device time immediately
  const beforeExitMs = Date.now();
  const realDate = appClock.exitSimulation();
  assert.equal(appClock.getMode(), 'real');
  assert.ok(Math.abs(realDate.getTime() - beforeExitMs) < 2000);
  const realHome = renderHome(standardProfile);
  assert.ok(realHome.text.includes('Next Prayer'));

  // 10. Android Bridge & Anti-Bypass / Health: Permission unavailable
  appClock.setSimulatedDateTime('2026-12-01', '10:30', 'Asia/Karachi');
  const missingBridge = createAndroidBridge(() => ({
    getPermissionStatusJson: () =>
      JSON.stringify([
        { key: 'usage_stats', granted: false },
        { key: 'display_over_apps', granted: false },
        { key: 'exact_alarms', granted: true },
        { key: 'notifications', granted: true },
      ]),
    isProtectionServiceRunning: () => false,
    getInstalledAppsJson: () =>
      JSON.stringify([
        {
          id: 'com.google.android.youtube',
          packageName: 'com.google.android.youtube',
          name: 'YouTube',
          category: 'Video',
        },
        {
          id: 'com.instagram.android',
          packageName: 'com.instagram.android',
          name: 'Instagram',
          category: 'Social',
        },
      ]),
  }));

  assert.equal(missingBridge.isNativeAndroidRuntime(), true);
  const installedResult = await missingBridge.getInstalledApps();
  assert.equal(installedResult.isDemoCatalog, false);
  assert.equal(installedResult.apps.length, 2);

  const missingHealth = await missingBridge.getProtectionHealth(standardProfile.protectedAppIds);
  assert.deepEqual(missingHealth.missingPermissions, ['usage_stats', 'display_over_apps']);
  const missingRes = renderHome(standardProfile, undefined, missingHealth);
  assert.equal(missingRes.state.status, 'attention');
  assert.equal(missingRes.state.needsAttention, true);
  assert.equal(missingRes.state.attentionIssues[0].code, 'permission_missing');
  assert.ok(missingRes.text.includes('Salah Lock needs attention'));

  // 11. Browser preview bridge honestly labels demo/test catalog
  const browserBridge = createAndroidBridge(() => undefined);
  assert.equal(browserBridge.isNativeAndroidRuntime(), false);
  const browserApps = await browserBridge.getInstalledApps();
  assert.equal(browserApps.isDemoCatalog, true);
  assert.ok(browserApps.sourceLabel.includes('Demo / Test App List'));

  // 12. Permission revoked + service stopped + time jump + unavailable app checks
  const revokedHealth: ProtectionHealthSnapshot = {
    isNativeAndroid: true,
    protectionServiceRunning: false,
    permissions: [],
    missingPermissions: ['usage_stats'],
    revokedPermissions: ['usage_stats'],
    unavailableAppIds: ['com.deleted.app'],
    deviceTimeJumpDetected: true,
  };
  const revokedRes = renderHome(standardProfile, undefined, revokedHealth);
  assert.equal(revokedRes.state.status, 'attention');
  assert.equal(revokedRes.state.needsAttention, true);
  const issueCodes = revokedRes.state.attentionIssues.map((i) => i.code);
  assert.ok(issueCodes.includes('permission_revoked'));
  assert.ok(issueCodes.includes('apps_unavailable'));
  assert.ok(issueCodes.includes('time_changed'));
  assert.ok(revokedRes.text.includes('Salah Lock needs attention'));

  // 13. ProfileView Settings, App Selection, and Set Up Salah Lock screens render cleanly
  const noopAsync = async () => {};
  const settingsText = renderToPlainText(
    React.createElement(ProfileView, {
      profile: standardProfile,
      firebaseUser: null,
      familyLinks: [],
      salahLockState: activeRes.state,
      initialSection: 'lock',
      onUpdateProfile: () => {},
      onGoogleSignIn: noopAsync,
      onSignOut: noopAsync,
      onCreateFamilyLink: noopAsync,
      onUpdateFamilyLinkStatus: noopAsync,
      onDeleteAllData: noopAsync,
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(settingsText.includes('Salah Lock'));
  assert.ok(settingsText.includes('Protect your prayer time from distractions.'));
  assert.ok(settingsText.includes('Enable Salah Lock'));
  assert.ok(settingsText.includes('Apps to restrict'));
  assert.ok(settingsText.includes('Lock duration'));
  assert.ok(settingsText.includes('Lock behavior'));
  assert.ok(settingsText.includes('Completion method'));

  const setupText = renderToPlainText(
    React.createElement(ProfileView, {
      profile: standardProfile,
      firebaseUser: null,
      familyLinks: [],
      salahLockState: missingRes.state,
      initialSection: 'android',
      onUpdateProfile: () => {},
      onGoogleSignIn: noopAsync,
      onSignOut: noopAsync,
      onCreateFamilyLink: noopAsync,
      onUpdateFamilyLinkStatus: noopAsync,
      onDeleteAllData: noopAsync,
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(setupText.includes('Set Up Salah Lock'));
  assert.ok(
    setupText.includes('PrayFirst needs permission to protect selected apps during your prayer times.'),
  );
  assert.ok(setupText.includes('Prayer schedule ready'));
  assert.ok(setupText.includes('Location ready'));
  assert.ok(setupText.includes('Salah Lock enabled'));
  assert.ok(setupText.includes('Set Up Protection'));

  const appsText = renderToPlainText(
    React.createElement(ProfileView, {
      profile: standardProfile,
      firebaseUser: null,
      familyLinks: [],
      salahLockState: inactiveRes.state,
      initialSection: 'apps',
      onUpdateProfile: () => {},
      onGoogleSignIn: noopAsync,
      onSignOut: noopAsync,
      onCreateFamilyLink: noopAsync,
      onUpdateFamilyLinkStatus: noopAsync,
      onDeleteAllData: noopAsync,
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(appsText.includes('Apps to restrict'));
  assert.ok(appsText.includes('2 selected'));
  assert.ok(appsText.includes('Demo / Test App List'));
  assert.ok(appsText.includes('YouTube'));
  assert.ok(appsText.includes('Instagram'));

  // 14. SalahLockModal renders Honor, Janamaz, and Accountability modes respectfully
  appClock.setSimulatedDateTime('2026-12-01', '12:25', 'Asia/Karachi');
  const modalSched = computeDailySchedule(
    appClock.now(),
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const dhuhrSlot = modalSched.activeLockPrayer!;
  assert.ok(dhuhrSlot);

  const honorModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: dhuhrSlot,
      now: appClock.now(),
      lockSettings: { ...standardProfile.lockSettings, completionMode: 'honor' },
      protectedAppIds: standardProfile.protectedAppIds,
      isNativeAndroid: false,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(honorModalText.includes('Salah Lock Active'));
  assert.ok(honorModalText.includes('I Prayed'));
  assert.ok(honorModalText.includes('YouTube'));

  const janamazModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: dhuhrSlot,
      now: appClock.now(),
      lockSettings: { ...standardProfile.lockSettings, completionMode: 'janamaz' },
      protectedAppIds: standardProfile.protectedAppIds,
      isNativeAndroid: false,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(janamazModalText.includes('Complete Salah (Janamaz Verification)'));

  const accountabilityModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: dhuhrSlot,
      now: appClock.now(),
      lockSettings: { ...standardProfile.lockSettings, completionMode: 'accountability' },
      protectedAppIds: standardProfile.protectedAppIds,
      isNativeAndroid: false,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(accountabilityModalText.includes('Accountability confirmation'));

  // 15. Native Android Bridge contract: health snapshot, completion handoff, malformed payload safety
  let syncedJson = '';
  let acknowledgedId = '';
  let webCompletedArgs = '';
  const nativeContractBridge = createAndroidBridge(() => ({
    getInstalledAppsJson: () =>
      JSON.stringify([
        {
          id: 'com.google.android.youtube',
          packageName: 'com.google.android.youtube',
          name: 'YouTube',
          category: 'Video',
          iconRef: 'android.resource://com.google.android.youtube/1',
          launchable: true,
        },
      ]),
    getPermissionStatusJson: () =>
      JSON.stringify([
        { key: 'usage_stats', granted: true },
        { key: 'display_over_apps', granted: true },
        { key: 'exact_alarms', granted: true },
        { key: 'notifications', granted: true },
        { key: 'battery_optimization', granted: false },
      ]),
    getProtectionHealthJson: () =>
      JSON.stringify({
        androidHostAvailable: true,
        bridgeConnected: true,
        protectionServiceRunning: true,
        scheduleSynchronized: true,
        scheduleDateKey: '2026-12-01',
        lastHeartbeatMs: 1796128800000,
        revokedPermissions: [],
        batteryOptimizationExempt: false,
        deviceTimeJumpDetected: false,
      }),
    syncSchedule: (payload: string) => {
      syncedJson = payload;
    },
    getPendingCompletionsJson: () =>
      JSON.stringify([
        {
          eventId: 'native_2026-12-01_maghrib_abc123',
          prayerKey: 'maghrib',
          prayerName: 'Maghrib',
          dateKey: '2026-12-01',
          completedAtIso: '2026-12-01T12:42:00.000Z',
          source: 'native_overlay',
        },
        { bad: true },
      ]),
    acknowledgePendingCompletion: (id: string) => {
      acknowledgedId = id;
    },
    markPrayerCompleted: (prayerKey: string, dateKey: string) => {
      webCompletedArgs = `${prayerKey}:${dateKey}`;
    },
  }));

  const fullNativeHealth = await nativeContractBridge.getProtectionHealth([
    'com.google.android.youtube',
    'com.instagram.android',
  ]);
  assert.equal(fullNativeHealth.isNativeAndroid, true);
  assert.equal(fullNativeHealth.bridgeConnected, true);
  assert.equal(fullNativeHealth.protectionServiceRunning, true);
  assert.equal(fullNativeHealth.scheduleSynchronized, true);
  assert.equal(fullNativeHealth.batteryOptimizationExempt, false);
  assert.equal(fullNativeHealth.recoveryState, 'healthy');
  assert.deepEqual(fullNativeHealth.unavailableAppIds, ['com.instagram.android']);

  await nativeContractBridge.syncLockScheduleToNative({
    enabled: true,
    protectedPackages: ['com.google.android.youtube'],
    lockStyle: 'standard',
    gracePeriodMinutes: 2,
    scheduleDateKey: '2026-12-01',
    timezone: 'Asia/Karachi',
    activePrayerKey: 'dhuhr',
    lockEndsAtIso: dhuhrSlot.lockEndTime.toISOString(),
    windows: [
      {
        key: 'dhuhr',
        name: 'Dhuhr',
        dateKey: '2026-12-01',
        startIso: dhuhrSlot.time.toISOString(),
        endIso: dhuhrSlot.lockEndTime.toISOString(),
        completed: false,
      },
      {
        key: 'fajr',
        name: 'Fajr',
        dateKey: '2026-12-02',
        startIso: '2026-12-02T00:40:00.000Z',
        endIso: '2026-12-02T01:10:00.000Z',
        completed: false,
      },
    ],
  });
  assert.ok(syncedJson.includes('"scheduleDateKey":"2026-12-01"'));
  assert.ok(syncedJson.includes('"dateKey":"2026-12-02"'));

  const pendingCompletions = await nativeContractBridge.getPendingNativeCompletions();
  assert.equal(pendingCompletions.length, 1);
  assert.equal(pendingCompletions[0].prayerKey, 'maghrib');
  await nativeContractBridge.acknowledgeNativeCompletion(pendingCompletions[0].eventId);
  assert.equal(acknowledgedId, 'native_2026-12-01_maghrib_abc123');
  await nativeContractBridge.notifyNativePrayerCompleted('dhuhr', '2026-12-01');
  assert.equal(webCompletedArgs, 'dhuhr:2026-12-01');

  const malformedNativeBridge = createAndroidBridge(() => ({
    getInstalledAppsJson: () => '{bad json',
    getPermissionStatusJson: () => 'not-json',
    getProtectionHealthJson: () => '[]',
    getPendingCompletionsJson: () => '{broken',
  }));
  const fallbackApps = await malformedNativeBridge.getInstalledApps();
  assert.equal(fallbackApps.isDemoCatalog, false);
  assert.deepEqual(fallbackApps.apps, []);
  assert.deepEqual(await malformedNativeBridge.getPendingNativeCompletions(), []);

  // 16. Throwing / partial native bridge methods never throw unhandled errors
  const throwingNativeBridge = createAndroidBridge(() => ({
    getInstalledAppsJson: () => {
      throw new Error('Binder dead');
    },
    getPermissionStatusJson: () => {
      throw new Error('SecurityException');
    },
    getProtectionHealthJson: () => {
      throw new Error('RemoteException');
    },
    isProtectionServiceRunning: () => {
      throw new Error('IPC error');
    },
    restartProtectionService: () => {
      throw new Error('ForegroundServiceStartNotAllowedException');
    },
    openPermissionSettings: () => {
      throw new Error('ActivityNotFoundException');
    },
    syncSchedule: () => {
      throw new Error('AlarmManager limit');
    },
    getPendingCompletionsJson: () => {
      throw new Error('Prefs error');
    },
    acknowledgePendingCompletion: () => {
      throw new Error('Prefs error');
    },
    markPrayerCompleted: () => {
      throw new Error('Prefs error');
    },
  }));
  assert.equal(throwingNativeBridge.isNativeAndroidRuntime(), true);
  const throwingApps = await throwingNativeBridge.getInstalledApps();
  assert.equal(throwingApps.isDemoCatalog, false);
  assert.deepEqual(throwingApps.apps, []);
  assert.equal((await throwingNativeBridge.getPermissionStatuses()).length, 5);
  const recoveredHealth = await throwingNativeBridge.getProtectionHealth(['com.google.android.youtube']);
  assert.equal(recoveredHealth.protectionServiceRunning, false);
  assert.equal((await throwingNativeBridge.restartProtectionService()).restarted, false);
  assert.equal((await throwingNativeBridge.requestAndroidPermission('usage_stats')).openedSystemSettings, false);
  assert.equal(
    (
      await throwingNativeBridge.syncLockScheduleToNative({
        enabled: true,
        protectedPackages: [],
        lockStyle: 'standard',
        gracePeriodMinutes: 2,
        scheduleDateKey: '2026-12-01',
      })
    ).syncedToNative,
    false,
  );
  assert.deepEqual(await throwingNativeBridge.getPendingNativeCompletions(), []);
  await throwingNativeBridge.acknowledgeNativeCompletion('ev_1');
  await throwingNativeBridge.notifyNativePrayerCompleted('fajr', '2026-12-01');

  // 17. Debug vs Release native simulated clock gating
  let debugSyncCalled = false;
  const debugHostBridge = createAndroidBridge(() => ({
    isDebugBuild: () => true,
    setDebugSimulatedClock: () => {
      debugSyncCalled = true;
    },
  }));
  assert.equal(debugHostBridge.isDebugHost(), true);
  debugHostBridge.syncDebugSimulatedClock(true, 1796128800000, 1700000000000);
  assert.equal(debugSyncCalled, true);

  let releaseSyncCalled = false;
  const releaseHostBridge = createAndroidBridge(() => ({
    isDebugBuild: () => false,
    setDebugSimulatedClock: () => {
      releaseSyncCalled = true;
    },
  }));
  assert.equal(releaseHostBridge.isDebugHost(), false);
  releaseHostBridge.syncDebugSimulatedClock(true, 1796128800000, 1700000000000);
  assert.equal(releaseSyncCalled, false);
  assert.equal(browserBridge.isDebugHost(), false);

  // 18. Persistent completion-based Salah Lock (Asr stays locked 6 hours later until completed)
  appClock.setSimulatedDateTime('2026-12-01', '16:10', 'Asia/Karachi');
  const asrStartNow = appClock.now();
  const asrStartSched = computeDailySchedule(
    asrStartNow,
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const asrStartHistory = buildHistory(standardProfile.uid, asrStartSched.dateKey, asrStartSched.prayers);
  const pendingAfterAsrStart = syncPendingPrayerLockState({
    currentPendingLock: null,
    now: asrStartNow,
    profile: standardProfile,
    schedule: asrStartSched,
    todayHistory: asrStartHistory,
    simulated: true,
  });
  assert.ok(pendingAfterAsrStart);
  assert.equal(pendingAfterAsrStart?.prayerKey, 'asr');
  assert.equal(pendingAfterAsrStart?.state, 'PENDING');

  // Advance 6 hours to 10:15 PM (Asr window ended + Maghrib & Isha passed) without completion
  appClock.setSimulatedDateTime('2026-12-01', '22:15', 'Asia/Karachi');
  const sixHoursLaterNow = appClock.now();
  const sixHoursLaterSched = computeDailySchedule(
    sixHoursLaterNow,
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const retainedPending = syncPendingPrayerLockState({
    currentPendingLock: pendingAfterAsrStart,
    now: sixHoursLaterNow,
    profile: standardProfile,
    schedule: sixHoursLaterSched,
    todayHistory: asrStartHistory,
    simulated: true,
  });
  assert.equal(retainedPending?.prayerKey, 'asr');

  const overdueState = evaluateSalahLockState({
    now: sixHoursLaterNow,
    profile: standardProfile,
    schedule: sixHoursLaterSched,
    todayHistory: asrStartHistory,
    pendingLock: retainedPending,
  });
  assert.equal(overdueState.status, 'active');
  assert.equal(overdueState.activePrayer?.key, 'asr');
  assert.equal(overdueState.remaining, null);
  assert.equal(overdueState.canUnlock, true);

  const overdueHomeText = renderToPlainText(
    React.createElement(HomeView, {
      profile: standardProfile,
      schedule: sixHoursLaterSched,
      todayHistory: asrStartHistory,
      allHistory: { [sixHoursLaterSched.dateKey]: asrStartHistory },
      salahLockState: overdueState,
      onNavigateTab: () => {},
      onOpenProtectedApps: () => {},
      onTriggerLockPreview: () => {},
      onTogglePrayerComplete: () => {},
    }),
  );
  assert.ok(overdueHomeText.includes('Salah Lock Active'));
  assert.ok(overdueHomeText.includes('Pending completion'));

  const overdueModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: overdueState.activePrayer!,
      now: sixHoursLaterNow,
      lockSettings: standardProfile.lockSettings,
      protectedAppIds: standardProfile.protectedAppIds,
      isNativeAndroid: false,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(overdueModalText.includes('Pending completion'));
  assert.ok(overdueModalText.includes('I Prayed'));

  // Completing Asr ("I Prayed") clears pending lock and unlocks apps
  const afterAsrCompletedHistory = buildHistory(
    standardProfile.uid,
    sixHoursLaterSched.dateKey,
    sixHoursLaterSched.prayers,
    'asr',
  );
  const clearedAfterPrayed = syncPendingPrayerLockState({
    currentPendingLock: retainedPending,
    now: sixHoursLaterNow,
    profile: standardProfile,
    schedule: sixHoursLaterSched,
    todayHistory: afterAsrCompletedHistory,
    simulated: true,
  });
  assert.equal(clearedAfterPrayed, null);

  const unlockedAfterPrayed = evaluateSalahLockState({
    now: sixHoursLaterNow,
    profile: standardProfile,
    schedule: sixHoursLaterSched,
    todayHistory: afterAsrCompletedHistory,
    pendingLock: clearedAfterPrayed,
  });
  assert.equal(unlockedAfterPrayed.status, 'inactive');

  // Native activePendingLock adoption when web UI opens after phone reboot
  const adoptedPending = syncPendingPrayerLockState({
    currentPendingLock: null,
    now: sixHoursLaterNow,
    profile: standardProfile,
    schedule: sixHoursLaterSched,
    todayHistory: asrStartHistory,
    simulated: false,
    nativeActivePendingLock: {
      dateKey: '2026-12-01',
      prayerKey: 'asr',
      prayerName: 'Asr',
      startIso: pendingAfterAsrStart!.scheduledTimeIso,
      endIso: pendingAfterAsrStart!.lockEndTimeIso,
      lockedSinceIso: pendingAfterAsrStart!.activatedAtIso,
    },
  });
  assert.equal(adoptedPending?.prayerKey, 'asr');
  assert.equal(adoptedPending?.state, 'PENDING');

  // 19. PendingPrayerDecisionModal, Multi-Pending Queue, I Didn't Pray, Missed Status, and Next-Prayer Recovery
  appClock.setSimulatedDateTime('2026-12-01', '22:15', 'Asia/Karachi');
  const nightNow = appClock.now();
  const nightSched = computeDailySchedule(
    nightNow,
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const emptyDay = buildHistory(standardProfile.uid, nightSched.dateKey, nightSched.prayers);
  // Pre-mark Fajr and Dhuhr completed so offline catch-up from 15:50 PKT queues ONLY Asr and Maghrib (before Isha? Wait: 22:15 PKT is during/after Isha too!)
  const priorCompletedDay: PrayerHistoryDay = {
    ...emptyDay,
    prayers: {
      ...emptyDay.prayers,
      fajr: { ...emptyDay.prayers.fajr, completed: true, completedAtIso: nightNow.toISOString(), method: 'honor' },
      dhuhr: { ...emptyDay.prayers.dhuhr, completed: true, completedAtIso: nightNow.toISOString(), method: 'honor' },
    },
  };
  const asrEndMs = nightSched.prayers[2].lockEndTime.getTime();
  const maghribEndMs = nightSched.prayers[3].lockEndTime.getTime();
  // Offline span covering Asr and Maghrib only (reopened at 18:10 PKT, before Isha at 19:03 PKT)
  appClock.setSimulatedDateTime('2026-12-01', '18:10', 'Asia/Karachi');
  const beforeIshaNow = appClock.now();
  const beforeIshaSched = computeDailySchedule(
    beforeIshaNow,
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const offlineStartMs = nightSched.prayers[2].time.getTime() - 10 * 60_000;
  const queuedBoth = syncPendingPrayerLockQueue({
    currentPendingLocks: [],
    now: beforeIshaNow,
    profile: standardProfile,
    schedule: beforeIshaSched,
    todayHistory: priorCompletedDay,
    simulated: false,
    lastAliveMs: offlineStartMs,
  });
  assert.deepEqual(
    queuedBoth.map((q) => q.prayerKey),
    ['asr', 'maghrib'],
  );
  assert.ok(asrEndMs < beforeIshaNow.getTime() && maghribEndMs < beforeIshaNow.getTime());

  const overdueBoth = getOverduePendingPrayerLocks(
    queuedBoth,
    beforeIshaNow,
    beforeIshaSched,
    priorCompletedDay,
  );
  assert.deepEqual(
    overdueBoth.map((q) => q.prayerKey),
    ['asr', 'maghrib'],
  );

  // Render PendingPrayerDecisionModal -> displays prayer name, date, question, both buttons, and Focus independence banner
  const decisionModalText = renderToPlainText(
    React.createElement(PendingPrayerDecisionModal, {
      pendingLock: overdueBoth[0],
      totalPendingCount: overdueBoth.length,
      timezone: standardProfile.location.timezone,
      protectedAppNames: ['YouTube', 'Instagram'],
      focusSessionActive: true,
      onPrayed: () => {},
      onDidntPray: () => {},
    }),
  );
  assert.ok(decisionModalText.includes('Did you pray Asr?'));
  assert.ok(decisionModalText.includes('2026-12-01'));
  assert.ok(decisionModalText.includes('I Prayed'));
  assert.ok(decisionModalText.includes("I Didn't Pray"));
  assert.ok(decisionModalText.includes('1 of 2 pending'));
  assert.ok(decisionModalText.includes('Focus Mode is currently active'));

  // Overdue SalahLockModal also displays "I Didn't Pray" when onMissedSalah is supplied
  const overdueSalahModalText = renderToPlainText(
    React.createElement(SalahLockModal, {
      prayer: nightSched.prayers[2],
      now: beforeIshaNow,
      lockSettings: standardProfile.lockSettings,
      protectedAppIds: standardProfile.protectedAppIds,
      isNativeAndroid: false,
      isPreviewMode: false,
      onCompleteSalah: () => {},
      onMissedSalah: () => {},
      onDismissPreviewOrGentle: () => {},
    }),
  );
  assert.ok(overdueSalahModalText.includes("I Didn't Pray"));

  // Resolving Asr with "I Didn't Pray" keeps Maghrib pending cleanly
  const afterAsrMissedDay: PrayerHistoryDay = {
    ...priorCompletedDay,
    prayers: {
      ...priorCompletedDay.prayers,
      asr: {
        ...priorCompletedDay.prayers.asr,
        completed: false,
        missed: true,
        missedAtIso: beforeIshaNow.toISOString(),
      },
    },
  };
  const remainingMaghrib = syncPendingPrayerLockQueue({
    currentPendingLocks: queuedBoth,
    now: beforeIshaNow,
    profile: standardProfile,
    schedule: beforeIshaSched,
    todayHistory: afterAsrMissedDay,
    simulated: true,
  });
  assert.deepEqual(
    remainingMaghrib.map((q) => q.prayerKey),
    ['maghrib'],
  );

  // Resolving Maghrib with "I Prayed" empties pending queue -> next prayer Isha activates normally
  const afterMaghribCompletedDay: PrayerHistoryDay = {
    ...afterAsrMissedDay,
    prayers: {
      ...afterAsrMissedDay.prayers,
      maghrib: {
        ...afterAsrMissedDay.prayers.maghrib,
        completed: true,
        completedAtIso: beforeIshaNow.toISOString(),
        method: 'honor',
      },
    },
  };
  const clearedAllPending = syncPendingPrayerLockQueue({
    currentPendingLocks: remainingMaghrib,
    now: beforeIshaNow,
    profile: standardProfile,
    schedule: beforeIshaSched,
    todayHistory: afterMaghribCompletedDay,
    simulated: true,
  });
  assert.deepEqual(clearedAllPending, []);

  // HomeView & SalahView display "Missed" status accurately and preserve completed count (3/5: Fajr, Dhuhr, Maghrib)
  const homeMissedText = renderToPlainText(
    React.createElement(HomeView, {
      profile: standardProfile,
      schedule: beforeIshaSched,
      todayHistory: afterMaghribCompletedDay,
      allHistory: { [beforeIshaSched.dateKey]: afterMaghribCompletedDay },
      onNavigateTab: () => {},
      onOpenProtectedApps: () => {},
      onTriggerLockPreview: () => {},
      onTogglePrayerComplete: () => {},
    }),
  );
  assert.ok(homeMissedText.includes('Missed'));
  assert.ok(homeMissedText.includes('3/5 prayers today'));

  const salahMissedText = renderToPlainText(
    React.createElement(SalahView, {
      profile: standardProfile,
      schedule: beforeIshaSched,
      todayHistory: afterMaghribCompletedDay,
      allHistory: { [beforeIshaSched.dateKey]: afterMaghribCompletedDay },
      quranProgress: createDefaultQuranProgress(standardProfile.uid),
      now: beforeIshaNow,
      onTogglePrayerComplete: () => {},
      onTriggerLockPreview: () => {},
      onUpdateProfile: () => {},
    }),
  );
  assert.ok(salahMissedText.includes('Missed'));

  // Next prayer (Isha at 19:10 PKT) activates Salah Lock normally after earlier Asr missed
  appClock.setSimulatedDateTime('2026-12-01', '19:10', 'Asia/Karachi');
  const duringIshaNow = appClock.now();
  const duringIshaSched = computeDailySchedule(
    duringIshaNow,
    standardProfile.location,
    standardProfile.prayerSettings,
    standardProfile.lockSettings,
  );
  const nextIshaState = evaluateSalahLockState({
    now: duringIshaNow,
    profile: standardProfile,
    schedule: duringIshaSched,
    todayHistory: afterMaghribCompletedDay,
    pendingLock: null,
  });
  assert.equal(nextIshaState.status, 'active');
  assert.equal(nextIshaState.activePrayer?.key, 'isha');

  // applyMissedFlagsToHistoryMap restores missed markers over cloud history snapshots
  const hydratedFromCloud = applyMissedFlagsToHistoryMap(
    { [beforeIshaSched.dateKey]: priorCompletedDay },
    { [`${beforeIshaSched.dateKey}_asr`]: beforeIshaNow.toISOString() },
  );
  assert.equal(hydratedFromCloud[beforeIshaSched.dateKey].prayers.asr.missed, true);
  assert.equal(hydratedFromCloud[beforeIshaSched.dateKey].prayers.asr.completed, false);

  // Native bridge supports markPrayerMissed, activePendingLocks array, and outcome:'missed' completion events
  let missedBridgeCall = '';
  const missedDecisionBridge = createAndroidBridge(() => ({
    getInstalledAppsResultJson: () =>
      JSON.stringify({
        success: true,
        apps: [
          {
            id: 'com.google.android.youtube',
            packageName: 'com.google.android.youtube',
            name: 'YouTube',
            category: 'Video',
            launchable: true,
            installed: true,
          },
        ],
      }),
    getPermissionStatusJson: () =>
      JSON.stringify([
        { key: 'usage_stats', granted: true },
        { key: 'display_over_apps', granted: true },
      ]),
    getProtectionHealthJson: () =>
      JSON.stringify({
        androidHostAvailable: true,
        bridgeConnected: true,
        protectionServiceRunning: true,
        scheduleSynchronized: true,
        activePendingLocks: [
          { dateKey: '2026-12-01', prayerKey: 'asr', prayerName: 'Asr' },
          { dateKey: '2026-12-01', prayerKey: 'maghrib', prayerName: 'Maghrib' },
        ],
      }),
    getPendingCompletionsJson: () =>
      JSON.stringify([
        {
          eventId: 'native_missed_2026-12-01_asr_xyz',
          prayerKey: 'asr',
          prayerName: 'Asr',
          dateKey: '2026-12-01',
          completedAtIso: '2026-12-01T13:10:00Z',
          outcome: 'missed',
          source: 'native_overlay',
        },
      ]),
    markPrayerMissed: (prayerKey: string, dateKey: string) => {
      missedBridgeCall = `${prayerKey}:${dateKey}`;
    },
  }));
  const missedHealth = await missedDecisionBridge.getProtectionHealth(['com.google.android.youtube']);
  assert.equal(missedHealth.activePendingLocks?.length, 2);
  assert.equal(missedHealth.activePendingLocks?.[1].prayerKey, 'maghrib');
  const nativeMissedEvents = await missedDecisionBridge.getPendingNativeCompletions();
  assert.equal(nativeMissedEvents.length, 1);
  assert.equal(nativeMissedEvents[0].outcome, 'missed');
  await missedDecisionBridge.notifyNativePrayerMissed('asr', '2026-12-01');
  assert.equal(missedBridgeCall, 'asr:2026-12-01');

  appClock.exitSimulation();
  console.log('All PrayFirst Salah Lock & Pending Prayer Decision tests passed (19 scenario suites verified).');
}

runSalahLockTests();

