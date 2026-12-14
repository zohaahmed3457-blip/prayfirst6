import {
  CalculationMethod,
  CalculationParameters,
  Coordinates,
  Madhab,
  PrayerTimes,
  Qibla,
} from 'adhan';
import type {
  CalculationMethodId,
  ComputedPrayerSlot,
  CountdownParts,
  DailyPrayerSchedule,
  LocationConfig,
  LockSettings,
  PrayerKey,
  PrayerSettings,
  SalahStatusPhase,
} from '../types/prayfirst';

export const CALCULATION_METHODS: {
  id: CalculationMethodId;
  name: string;
  region: string;
}[] = [
  { id: 'muslim_world_league', name: 'Muslim World League', region: 'Europe, Far East, Global' },
  { id: 'isna', name: 'ISNA (North America)', region: 'United States, Canada' },
  { id: 'umm_al_qura', name: 'Umm al-Qura University', region: 'Saudi Arabia' },
  { id: 'egyptian', name: 'Egyptian General Authority', region: 'Egypt, Africa, Syria' },
  { id: 'karachi', name: 'University of Islamic Sciences, Karachi', region: 'Pakistan, India, Bangladesh' },
  { id: 'moonsighting_committee', name: 'Moonsighting Committee Worldwide', region: 'Global high-latitude adjusted' },
  { id: 'dubai', name: 'Dubai', region: 'UAE' },
  { id: 'kuwait', name: 'Kuwait', region: 'Kuwait' },
  { id: 'qatar', name: 'Qatar', region: 'Qatar' },
  { id: 'singapore', name: 'MUIS Singapore', region: 'Singapore, Malaysia, Indonesia' },
  { id: 'tehran', name: 'Institute of Geophysics, Tehran', region: 'Iran' },
  { id: 'turkey', name: 'Diyanet İşleri Başkanlığı', region: 'Turkey' },
];

function getAdhanParams(settings: PrayerSettings): CalculationParameters {
  let params: CalculationParameters;
  switch (settings.method) {
    case 'isna':
      params = CalculationMethod.NorthAmerica();
      break;
    case 'umm_al_qura':
      params = CalculationMethod.UmmAlQura();
      break;
    case 'egyptian':
      params = CalculationMethod.Egyptian();
      break;
    case 'karachi':
      params = CalculationMethod.Karachi();
      break;
    case 'moonsighting_committee':
      params = CalculationMethod.MoonsightingCommittee();
      break;
    case 'dubai':
      params = CalculationMethod.Dubai();
      break;
    case 'kuwait':
      params = CalculationMethod.Kuwait();
      break;
    case 'qatar':
      params = CalculationMethod.Qatar();
      break;
    case 'singapore':
      params = CalculationMethod.Singapore();
      break;
    case 'tehran':
      params = CalculationMethod.Tehran();
      break;
    case 'turkey':
      params = CalculationMethod.Turkey();
      break;
    case 'muslim_world_league':
    default:
      params = CalculationMethod.MuslimWorldLeague();
      break;
  }

  params.madhab = settings.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  params.adjustments.fajr = settings.adjustments.fajr;
  params.adjustments.dhuhr = settings.adjustments.dhuhr;
  params.adjustments.asr = settings.adjustments.asr;
  params.adjustments.maghrib = settings.adjustments.maghrib;
  params.adjustments.isha = settings.adjustments.isha;
  return params;
}

const validTimezoneCache = new Map<string, string>();
const timeFormatterCache = new Map<string, Intl.DateTimeFormat>();
const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
const weekdayFormatterCache = new Map<string, Intl.DateTimeFormat>();

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function resolveValidTimezone(timezone: string | undefined): string {
  if (timezone) {
    const cached = validTimezoneCache.get(timezone);
    if (cached) return cached;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0);
      if (validTimezoneCache.size > 64) validTimezoneCache.clear();
      validTimezoneCache.set(timezone, timezone);
      return timezone;
    } catch {
      // Fall through to device timezone
    }
  }
  return getBrowserTimezone();
}

function getTimeFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = timeFormatterCache.get(tz);
  if (!fmt) {
    if (timeFormatterCache.size > 32) timeFormatterCache.clear();
    fmt = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: tz,
    });
    timeFormatterCache.set(tz, fmt);
  }
  return fmt;
}

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = partsFormatterCache.get(tz);
  if (!fmt) {
    if (partsFormatterCache.size > 32) partsFormatterCache.clear();
    fmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone: tz,
    });
    partsFormatterCache.set(tz, fmt);
  }
  return fmt;
}

