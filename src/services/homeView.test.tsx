import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

process.env.PRAYFIRST_DEV_SIMULATOR = '1';

import { HomeView } from '../components/HomeView.tsx';
import { appClock } from './clockService.ts';
import { computeDailySchedule } from './prayerEngine.ts';
import type { PrayerHistoryDay, PrayerKey, UserProfile } from '../types/prayfirst.ts';

function buildKarachiProfile(): UserProfile {
  return {
    uid: 'test-karachi-user',
    displayName: 'Karachi Tester',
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
    protectedAppIds: ['instagram', 'youtube'],
    ramadanSettings: {
      enabled: false,
      suhoorReminderMinutes: 30,
      iftarReminderMinutes: 10,
      dailyQuranPagesGoal: 4,
      lastTenNightsMode: false,
    },
    subscriptionTier: 'free',
  };
}

function buildEmptyHistory(
  uid: string,
  dateKey: string,
  prayers: { key: PrayerKey; time: Date }[],
): PrayerHistoryDay {
  const byKey = Object.fromEntries(
    prayers.map((p) => [
      p.key,
      {
        completed: false,
        completedAtIso: '',
        method: 'none' as const,
        scheduledTimeIso: p.time.toISOString(),
      },
    ]),
  ) as PrayerHistoryDay['prayers'];

  return {
    userId: uid,
    dateKey,
    prayers: byKey,
    protectedMinutes: 0,
    distractionsBlocked: 0,
  };
}

function assertNoDevUi(text: string) {
  const forbidden = [
    'DEVELOPMENT CLOCK & RUNTIME DIAGNOSTICS',
    'Runtime Diagnostics',
    'Simulated Time',
    'Quick Presets',
    'Reset Prayer Runtime Data',
    'Clock mode:',
    'Simulated date:',
    'Prayer schedule date:',
    'Real Device Time',
  ];
  for (const label of forbidden) {
    assert.ok(!text.includes(label), `Unexpected dev/diagnostics text found in HomeView: "${label}"`);
  }
}

function renderHomeWithClock(): {
  text: string;
  schedule: ReturnType<typeof computeDailySchedule>;
} {
  const profile = buildKarachiProfile();
  const now = appClock.now();
  const effectiveLocation = {
    ...profile.location,
    timezone: appClock.getCurrentTimezone(profile.location.timezone),
  };
  const schedule = computeDailySchedule(
    now,
    effectiveLocation,
    profile.prayerSettings,
    profile.lockSettings,
  );
  const todayHistory = buildEmptyHistory(profile.uid, schedule.dateKey, schedule.prayers);
  const noop = () => {};

  const html = renderToStaticMarkup(
    React.createElement(HomeView, {
      profile,
      schedule,
      todayHistory,
      allHistory: { [schedule.dateKey]: todayHistory },
      onNavigateTab: noop,
      onOpenProtectedApps: noop,
      onTriggerLockPreview: noop,
      onTogglePrayerComplete: noop,
    }),
  );

  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  assertNoDevUi(text);
  return { text, schedule };
}

