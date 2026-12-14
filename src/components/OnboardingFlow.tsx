import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Compass,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { AppIconBadge } from './AppIconBadge';
import { saveLocalAutoBlockNewApps } from '../services/firestoreService';
import {
  cityOptionToLocationConfig,
  extractLocationDisplayParts,
  getAllCountries,
  getCountryByCode,
  inferCountryCodeFromLocation,
  requestCurrentLocation,
  searchCities,
} from '../services/locationService';
import {
  androidBridge,
  getInitialInstalledAppsResult,
  loadUnifiedInstalledApps,
  type InstalledAppsResult,
} from '../services/nativeAndroidBridge';
import {
  getNotificationPermissionState,
  requestNotificationPermission,
  type NotificationPermissionState,
} from '../services/notificationService';
import { CALCULATION_METHODS } from '../services/prayerEngine';
import type { AppCategory, LockStyle, MadhabId, PrayerKey, UserProfile } from '../types/prayfirst';

interface OnboardingFlowProps {
  profile: UserProfile;
  installedAppsResult?: InstalledAppsResult;
  appsLoading?: boolean;
  onRefreshInstalledApps?: () => Promise<unknown> | void;
  onToggleAutoBlockNewApps?: (enabled: boolean) => void;
  initialStep?: number;
  onUpdateDraft: (updater: (prev: UserProfile) => UserProfile) => void;
  onComplete: () => void;
}

const APP_CATEGORIES: AppCategory[] = [
  'Social',
  'Video',
  'Games',
  'Entertainment',
  'Browsers',
  'Other',
];

