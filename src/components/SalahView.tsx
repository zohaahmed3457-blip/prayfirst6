import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Compass,
  ExternalLink,
  Lock,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  extractLocationDisplayParts,
  requestCurrentLocation,
} from '../services/locationService';
import {
  CALCULATION_METHODS,
  formatCountdown,
  formatTimeInTimezone,
  getWeekdayShortInTimezone,
} from '../services/prayerEngine';
import type {
  ComputedPrayerSlot,
  DailyPrayerSchedule,
  PrayerHistoryDay,
  PrayerKey,
  QuranProgressState,
  UserProfile,
} from '../types/prayfirst';
import { computeActualStreakDays } from './HomeView';

interface SalahViewProps {
  profile: UserProfile;
  schedule: DailyPrayerSchedule;
  todayHistory: PrayerHistoryDay;
  allHistory: Record<string, PrayerHistoryDay>;
  quranProgress: QuranProgressState;
  now: Date;
  onTogglePrayerComplete: (prayerKey: PrayerKey) => void;
  onTriggerLockPreview: (slot: ComputedPrayerSlot) => void;
  onUpdateProfile: (updater: (prev: UserProfile) => UserProfile) => void;
}

type SalahSubTab = 'schedule' | 'history' | 'qibla' | 'mosques' | 'ramadan';

interface OverpassMosque {
  id: number;
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

const PRAYER_KEYS: PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export const SalahView: React.FC<SalahViewProps> = memo(({
  profile,
  schedule,
  todayHistory,
  allHistory,
  quranProgress,
  now,
  onTogglePrayerComplete,
  onTriggerLockPreview,
  onUpdateProfile,
}) => {
  const [subTab, setSubTab] = useState<SalahSubTab>('schedule');
  const [historyRange, setHistoryRange] = useState<'week' | 'month'>('week');

  // Qibla compass sensor state
  const [heading, setHeading] = useState<number | null>(null);
  const lastHeadingRef = useRef<number | null>(null);
  const pendingHeadingRef = useRef<number | null>(null);
  const headingRafRef = useRef<number | null>(null);
  const [compassNote, setCompassNote] = useState(
    'Compass accuracy depends on your device magnetometer and local magnetic interference.',
  );

  // Mosque finder state (uses live OpenStreetMap Overpass API — never fabricated)
  const [mosques, setMosques] = useState<OverpassMosque[]>([]);
  const [mosqueLoading, setMosqueLoading] = useState(false);
  const [mosqueError, setMosqueError] = useState('');
  const [mosqueFetchedOnce, setMosqueFetchedOnce] = useState(false);

  // Ramadan fasting log (session/local per dateKey)
  const [fastedToday, setFastedToday] = useState(false);

  // GPS Location refresh state
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState('');

  const isFriday = getWeekdayShortInTimezone(now, schedule.timezone) === 'Fri';
  const methodInfo = useMemo(
    () => CALCULATION_METHODS.find((m) => m.id === profile.prayerSettings.method),
    [profile.prayerSettings.method],
  );
  const locationParts = useMemo(
    () => extractLocationDisplayParts(profile.location),
    [profile.location],
  );

  const handleDetectGpsLocation = async () => {
    setLocLoading(true);
    setLocError('');
    try {
      const detected = await requestCurrentLocation();
      onUpdateProfile((prev) => ({
        ...prev,
        location: detected,
      }));
    } catch (err) {
      setLocError(
        err instanceof Error
          ? err.message
          : 'Unable to access GPS location right now. You can select your city in Settings.',
      );
    } finally {
      setLocLoading(false);
    }
  };

  // Device orientation listener when Qibla sub-tab is active (rAF-throttled >= 1 deg delta)
  useEffect(() => {
    if (subTab !== 'qibla' || typeof window === 'undefined') return;

    const commitHeading = () => {
      headingRafRef.current = null;
      const next = pendingHeadingRef.current;
      if (next === null) return;
      if (lastHeadingRef.current !== null && Math.abs(next - lastHeadingRef.current) < 1) {
        return;
      }
      lastHeadingRef.current = next;
      setHeading(next);
    };

    const handleOrientation = (e: DeviceOrientationEvent) => {
      const webkitHeading = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading;
      let raw: number | null = null;
      if (typeof webkitHeading === 'number') {
        raw = Math.round(webkitHeading);
      } else if (typeof e.alpha === 'number') {
        raw = Math.round((360 - e.alpha) % 360);
      }
      if (raw === null) return;
      pendingHeadingRef.current = raw;
      if (headingRafRef.current === null && typeof window.requestAnimationFrame === 'function') {
        headingRafRef.current = window.requestAnimationFrame(commitHeading);
      } else if (typeof window.requestAnimationFrame !== 'function') {
        commitHeading();
      }
    };

    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      if (headingRafRef.current !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(headingRafRef.current);
        headingRafRef.current = null;
      }
    };
  }, [subTab]);

  const requestCompassPermission = async () => {
    const devOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devOrient?.requestPermission === 'function') {
      try {
        const res = await devOrient.requestPermission();
        if (res === 'granted') {
          setCompassNote('Live device compass enabled. Move your phone in a figure-8 to calibrate.');
        } else {
          setCompassNote('Compass permission denied. Use the true-north bearing shown below.');
        }
      } catch {
        setCompassNote('Could not access compass sensor. Use the true-north bearing below.');
      }
    } else {
      setCompassNote('Listening for device orientation sensor. If unavailable on desktop, use the bearing below.');
    }
  };