function runHomeViewAndClockTests() {
  // DEFAULT STARTUP: Must always start in REAL DEVICE TIME
  assert.equal(appClock.getMode(), 'real');
  const initialReal = renderHomeWithClock();
  assert.ok(initialReal.text.includes('Next Prayer'));

  // REQUIRED SCENARIO A: Nov 30, 2026 — 11:26 PM Asia/Karachi -> Dec 1 Fajr
  appClock.setSimulatedDateTime('2026-11-30', '23:26', 'Asia/Karachi');
  const nov30Night = renderHomeWithClock();
  assert.equal(nov30Night.schedule.dateKey, '2026-11-30');
  assert.equal(nov30Night.schedule.statusPhase, 'isha');
  assert.equal(nov30Night.schedule.nextPrayer.key, 'fajr');
  assert.equal(nov30Night.schedule.nextPrayerIsTomorrow, true);
  assert.ok(nov30Night.schedule.nextPrayerLocalDateTime.startsWith('2026-12-01'));
  assert.ok(nov30Night.text.includes('After Isha · Before Fajr'));
  assert.ok(nov30Night.text.includes('Next Prayer Fajr Tomorrow · 5:39 AM'));

  // REQUIRED SCENARIO B: Dec 1, 2026 — 10:14 AM Asia/Karachi -> Dec 1 Dhuhr
  appClock.setSimulatedDateTime('2026-12-01', '10:14', 'Asia/Karachi');
  const dec1Morning = renderHomeWithClock();
  assert.equal(dec1Morning.schedule.dateKey, '2026-12-01');
  assert.equal(dec1Morning.schedule.statusPhase, 'after_sunrise');
  assert.equal(dec1Morning.schedule.nextPrayer.key, 'dhuhr');
  assert.equal(dec1Morning.schedule.nextPrayerIsTomorrow, false);
  assert.ok(dec1Morning.schedule.nextPrayerLocalDateTime.startsWith('2026-12-01'));
  assert.ok(dec1Morning.text.includes('After Sunrise'));
  assert.ok(dec1Morning.text.includes('Next Prayer Dhuhr 12:22 PM'));

  // REQUIRED SCENARIO C: Dec 1, 2026 — 11:00 PM Asia/Karachi -> Dec 2 Fajr
  appClock.setSimulatedDateTime('2026-12-01', '23:00', 'Asia/Karachi');
  const dec1Night = renderHomeWithClock();
  assert.equal(dec1Night.schedule.dateKey, '2026-12-01');
  assert.equal(dec1Night.schedule.statusPhase, 'isha');
  assert.equal(dec1Night.schedule.nextPrayer.key, 'fajr');
  assert.equal(dec1Night.schedule.nextPrayerIsTomorrow, true);
  assert.ok(dec1Night.schedule.nextPrayerLocalDateTime.startsWith('2026-12-02'));
  assert.ok(dec1Night.text.includes('After Isha · Before Fajr'));
  assert.ok(dec1Night.text.includes('Next Prayer Fajr Tomorrow · 5:40 AM'));

  // CASE 1: Dec 1, 2026 — 5:00 AM Asia/Karachi -> Before Fajr, Next Prayer = Fajr
  appClock.setSimulatedDateTime('2026-12-01', '05:00', 'Asia/Karachi');
  const c1 = renderHomeWithClock();
  assert.equal(c1.schedule.statusPhase, 'before_fajr');
  assert.ok(c1.text.includes('Before Fajr'));
  assert.ok(c1.text.includes('Next Prayer Fajr 5:39 AM'));
  assert.ok(!c1.text.includes('Tomorrow ·'));

  // CASE 2: Dec 1, 2026 — 10:30 AM Asia/Karachi -> After Sunrise, Next Prayer = Dhuhr
  appClock.setSimulatedDateTime('2026-12-01', '10:30', 'Asia/Karachi');
  const c2 = renderHomeWithClock();
  assert.equal(c2.schedule.statusPhase, 'after_sunrise');
  assert.ok(c2.text.includes('After Sunrise'));
  assert.ok(c2.text.includes('Next Prayer Dhuhr 12:22 PM'));

  // CASE 3: Dec 1, 2026 — 1:00 PM Asia/Karachi -> Dhuhr (after Dhuhr), Next Prayer = Asr
  appClock.setSimulatedDateTime('2026-12-01', '13:00', 'Asia/Karachi');
  const c3 = renderHomeWithClock();
  assert.equal(c3.schedule.statusPhase, 'dhuhr');
  assert.ok(c3.text.includes('Dhuhr Began at 12:22 PM'));
  assert.ok(c3.text.includes('Next Prayer Asr 4:06 PM'));

  // CASE 4: Dec 1, 2026 — 6:00 PM Asia/Karachi -> Maghrib (after Maghrib), Next Prayer = Isha
  appClock.setSimulatedDateTime('2026-12-01', '18:00', 'Asia/Karachi');
  const c4 = renderHomeWithClock();
  assert.equal(c4.schedule.statusPhase, 'maghrib');
  assert.ok(c4.text.includes('Maghrib Began at 5:42 PM'));
  assert.ok(c4.text.includes('Next Prayer Isha 7:03 PM'));

  // CASE 5: Dec 1, 2026 — 10:30 PM Asia/Karachi -> After Isha · Before Fajr, Next Prayer = Tomorrow's Fajr
  appClock.setSimulatedDateTime('2026-12-01', '22:30', 'Asia/Karachi');
  const c5 = renderHomeWithClock();
  assert.equal(c5.schedule.statusPhase, 'isha');
  assert.equal(c5.schedule.nextPrayer.key, 'fajr');
  assert.equal(c5.schedule.nextPrayerIsTomorrow, true);
  assert.ok(c5.text.includes('Good evening'));
  assert.ok(c5.text.includes('After Isha · Before Fajr'));
  assert.ok(c5.text.includes('Next Prayer Fajr Tomorrow · 5:40 AM'));
  assert.ok(c5.text.includes('7h 9m remaining') || c5.text.includes('7h 10m remaining'));
  assert.ok(c5.text.includes('Fajr الفجر Not logged · 30m lock 5:39 AM'));
  assert.ok(c5.text.includes('Dhuhr الظهر Not logged · 25m lock 12:22 PM'));
  assert.ok(c5.text.includes('Asr العصر Not logged · 25m lock 4:06 PM'));
  assert.ok(c5.text.includes('Maghrib المغرب Not logged · 20m lock 5:42 PM'));
  assert.ok(c5.text.includes('Isha العشاء Current · 30m lock 7:03 PM'));

  // CASE 6: Dec 2, 2026 — 5:45 AM Asia/Karachi -> After Fajr, Next Prayer = Dhuhr
  appClock.setSimulatedDateTime('2026-12-02', '05:45', 'Asia/Karachi');
  const c6 = renderHomeWithClock();
  assert.equal(c6.schedule.statusPhase, 'fajr');
  assert.equal(c6.schedule.nextPrayer.key, 'dhuhr');
  assert.ok(c6.text.includes('Fajr Began at 5:40 AM'));
  assert.ok(c6.text.includes('Next Prayer Dhuhr 12:22 PM'));

  // MIDNIGHT ROLLOVER TEST: Dec 1 11:59 PM -> Dec 2 12:01 AM
  appClock.setSimulatedDateTime('2026-12-01', '23:59', 'Asia/Karachi');
  const beforeMidnight = renderHomeWithClock();
  assert.equal(beforeMidnight.schedule.dateKey, '2026-12-01');
  assert.equal(beforeMidnight.schedule.nextPrayer.key, 'fajr');
  assert.equal(beforeMidnight.schedule.nextPrayerIsTomorrow, true);
  assert.ok(beforeMidnight.text.includes('Next Prayer Fajr Tomorrow · 5:40 AM'));

  appClock.setSimulatedDateTime('2026-12-02', '00:01', 'Asia/Karachi');
  const afterMidnight = renderHomeWithClock();
  assert.equal(afterMidnight.schedule.dateKey, '2026-12-02');
  assert.equal(afterMidnight.schedule.nextPrayer.key, 'fajr');
  assert.equal(afterMidnight.schedule.nextPrayerIsTomorrow, false);
  assert.ok(afterMidnight.text.includes('Next Prayer Fajr 5:40 AM'));
  assert.ok(!afterMidnight.text.includes('Tomorrow ·'));

  // REAL DEVICE TIME restoration via exitSimulation() — Section 7 (18:00 Maghrib -> Exit)
  appClock.setSimulatedDateTime('2026-12-01', '18:00', 'Asia/Karachi');
  const maghribRender = renderHomeWithClock();
  assert.equal(maghribRender.schedule.statusPhase, 'maghrib');
  assert.ok(maghribRender.text.includes('Maghrib Began at 5:42 PM'));

  const beforeExitMs = Date.now();
  const exitedRealDate1 = appClock.exitSimulation();
  const afterExitMs = Date.now();
  assert.equal(appClock.getMode(), 'real');
  assert.equal(appClock.getConfig().simulatedDate, null);
  assert.equal(appClock.getConfig().simulatedTime, null);
  assert.ok(
    exitedRealDate1.getTime() >= beforeExitMs - 5 &&
      exitedRealDate1.getTime() <= afterExitMs + 50,
  );
  const realAfter1800 = renderHomeWithClock();
  assert.ok(Math.abs(Date.parse(realAfter1800.schedule.instantIso) - Date.now()) < 2000);

  // REAL DEVICE TIME restoration via exitSimulation() — Section 8 (22:30 After Isha -> Exit)
  appClock.setSimulatedDateTime('2026-12-01', '22:30', 'Asia/Karachi');
  const ishaRender = renderHomeWithClock();
  assert.equal(ishaRender.schedule.statusPhase, 'isha');
  assert.ok(ishaRender.text.includes('Good evening'));
  assert.ok(ishaRender.text.includes('After Isha · Before Fajr'));
  assert.ok(ishaRender.text.includes('Next Prayer Fajr Tomorrow · 5:40 AM'));

  const exitedRealDate2 = appClock.exitSimulation();
  assert.equal(appClock.getMode(), 'real');
  assert.ok(Math.abs(exitedRealDate2.getTime() - Date.now()) < 2000);
  const realAfter2230 = renderHomeWithClock();
  assert.ok(Math.abs(Date.parse(realAfter2230.schedule.instantIso) - Date.now()) < 2000);
  assert.ok(realAfter2230.text.includes("Today's Prayers"));

  console.log(
    'All PrayFirst ClockService & clean HomeView scenario tests passed (Nov 30 + Dec 1 + CASES 1-6 + Midnight Rollover + exitSimulation).',
  );
}

runHomeViewAndClockTests();