export function getWeekdayShortInTimezone(date: Date, timezone: string): string {
  const tz = resolveValidTimezone(timezone);
  let fmt = weekdayFormatterCache.get(tz);
  if (!fmt) {
    if (weekdayFormatterCache.size > 32) weekdayFormatterCache.clear();
    fmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: tz });
    weekdayFormatterCache.set(tz, fmt);
  }
  return fmt.format(date);
}

export function formatTimeInTimezone(date: Date, timezone: string): string {
  const tz = resolveValidTimezone(timezone);
  return getTimeFormatter(tz).format(date);
}

export function getLocalZonedParts(
  date: Date,
  timezone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const tz = resolveValidTimezone(timezone);
  const parts = getPartsFormatter(tz).formatToParts(date);

  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let hour = date.getUTCHours();
  let minute = date.getUTCMinutes();
  let second = date.getUTCSeconds();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const num = Number(p.value);
    if (!Number.isFinite(num)) continue;
    switch (p.type) {
      case 'year':
        year = num;
        break;
      case 'month':
        month = num;
        break;
      case 'day':
        day = num;
        break;
      case 'hour':
        hour = num % 24;
        break;
      case 'minute':
        minute = num;
        break;
      case 'second':
        second = num;
        break;
    }
  }

  return { year, month, day, hour, minute, second };
}

export function getLocalCalendarParts(
  date: Date,
  timezone: string,
): { year: number; month: number; day: number } {
  const { year, month, day } = getLocalZonedParts(date, timezone);
  return { year, month, day };
}