  const fetchNearbyMosques = async () => {
    setMosqueLoading(true);
    setMosqueError('');
    try {
      const { latitude, longitude } = profile.location;
      const overpassQuery = `[out:json][timeout:12];(node["amenity"="place_of_worship"]["religion"="muslim"](around:8000,${latitude},${longitude});way["amenity"="place_of_worship"]["religion"="muslim"](around:8000,${latitude},${longitude}););out center 15;`;
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: overpassQuery,
      });
      if (!res.ok) throw new Error('Unable to reach OpenStreetMap service.');
      const data = (await res.json()) as {
        elements?: Array<{
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: { name?: string };
        }>;
      };
      const items: OverpassMosque[] = (data.elements ?? [])
        .map((el) => {
          const lat = el.lat ?? el.center?.lat;
          const lon = el.lon ?? el.center?.lon;
          if (typeof lat !== 'number' || typeof lon !== 'number') return null;
          return {
            id: el.id,
            name: el.tags?.name || 'Local Mosque / Musalla',
            lat,
            lon,
            distanceKm: haversineKm(latitude, longitude, lat, lon),
          };
        })
        .filter((x): x is OverpassMosque => x !== null)
        .sort((a, b) => a.distanceKm - b.distanceKm);

      setMosques(items);
      setMosqueFetchedOnce(true);
    } catch {
      setMosqueError(
        'Could not load nearby mosques right now. You can open your Maps app to search around your coordinates.',
      );
      setMosqueFetchedOnce(true);
    } finally {
      setMosqueLoading(false);
    }
  };

  // Compute real history stats strictly from logged data (memoized across 1s ticks)
  const {
    allDays,
    overallPct,
    totalProtectedMin,
    totalBlockedCount,
    prayerConsistency,
  } = useMemo(() => {
    const sorted = Object.values(allHistory).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    const windowDays = sorted.slice(0, historyRange === 'week' ? 7 : 30);
    const totalSlots = windowDays.length * 5;
    let completedSlots = 0;
    let protectedSum = 0;
    let blockedSum = 0;

    const perPrayer: Record<PrayerKey, { count: number; missedCount: number; pct: number }> = {
      fajr: { count: 0, missedCount: 0, pct: 0 },
      dhuhr: { count: 0, missedCount: 0, pct: 0 },
      asr: { count: 0, missedCount: 0, pct: 0 },
      maghrib: { count: 0, missedCount: 0, pct: 0 },
      isha: { count: 0, missedCount: 0, pct: 0 },
    };

    for (const d of windowDays) {
      protectedSum += d.protectedMinutes || 0;
      blockedSum += d.distractionsBlocked || 0;
      for (const k of PRAYER_KEYS) {
        const entry = d.prayers[k];
        if (entry?.completed) {
          completedSlots++;
          perPrayer[k].count++;
        } else if (entry?.missed) {
          perPrayer[k].missedCount++;
        }
      }
    }

    const dayCount = windowDays.length;
    if (dayCount > 0) {
      for (const k of PRAYER_KEYS) {
        perPrayer[k].pct = Math.round((perPrayer[k].count / dayCount) * 100);
      }
    }

    return {
      allDays: sorted,
      overallPct: totalSlots > 0 ? Math.round((completedSlots / totalSlots) * 100) : 0,
      totalProtectedMin: protectedSum,
      totalBlockedCount: blockedSum,
      prayerConsistency: PRAYER_KEYS.map((key) => ({
        key,
        ...perPrayer[key],
        totalDays: dayCount,
      })),
    };
  }, [allHistory, historyRange]);

  const streakDays = useMemo(
    () => computeActualStreakDays(allHistory, schedule.dateKey),
    [allHistory, schedule.dateKey],
  );

  // Suhoor (Fajr) & Iftar (Maghrib) countdowns (only needed on Ramadan sub-tab)
  const fajrSlot = schedule.prayers[0];
  const maghribSlot = schedule.prayers[3];
  const suhoorCountdown = subTab === 'ramadan' ? formatCountdown(fajrSlot.time, now) : null;
  const iftarCountdown = subTab === 'ramadan' ? formatCountdown(maghribSlot.time, now) : null;

  const sunriseFormatted = useMemo(
    () => formatTimeInTimezone(schedule.sunrise, schedule.timezone),
    [schedule.sunrise, schedule.timezone],
  );

  const qiblaRelativeAngle =
    heading !== null ? (schedule.qiblaBearing - heading + 360) % 360 : schedule.qiblaBearing;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Salah</h1>
          <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            {profile.location.label} · {methodInfo?.name}
          </p>
        </div>

        {/* Sub-tab segmented switcher */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] overflow-x-auto">
          {(
            [
              { id: 'schedule', label: 'Schedule' },
              { id: 'history', label: 'History' },
              { id: 'qibla', label: 'Qibla' },
              { id: 'mosques', label: 'Mosques' },
              { id: 'ramadan', label: 'Ramadan' },
            ] as { id: SalahSubTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                subTab === t.id
                  ? 'bg-white dark:bg-[#191C19] text-[#1C1D1B] dark:text-[#F2F2EE] shadow-xs'
                  : 'text-[#5B5E58] dark:text-[#A0A49C]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'schedule' && (
        <div className="space-y-5">
          {/* GPS Location & Calculation Info Card */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#1C1D1B] dark:text-[#F2F2EE]">
                    <MapPin className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#2E7D63]" />
                    <span>City: {locationParts.cityName}</span>
                  </span>
                  {locationParts.areaName && (
                    <span className="text-[#5B5E58] dark:text-[#A0A49C]">
                      · Area: {locationParts.areaName}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 text-[#1B4D3E] dark:text-[#2E7D63] font-medium">
                    {locationParts.isGpsDetected ? 'GPS detected' : 'Manual'}
                  </span>
                </div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Timezone: {profile.location.timezone} (Automatic) ·{' '}
                  {profile.prayerSettings.madhab === 'hanafi' ? 'Hanafi' : 'Shafi'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleDetectGpsLocation}
                disabled={locLoading}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${locLoading ? 'animate-spin' : ''}`} />
                <span>
                  {locLoading
                    ? 'Detecting GPS...'
                    : locationParts.isGpsDetected
                      ? 'Refresh Location'
                      : 'Use My GPS Location'}
                </span>
              </button>
            </div>
            {locError && (
              <p className="rounded-xl bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                {locError}
              </p>
            )}
          </div>

          {(isFriday || profile.lockSettings.jumuahModeEnabled) && (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold">
                  Jumu&apos;ah Mode {isFriday ? '· Today is Friday' : ''}
                </p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Prepare early before Dhuhr/Jumu&apos;ah khutbah with optional distraction protection.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    lockSettings: {
                      ...prev.lockSettings,
                      jumuahModeEnabled: !prev.lockSettings.jumuahModeEnabled,
                    },
                  }))
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  profile.lockSettings.jumuahModeEnabled
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'border border-[#E5E4DE] dark:border-[#2A2E2A]'
                }`}
              >
                {profile.lockSettings.jumuahModeEnabled ? 'Jumu’ah Mode On' : 'Enable Jumu’ah Mode'}
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between">
              <span className="text-sm font-semibold">Daily Schedule</span>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                Sunrise {sunriseFormatted}
              </span>
            </div>

            <div className="divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
              {schedule.prayers.map((slot) => {
                const entry = todayHistory.prayers[slot.key];
                const completed = entry.completed;
                const missed = Boolean(entry.missed && !completed);
                return (
                  <div
                    key={slot.key}
                    className="px-5 py-4 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onTogglePrayerComplete(slot.key)}
                        aria-label={`Toggle ${slot.name} completion`}
                        className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                      >
                        {completed ? (
                          <CheckCircle2 className="w-5 h-5 text-[#1B4D3E] dark:text-[#2E7D63]" />
                        ) : missed ? (
                          <XCircle className="w-5 h-5 text-amber-700 dark:text-amber-300" />
                        ) : (
                          <Circle className="w-5 h-5 text-[#5B5E58]/50 dark:text-[#A0A49C]/50" />
                        )}
                      </button>
                      <div>
                        <p className="text-sm font-semibold">{slot.name}</p>
                        <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                          {slot.lockDurationMinutes}-minute protection ·{' '}
                          {completed ? 'Completed' : missed ? 'Missed' : 'Pending'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-medium tabular-nums">
                        {slot.formattedTime}
                      </span>
                      <button
                        type="button"
                        onClick={() => onTriggerLockPreview(slot)}
                        className="min-h-[40px] px-3 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium hover:bg-[#F3F2EE] dark:hover:bg-[#212521] flex items-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Lock</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="space-y-5">
          {allDays.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-8 text-center space-y-2">
              <Calendar className="w-7 h-7 mx-auto text-[#5B5E58] dark:text-[#A0A49C]" />
              <p className="text-sm font-medium">No recorded history yet</p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Your Salah history will appear here as you use PrayFirst.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F3F2EE] dark:bg-[#212521]">
                  <button
                    type="button"
                    onClick={() => setHistoryRange('week')}
                    className={`min-h-[36px] px-3 rounded-md text-xs font-medium ${
                      historyRange === 'week'
                        ? 'bg-white dark:bg-[#191C19]'
                        : 'text-[#5B5E58] dark:text-[#A0A49C]'
                    }`}
                  >
                    7 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryRange('month')}
                    className={`min-h-[36px] px-3 rounded-md text-xs font-medium ${
                      historyRange === 'month'
                        ? 'bg-white dark:bg-[#191C19]'
                        : 'text-[#5B5E58] dark:text-[#A0A49C]'
                    }`}
                  >
                    30 Days
                  </button>
                </div>

                {streakDays > 0 && (
                  <span className="text-xs font-medium text-[#9A7B3E] dark:text-[#C4A564] tabular-nums">
                    {streakDays >= 30
                      ? '30 Day Streak'
                      : streakDays >= 14
                        ? '14 Day Streak'
                        : streakDays >= 7
                          ? '7 Day Streak'
                          : `${streakDays} Day Streak`}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4">
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Completion</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1">{overallPct}%</p>
                </div>
                <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4">
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Protected</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1">{totalProtectedMin}m</p>
                </div>
                <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4">
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Pauses Logged</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1">{totalBlockedCount}</p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
                <h2 className="text-sm font-semibold">Individual Prayer Consistency</h2>
                <div className="space-y-3">
                  {prayerConsistency.map((item) => (
                    <div key={item.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="capitalize font-medium">{item.key}</span>
                        <span className="tabular-nums text-[#5B5E58] dark:text-[#A0A49C]">
                          {item.pct}% ({item.count}/{item.totalDays}
                          {item.missedCount > 0 ? ` · ${item.missedCount} missed` : ''})
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#F3F2EE] dark:bg-[#212521] overflow-hidden">
                        <div
                          className="h-full bg-[#1B4D3E] dark:bg-[#2E7D63]"
                          style={{ width: `${item.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'qibla' && (
        <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Qibla Direction</h2>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Calculated from {profile.location.label}
              </p>
            </div>
            <button
              type="button"
              onClick={requestCompassPermission}
              className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Enable Compass</span>
            </button>
          </div>

          <div className="flex flex-col items-center py-4 space-y-4">
            <div className="relative w-52 h-52 rounded-full border-2 border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-center">
              <span className="absolute top-2.5 text-[11px] font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                N
              </span>
              <span className="absolute bottom-2.5 text-[11px] font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                S
              </span>
              <span className="absolute left-3 text-[11px] font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                W
              </span>
              <span className="absolute right-3 text-[11px] font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                E
              </span>

              <div
                className="w-full h-full flex items-center justify-center will-change-transform"
                style={{ transform: `rotate(${qiblaRelativeAngle}deg)` }}
              >
                <div className="flex flex-col items-center -mt-12">
                  <Navigation className="w-8 h-8 text-[#1B4D3E] dark:text-[#2E7D63]" />
                  <span className="text-[11px] font-semibold text-[#1B4D3E] dark:text-[#2E7D63] mt-1">
                    Qibla
                  </span>
                </div>
              </div>
            </div>

            <div className="text-center space-y-1">
              <p className="text-2xl font-semibold tabular-nums">
                {schedule.qiblaBearing}° from True North
              </p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                Distance to Kaaba: {schedule.kaabaDistanceKm.toLocaleString()} km
              </p>
            </div>
          </div>

          <p className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3.5 text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
            {compassNote}
          </p>
        </div>
      )}

      {subTab === 'mosques' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Mosque Finder</h2>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Searches real OpenStreetMap records within 8 km of {profile.location.label}.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={fetchNearbyMosques}
                disabled={mosqueLoading}
                className="min-h-[44px] px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium flex items-center gap-2 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${mosqueLoading ? 'animate-spin' : ''}`} />
                <span>{mosqueLoading ? 'Searching...' : 'Find Nearby Mosques'}</span>
              </button>
              <a
                href={`https://www.google.com/maps/search/mosque/@${profile.location.latitude},${profile.location.longitude},14z`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3.5 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-1.5"
              >
                <span>Open Maps</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {mosqueError && (
            <p className="rounded-xl bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300">
              {mosqueError}
            </p>
          )}

          {mosqueFetchedOnce && !mosqueLoading && mosques.length === 0 && !mosqueError && (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              No OpenStreetMap mosque entries found within 8 km. Try opening Maps above.
            </div>
          )}

          {mosques.length > 0 && (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
              {mosques.map((m) => (
                <div key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <MapPin className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{m.name}</p>
                      <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                        {m.distanceKm} km away
                      </p>
                    </div>
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lon}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-1 shrink-0"
                  >
                    <span>Directions</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'ramadan' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Moon className="w-5 h-5 text-[#9A7B3E] dark:text-[#C4A564]" />
              <div>
                <h2 className="text-base font-semibold">Ramadan Mode</h2>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Suhoor &amp; Iftar times calculated from your local Fajr and Maghrib schedule
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateProfile((prev) => ({
                  ...prev,
                  ramadanSettings: {
                    ...prev.ramadanSettings,
                    enabled: !prev.ramadanSettings.enabled,
                  },
                }))
              }
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 ${
                profile.ramadanSettings.enabled
                  ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                  : 'border border-[#E5E4DE] dark:border-[#2A2E2A]'
              }`}
            >
              {profile.ramadanSettings.enabled ? 'Active' : 'Enable'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-1">
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Suhoor Ends (Fajr)</p>
              <p className="text-xl font-semibold tabular-nums">{fajrSlot.formattedTime}</p>
              <p className="text-xs text-[#1B4D3E] dark:text-[#2E7D63] tabular-nums">
                {fajrSlot.time > now && suhoorCountdown
                  ? `In ${suhoorCountdown.compact}`
                  : 'Passed for today'}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-1">
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Iftar (Maghrib)</p>
              <p className="text-xl font-semibold tabular-nums">{maghribSlot.formattedTime}</p>
              <p className="text-xs text-[#9A7B3E] dark:text-[#C4A564] tabular-nums">
                {maghribSlot.time > now && iftarCountdown
                  ? `In ${iftarCountdown.compact}`
                  : 'Passed for today'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            <div className="px-5 py-3.5 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Today&apos;s Fast</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Personal fasting tracker</p>
              </div>
              <button
                type="button"
                onClick={() => setFastedToday((v) => !v)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium ${
                  fastedToday
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'border border-[#E5E4DE] dark:border-[#2A2E2A]'
                }`}
              >
                {fastedToday ? 'Logged' : 'Log Fast'}
              </button>
            </div>

            <div className="px-5 py-3.5 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Quran Goal</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                  {quranProgress.pagesReadToday} / {profile.ramadanSettings.dailyQuranPagesGoal} pages today
                </p>
              </div>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Taraweeh after Isha ({schedule.prayers[4].formattedTime})
              </span>
            </div>

            <div className="px-5 py-3.5 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Last Ten Nights Mode</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Extra evening quiet reminders &amp; charity reflection
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    ramadanSettings: {
                      ...prev.ramadanSettings,
                      lastTenNightsMode: !prev.ramadanSettings.lastTenNightsMode,
                    },
                  }))
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium ${
                  profile.ramadanSettings.lastTenNightsMode
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'border border-[#E5E4DE] dark:border-[#2A2E2A]'
                }`}
              >
                {profile.ramadanSettings.lastTenNightsMode ? 'Enabled' : 'Off'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