const LOCK_STYLES: {
  id: LockStyle;
  title: string;
  summary: string;
  detail: string;
}[] = [
  {
    id: 'gentle',
    title: 'Gentle',
    summary: 'Calm reminder with quick pause option',
    detail:
      'Reminds you when Salah begins and displays a calm screen before opening protected apps, with an easy pause if you need urgent access.',
  },
  {
    id: 'standard',
    title: 'Standard',
    summary: 'Balanced daily discipline (Recommended)',
    detail:
      'Restricts selected apps during each prayer window with a short configurable grace period before lock enforcement.',
  },
  {
    id: 'strict',
    title: 'Strict',
    summary: 'Committed protection with accountability checks',
    detail:
      'Keeps selected apps locked until you complete Salah, with extra confirmation warnings if attempting to exit early.',
  },
];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  profile,
  installedAppsResult,
  appsLoading = false,
  onRefreshInstalledApps,
  onToggleAutoBlockNewApps,
  initialStep = 1,
  onUpdateDraft,
  onComplete,
}) => {
  const isNativeAndroid = androidBridge.isNativeAndroidRuntime();
  const [step, setStep] = useState(initialStep);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>(() =>
    inferCountryCodeFromLocation(profile.location),
  );
  const [citySearch, setCitySearch] = useState('');
  const [appSearch, setAppSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | AppCategory>('All');
  const [localAppsResult, setLocalAppsResult] = useState<InstalledAppsResult>(() =>
    getInitialInstalledAppsResult(isNativeAndroid),
  );
  const [localAppsLoading, setLocalAppsLoading] = useState(
    () => !installedAppsResult && isNativeAndroid,
  );
  const [notifStatus, setNotifStatus] = useState<NotificationPermissionState>(
    getNotificationPermissionState(),
  );

  const totalSteps = 7;

  const refreshApps = async () => {
    if (onRefreshInstalledApps) {
      await onRefreshInstalledApps();
      return;
    }
    setLocalAppsLoading(true);
    try {
      const next = await loadUnifiedInstalledApps(androidBridge);
      setLocalAppsResult(next);
    } finally {
      setLocalAppsLoading(false);
    }
  };

  const onRefreshInstalledAppsRef = useRef(onRefreshInstalledApps);
  onRefreshInstalledAppsRef.current = onRefreshInstalledApps;

  const refreshAppsRef = useRef(refreshApps);
  refreshAppsRef.current = refreshApps;

  useEffect(() => {
    if (installedAppsResult || step !== 4) return;
    void refreshAppsRef.current();
  }, [step, installedAppsResult]);

  useEffect(() => {
    if (step !== 4) return;
    const timerId = window.setTimeout(() => {
      if (onRefreshInstalledAppsRef.current) {
        void onRefreshInstalledAppsRef.current();
      }
    }, 0);
    const onResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshAppsRef.current();
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [step]);

  const handleUseCurrentLocation = async () => {
    setLocLoading(true);
    setLocError('');
    try {
      const detected = await requestCurrentLocation();
      onUpdateDraft((prev) => ({
        ...prev,
        location: detected,
      }));
    } catch (err) {
      setLocError(
        err instanceof Error
          ? err.message
          : "PrayFirst couldn't determine your location. Choose your location manually.",
      );
    } finally {
      setLocLoading(false);
    }
  };

  const toggleApp = (appId: string) => {
    onUpdateDraft((prev) => {
      const exists = prev.protectedAppIds.includes(appId);
      return {
        ...prev,
        protectedAppIds: exists
          ? prev.protectedAppIds.filter((id) => id !== appId)
          : [...prev.protectedAppIds, appId],
      };
    });
  };

  const autoBlockNewApps = profile.lockSettings.autoBlockNewApps === true;

  const handleToggleAutoBlock = (next: boolean) => {
    if (onToggleAutoBlockNewApps) {
      onToggleAutoBlockNewApps(next);
      return;
    }
    saveLocalAutoBlockNewApps(next);
    androidBridge.setAutoBlockNewApps(next);
    onUpdateDraft((prev) => ({
      ...prev,
      lockSettings: {
        ...prev.lockSettings,
        autoBlockNewApps: next,
      },
    }));
  };

  const handleRequestNotifications = async () => {
    const state = await requestNotificationPermission();
    setNotifStatus(state);
    onUpdateDraft((prev) => ({
      ...prev,
      prayerSettings: {
        ...prev.prayerSettings,
        notificationsEnabled: state === 'granted',
      },
    }));
  };

  const allCountries = useMemo(() => getAllCountries(), []);
  const selectedCountry = useMemo(
    () => getCountryByCode(selectedCountryCode),
    [selectedCountryCode],
  );
  const filteredCities = useMemo(
    () =>
      searchCities(citySearch, {
        countryCode: selectedCountryCode,
        includeGlobal: true,
        limit: 40,
      }),
    [citySearch, selectedCountryCode],
  );

  const effectiveAppsResult = installedAppsResult ?? localAppsResult;
  const effectiveAppsLoading = installedAppsResult ? appsLoading : localAppsLoading;
  const availableCategories = useMemo<('All' | AppCategory)[]>(() => {
    const present = new Set(effectiveAppsResult.apps.map((a) => a.category));
    return ['All', ...APP_CATEGORIES.filter((cat) => present.has(cat))];
  }, [effectiveAppsResult.apps]);
  const activeCategory = availableCategories.includes(selectedCategory)
    ? selectedCategory
    : 'All';

  const protectedAppSet = useMemo(
    () => new Set(profile.protectedAppIds),
    [profile.protectedAppIds],
  );

  const categoryApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return effectiveAppsResult.apps.filter((app) => {
      if (activeCategory !== 'All' && app.category !== activeCategory) return false;
      if (q.length === 0) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q)
      );
    });
  }, [effectiveAppsResult.apps, activeCategory, appSearch]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111311] text-[#1C1D1B] dark:text-[#F2F2EE] flex flex-col">
      {/* Top progress bar */}
      <div className="max-w-xl w-full mx-auto px-5 pt-6 pb-2">
        <div className="flex items-center justify-between mb-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              aria-label="Previous step"
              className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <span className="text-sm font-semibold text-[#1B4D3E] dark:text-[#2E7D63]">
              PrayFirst
            </span>
          )}
          <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
            Step {step} of {totalSteps}
          </span>
        </div>

        <div className="h-1 w-full bg-[#E5E4DE] dark:bg-[#2A2E2A] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#1B4D3E] dark:bg-[#2E7D63] transition-transform duration-200 origin-left"
            style={{ transform: `scaleX(${step / totalSteps})` }}
          />
        </div>
      </div>

      {/* Step Content */}
      <div className="max-w-xl w-full mx-auto flex-1 flex flex-col justify-between px-5 py-6">
        <div className="space-y-6">
          {step === 1 && (
            <div className="pt-8 space-y-6">
              <div className="w-12 h-12 rounded-2xl bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-[#1B4D3E] dark:text-[#2E7D63]" />
              </div>
              <div className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-balance">
                  Welcome to PrayFirst
                </h1>
                <p className="text-lg text-[#5B5E58] dark:text-[#A0A49C]">
                  Put prayer before distraction.
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3 text-sm text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                <p>
                  When one of your five daily Salah times begins, PrayFirst gently pauses your distracting apps so you can step away and pray with presence.
                </p>
                <p>
                  Setup takes under a minute, and you can explore every feature without creating an account first.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight">Your location</h2>
                <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
                  To calculate accurate local prayer times.
                </p>
              </div>

              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={locLoading}
                className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <MapPin className="w-4 h-4" />
                {locLoading ? 'Detecting GPS location...' : 'Use My GPS Location'}
              </button>

              {locError && (
                <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                  {locError}
                </p>
              )}

              {(() => {
                const parts = extractLocationDisplayParts(profile.location);
                return (
                  <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#5B5E58] dark:text-[#A0A49C]">Selected location</span>
                      <span className="font-medium text-[#1B4D3E] dark:text-[#2E7D63]">
                        {parts.isGpsDetected ? 'GPS detected' : 'Manual'}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs">
                      <p className="text-sm font-semibold text-[#1C1D1B] dark:text-[#F2F2EE]">
                        City: {parts.cityName}
                      </p>
                      {parts.areaName && (
                        <p className="text-[#5B5E58] dark:text-[#A0A49C]">
                          Area: {parts.areaName}
                        </p>
                      )}
                      <p className="text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                        Timezone: {profile.location.timezone} (Automatic) ·{' '}
                        {profile.location.latitude.toFixed(4)}, {profile.location.longitude.toFixed(4)}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-3">
                <div className="space-y-2">
                  <label htmlFor="onb-country" className="block text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                    Country
                  </label>
                  <select
                    id="onb-country"
                    value={selectedCountryCode}
                    onChange={(e) => {
                      setSelectedCountryCode(e.target.value);
                      setCitySearch('');
                    }}
                    className="w-full min-h-[46px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] px-3.5 text-sm"
                  >
                    {allCountries.map((country) => (
                      <option key={country.isoCode} value={country.isoCode}>
                        {country.name} ({country.isoCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label htmlFor="onb-city-search" className="block text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                    {citySearch.trim()
                      ? 'Matching cities worldwide'
                      : selectedCountry
                        ? `Major cities in ${selectedCountry.name} — or search any city`
                        : 'Or choose location manually'}
                  </label>
                  <input
                    id="onb-city-search"
                    type="text"
                    value={citySearch}
                    onChange={(e) => setCitySearch(e.target.value)}
                    placeholder={
                      selectedCountry
                        ? `Search any city in ${selectedCountry.name} or worldwide`
                        : 'Search city (e.g. Karachi, London, Chicago)'
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] px-3.5 text-sm"
                  />
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
                    {filteredCities.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                        No matching cities found. Try another spelling or include the country name.
                      </p>
                    ) : (
                      filteredCities.map((city) => {
                        const selected =
                          profile.location.label === city.label &&
                          (!profile.location.countryCode ||
                            profile.location.countryCode === city.countryCode);
                        return (
                          <button
                            key={city.id}
                            type="button"
                            onClick={() => {
                              setSelectedCountryCode(city.countryCode);
                              onUpdateDraft((prev) => ({
                                ...prev,
                                location: cityOptionToLocationConfig(city),
                              }));
                            }}
                            className="pf-list-item w-full min-h-[44px] px-4 py-2.5 text-left text-sm flex items-center justify-between hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                          >
                            <span>{city.label}</span>
                            {selected && <Check className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight">Prayer calculation</h2>
                <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
                  Choose the calculation method and Madhab followed in your community.
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="onb-method" className="block text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                  Calculation method
                </label>
                <select
                  id="onb-method"
                  value={profile.prayerSettings.method}
                  onChange={(e) =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      prayerSettings: {
                        ...prev.prayerSettings,
                        method: e.target.value as UserProfile['prayerSettings']['method'],
                      },
                    }))
                  }
                  className="w-full min-h-[46px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] px-3.5 text-sm"
                >
                  {CALCULATION_METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.region})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                  Madhab (Asr calculation)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {(['shafi', 'hanafi'] as MadhabId[]).map((m) => {
                    const active = profile.prayerSettings.madhab === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          onUpdateDraft((prev) => ({
                            ...prev,
                            prayerSettings: { ...prev.prayerSettings, madhab: m },
                          }))
                        }
                        className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${
                          active
                            ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 font-medium'
                            : 'border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19]'
                        }`}
                      >
                        <div>{m === 'shafi' ? 'Standard (Shafi, Maliki, Hanbali)' : 'Hanafi'}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-3">
                <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                  Manual minute adjustments (optional)
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as PrayerKey[]).map((key) => (
                    <div key={key} className="space-y-1 text-center">
                      <label htmlFor={`adj-${key}`} className="block text-[11px] capitalize text-[#5B5E58] dark:text-[#A0A49C]">
                        {key}
                      </label>
                      <input
                        id={`adj-${key}`}
                        type="number"
                        min={-30}
                        max={30}
                        value={profile.prayerSettings.adjustments[key]}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          onUpdateDraft((prev) => ({
                            ...prev,
                            prayerSettings: {
                              ...prev.prayerSettings,
                              adjustments: {
                                ...prev.prayerSettings.adjustments,
                                [key]: Math.max(-60, Math.min(60, val)),
                              },
                            },
                          }));
                        }}
                        className="w-full min-h-[40px] rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] text-center text-xs tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-2xl font-semibold tracking-tight">Choose your protected apps</h2>
                  <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
                    Select which apps PrayFirst should restrict during Salah ({profile.protectedAppIds.length} selected).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshApps()}
                  aria-label="Refresh installed apps"
                  className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] text-xs font-medium flex items-center gap-1.5 shrink-0 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${effectiveAppsLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  placeholder="Search installed apps"
                  aria-label="Search installed apps"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] pl-10 pr-3.5 text-sm"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      activeCategory === cat
                        ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                        : 'bg-[#F3F2EE] dark:bg-[#212521] text-[#5B5E58] dark:text-[#A0A49C]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A] max-h-80 overflow-y-auto">
                {effectiveAppsLoading && effectiveAppsResult.apps.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                    Scanning installed apps on your device...
                  </div>
                ) : effectiveAppsResult.discoveryFailed ? (
                  <div role="alert" className="p-6 text-center space-y-3">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Unable to load installed apps</span>
                    </div>
                    <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                      {effectiveAppsResult.errorMessage ||
                        'PrayFirst could not read your installed Android apps. Tap Retry to scan again.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refreshApps()}
                      className="min-h-[40px] px-4 rounded-xl bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : categoryApps.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                    {effectiveAppsResult.apps.length === 0
                      ? 'No launchable installed apps detected on this device yet. Tap Refresh to scan again.'
                      : `No installed apps match "${appSearch}".`}
                  </div>
                ) : (
                  categoryApps.map((app) => {
                    const selected = protectedAppSet.has(app.id);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        role="checkbox"
                        aria-checked={selected}
                        onClick={() => toggleApp(app.id)}
                        className="pf-list-item w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AppIconBadge name={app.name} iconRef={app.iconRef} />
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{app.name}</p>
                            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] truncate">
                              {effectiveAppsResult.isDemoCatalog
                                ? app.category
                                : `${app.category} · ${app.packageName}`}
                            </p>
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] border-[#1B4D3E] dark:border-[#2E7D63] text-white'
                              : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-semibold">Automatically Block Newly Installed Apps</p>
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                    Automatically add new apps installed later to your protected list. System apps and PrayFirst remain excluded.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoBlockNewApps}
                  onClick={() => handleToggleAutoBlock(!autoBlockNewApps)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium shrink-0 transition-colors ${
                    autoBlockNewApps
                      ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                      : 'border border-[#E5E4DE] dark:border-[#2A2E2A] text-[#5B5E58] dark:text-[#A0A49C]'
                  }`}
                >
                  {autoBlockNewApps ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  {effectiveAppsResult.isDemoCatalog
                    ? 'In browser preview, a demo app list is used so you can preview your setup. On Android devices, PrayFirst loads your installed apps automatically.'
                    : `${effectiveAppsResult.sourceLabel} · ${effectiveAppsResult.apps.length} installed launchable apps detected on this device.`}
                </p>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight">Choose your lock style</h2>
                <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
                  You can adjust strictness and per-prayer durations anytime in Settings.
                </p>
              </div>

              <div className="space-y-3">
                {LOCK_STYLES.map((style) => {
                  const active = profile.lockSettings.lockStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() =>
                        onUpdateDraft((prev) => ({
                          ...prev,
                          lockSettings: { ...prev.lockSettings, lockStyle: style.id },
                        }))
                      }
                      className={`w-full rounded-2xl border p-4 text-left space-y-1.5 transition-colors ${
                        active
                          ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-white dark:bg-[#191C19]'
                          : 'border-[#E5E4DE] dark:border-[#2A2E2A] bg-white/70 dark:bg-[#191C19]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{style.title}</span>
                        {active && <Check className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />}
                      </div>
                      <p className="text-xs font-medium text-[#1B4D3E] dark:text-[#2E7D63]">
                        {style.summary}
                      </p>
                      <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                        {style.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-5 pt-4">
              <div className="w-12 h-12 rounded-2xl bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 flex items-center justify-center">
                <Bell className="w-6 h-6 text-[#1B4D3E] dark:text-[#2E7D63]" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight">Notifications</h2>
                <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                  Calm, timely reminders before Salah begins and when your Salah Lock window starts or ends.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-2 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                <p className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">Example reminders</p>
                <p>&ldquo;Fajr begins in 10 minutes.&rdquo;</p>
                <p>&ldquo;Fajr time has begun.&rdquo;</p>
                <p>&ldquo;Your Salah Lock is active.&rdquo;</p>
              </div>

              <button
                type="button"
                onClick={handleRequestNotifications}
                className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium transition-colors"
              >
                {notifStatus === 'granted'
                  ? 'Notifications Enabled'
                  : 'Enable Notifications'}
              </button>

              {notifStatus === 'denied' && (
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  You can enable notifications in Settings.
                </p>
              )}
            </div>
          )}

          {step === 7 && (
            <div className="pt-8 space-y-6">
              <div className="w-12 h-12 rounded-2xl bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 flex items-center justify-center">
                <Compass className="w-6 h-6 text-[#1B4D3E] dark:text-[#2E7D63]" />
              </div>
              <div className="space-y-3">
                <h2 className="text-3xl font-semibold tracking-tight text-balance">Ready</h2>
                <p className="text-base text-[#5B5E58] dark:text-[#A0A49C]">
                  Your phone is now ready to put Salah first.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#5B5E58] dark:text-[#A0A49C]">Location</span>
                  <span className="font-medium truncate max-w-[200px]">{profile.location.label}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B5E58] dark:text-[#A0A49C]">Method</span>
                  <span className="font-medium">
                    {CALCULATION_METHODS.find((m) => m.id === profile.prayerSettings.method)?.name}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B5E58] dark:text-[#A0A49C]">Protected apps</span>
                  <span className="font-medium tabular-nums">{profile.protectedAppIds.length} selected</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B5E58] dark:text-[#A0A49C]">Lock style</span>
                  <span className="font-medium capitalize">{profile.lockSettings.lockStyle}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom CTA */}
        <div className="pt-6 space-y-2.5">
          {step < totalSteps ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(totalSteps, s + 1))}
              className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Continue</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onComplete}
              className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Lock className="w-4 h-4" />
              Get Started
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