export function getLocalDateKey(date: Date, timezone: string): string {
  const { year, month, day } = getLocalZonedParts(date, timezone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatZonedPartsStrings(
  p: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  tz: string,
): {
  localDate: string;
  localTime: string;
  localDateTime: string;
} {
  const localDate = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const localTime = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(p.second).padStart(2, '0')}`;
  return {
    localDate,
    localTime,
    localDateTime: `${localDate} ${localTime} ${tz}`,
  };
}

export function formatLocalDateTime(date: Date, timezone: string): {
  localDate: string;
  localTime: string;
  localDateTime: string;
} {
  const tz = resolveValidTimezone(timezone);
  const p = getLocalZonedParts(date, tz);
  return formatZonedPartsStrings(p, tz);
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * adhan.PrayerTimes reads getFullYear/getMonth/getDate from the passed Date in the
 * host OS timezone. Constructing a local noon Date for (year, month, day) guarantees
 * adhan computes for the target location's exact calendar date even when the host
 * device is in a different timezone (e.g. PST vs Asia/Karachi across midnight).
 */
function computePrayerTimesForCalendarDate(
  coords: Coordinates,
  year: number,
  month: number,
  day: number,
  params: CalculationParameters,
): PrayerTimes {
  const calendarDate = new Date(year, month - 1, day, 12, 0, 0, 0);
  return new PrayerTimes(coords, calendarDate, params);
}

const KAABA_LAT = 21.4225;
const KAABA_LNG = 39.8262;

export function calculateKaabaDistanceKm(lat: number, lng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(KAABA_LAT - lat);
  const dLng = toRad(KAABA_LNG - lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat)) * Math.cos(toRad(KAABA_LAT)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

const PRAYER_META: { key: PrayerKey; name: string; arabicName: string }[] = [
  { key: 'fajr', name: 'Fajr', arabicName: 'الفجر' },
  { key: 'dhuhr', name: 'Dhuhr', arabicName: 'الظهر' },
  { key: 'asr', name: 'Asr', arabicName: 'العصر' },
  { key: 'maghrib', name: 'Maghrib', arabicName: 'المغرب' },
  { key: 'isha', name: 'Isha', arabicName: 'العشاء' },
];

export function formatCountdown(target: Date, now: Date): CountdownParts {
  const differenceMilliseconds = Math.max(0, target.getTime() - now.getTime());
  const totalSec = Math.floor(differenceMilliseconds / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const compact = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m ${seconds}s`;
  const hms = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return { hours, minutes, seconds, compact, hms, differenceMilliseconds };
}

interface CachedDayAstroData {
  prayers: ComputedPrayerSlot[];
  sunrise: Date;
  sunriseMs: number;
  sunriseFormatted: string;
  tomorrowFajrSlot: ComputedPrayerSlot;
  tomorrowFajrLocalDateTime: string;
  prayerLocalDateTimes: Record<PrayerKey, string>;
  qiblaBearing: number;
  kaabaDistanceKm: number;
}

const dailyScheduleCache = new Map<string, CachedDayAstroData>();

function getOrComputeDayAstroData(
  year: number,
  month: number,
  day: number,
  localDate: string,
  tz: string,
  location: LocationConfig,
  prayerSettings: PrayerSettings,
  lockSettings: LockSettings,
): CachedDayAstroData {
  const cacheKey = `${localDate}|${tz}|${location.latitude}|${location.longitude}|${prayerSettings.method}|${prayerSettings.madhab}|${prayerSettings.adjustments.fajr},${prayerSettings.adjustments.dhuhr},${prayerSettings.adjustments.asr},${prayerSettings.adjustments.maghrib},${prayerSettings.adjustments.isha}|${lockSettings.durations.fajr},${lockSettings.durations.dhuhr},${lockSettings.durations.asr},${lockSettings.durations.maghrib},${lockSettings.durations.isha}`;
  const cached = dailyScheduleCache.get(cacheKey);
  if (cached) return cached;

  const coords = new Coordinates(location.latitude, location.longitude);
  const params = getAdhanParams(prayerSettings);
  const todayTimes = computePrayerTimesForCalendarDate(coords, year, month, day, params);
  const tomorrowParts = addCalendarDays(year, month, day, 1);
  const tomorrowTimes = computePrayerTimesForCalendarDate(
    coords,
    tomorrowParts.year,
    tomorrowParts.month,
    tomorrowParts.day,
    params,
  );

  const dateMap: Record<PrayerKey, Date> = {
    fajr: todayTimes.fajr,
    dhuhr: todayTimes.dhuhr,
    asr: todayTimes.asr,
    maghrib: todayTimes.maghrib,
    isha: todayTimes.isha,
  };

  const prayers: ComputedPrayerSlot[] = PRAYER_META.map((meta) => {
    const t = dateMap[meta.key];
    const durationMin = lockSettings.durations[meta.key];
    return {
      key: meta.key,
      name: meta.name,
      arabicName: meta.arabicName,
      time: t,
      formattedTime: formatTimeInTimezone(t, tz),
      lockDurationMinutes: durationMin,
      lockEndTime: new Date(t.getTime() + durationMin * 60 * 1000),
    };
  });

  const prayerLocalDateTimes: Record<PrayerKey, string> = {
    fajr: formatLocalDateTime(prayers[0].time, tz).localDateTime,
    dhuhr: formatLocalDateTime(prayers[1].time, tz).localDateTime,
    asr: formatLocalDateTime(prayers[2].time, tz).localDateTime,
    maghrib: formatLocalDateTime(prayers[3].time, tz).localDateTime,
    isha: formatLocalDateTime(prayers[4].time, tz).localDateTime,
  };

  const tomorrowFajrSlot: ComputedPrayerSlot = {
    key: 'fajr',
    name: 'Fajr',
    arabicName: 'الفجر',
    time: tomorrowTimes.fajr,
    formattedTime: formatTimeInTimezone(tomorrowTimes.fajr, tz),
    lockDurationMinutes: lockSettings.durations.fajr,
    lockEndTime: new Date(tomorrowTimes.fajr.getTime() + lockSettings.durations.fajr * 60 * 1000),
  };

  const entry: CachedDayAstroData = {
    prayers,
    sunrise: todayTimes.sunrise,
    sunriseMs: todayTimes.sunrise.getTime(),
    sunriseFormatted: formatTimeInTimezone(todayTimes.sunrise, tz),
    tomorrowFajrSlot,
    tomorrowFajrLocalDateTime: formatLocalDateTime(tomorrowTimes.fajr, tz).localDateTime,
    prayerLocalDateTimes,
    qiblaBearing: Math.round(Qibla(coords) * 10) / 10,
    kaabaDistanceKm: calculateKaabaDistanceKm(location.latitude, location.longitude),
  };

  if (dailyScheduleCache.size >= 8) {
    const firstKey = dailyScheduleCache.keys().next().value;
    if (firstKey) dailyScheduleCache.delete(firstKey);
  }
  dailyScheduleCache.set(cacheKey, entry);
  return entry;
}

export function computeDailySchedule(
  now: Date,
  location: LocationConfig,
  prayerSettings: PrayerSettings,
  lockSettings: LockSettings,
): DailyPrayerSchedule {
  const tz = resolveValidTimezone(location.timezone);
  const parts = getLocalZonedParts(now, tz);
  const zonedNow = formatZonedPartsStrings(parts, tz);

  const dayData = getOrComputeDayAstroData(
    parts.year,
    parts.month,
    parts.day,
    zonedNow.localDate,
    tz,
    location,
    prayerSettings,
    lockSettings,
  );
  const { prayers } = dayData;

  const nowMs = now.getTime();
  let statusPhase: SalahStatusPhase;
  let currentPrayer: ComputedPrayerSlot | null = null;
  let statusHeading: string;
  let statusLead: string;

  if (nowMs < prayers[0].time.getTime()) {
    statusPhase = 'before_fajr';
    statusHeading = 'Before Fajr';
    statusLead = `Fajr begins at ${prayers[0].formattedTime}`;
  } else if (nowMs < dayData.sunriseMs) {
    statusPhase = 'fajr';
    currentPrayer = prayers[0];
    statusHeading = 'Fajr';
    statusLead = `Began at ${prayers[0].formattedTime}`;
  } else if (nowMs < prayers[1].time.getTime()) {
    statusPhase = 'after_sunrise';
    statusHeading = 'After Sunrise';
    statusLead = `Sunrise was at ${dayData.sunriseFormatted}`;
  } else if (nowMs < prayers[2].time.getTime()) {
    statusPhase = 'dhuhr';
    currentPrayer = prayers[1];
    statusHeading = 'Dhuhr';
    statusLead = `Began at ${prayers[1].formattedTime}`;
  } else if (nowMs < prayers[3].time.getTime()) {
    statusPhase = 'asr';
    currentPrayer = prayers[2];
    statusHeading = 'Asr';
    statusLead = `Began at ${prayers[2].formattedTime}`;
  } else if (nowMs < prayers[4].time.getTime()) {
    statusPhase = 'maghrib';
    currentPrayer = prayers[3];
    statusHeading = 'Maghrib';
    statusLead = `Began at ${prayers[3].formattedTime}`;
  } else {
    statusPhase = 'isha';
    currentPrayer = prayers[4];
    statusHeading = 'After Isha · Before Fajr';
    statusLead = `Isha began at ${prayers[4].formattedTime}`;
  }

  // Strictly compare full epoch timestamps against today's five prayers.
  // If all five prayers for today have passed, nextPrayer is tomorrow's Fajr.
  let upcomingToday: ComputedPrayerSlot | undefined;
  for (let i = 0; i < prayers.length; i++) {
    if (prayers[i].time.getTime() > nowMs) {
      upcomingToday = prayers[i];
      break;
    }
  }
  const nextPrayerIsTomorrow = !upcomingToday;
  const nextPrayer: ComputedPrayerSlot = upcomingToday ?? dayData.tomorrowFajrSlot;

  const countdown = formatCountdown(nextPrayer.time, now);
  const nextPrayerLocalDateTime = nextPrayerIsTomorrow
    ? dayData.tomorrowFajrLocalDateTime
    : dayData.prayerLocalDateTimes[nextPrayer.key];

  let activeLockPrayer: ComputedPrayerSlot | null = null;
  for (let i = 0; i < prayers.length; i++) {
    const slot = prayers[i];
    if (nowMs >= slot.time.getTime() && nowMs < slot.lockEndTime.getTime()) {
      activeLockPrayer = slot;
      break;
    }
  }

  return {
    instantIso: now.toISOString(),
    dateKey: zonedNow.localDate,
    timezone: tz,
    localDate: zonedNow.localDate,
    localTime: zonedNow.localTime,
    localDateTime: zonedNow.localDateTime,
    prayers,
    sunrise: dayData.sunrise,
    statusPhase,
    statusHeading,
    statusLead,
    currentPrayer,
    nextPrayer,
    nextPrayerIsTomorrow,
    nextPrayerLocalDateTime,
    countdown,
    isLockWindowActive: activeLockPrayer !== null,
    activeLockPrayer,
    qiblaBearing: dayData.qiblaBearing,
    kaabaDistanceKm: dayData.kaabaDistanceKm,
  };
}
