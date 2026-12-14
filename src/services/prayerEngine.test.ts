import assert from 'node:assert/strict';
import { computeDailySchedule, formatCountdown, getLocalDateKey } from './prayerEngine.ts';
import type { LocationConfig, LockSettings, PrayerSettings } from '../types/prayfirst.ts';

const KARACHI_LOCATION: LocationConfig = {
  mode: 'manual',
  label: 'Karachi, Pakistan',
  latitude: 24.8607,
  longitude: 67.0011,
  timezone: 'Asia/Karachi',
};

const DEFAULT_PRAYER_SETTINGS: PrayerSettings = {
  method: 'karachi',
  madhab: 'hanafi',
  adjustments: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
  notificationsEnabled: true,
  notifyBeforeMinutes: 10,
  notifyAtStart: true,
  notifyLockActive: true,
  notifyLockEnding: false,
};

const DEFAULT_LOCK_SETTINGS: LockSettings = {
  enabled: true,
  lockStyle: 'standard',
  completionMode: 'honor',
  gracePeriodMinutes: 2,
  durations: { fajr: 30, dhuhr: 25, asr: 25, maghrib: 20, isha: 30 },
  jumuahModeEnabled: true,
  antiBypassWarnings: true,
};

function runTests() {
  // Helper: Karachi PKT is UTC+05:00
  // A. 11:00 PM after Isha on Nov 30, 2026 in Karachi
  const at1100Pm = new Date('2026-11-30T23:00:00+05:00');
  const schedA = computeDailySchedule(at1100Pm, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedA.dateKey, '2026-11-30', 'A: Today dateKey must remain 2026-11-30 at 11:00 PM');
  assert.equal(schedA.statusPhase, 'isha', 'A: Status phase at 11:00 PM must be isha');
  assert.equal(schedA.currentPrayer?.key, 'isha', 'A: Current prayer must be Isha');
  assert.equal(schedA.nextPrayer.key, 'fajr', 'A: Next prayer after Isha must be tomorrow Fajr');
  assert.equal(schedA.nextPrayerIsTomorrow, true, 'A: Next prayer must be marked as tomorrow');
  assert.equal(
    getLocalDateKey(schedA.nextPrayer.time, 'Asia/Karachi'),
    '2026-12-01',
    'A: Next Fajr date must be 2026-12-01',
  );
  assert.ok(schedA.nextPrayer.time.getTime() > at1100Pm.getTime(), 'A: Next Fajr must be in the future');
  assert.equal(
    getLocalDateKey(schedA.prayers[0].time, 'Asia/Karachi'),
    '2026-11-30',
    'A: Today prayers list must stay on 2026-11-30',
  );
  assert.equal(
    getLocalDateKey(schedA.prayers[1].time, 'Asia/Karachi'),
    '2026-11-30',
    'A: Today Dhuhr stays on 2026-11-30',
  );

  // B. 11:59 PM after Isha on Nov 30, 2026 in Karachi
  const at1159Pm = new Date('2026-11-30T23:59:00+05:00');
  const schedB = computeDailySchedule(at1159Pm, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedB.dateKey, '2026-11-30', 'B: dateKey at 11:59 PM must be 2026-11-30');
  assert.equal(schedB.nextPrayer.key, 'fajr', 'B: Next prayer at 11:59 PM must be Fajr');
  assert.equal(schedB.nextPrayerIsTomorrow, true, 'B: Next prayer at 11:59 PM is tomorrow Fajr');
  assert.equal(
    getLocalDateKey(schedB.nextPrayer.time, 'Asia/Karachi'),
    '2026-12-01',
    'B: Next Fajr at 11:59 PM is Dec 1',
  );

  // C. 12:00 AM midnight rollover on Dec 1, 2026 in Karachi
  const atMidnight = new Date('2026-12-01T00:00:00+05:00');
  const schedC = computeDailySchedule(atMidnight, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedC.dateKey, '2026-12-01', 'C: At 12:00 AM local date must roll to 2026-12-01');
  assert.equal(schedC.statusPhase, 'before_fajr', 'C: At 12:00 AM statusPhase must be before_fajr');
  assert.equal(schedC.currentPrayer, null, 'C: At 12:00 AM currentPrayer must be null');
  assert.equal(schedC.nextPrayer.key, 'fajr', 'C: At 12:00 AM next prayer must be today Fajr');
  assert.equal(schedC.nextPrayerIsTomorrow, false, 'C: At 12:00 AM Fajr is today, not tomorrow');
  assert.equal(
    getLocalDateKey(schedC.nextPrayer.time, 'Asia/Karachi'),
    '2026-12-01',
    'C: Next Fajr is on 2026-12-01',
  );

  // D. 1:00 AM before Fajr on Dec 1, 2026 in Karachi
  const at100Am = new Date('2026-12-01T01:00:00+05:00');
  const schedD = computeDailySchedule(at100Am, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedD.dateKey, '2026-12-01');
  assert.equal(schedD.statusPhase, 'before_fajr');
  assert.equal(schedD.nextPrayer.key, 'fajr');
  assert.equal(schedD.nextPrayerIsTomorrow, false);
  const countdownD = formatCountdown(schedD.nextPrayer.time, at100Am);
  assert.ok(countdownD.hours >= 4 && countdownD.hours <= 5, 'D: Countdown from 1 AM to ~5:38 AM Fajr is ~4h 38m');

  // E. 5 minutes before Fajr
  const todayFajr = schedD.prayers[0].time;
  const fiveMinBeforeFajr = new Date(todayFajr.getTime() - 5 * 60 * 1000);
  const schedE = computeDailySchedule(fiveMinBeforeFajr, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedE.statusPhase, 'before_fajr', 'E: 5m before Fajr is before_fajr');
  assert.equal(schedE.nextPrayer.key, 'fajr', 'E: Next prayer is Fajr');
  assert.equal(formatCountdown(schedE.nextPrayer.time, fiveMinBeforeFajr).compact, '5m 0s');

  // F. 5 minutes after Fajr
  const fiveMinAfterFajr = new Date(todayFajr.getTime() + 5 * 60 * 1000);
  const schedF = computeDailySchedule(fiveMinAfterFajr, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedF.statusPhase, 'fajr', 'F: 5m after Fajr is fajr');
  assert.equal(schedF.currentPrayer?.key, 'fajr', 'F: Current prayer is Fajr');
  assert.equal(schedF.nextPrayer.key, 'dhuhr', 'F: Next prayer after Fajr is Dhuhr');
  assert.equal(schedF.nextPrayerIsTomorrow, false);

  // Morning after Sunrise before Dhuhr must NOT say before_fajr
  const afterSunrise = new Date(schedF.sunrise.getTime() + 60 * 60 * 1000);
  const schedSunrise = computeDailySchedule(afterSunrise, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedSunrise.statusPhase, 'after_sunrise', 'After sunrise must be after_sunrise, never before_fajr');
  assert.equal(schedSunrise.nextPrayer.key, 'dhuhr');

  // G. Normal daytime between Dhuhr and Asr
  const dhuhrTime = schedF.prayers[1].time;
  const betweenDhuhrAndAsr = new Date(dhuhrTime.getTime() + 60 * 60 * 1000);
  const schedG = computeDailySchedule(betweenDhuhrAndAsr, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedG.statusPhase, 'dhuhr', 'G: Between Dhuhr and Asr current phase is dhuhr');
  assert.equal(schedG.currentPrayer?.key, 'dhuhr');
  assert.equal(schedG.nextPrayer.key, 'asr', 'G: Next prayer after Dhuhr is Asr');

  // After Asr -> Maghrib
  const afterAsr = new Date(schedG.prayers[2].time.getTime() + 15 * 60 * 1000);
  const schedAsr = computeDailySchedule(afterAsr, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedAsr.currentPrayer?.key, 'asr');
  assert.equal(schedAsr.nextPrayer.key, 'maghrib');

  // After Maghrib -> Isha
  const afterMaghrib = new Date(schedAsr.prayers[3].time.getTime() + 15 * 60 * 1000);
  const schedMaghrib = computeDailySchedule(afterMaghrib, KARACHI_LOCATION, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
  assert.equal(schedMaghrib.currentPrayer?.key, 'maghrib');
  assert.equal(schedMaghrib.nextPrayer.key, 'isha');

  // Dynamic multi-timezone sanity check at 11:20 PM local time across cities
  const globalChecks: { loc: LocationConfig; nowIso: string; expectedDateKey: string }[] = [
    {
      loc: { mode: 'manual', label: 'London', latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' },
      nowIso: '2026-11-30T23:20:00Z',
      expectedDateKey: '2026-11-30',
    },
    {
      loc: { mode: 'manual', label: 'New York', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
      nowIso: '2026-11-30T23:20:00-05:00',
      expectedDateKey: '2026-11-30',
    },
    {
      loc: { mode: 'manual', label: 'Sydney', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
      nowIso: '2026-11-30T23:20:00+11:00',
      expectedDateKey: '2026-11-30',
    },
  ];

  for (const c of globalChecks) {
    const dt = new Date(c.nowIso);
    const s = computeDailySchedule(dt, c.loc, DEFAULT_PRAYER_SETTINGS, DEFAULT_LOCK_SETTINGS);
    assert.equal(s.dateKey, c.expectedDateKey);
    assert.equal(s.nextPrayer.key, 'fajr');
    assert.equal(s.nextPrayerIsTomorrow, true);
    assert.ok(s.nextPrayer.time.getTime() > dt.getTime());
  }

  // H. Explicit 11:26 PM vs 11:26 AM Karachi comparison (prevents AM/PM confusion)
  const at1126PmKarachi = new Date('2026-11-30T23:26:00+05:00');
  const schedPm = computeDailySchedule(
    at1126PmKarachi,
    KARACHI_LOCATION,
    DEFAULT_PRAYER_SETTINGS,
    DEFAULT_LOCK_SETTINGS,
  );
  assert.equal(schedPm.timezone, 'Asia/Karachi');
  assert.equal(schedPm.localDate, '2026-11-30');
  assert.equal(schedPm.localTime, '23:26:00');
  assert.equal(schedPm.localDateTime, '2026-11-30 23:26:00 Asia/Karachi');
  assert.equal(schedPm.statusPhase, 'isha');
  assert.ok(schedPm.statusHeading.includes('Before Fajr'));
  assert.equal(schedPm.nextPrayer.key, 'fajr');
  assert.equal(schedPm.nextPrayerIsTomorrow, true);
  assert.ok(schedPm.nextPrayerLocalDateTime.startsWith('2026-12-01 '));
  assert.equal(schedPm.countdown.hours, 6, '11:26 PM to ~5:39 AM Fajr is ~6 hours');
  assert.ok(
    schedPm.countdown.minutes >= 10 && schedPm.countdown.minutes <= 20,
    '11:26 PM to Fajr minutes remainder should be ~12-14m',
  );
  assert.equal(getLocalDateKey(schedPm.prayers[0].time, 'Asia/Karachi'), '2026-11-30');

  const at1126AmKarachi = new Date('2026-11-30T11:26:00+05:00');
  const schedAm = computeDailySchedule(
    at1126AmKarachi,
    KARACHI_LOCATION,
    DEFAULT_PRAYER_SETTINGS,
    DEFAULT_LOCK_SETTINGS,
  );
  assert.equal(schedAm.localDate, '2026-11-30');
  assert.equal(schedAm.localTime, '11:26:00');
  assert.equal(schedAm.statusPhase, 'after_sunrise');
  assert.equal(schedAm.statusHeading, 'After Sunrise');
  assert.equal(schedAm.nextPrayer.key, 'dhuhr');
  assert.equal(schedAm.nextPrayerIsTomorrow, false);
  assert.equal(schedAm.countdown.hours, 0, '11:26 AM to ~12:22 PM Dhuhr is under 1 hour');

  console.log('All PrayFirst prayerEngine tests passed (A through H + global timezones).');
}

runTests();
