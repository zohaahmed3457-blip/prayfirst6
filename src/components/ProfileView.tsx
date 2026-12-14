import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Globe,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { AppIconBadge } from './AppIconBadge';
import { SUPPORTED_LANGUAGES } from '../i18n/translations';
import { getReadableAuthErrorMessage } from '../services/authService';
import { saveLocalAutoBlockNewApps } from '../services/firestoreService';
import {
  extractLocationDisplayParts,
  requestCurrentLocation,
} from '../services/locationPresets';
import {
  cityOptionToLocationConfig,
  getAllCountries,
  getCountryByCode,
  inferCountryCodeFromLocation,
  searchCities,
} from '../services/locationService';
import {
  androidBridge,
  getInitialInstalledAppsResult,
  loadUnifiedInstalledApps,
  type AndroidPermissionKey,
  type AndroidPermissionStatus,
  type InstalledAppsResult,
} from '../services/nativeAndroidBridge';
import { requestNotificationPermission } from '../services/notificationService';
import { CALCULATION_METHODS } from '../services/prayerEngine';
import type {
  AppCategory,
  CompletionMode,
  FamilyLinkRecord,
  LockStyle,
  MadhabId,
  PrayerKey,
  SalahLockEventRecord,
  SalahLockRuntimeState,
  ThemeMode,
  UserProfile,
} from '../types/prayfirst';

interface ProfileViewProps {
  profile: UserProfile;
  firebaseUser: User | null;
  familyLinks: FamilyLinkRecord[];
  lockEvents?: SalahLockEventRecord[];
  salahLockState?: SalahLockRuntimeState;
  installedAppsResult?: InstalledAppsResult;
  appsLoading?: boolean;
  initialSection?: ProfileSection;
  onUpdateProfile: (updater: (prev: UserProfile) => UserProfile) => void;
  onRefreshHealth?: () => Promise<void>;
  onRefreshInstalledApps?: () => Promise<unknown> | void;
  onToggleAutoBlockNewApps?: (enabled: boolean) => void;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onCreateFamilyLink: (childUid: string, childLabel: string) => Promise<void>;
  onUpdateFamilyLinkStatus: (linkId: string, status: 'active' | 'revoked') => Promise<void>;
  onDeleteAllData: () => Promise<void>;
  onReopenOnboarding: () => void;
}

export type ProfileSection =
  | 'menu'
  | 'prayer'
  | 'lock'
  | 'apps'
  | 'android'
  | 'privacy'
  | 'appearance';

const APP_CATEGORIES: ('All' | AppCategory)[] = [
  'All',
  'Social',
  'Video',
  'Games',
  'Entertainment',
  'Browsers',
  'Other',
];

