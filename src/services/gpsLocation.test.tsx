import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProfileView } from '../components/ProfileView.tsx';
import { SalahView } from '../components/SalahView.tsx';
import { createDefaultProfile, createDefaultQuranProgress, createEmptyPrayerHistoryDay } from './firestoreService.ts';
import {
  buildLocationFromCoordinates,
  extractLocationDisplayParts,
  findNearestCityForCoordinates,
  requestCurrentLocation,
  resolveTimezoneForCoordinates,
} from './locationService.ts';
import { createAndroidBridge, type SyncLockSchedulePayload } from './nativeAndroidBridge.ts';
import { computeDailySchedule } from './prayerEngine.ts';
import type { UserProfile } from '../types/prayfirst.ts';

function renderText(el: React.ReactElement): string {
  return renderToStaticMarkup(el)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runGpsLocationTests() {
  // 1. Default Prayer Calculation Settings = University of Islamic Sciences, Karachi + Hanafi
  const defaults = createDefaultProfile('gps-user', 'Believer');
  assert.equal(defaults.prayerSettings.method, 'karachi');
  assert.equal(defaults.prayerSettings.madhab, 'hanafi');
  assert.deepEqual(defaults.prayerSettings.adjustments, {
    fajr: 0,
    dhuhr: 0,
    asr: 0,
    maghrib: 0,
    isha: 0,
  });

  // 2. Native Android GPS Bridge success flow -> Karachi, Gulshan-e-Iqbal -> Asia/Karachi
  const fakeWindow: {
    __prayFirstOnNativeLocationResult?: (json: string) => void;
  } = {};
  (globalThis as unknown as { window?: unknown }).window = Object.assign(fakeWindow, {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });

  const nativeGpsBridge = createAndroidBridge(() => ({
    hasLocationPermission: () => true,
    requestCurrentLocation: () => {
      queueMicrotask(() => {
        fakeWindow.__prayFirstOnNativeLocationResult?.(
          JSON.stringify({
            status: 'success',
            latitude: 24.9204,
            longitude: 67.0921,
            accuracyMeters: 14.2,
            provider: 'gps',
            cityName: 'Karachi',
            areaName: 'Gulshan-e-Iqbal',
            countryName: 'Pakistan',
            countryCode: 'PK',
          }),
        );
      });
    },
  }));

  assert.equal(nativeGpsBridge.isNativeLocationSupported(), true);
  assert.equal(nativeGpsBridge.hasNativeLocationPermission(), true);

  const detectedKarachi = await requestCurrentLocation({
    bridge: nativeGpsBridge,
    reverseGeocodeFn: async () => null,
  });

  assert.equal(detectedKarachi.mode, 'auto');
  assert.equal(detectedKarachi.cityName, 'Karachi');
  assert.equal(detectedKarachi.areaName, 'Gulshan-e-Iqbal');
  assert.equal(detectedKarachi.countryCode, 'PK');
  assert.equal(detectedKarachi.countryName, 'Pakistan');
  assert.equal(detectedKarachi.timezone, 'Asia/Karachi');
  assert.equal(detectedKarachi.label, 'Karachi · Gulshan-e-Iqbal');

  // 3. Reverse geocode enrichment fallback when Android Geocoder only returns coordinates
  const geocodeEnrichedBridge = createAndroidBridge(() => ({
    hasLocationPermission: () => true,
    requestCurrentLocation: () => {
      queueMicrotask(() => {
        fakeWindow.__prayFirstOnNativeLocationResult?.(
          JSON.stringify({
            status: 'success',
            latitude: 24.8138,
            longitude: 67.0299,
            provider: 'fused',
          }),
        );
      });
    },
  }));

  const enrichedClifton = await requestCurrentLocation({
    bridge: geocodeEnrichedBridge,
    reverseGeocodeFn: async () => ({
      cityName: 'Karachi',
      areaName: 'Clifton',
      countryName: 'Pakistan',
      countryCode: 'PK',
    }),
  });
  assert.equal(enrichedClifton.cityName, 'Karachi');
  assert.equal(enrichedClifton.areaName, 'Clifton');
  assert.equal(enrichedClifton.timezone, 'Asia/Karachi');
  assert.equal(enrichedClifton.label, 'Karachi · Clifton');

  // 4. Offline nearest-city fallback when network Geocoder & Nominatim both return null
  const offlineFallbackLoc = await requestCurrentLocation({
    bridge: geocodeEnrichedBridge,
    reverseGeocodeFn: async () => null,
  });
  assert.equal(offlineFallbackLoc.mode, 'auto');
  assert.equal(offlineFallbackLoc.cityName, 'Karachi');
  assert.equal(offlineFallbackLoc.timezone, 'Asia/Karachi');
  assert.ok(findNearestCityForCoordinates(24.8607, 67.0011)?.name === 'Karachi');

  // 5. Permission denied & Location disabled errors fail gracefully with clear message
  const deniedBridge = createAndroidBridge(() => ({
    hasLocationPermission: () => false,
    requestCurrentLocation: () => {
      queueMicrotask(() => {
        fakeWindow.__prayFirstOnNativeLocationResult?.(
          JSON.stringify({
            status: 'error',
            code: 'permission_denied',
            message: 'Location permission denied. Allow location access or choose your city manually.',
          }),
        );
      });
    },
  }));

  await assert.rejects(
    () => requestCurrentLocation({ bridge: deniedBridge }),
    (err: unknown) =>
      err instanceof Error &&
      err.message.toLowerCase().includes('permission denied') &&
      (err as { code?: string }).code === 'location/permission-denied',
  );

  // 6. Location-based Prayer Timings (Karachi GPS vs Riyadh GPS) + Manual Adjustments + Salah Lock Sync
  const refInstant = new Date('2026-12-10T07:00:00.000Z');
  const karachiProfile: UserProfile = {
    ...defaults,
    onboardingCompleted: true,
    protectedAppIds: ['com.instagram.android', 'com.google.android.youtube'],
    location: detectedKarachi,
  };
  const riyadhLocation = buildLocationFromCoordinates({
    latitude: 24.7136,
    longitude: 46.6753,
    cityName: 'Riyadh',
    areaName: 'Al Olaya',
    countryName: 'Saudi Arabia',
    countryCode: 'SA',
    mode: 'auto',
  });
  assert.equal(riyadhLocation.timezone, 'Asia/Riyadh');
  assert.equal(resolveTimezoneForCoordinates(40.7128, -74.006), 'America/New_York');

  const karachiSchedule = computeDailySchedule(
    refInstant,
    karachiProfile.location,
    karachiProfile.prayerSettings,
    karachiProfile.lockSettings,
  );
  const riyadhSchedule = computeDailySchedule(
    refInstant,
    riyadhLocation,
    karachiProfile.prayerSettings,
    karachiProfile.lockSettings,
  );

  assert.equal(karachiSchedule.prayers.length, 5);
  assert.ok(karachiSchedule.sunrise instanceof Date);
  // Real coordinates MUST change actual prayer timestamps & local timezone
  assert.notEqual(
    karachiSchedule.prayers[2].time.toISOString(),
    riyadhSchedule.prayers[2].time.toISOString(),
  );

  // Manual minute adjustments shift both DailyPrayerSchedule and Native Salah Lock windows identically
  const adjustedSettings = {
    ...karachiProfile.prayerSettings,
    adjustments: { ...karachiProfile.prayerSettings.adjustments, asr: 4 },
  };
  const adjustedSchedule = computeDailySchedule(
    refInstant,
    karachiProfile.location,
    adjustedSettings,
    karachiProfile.lockSettings,
  );
  assert.equal(
    adjustedSchedule.prayers[2].time.getTime() - karachiSchedule.prayers[2].time.getTime(),
    4 * 60 * 1000,
  );

  const emptyHistory = createEmptyPrayerHistoryDay(karachiProfile.uid, adjustedSchedule.dateKey, {
    fajr: adjustedSchedule.prayers[0].time.toISOString(),
    dhuhr: adjustedSchedule.prayers[1].time.toISOString(),
    asr: adjustedSchedule.prayers[2].time.toISOString(),
    maghrib: adjustedSchedule.prayers[3].time.toISOString(),
    isha: adjustedSchedule.prayers[4].time.toISOString(),
  });
  const nativeWindows = adjustedSchedule.prayers.map((slot) => ({
    key: slot.key,
    name: slot.name,
    dateKey: adjustedSchedule.dateKey,
    startIso: slot.time.toISOString(),
    endIso: slot.lockEndTime.toISOString(),
    completed: false,
    missed: false,
  }));

  let syncedPayload: SyncLockSchedulePayload | null = null;
  const syncBridge = createAndroidBridge(() => ({
    syncSchedule: (json) => {
      syncedPayload = JSON.parse(json) as SyncLockSchedulePayload;
    },
  }));
  await syncBridge.syncLockScheduleToNative({
    enabled: true,
    protectedPackages: karachiProfile.protectedAppIds,
    lockStyle: karachiProfile.lockSettings.lockStyle,
    gracePeriodMinutes: karachiProfile.lockSettings.gracePeriodMinutes,
    scheduleDateKey: adjustedSchedule.dateKey,
    timezone: adjustedSchedule.timezone,
    windows: nativeWindows,
  });

  assert.ok(syncedPayload);
  const todayAsrWindow = (syncedPayload as SyncLockSchedulePayload).windows?.find(
    (w) => w.key === 'asr' && w.dateKey === adjustedSchedule.dateKey,
  );
  assert.ok(todayAsrWindow);
  assert.equal(
    todayAsrWindow.startIso,
    adjustedSchedule.prayers[2].time.toISOString(),
    'Native Salah Lock Asr alarm startIso must match Prayer Engine exactly after GPS + adjustments',
  );

  // 7. UI Display Verification (ProfileView Prayer Settings & SalahView Schedule)
  const displayParts = extractLocationDisplayParts(detectedKarachi);
  assert.equal(displayParts.cityName, 'Karachi');
  assert.equal(displayParts.areaName, 'Gulshan-e-Iqbal');
  assert.equal(displayParts.isGpsDetected, true);

  const profileHtmlText = renderText(
    React.createElement(ProfileView, {
      profile: karachiProfile,
      firebaseUser: null,
      familyLinks: [],
      initialSection: 'prayer',
      onUpdateProfile: () => {},
      onGoogleSignIn: async () => {},
      onSignOut: async () => {},
      onCreateFamilyLink: async () => {},
      onUpdateFamilyLinkStatus: async () => {},
      onDeleteAllData: async () => {},
      onReopenOnboarding: () => {},
    }),
  );
  assert.ok(profileHtmlText.includes('Use My GPS Location'));
  assert.ok(profileHtmlText.includes('Refresh Location'));
  assert.ok(profileHtmlText.includes('Karachi'));
  assert.ok(profileHtmlText.includes('Gulshan-e-Iqbal'));
  assert.ok(profileHtmlText.includes('GPS detected'));
  assert.ok(profileHtmlText.includes('Asia/Karachi (Automatic)'));
  assert.ok(profileHtmlText.includes('University of Islamic Sciences, Karachi'));
  assert.ok(profileHtmlText.includes('Hanafi'));

  const salahText = renderText(
    React.createElement(SalahView, {
      profile: karachiProfile,
      schedule: adjustedSchedule,
      todayHistory: emptyHistory,
      allHistory: { [adjustedSchedule.dateKey]: emptyHistory },
      quranProgress: createDefaultQuranProgress(karachiProfile.uid),
      now: refInstant,
      onTogglePrayerComplete: () => {},
      onTriggerLockPreview: () => {},
      onUpdateProfile: () => {},
    }),
  );
  assert.ok(salahText.includes('City: Karachi'));
  assert.ok(salahText.includes('Area: Gulshan-e-Iqbal'));
  assert.ok(salahText.includes('GPS detected'));
  assert.ok(salahText.includes('Asia/Karachi (Automatic)'));
  assert.ok(salahText.includes('Refresh Location'));

  console.log(
    'All PrayFirst GPS location, reverse geocoding, Karachi/Hanafi default, and Salah Lock sync tests passed.',
  );
}

void runGpsLocationTests();