export const ProfileView: React.FC<ProfileViewProps> = memo(({
  profile,
  firebaseUser,
  lockEvents = [],
  salahLockState,
  installedAppsResult: controlledAppsResult,
  appsLoading: controlledAppsLoading = false,
  initialSection = 'menu',
  onUpdateProfile,
  onRefreshHealth,
  onRefreshInstalledApps,
  onToggleAutoBlockNewApps,
  onGoogleSignIn,
  onSignOut,
  onDeleteAllData,
  onReopenOnboarding,
}) => {
  const [section, setSection] = useState<ProfileSection>(initialSection);
  const [statusMessage, setStatusMessage] = useState('');
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState('');
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>(() =>
    inferCountryCodeFromLocation(profile.location),
  );
  const [citySearch, setCitySearch] = useState('');
  const [appCategory, setAppCategory] = useState<'All' | AppCategory>('All');
  const [appSearch, setAppSearch] = useState('');
  const [localAppsResult, setLocalAppsResult] = useState<InstalledAppsResult>(() =>
    getInitialInstalledAppsResult(androidBridge.isNativeAndroidRuntime()),
  );
  const [localAppsLoading, setLocalAppsLoading] = useState(
    () => !controlledAppsResult && androidBridge.isNativeAndroidRuntime(),
  );
  const [androidPerms, setAndroidPerms] = useState<AndroidPermissionStatus[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const installedAppsResult = controlledAppsResult ?? localAppsResult;
  const effectiveAppsLoading = controlledAppsResult ? controlledAppsLoading : localAppsLoading;

  const onRefreshHealthRef = useRef(onRefreshHealth);
  onRefreshHealthRef.current = onRefreshHealth;
  const onRefreshInstalledAppsRef = useRef(onRefreshInstalledApps);
  onRefreshInstalledAppsRef.current = onRefreshInstalledApps;
  const hasControlledAppsRef = useRef(Boolean(controlledAppsResult));
  hasControlledAppsRef.current = Boolean(controlledAppsResult);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setStatusMessage('');
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshAppsList = useCallback(async () => {
    if (onRefreshInstalledAppsRef.current) {
      await onRefreshInstalledAppsRef.current();
      return;
    }
    setLocalAppsLoading(true);
    try {
      const next = await loadUnifiedInstalledApps(androidBridge);
      setLocalAppsResult(next);
    } finally {
      setLocalAppsLoading(false);
    }
  }, []);

  const handleGoogleSignInClick = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    try {
      await onGoogleSignIn();
      showToast('Signed in with Google and synced to Firestore.');
    } catch (error) {
      const { message } = getReadableAuthErrorMessage(error);
      showToast(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    const refreshNativeLists = () => {
      void androidBridge.getPermissionStatuses().then(setAndroidPerms);
      if (!hasControlledAppsRef.current) {
        void refreshAppsList();
      } else if (section === 'apps' && onRefreshInstalledAppsRef.current) {
        void onRefreshInstalledAppsRef.current();
      }
    };

    refreshNativeLists();

    const handleResumeRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void androidBridge.getPermissionStatuses().then(setAndroidPerms);
      void refreshAppsList();
      if ((section === 'android' || section === 'apps') && onRefreshHealthRef.current) {
        void onRefreshHealthRef.current();
      }
    };

    window.addEventListener('focus', handleResumeRefresh);
    document.addEventListener('visibilitychange', handleResumeRefresh);
    return () => {
      window.removeEventListener('focus', handleResumeRefresh);
      document.removeEventListener('visibilitychange', handleResumeRefresh);
    };
  }, [section, refreshAppsList]);

  const handleDetectLocation = async () => {
    setLocLoading(true);
    setLocError('');
    try {
      const detected = await requestCurrentLocation();
      if (detected.countryCode) {
        setSelectedCountryCode(detected.countryCode);
      }
      onUpdateProfile((prev) => ({ ...prev, location: detected }));
      showToast(`Location updated: ${detected.label}`);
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

  const handleRequestAndroidPerm = async (key: AndroidPermissionKey) => {
    const res = await androidBridge.requestAndroidPermission(key);
    const updated = await androidBridge.getPermissionStatuses();
    setAndroidPerms(updated);
    if (onRefreshHealth) await onRefreshHealth();
    showToast(res.message);
  };

  const handleSetUpProtection = async () => {
    const latestPerms = await androidBridge.getPermissionStatuses();
    setAndroidPerms(latestPerms);
    const missing = latestPerms.filter((p) => p.requiredForBlocking && !p.granted);
    if (missing.length > 0) {
      const res = await androidBridge.requestAndroidPermission(missing[0].key);
      const updated = await androidBridge.getPermissionStatuses();
      setAndroidPerms(updated);
      if (onRefreshHealth) await onRefreshHealth();
      showToast(res.message);
      return;
    }

    if (androidBridge.isNativeAndroidRuntime()) {
      const restarted = await androidBridge.restartProtectionService();
      if (onRefreshHealth) await onRefreshHealth();
      showToast(restarted.message);
    } else {
      if (onRefreshHealth) await onRefreshHealth();
      showToast(
        'Checklist verified. App-level blocking permissions apply in the Android app build.',
      );
    }
  };

  const toggleProtectedApp = (id: string) => {
    onUpdateProfile((prev) => {
      const exists = prev.protectedAppIds.includes(id);
      return {
        ...prev,
        protectedAppIds: exists
          ? prev.protectedAppIds.filter((x) => x !== id)
          : [...prev.protectedAppIds, id],
      };
    });
  };

  const methodName = useMemo(
    () =>
      CALCULATION_METHODS.find((m) => m.id === profile.prayerSettings.method)?.name ??
      'University of Islamic Sciences, Karachi',
    [profile.prayerSettings.method],
  );
  const locationParts = useMemo(
    () => extractLocationDisplayParts(profile.location),
    [profile.location],
  );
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
        limit: 30,
      }),
    [citySearch, selectedCountryCode],
  );
  const lockEnabled = profile.lockSettings.enabled !== false;
  const autoBlockNewApps = profile.lockSettings.autoBlockNewApps === true;
  const protectedAppSet = useMemo(
    () => new Set(profile.protectedAppIds),
    [profile.protectedAppIds],
  );

  const handleToggleAutoBlock = (next: boolean) => {
    if (onToggleAutoBlockNewApps) {
      onToggleAutoBlockNewApps(next);
      return;
    }
    saveLocalAutoBlockNewApps(next);
    androidBridge.setAutoBlockNewApps(next);
    onUpdateProfile((prev) => ({
      ...prev,
      lockSettings: {
        ...prev.lockSettings,
        autoBlockNewApps: next,
      },
    }));
  };

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return installedAppsResult.apps.filter((app) => {
      if (appCategory !== 'All' && app.category !== appCategory) return false;
      if (q.length === 0) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q)
      );
    });
  }, [installedAppsResult.apps, appCategory, appSearch]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          {section !== 'menu' && (
            <button
              type="button"
              onClick={() => setSection('menu')}
              className="text-xs font-medium text-[#1B4D3E] dark:text-[#2E7D63] mb-1"
            >
              ← Back to Profile
            </button>
          )}
          <h1 className="text-2xl font-semibold tracking-tight">
            {section === 'menu' && 'Profile & Settings'}
            {section === 'prayer' && 'Prayer Settings'}
            {section === 'lock' && 'Salah Lock'}
            {section === 'apps' && 'Apps to restrict'}
            {section === 'android' && 'Set Up Salah Lock'}
            {section === 'privacy' && 'Privacy & Data'}
            {section === 'appearance' && 'Appearance & Language'}
          </h1>
          {section === 'lock' && (
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] mt-0.5">
              Protect your prayer time from distractions.
            </p>
          )}
          {section === 'android' && (
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] mt-0.5">
              PrayFirst needs permission to protect selected apps during your prayer times.
            </p>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-[#1B4D3E]/30 dark:border-[#2E7D63]/40 bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/15 px-4 py-3 text-xs font-medium">
          {statusMessage}
        </div>
      )}

      {section === 'menu' && (
        <div className="space-y-5">
          {/* Account Card */}
          <section className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {firebaseUser?.photoURL ? (
                  <img
                    src={firebaseUser.photoURL}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 flex items-center justify-center text-base font-semibold text-[#1B4D3E] dark:text-[#2E7D63] shrink-0">
                    {(profile.displayName || 'P').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-base font-semibold truncate">{profile.displayName}</p>
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] truncate">
                    {firebaseUser
                      ? firebaseUser.email || 'Synced with Firebase'
                      : 'Local exploration mode · Not signed in'}
                  </p>
                </div>
              </div>

              {firebaseUser ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onSignOut();
                    showToast('Signed out. Local cache remains available.');
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-1.5 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => {
                    void handleGoogleSignInClick();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] disabled:opacity-60 dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>

            <div className="pt-3 border-t border-[#E5E4DE] dark:border-[#2A2E2A]">
              <label htmlFor="profile-name" className="block text-xs text-[#5B5E58] dark:text-[#A0A49C] mb-1.5">
                Display name
              </label>
              <input
                id="profile-name"
                type="text"
                maxLength={80}
                value={profile.displayName}
                onChange={(e) =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    displayName: e.target.value,
                  }))
                }
                className="w-full min-h-[42px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3.5 text-sm"
              />
            </div>
          </section>

          {/* Settings Navigation Rows */}
          <section className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            {(
              [
                {
                  id: 'prayer',
                  icon: MapPin,
                  title: 'Prayer & Location',
                  subtitle: `${methodName} · ${profile.location.label}`,
                },
                {
                  id: 'lock',
                  icon: Lock,
                  title: 'Salah Lock',
                  subtitle: lockEnabled
                    ? `Enabled · ${profile.lockSettings.lockStyle} mode · ${profile.lockSettings.completionMode}`
                    : 'Off · Protect your prayer time from distractions.',
                },
                {
                  id: 'apps',
                  icon: Smartphone,
                  title: 'Apps to restrict',
                  subtitle: `${profile.protectedAppIds.length} selected`,
                },
                {
                  id: 'android',
                  icon: Shield,
                  title: 'Set Up Salah Lock',
                  subtitle: androidBridge.isNativeAndroidRuntime()
                    ? 'Android protection setup & permissions'
                    : 'Browser preview · Protection setup checklist',
                },
                {
                  id: 'appearance',
                  icon: Globe,
                  title: 'Appearance & Language',
                  subtitle: `Theme: ${profile.theme} · Language: ${profile.language.toUpperCase()}`,
                },
                {
                  id: 'privacy',
                  icon: Bell,
                  title: 'Privacy & Data Controls',
                  subtitle: 'Location, camera, photo deletion, data removal',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className="w-full min-h-[62px] px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Icon className="w-5 h-5 text-[#1B4D3E] dark:text-[#2E7D63] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{item.title}</p>
                      <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] shrink-0" />
                </button>
              );
            })}
          </section>
        </div>
      )}

      {section === 'prayer' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">GPS Location</h2>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Accurate local prayer timings from your geographical coordinates
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={locLoading}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {locLoading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MapPin className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {locLoading ? 'Detecting GPS...' : 'Use My GPS Location'}
                  </span>
                </button>
                {locationParts.isGpsDetected && !locLoading && (
                  <button
                    type="button"
                    onClick={handleDetectLocation}
                    aria-label="Refresh Location"
                    className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh Location</span>
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#111311] border border-[#E5E4DE] dark:border-[#2A2E2A] p-3.5 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[11px] text-[#5B5E58] dark:text-[#A0A49C]">City</p>
                <p className="font-semibold text-[#1C1D1B] dark:text-[#F2F2EE] mt-0.5">
                  {locationParts.cityName}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#5B5E58] dark:text-[#A0A49C]">Area</p>
                <p className="font-semibold text-[#1C1D1B] dark:text-[#F2F2EE] mt-0.5">
                  {locationParts.areaName || 'Not specified'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#5B5E58] dark:text-[#A0A49C]">Location</p>
                <p className="font-medium text-[#1B4D3E] dark:text-[#2E7D63] mt-0.5">
                  {locationParts.isGpsDetected ? 'GPS detected' : 'Manual selection'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#5B5E58] dark:text-[#A0A49C]">Timezone</p>
                <p className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE] mt-0.5 tabular-nums">
                  {profile.location.timezone} (Automatic)
                </p>
              </div>
              <div className="col-span-2 pt-1 border-t border-[#E5E4DE]/70 dark:border-[#2A2E2A]/70 text-[11px] text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                Coordinates: {profile.location.latitude.toFixed(4)}, {profile.location.longitude.toFixed(4)}
              </div>
            </div>

            {locError && (
              <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                {locError}
              </p>
            )}

            <div className="space-y-3 pt-1">
              <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                Manual city fallback
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  aria-label="Country"
                  value={selectedCountryCode}
                  onChange={(e) => {
                    setSelectedCountryCode(e.target.value);
                    setCitySearch('');
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3 text-xs"
                >
                  {allCountries.map((country) => (
                    <option key={country.isoCode} value={country.isoCode}>
                      {country.name} ({country.isoCode})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={citySearch}
                  onChange={(e) => setCitySearch(e.target.value)}
                  placeholder={
                    selectedCountry
                      ? `Search city in ${selectedCountry.name} or worldwide`
                      : 'Search any city...'
                  }
                  aria-label="Search city"
                  className="w-full min-h-[42px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3 text-xs"
                />
              </div>
              <div className="max-h-40 overflow-y-auto rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
                {filteredCities.length === 0 ? (
                  <p className="px-3.5 py-2.5 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                    No matching cities found.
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
                          setLocError('');
                          onUpdateProfile((prev) => ({
                            ...prev,
                            location: cityOptionToLocationConfig(city),
                          }));
                          showToast(`Location updated: ${city.label}`);
                        }}
                        className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                      >
                        <span>{city.label}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#2E7D63]" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Calculation Method &amp; Asr Method</h2>
              <span className="text-[11px] text-[#5B5E58] dark:text-[#A0A49C]">
                Timezone: Automatic
              </span>
            </div>
            <select
              aria-label="Calculation method"
              value={profile.prayerSettings.method}
              onChange={(e) =>
                onUpdateProfile((prev) => ({
                  ...prev,
                  prayerSettings: {
                    ...prev.prayerSettings,
                    method: e.target.value as UserProfile['prayerSettings']['method'],
                  },
                }))
              }
              className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3 text-sm"
            >
              {CALCULATION_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.region})
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-3">
              {(['shafi', 'hanafi'] as MadhabId[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      prayerSettings: { ...prev.prayerSettings, madhab: m },
                    }))
                  }
                  className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                    profile.prayerSettings.madhab === m
                      ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {m === 'shafi' ? 'Standard (Shafi)' : 'Hanafi'}
                </button>
              ))}
            </div>

            <div className="pt-2 space-y-2">
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Manual minute adjustments
              </p>
              <div className="grid grid-cols-5 gap-2">
                {(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as PrayerKey[]).map((k) => (
                  <div key={k} className="space-y-1 text-center">
                    <span className="block text-[11px] capitalize text-[#5B5E58] dark:text-[#A0A49C]">
                      {k}
                    </span>
                    <input
                      type="number"
                      min={-60}
                      max={60}
                      value={profile.prayerSettings.adjustments[k]}
                      onChange={(e) => {
                        const val = Math.max(-60, Math.min(60, Number(e.target.value) || 0));
                        onUpdateProfile((prev) => ({
                          ...prev,
                          prayerSettings: {
                            ...prev.prayerSettings,
                            adjustments: { ...prev.prayerSettings.adjustments, [k]: val },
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

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Notifications</h2>
              <button
                type="button"
                onClick={async () => {
                  const res = await requestNotificationPermission();
                  showToast(
                    res === 'granted'
                      ? 'Notifications enabled.'
                      : 'You can enable notifications in Settings.',
                  );
                }}
                className="text-xs font-medium text-[#1B4D3E] dark:text-[#2E7D63]"
              >
                Request Permission
              </button>
            </div>
            <label className="flex items-center justify-between min-h-[44px] text-xs">
              <span>Prayer approaching reminder (minutes before)</span>
              <input
                type="number"
                min={0}
                max={60}
                value={profile.prayerSettings.notifyBeforeMinutes}
                onChange={(e) =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    prayerSettings: {
                      ...prev.prayerSettings,
                      notifyBeforeMinutes: Math.max(0, Math.min(60, Number(e.target.value) || 0)),
                    },
                  }))
                }
                className="w-16 min-h-[38px] rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] text-center tabular-nums"
              />
            </label>
            {(
              [
                { key: 'notifyAtStart', label: 'Notify when Salah begins' },
                { key: 'notifyLockActive', label: 'Notify when Salah Lock activates' },
                { key: 'notifyLockEnding', label: 'Notify when Salah Lock is ending' },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex items-center justify-between min-h-[44px] text-xs">
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={profile.prayerSettings[item.key]}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      prayerSettings: { ...prev.prayerSettings, [item.key]: e.target.checked },
                    }))
                  }
                  className="w-4 h-4 accent-[#1B4D3E]"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {section === 'apps' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold tabular-nums">
                {profile.protectedAppIds.length} selected
              </p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                {installedAppsResult.sourceLabel} ({installedAppsResult.apps.length})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshAppsList()}
                aria-label="Refresh installed apps"
                className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-1.5 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${effectiveAppsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('lock')}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium"
              >
                Done
              </button>
            </div>
          </div>

          {installedAppsResult.isDemoCatalog && (
            <div className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              Browser preview uses a demo/test app list so you can configure Salah Lock. On Android devices, PrayFirst loads your actual installed apps.
            </div>
          )}

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 flex items-center justify-between gap-4">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-semibold">Automatically Block Newly Installed Apps</p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Automatically add newly installed apps to your protected list for Salah Lock and Focus Mode. System apps and PrayFirst remain excluded.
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

          <div className="relative">
            <Search className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={appSearch}
              onChange={(e) => setAppSearch(e.target.value)}
              placeholder="Search apps"
              aria-label="Search apps"
              className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] pl-10 pr-3.5 text-sm"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {APP_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setAppCategory(cat)}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                  appCategory === cat
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'bg-[#F3F2EE] dark:bg-[#212521] text-[#5B5E58] dark:text-[#A0A49C]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            {effectiveAppsLoading && installedAppsResult.apps.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Scanning installed apps on your device...
              </div>
            ) : installedAppsResult.discoveryFailed ? (
              <div role="alert" className="p-6 text-center space-y-3">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Unable to load installed apps</span>
                </div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  {installedAppsResult.errorMessage ||
                    'PrayFirst could not read your installed Android apps. Tap Retry to scan again.'}
                </p>
                <button
                  type="button"
                  onClick={() => void refreshAppsList()}
                  className="min-h-[40px] px-4 rounded-xl bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : filteredApps.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                {installedAppsResult.apps.length === 0
                  ? 'No launchable installed apps detected on this device yet. Tap Refresh to scan again.'
                  : appSearch.trim().length > 0
                    ? `No apps match "${appSearch}".`
                    : `No installed apps in ${appCategory}.`}
              </div>
            ) : (
              filteredApps.map((app) => {
                const selected = protectedAppSet.has(app.id);
                return (
                  <button
                    key={app.id}
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    onClick={() => toggleProtectedApp(app.id)}
                    className="pf-list-item w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AppIconBadge name={app.name} iconRef={app.iconRef} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{app.name}</p>
                        <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] truncate">
                          {installedAppsResult.isDemoCatalog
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
        </div>
      )}

      {section === 'lock' && (
        <div className="space-y-5">
          {/* Enable Salah Lock + Apps to restrict */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">Enable Salah Lock</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Pause selected apps automatically when each daily prayer begins
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={lockEnabled}
                onClick={() =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    lockSettings: {
                      ...prev.lockSettings,
                      enabled: !(prev.lockSettings.enabled !== false),
                    },
                  }))
                }
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium shrink-0 transition-colors ${
                  lockEnabled
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'border border-[#E5E4DE] dark:border-[#2A2E2A] text-[#5B5E58] dark:text-[#A0A49C]'
                }`}
              >
                {lockEnabled ? 'Enabled' : 'Off'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSection('apps')}
              className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
            >
              <div>
                <p className="text-sm font-semibold">Apps to restrict</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  {profile.protectedAppIds.length > 0
                    ? `${profile.protectedAppIds.length} distracting app${profile.protectedAppIds.length === 1 ? '' : 's'} selected`
                    : 'Choose distracting apps to pause during prayer'}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] shrink-0" />
            </button>

            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">Automatically Block Newly Installed Apps</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Automatically protect new eligible apps installed later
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

            <button
              type="button"
              onClick={() => setSection('android')}
              className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
            >
              <div>
                <p className="text-sm font-semibold">Protection setup &amp; status</p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  {salahLockState?.needsAttention
                    ? 'Salah Lock needs attention'
                    : 'Review readiness checklist and Android permissions'}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] shrink-0" />
            </button>
          </div>

          {/* Lock Behavior & Completion Method */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <h2 className="text-sm font-semibold">Lock behavior</h2>
            <div className="grid grid-cols-3 gap-2.5">
              {(['gentle', 'standard', 'strict'] as LockStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      lockSettings: { ...prev.lockSettings, lockStyle: st },
                    }))
                  }
                  className={`min-h-[44px] rounded-xl border text-xs font-medium capitalize ${
                    profile.lockSettings.lockStyle === st
                      ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <h2 className="text-sm font-semibold pt-2">Completion method</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'honor', label: 'Honor System' },
                  { id: 'janamaz', label: 'Janamaz Verification' },
                  { id: 'accountability', label: 'Accountability' },
                ] as { id: CompletionMode; label: string }[]
              ).map((cm) => (
                <button
                  key={cm.id}
                  type="button"
                  onClick={() =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      lockSettings: { ...prev.lockSettings, completionMode: cm.id },
                    }))
                  }
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                    profile.lockSettings.completionMode === cm.id
                      ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {cm.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              {profile.lockSettings.completionMode === 'honor' &&
                'Honor System: Confirm "I Prayed" to mark your prayer completed and unlock.'}
              {profile.lockSettings.completionMode === 'janamaz' &&
                'Janamaz Verification: Optional on-device camera visual readiness check. Photos stay local and do not verify prayer validity.'}
              {profile.lockSettings.completionMode === 'accountability' &&
                'Accountability: Requires an explicit written confirmation step before unlocking.'}
            </p>

            <label className="flex items-center justify-between min-h-[44px] text-xs pt-2">
              <span>Grace period before lock (minutes)</span>
              <input
                type="number"
                min={0}
                max={15}
                value={profile.lockSettings.gracePeriodMinutes}
                onChange={(e) =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    lockSettings: {
                      ...prev.lockSettings,
                      gracePeriodMinutes: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                    },
                  }))
                }
                className="w-16 min-h-[38px] rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] text-center tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between min-h-[44px] text-xs">
              <span>Respectful reminders (Strict Mode)</span>
              <input
                type="checkbox"
                checked={profile.lockSettings.antiBypassWarnings}
                onChange={(e) =>
                  onUpdateProfile((prev) => ({
                    ...prev,
                    lockSettings: {
                      ...prev.lockSettings,
                      antiBypassWarnings: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-[#1B4D3E]"
              />
            </label>
          </div>

          {/* Lock duration */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <h2 className="text-sm font-semibold">Lock duration (minutes per prayer)</h2>
            <div className="grid grid-cols-5 gap-2">
              {(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as PrayerKey[]).map((k) => (
                <div key={k} className="space-y-1 text-center">
                  <span className="block text-[11px] capitalize text-[#5B5E58] dark:text-[#A0A49C]">
                    {k}
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={profile.lockSettings.durations[k]}
                    onChange={(e) => {
                      const val = Math.max(5, Math.min(90, Number(e.target.value) || 5));
                      onUpdateProfile((prev) => ({
                        ...prev,
                        lockSettings: {
                          ...prev.lockSettings,
                          durations: { ...prev.lockSettings.durations, [k]: val },
                        },
                      }));
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] text-center text-xs tabular-nums"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Recent Salah Lock History */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />
                <h2 className="text-sm font-semibold">Salah Lock History</h2>
              </div>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                {lockEvents.length} recorded
              </span>
            </div>
            {lockEvents.length === 0 ? (
              <p className="p-5 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Salah Lock sessions appear here when a prayer window begins or is completed.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
                {lockEvents.slice(0, 10).map((ev) => (
                  <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold">
                        {ev.prayerName} · {ev.dateKey}
                      </p>
                      <p className="text-[#5B5E58] dark:text-[#A0A49C]">
                        {ev.durationMinutes} min ·{' '}
                        {ev.completed ? `Unlocked via ${ev.completionMethod}` : ev.status}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-medium capitalize ${
                        ev.completed
                          ? 'bg-[#1B4D3E]/10 text-[#1B4D3E] dark:bg-[#2E7D63]/20 dark:text-[#9FD8C3]'
                          : 'bg-[#F3F2EE] dark:bg-[#212521] text-[#5B5E58] dark:text-[#A0A49C]'
                      }`}
                    >
                      {ev.completed ? 'Completed' : ev.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'android' && (
        <div className="space-y-4">
          {salahLockState?.needsAttention && salahLockState.attentionIssues.length > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Salah Lock needs attention</span>
              </div>
              {salahLockState.attentionIssues.map((issue) => (
                <p key={issue.code} className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  {issue.title}: {issue.description}
                </p>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold">Protection readiness</h2>
              <div className="divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
                {(salahLockState?.setupChecklist ?? []).map((item) => (
                  <div key={item.id} className="py-3 flex items-start gap-3">
                    {item.ready ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63] shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">{item.label}</p>
                      <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSetUpProtection}
              className="w-full min-h-[46px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium transition-colors"
            >
              Set Up Protection
            </button>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            {androidPerms.map((perm) => (
              <div key={perm.key} className="p-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-medium">{perm.label}</p>
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">{perm.purpose}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRequestAndroidPerm(perm.key)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-medium shrink-0 ${
                    perm.granted
                      ? 'bg-[#1B4D3E]/10 text-[#1B4D3E] dark:bg-[#2E7D63]/20 dark:text-[#9FD8C3]'
                      : 'border border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {perm.granted ? 'Granted' : 'Allow'}
                </button>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#F3F2EE]/70 dark:bg-[#212521]/70 p-4 text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
            Some Android devices pause background protection to save battery. If Salah Lock stops reliably triggering between prayers, you can optionally exclude PrayFirst from battery optimization in Android settings. PrayFirst never bypasses system controls silently.
          </div>
        </div>
      )}

      {section === 'appearance' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <h2 className="text-sm font-semibold">Theme</h2>
            <div className="grid grid-cols-3 gap-2.5">
              {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateProfile((prev) => ({ ...prev, theme: t }))}
                  className={`min-h-[44px] rounded-xl border text-xs font-medium capitalize ${
                    profile.theme === t
                      ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <h2 className="text-sm font-semibold">Language Architecture</h2>
            <select
              aria-label="Select language"
              value={profile.language}
              onChange={(e) => onUpdateProfile((prev) => ({ ...prev, language: e.target.value }))}
              className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3 text-sm"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} — {lang.nativeLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {section === 'privacy' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3 text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
            <p className="text-sm font-semibold text-[#1C1D1B] dark:text-[#F2F2EE]">
              Privacy Commitments
            </p>
            <p>
              Location coordinates are used solely to compute local prayer times and Qibla direction. Janamaz Verification runs locally in memory and discards captured images immediately without uploading.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <button
              type="button"
              onClick={onReopenOnboarding}
              className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium"
            >
              Run Setup Walkthrough Again
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full min-h-[44px] rounded-xl border border-red-500/40 text-red-700 dark:text-red-400 text-xs font-medium flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Saved Data &amp; Reset App</span>
              </button>
            ) : (
              <div className="rounded-xl bg-red-500/10 p-4 space-y-3">
                <p className="text-xs text-red-800 dark:text-red-300">
                  This removes your saved preferences, Salah history, and focus logs from this device and your signed-in Firestore account.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteAllData();
                      setConfirmDelete(false);
                    }}
                    className="min-h-[40px] rounded-lg bg-red-700 text-white text-xs font-medium"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
});
