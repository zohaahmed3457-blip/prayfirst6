import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, Clock, Compass, Home, Moon, Shield, Sun, User as UserIcon } from 'lucide-react';
import { DevPrayerTimeTester } from './components/DevPrayerTimeTester';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FocusView } from './components/FocusView';
import { HomeView } from './components/HomeView';
import { PendingPrayerDecisionModal } from './components/PendingPrayerDecisionModal';
import { ProfileView, type ProfileSection } from './components/ProfileView';
import { QuranView } from './components/QuranView';
import { SalahLockModal } from './components/SalahLockModal';
import { SalahView } from './components/SalahView';
import { signInWithGoogle, signOutAccount, subscribeToAuth } from './services/authService';
import { testConnection } from './services/firebase';
import {
  applyMissedFlagsToHistoryMap,
  clearAllLocalCache,
  createDefaultProfile,
  createDefaultQuranProgress,
  createEmptyPrayerHistoryDay,
  createFamilyLinkCloud,
  createFocusSessionCloud,
  createLockEventCloud,
  deleteAllCloudUserData,
  finishFocusSessionCloud,
  finishLockEventCloud,
  loadLocalFocusSessions,
  loadLocalHistory,
  loadLocalLockEvents,
  loadLocalMissedPrayers,
  loadLocalPendingPrayerLocks,
  loadLocalProfile,
  loadLocalQuranProgress,
  saveLocalFocusSessions,
  saveLocalHistory,
  saveLocalLockEvents,
  saveLocalPendingPrayerLocks,
  saveLocalProfile,
  saveLocalQuranProgress,
  saveLocalAutoBlockNewApps,
  savePrayerHistoryDayCloud,
  saveQuranProgressCloud,
  saveUserProfileCloud,
  setLocalPrayerMissedStatus,
  subscribeFamilyLinks,
  subscribeFocusSessions,
  subscribeLockEvents,
  subscribePrayerHistory,
  subscribeQuranProgress,
  subscribeUserProfile,
  updateFamilyLinkStatusCloud,
} from './services/firestoreService';
import { appClock, isSimulatorFeatureEnabled } from './services/clockService';
import {
  detectBrowserTimezone,
  GLOBAL_CITY_PRESETS,
  resolveTimezoneForCoordinates,
} from './services/locationPresets';
import {
  getFocusExpirationMs,
  loadFocusPreferences,
  reconcileFocusSessionsState,
  saveFocusPreferences,
  validateFocusDuration,
} from './services/focusModeEngine';
import {
  androidBridge,
  getInitialInstalledAppsResult,
  loadUnifiedInstalledApps,
  reconcileAutoBlockCatalogDiff,
  resolveInstalledAppsResult,
  subscribeInstalledAppsChanged,
  subscribeNativeFocusEvent,
  subscribeNativePrayerCompleted,
  type InstalledAppsResult,
  type NativePendingCompletionEvent,
  type NativePendingFocusEvent,
  type ProtectionHealthSnapshot,
} from './services/nativeAndroidBridge';
import { CALM_NOTIFICATION_COPY, sendCalmLocalNotification } from './services/notificationService';
import { computeDailySchedule } from './services/prayerEngine';
import {
  createDefaultHealthSnapshot,
  evaluateSalahLockState,
  getOverduePendingPrayerLocks,
  syncPendingPrayerLockQueue,
} from './services/salahLockEngine';
import type {
  CompletionMode,
  ComputedPrayerSlot,
  FamilyLinkRecord,
  FocusCategory,
  FocusSessionRecord,
  MainTab,
  PendingPrayerLockRecord,
  PrayerHistoryDay,
  PrayerKey,
  QuranProgressState,
  SalahLockAttentionIssue,
  SalahLockEventRecord,
  UserProfile,
} from './types/prayfirst';

const OnboardingFlow = lazy(() =>
  import('./components/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow })),
);

const IDLE_FOCUS_DATE = new Date(0);

const NAV_ITEMS: { id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'salah', label: 'Salah', icon: Compass },
  { id: 'quran', label: 'Quran', icon: BookOpen },
  { id: 'focus', label: 'Focus', icon: Clock },
  { id: 'profile', label: 'Profile', icon: UserIcon },
];

function arePendingLocksEqual(a: PendingPrayerLockRecord[], b: PendingPrayerLockRecord[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.prayerKey !== y.prayerKey ||
      x.dateKey !== y.dateKey ||
      x.lockEndTimeIso !== y.lockEndTimeIso ||
      x.activatedAtIso !== y.activatedAtIso ||
      x.state !== y.state ||
      x.simulated !== y.simulated
    ) {
      return false;
    }
  }
  return true;
}

function normalizeProfileLocation(raw: UserProfile): UserProfile {
  if (raw.location.mode === 'auto') {
    const coordTz = resolveTimezoneForCoordinates(
      raw.location.latitude,
      raw.location.longitude,
      detectBrowserTimezone(),
    );
    if (coordTz && coordTz !== raw.location.timezone) {
      return { ...raw, location: { ...raw.location, timezone: coordTz } };
    }
    return raw;
  }
  const preset = GLOBAL_CITY_PRESETS.find((c) => c.label === raw.location.label);
  if (preset && preset.timezone !== raw.location.timezone) {
    return { ...raw, location: { ...raw.location, timezone: preset.timezone } };
  }
  return raw;
}

const LOCAL_LAST_ALIVE_KEY = 'prayfirst_last_alive_ms_v1';

function readInitialLastAliveMs(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LOCAL_LAST_ALIVE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastAliveMs(ms: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCAL_LAST_ALIVE_KEY, String(Math.round(ms)));
  } catch {
    // Ignore storage quota errors
  }
}

function PrayFirstShell() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(() =>
    normalizeProfileLocation(loadLocalProfile() ?? createDefaultProfile()),
  );
  const [hasCloudProfile, setHasCloudProfile] = useState(false);
  const [missedPrayersMap, setMissedPrayersMap] = useState<Record<string, string>>(
    () => loadLocalMissedPrayers(),
  );
  const [lockEvents, setLockEvents] = useState<SalahLockEventRecord[]>(
    () => loadLocalLockEvents(),
  );
  const [historyMap, setHistoryMap] = useState<Record<string, PrayerHistoryDay>>(() =>
    applyMissedFlagsToHistoryMap(
      loadLocalHistory(),
      loadLocalMissedPrayers(),
      loadLocalLockEvents(),
    ),
  );
  const [focusSessions, setFocusSessions] = useState<FocusSessionRecord[]>(
    () => loadLocalFocusSessions(),
  );
  const [pendingPrayerLocks, setPendingPrayerLocks] = useState<PendingPrayerLockRecord[]>(
    () => loadLocalPendingPrayerLocks(),
  );
  const [quranProgress, setQuranProgress] = useState<QuranProgressState>(
    () => loadLocalQuranProgress() ?? createDefaultQuranProgress(),
  );
  const [familyLinks, setFamilyLinks] = useState<FamilyLinkRecord[]>([]);
  const [installedAppsResult, setInstalledAppsResult] = useState<InstalledAppsResult>(() =>
    getInitialInstalledAppsResult(androidBridge.isNativeAndroidRuntime()),
  );
  const [appsLoading, setAppsLoading] = useState<boolean>(() =>
    androidBridge.isNativeAndroidRuntime(),
  );
  const [deviceTimeJumpDetected, setDeviceTimeJumpDetected] = useState(false);
  const [protectionHealth, setProtectionHealth] = useState<ProtectionHealthSnapshot>(() =>
    createDefaultHealthSnapshot(androidBridge.isNativeAndroidRuntime()),
  );

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [profileSection, setProfileSection] = useState<ProfileSection>('menu');
  const clockVersion = useSyncExternalStore(
    appClock.subscribe,
    appClock.getVersion,
    appClock.getVersion,
  );
  const clockMode = appClock.getMode();
  const [now, setNow] = useState<Date>(() => appClock.now());
  const prevClockVersionRef = useRef(clockVersion);
  const lastRealTickMsRef = useRef<number | null>(clockMode === 'real' ? Date.now() : null);
  const initialLastAliveRef = useRef<number | null>(
    clockMode === 'real' ? readInitialLastAliveMs() : null,
  );
  const effectiveNow =
    clockVersion !== prevClockVersionRef.current ? appClock.now() : now;
  const [devTesterOpen, setDevTesterOpen] = useState(false);
  const [focusError, setFocusError] = useState<string | null>(null);
  const [focusPrefs] = useState(() => loadFocusPreferences(profile.protectedAppIds));
  const [realNow, setRealNow] = useState<Date>(() => new Date());
  const [lockModalState, setLockModalState] = useState<{
    slot: ComputedPrayerSlot;
    isPreview: boolean;
  } | null>(null);

  const notifiedEventsRef = useRef<Set<string>>(new Set());
  const knownInstalledIdsRef = useRef<string[] | null>(null);
  const decisionInFlightRef = useRef<Map<string, number>>(new Map());
  const lastAliveWriteMsRef = useRef<number>(0);
  const cloudProfileSyncTimerRef = useRef<number | null>(null);
  const pendingCloudProfileRef = useRef<{
    uid: string;
    profile: UserProfile;
    isInitial: boolean;
  } | null>(null);
  const profileRef = useRef<UserProfile>(profile);
  const historyMapRef = useRef<Record<string, PrayerHistoryDay>>(historyMap);
  const missedPrayersRef = useRef<Record<string, string>>(missedPrayersMap);
  const lockEventsRef = useRef<SalahLockEventRecord[]>(lockEvents);
  const pendingPrayerLocksRef = useRef<PendingPrayerLockRecord[]>(pendingPrayerLocks);
  const focusSessionsRef = useRef<FocusSessionRecord[]>(focusSessions);
  const firebaseUserRef = useRef<User | null>(firebaseUser);
  const hasCloudProfileRef = useRef<boolean>(hasCloudProfile);
  const deviceTimeJumpDetectedRef = useRef<boolean>(deviceTimeJumpDetected);
  const effectiveNowRef = useRef<Date>(effectiveNow);
  const syncFocusStateWithNativeRef = useRef<
    (incomingEvents?: NativePendingFocusEvent[]) => Promise<void>
  >(async () => {});
  profileRef.current = profile;
  historyMapRef.current = historyMap;
  missedPrayersRef.current = missedPrayersMap;
  lockEventsRef.current = lockEvents;
  pendingPrayerLocksRef.current = pendingPrayerLocks;
  focusSessionsRef.current = focusSessions;
  firebaseUserRef.current = firebaseUser;
  hasCloudProfileRef.current = hasCloudProfile;
  deviceTimeJumpDetectedRef.current = deviceTimeJumpDetected;
  effectiveNowRef.current = effectiveNow;

  const flushPendingCloudProfile = useCallback(() => {
    if (cloudProfileSyncTimerRef.current !== null) {
      window.clearTimeout(cloudProfileSyncTimerRef.current);
      cloudProfileSyncTimerRef.current = null;
    }
    const pending = pendingCloudProfileRef.current;
    if (pending) {
      pendingCloudProfileRef.current = null;
      saveUserProfileCloud(pending.uid, pending.profile, pending.isInitial).catch(() => {});
    }
  }, []);

  const scheduleCloudProfileSave = useCallback(
    (uid: string, nextProfile: UserProfile, isInitial: boolean, immediate = false) => {
      if (immediate) {
        if (cloudProfileSyncTimerRef.current !== null) {
          window.clearTimeout(cloudProfileSyncTimerRef.current);
          cloudProfileSyncTimerRef.current = null;
        }
        pendingCloudProfileRef.current = null;
        saveUserProfileCloud(uid, nextProfile, isInitial).catch(() => {});
        return;
      }
      pendingCloudProfileRef.current = { uid, profile: nextProfile, isInitial };
      if (cloudProfileSyncTimerRef.current !== null) {
        window.clearTimeout(cloudProfileSyncTimerRef.current);
      }
      cloudProfileSyncTimerRef.current = window.setTimeout(() => {
        flushPendingCloudProfile();
      }, 450);
    },
    [flushPendingCloudProfile],
  );

  const handleToggleAutoBlockNewApps = useCallback((enabled: boolean) => {
    saveLocalAutoBlockNewApps(enabled);
    androidBridge.setAutoBlockNewApps(enabled);
    setProfile((prev) => {
      const updated: UserProfile = {
        ...prev,
        lockSettings: {
          ...prev.lockSettings,
          autoBlockNewApps: enabled,
        },
      };
      profileRef.current = updated;
      saveLocalProfile(updated);
      if (firebaseUserRef.current) {
        saveUserProfileCloud(
          firebaseUserRef.current.uid,
          updated,
          !hasCloudProfileRef.current,
        ).catch(() => {});
      }
      return updated;
    });
  }, []);

  const applyReconciledInstalledApps = (rawAppsResult: InstalledAppsResult): string[] => {
    const nativeRuntime = androidBridge.isNativeAndroidRuntime();
    const appsResult = resolveInstalledAppsResult(rawAppsResult, nativeRuntime);
    setInstalledAppsResult(appsResult);
    setAppsLoading(false);

    if (!nativeRuntime || appsResult.isDemoCatalog || appsResult.discoveryFailed) {
      return profileRef.current.protectedAppIds;
    }

    const currentProfile = profileRef.current;
    const hasLocalAutoBlockSetting =
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('prayfirst_auto_block_new_apps_v1') !== null;

    let effectiveAutoBlock = currentProfile.lockSettings.autoBlockNewApps === true;
    if (!hasLocalAutoBlockSetting && typeof appsResult.autoBlockNewApps === 'boolean') {
      effectiveAutoBlock = appsResult.autoBlockNewApps;
      saveLocalAutoBlockNewApps(effectiveAutoBlock);
      if (currentProfile.lockSettings.autoBlockNewApps !== effectiveAutoBlock) {
        setProfile((prev) => {
          const updated: UserProfile = {
            ...prev,
            lockSettings: {
              ...prev.lockSettings,
              autoBlockNewApps: effectiveAutoBlock,
            },
          };
          profileRef.current = updated;
          saveLocalProfile(updated);
          return updated;
        });
      }
    } else if (
      typeof appsResult.autoBlockNewApps === 'boolean' &&
      appsResult.autoBlockNewApps !== effectiveAutoBlock
    ) {
      androidBridge.setAutoBlockNewApps(effectiveAutoBlock);
    }

    const activeFocus = focusSessionsRef.current.find((s) => s.status === 'active') ?? null;
    const rec = reconcileAutoBlockCatalogDiff({
      installedAppsResult: appsResult,
      isNativeAndroid: nativeRuntime,
      autoBlockNewApps: effectiveAutoBlock,
      previousKnownAppIds: knownInstalledIdsRef.current,
      protectedAppIds: currentProfile.protectedAppIds,
      activeFocusBlockedAppIds: activeFocus ? activeFocus.blockedAppIds : null,
    });
    knownInstalledIdsRef.current = rec.nextKnownAppIds;

    if (rec.protectedChanged || rec.newlyAutoBlockedIds.length > 0 || rec.removedIds.length > 0) {
      setProfile((prev) => {
        const availableSet = new Set(appsResult.apps.map((a) => a.id));
        const removedLower = new Set(rec.removedIds.map((id) => id.toLowerCase()));
        const additions = prev.lockSettings.autoBlockNewApps ? rec.newlyAutoBlockedIds : [];
        const merged = Array.from(
          new Set([
            ...prev.protectedAppIds.filter(
              (id) => availableSet.has(id) && !removedLower.has(id.toLowerCase()),
            ),
            ...additions,
          ]),
        );
        if (
          merged.length === prev.protectedAppIds.length &&
          merged.every((id, idx) => id === prev.protectedAppIds[idx])
        ) {
          return prev;
        }
        const updated = { ...prev, protectedAppIds: merged };
        profileRef.current = updated;
        saveLocalProfile(updated);
        if (firebaseUserRef.current) {
          saveUserProfileCloud(
            firebaseUserRef.current.uid,
            updated,
            !hasCloudProfileRef.current,
          ).catch(() => {});
        }
        return updated;
      });
    }

    if (activeFocus && rec.focusChanged) {
      setFocusSessions((prev) => {
        const availableSet = new Set(appsResult.apps.map((a) => a.id));
        const removedLower = new Set(rec.removedIds.map((id) => id.toLowerCase()));
        let changed = false;
        const next = prev.map((s) => {
          if (s.status !== 'active') return s;
          const merged = Array.from(
            new Set([
              ...s.blockedAppIds.filter(
                (id) => availableSet.has(id) && !removedLower.has(id.toLowerCase()),
              ),
              ...(effectiveAutoBlock ? rec.newlyAutoBlockedIds : []),
            ]),
          );
          if (
            merged.length !== s.blockedAppIds.length ||
            merged.some((id, idx) => id !== s.blockedAppIds[idx])
          ) {
            changed = true;
            return { ...s, blockedAppIds: merged };
          }
          return s;
        });
        if (!changed) return prev;
        focusSessionsRef.current = next;
        saveLocalFocusSessions(next);
        return next;
      });
    }

    if (
      (appsResult.newlyAutoBlockedPackages && appsResult.newlyAutoBlockedPackages.length > 0) ||
      (appsResult.removedPackages && appsResult.removedPackages.length > 0)
    ) {
      androidBridge.acknowledgeInstalledAppsDiff();
    }

    return rec.updatedProtectedAppIds;
  };

  const applyReconciledInstalledAppsRef = useRef(applyReconciledInstalledApps);
  applyReconciledInstalledAppsRef.current = applyReconciledInstalledApps;

  const installedAppsResultRef = useRef(installedAppsResult);
  installedAppsResultRef.current = installedAppsResult;

  const refreshInstalledAppsInFlightRef = useRef<Promise<InstalledAppsResult> | null>(null);

  const refreshInstalledApps = useCallback(async (): Promise<InstalledAppsResult> => {
    if (refreshInstalledAppsInFlightRef.current) {
      return refreshInstalledAppsInFlightRef.current;
    }
    const run = (async (): Promise<InstalledAppsResult> => {
      if (androidBridge.isNativeAndroidRuntime()) {
        setAppsLoading(true);
      }
      try {
        const appsResult = await loadUnifiedInstalledApps(androidBridge);
        applyReconciledInstalledAppsRef.current(appsResult);
        return appsResult;
      } catch {
        setAppsLoading(false);
        return installedAppsResultRef.current;
      } finally {
        refreshInstalledAppsInFlightRef.current = null;
      }
    })();
    refreshInstalledAppsInFlightRef.current = run;
    return run;
  }, []);

  const refreshProtectionHealth = useCallback(async () => {
    try {
      const appsResult = await loadUnifiedInstalledApps(androidBridge);
      const reconciledIds = applyReconciledInstalledAppsRef.current(appsResult);
      const healthSnapshot = await androidBridge.getProtectionHealth(reconciledIds, {
        deviceTimeJumpDetected: deviceTimeJumpDetectedRef.current,
      });
      setProtectionHealth(healthSnapshot);
    } catch (err) {
      console.warn('Protection health check fell back safely:', err);
      setProtectionHealth(createDefaultHealthSnapshot(androidBridge.isNativeAndroidRuntime()));
    }
  }, []);

  // 1. Validate Firestore connectivity on boot (non-blocking)
  useEffect(() => {
    testConnection().catch(() => {});
    return () => {
      flushPendingCloudProfile();
    };
  }, [flushPendingCloudProfile]);

  // 2. Immediately refresh instant & clear notification dedupe whenever appClock mode/time transitions
  useEffect(() => {
    if (clockVersion !== prevClockVersionRef.current) {
      prevClockVersionRef.current = clockVersion;
      notifiedEventsRef.current.clear();
      lastRealTickMsRef.current = appClock.getMode() === 'real' ? Date.now() : null;
      setDeviceTimeJumpDetected(false);
      setNow(appClock.now());
      const currentPending = pendingPrayerLocksRef.current;
      if (appClock.getMode() === 'real' && currentPending.some((l) => l.simulated)) {
        const realOnly = currentPending.filter((l) => !l.simulated);
        pendingPrayerLocksRef.current = realOnly;
        setPendingPrayerLocks(realOnly);
        saveLocalPendingPrayerLocks(realOnly);
      }
      if (androidBridge.isNativeAndroidRuntime() && androidBridge.isDebugHost()) {
        const anchors = appClock.getDebugSyncAnchors();
        androidBridge.syncDebugSimulatedClock(
          anchors.active,
          anchors.baseSimulatedMs,
          anchors.baseRealMs,
        );
      }
    }
  }, [clockVersion]);

  // 3. Load unified installed apps immediately on mount, listen to live native install/uninstall events, and refresh health
  useEffect(() => {
    void refreshInstalledApps();
    if (!androidBridge.isNativeAndroidRuntime()) return;
    return subscribeInstalledAppsChanged((appsResult) => {
      applyReconciledInstalledAppsRef.current(appsResult);
    });
  }, [refreshInstalledApps]);

  useEffect(() => {
    if (!profile.onboardingCompleted && profile.protectedAppIds.length === 0) return;
    void refreshProtectionHealth();
  }, [
    profile.onboardingCompleted,
    profile.protectedAppIds,
    profile.lockSettings.enabled,
    deviceTimeJumpDetected,
    refreshProtectionHealth,
  ]);

  const activeFocusSession = useMemo(
    () => focusSessions.find((s) => s.status === 'active') ?? null,
    [focusSessions],
  );
  const hasActiveFocus = activeFocusSession !== null;
  const activeFocusExpiresAtMs = activeFocusSession
    ? getFocusExpirationMs(activeFocusSession)
    : null;

  const needsLiveSecondTick =
    profile.onboardingCompleted &&
    (activeTab === 'home' ||
      activeTab === 'salah' ||
      (activeTab === 'focus' && hasActiveFocus) ||
      lockModalState !== null);

  // 4. Smart clock tick (1s only when countdown UI is visible; coarse boundary sync otherwise)
  useEffect(() => {
    const syncClockAndTimezone = (forceAlivePersist = false) => {
      const nextNow = appClock.now();
      if (appClock.getMode() === 'real') {
        const currentRealMs = Date.now();
        if (
          lastRealTickMsRef.current !== null &&
          Math.abs(currentRealMs - lastRealTickMsRef.current) > 180000
        ) {
          setDeviceTimeJumpDetected(true);
        }
        lastRealTickMsRef.current = currentRealMs;
        if (
          profileRef.current.onboardingCompleted &&
          profileRef.current.protectedAppIds.length > 0 &&
          (forceAlivePersist || currentRealMs - lastAliveWriteMsRef.current >= 15000)
        ) {
          lastAliveWriteMsRef.current = currentRealMs;
          writeLastAliveMs(currentRealMs);
        }
      }
      setNow(nextNow);
      if (hasActiveFocus) {
        setRealNow(new Date());
      }
      if (profile.location.mode === 'auto') {
        const coordTz = resolveTimezoneForCoordinates(
          profile.location.latitude,
          profile.location.longitude,
          detectBrowserTimezone(),
        );
        if (coordTz && coordTz !== profile.location.timezone) {
          setProfile((prev) => {
            if (prev.location.mode !== 'auto') return prev;
            const prevTz = resolveTimezoneForCoordinates(
              prev.location.latitude,
              prev.location.longitude,
              detectBrowserTimezone(),
            );
            if (prev.location.timezone === prevTz) return prev;
            const updated: UserProfile = {
              ...prev,
              location: { ...prev.location, timezone: prevTz },
            };
            saveLocalProfile(updated);
            return updated;
          });
        }
      }
    };

    const syncFocusRefCheck = () => {
      void syncFocusStateWithNativeRef.current();
    };

    const handleFocusSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (
          appClock.getMode() === 'real' &&
          profileRef.current.onboardingCompleted &&
          profileRef.current.protectedAppIds.length > 0
        ) {
          const currentRealMs = Date.now();
          lastAliveWriteMsRef.current = currentRealMs;
          writeLastAliveMs(currentRealMs);
        }
        flushPendingCloudProfile();
        return;
      }
      syncClockAndTimezone(true);
      syncFocusRefCheck();
      if (profileRef.current.onboardingCompleted || profileRef.current.protectedAppIds.length > 0) {
        void refreshProtectionHealth();
      } else {
        void refreshInstalledApps();
      }
    };

    let timerId: number | undefined;
    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!isHidden) {
      if (needsLiveSecondTick) {
        syncClockAndTimezone();
        timerId = window.setInterval(() => syncClockAndTimezone(false), 1000);
      } else {
        const coarseIntervalMs = hasActiveFocus ? 5000 : 15000;
        timerId = window.setInterval(() => syncClockAndTimezone(false), coarseIntervalMs);
      }
    }

    window.addEventListener('focus', handleFocusSync);
    window.addEventListener('pagehide', flushPendingCloudProfile);
    document.addEventListener('visibilitychange', handleFocusSync);
    return () => {
      if (timerId !== undefined) window.clearInterval(timerId);
      window.removeEventListener('focus', handleFocusSync);
      window.removeEventListener('pagehide', flushPendingCloudProfile);
      document.removeEventListener('visibilitychange', handleFocusSync);
    };
  }, [
    needsLiveSecondTick,
    hasActiveFocus,
    profile.location.mode,
    profile.location.latitude,
    profile.location.longitude,
    profile.location.timezone,
    profile.onboardingCompleted,
    refreshProtectionHealth,
    refreshInstalledApps,
    flushPendingCloudProfile,
  ]);

  // 3. Theme synchronization (light / dark / system)
  useEffect(() => {
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const applyTheme = () => {
      const prefersDark = Boolean(mq?.matches);
      const shouldBeDark =
        profile.theme === 'dark' || (profile.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    applyTheme();
    if (!mq) return;
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [profile.theme]);

  // 4. Auth listener
  useEffect(() => {
    return subscribeToAuth((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
  }, []);

  // 5. Firestore real-time subscriptions when authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setHasCloudProfile(false);
      setFamilyLinks([]);
      return;
    }

    const uid = firebaseUser.uid;
    const unsubProfile = subscribeUserProfile(uid, (cloudProfile) => {
      if (cloudProfile) {
        const localLoc = profileRef.current.location;
        const sameSpot =
          Math.abs(localLoc.latitude - cloudProfile.location.latitude) < 0.005 &&
          Math.abs(localLoc.longitude - cloudProfile.location.longitude) < 0.005;
        const mergedCloudProfile: UserProfile = sameSpot
          ? {
              ...cloudProfile,
              location: {
                ...cloudProfile.location,
                cityName: cloudProfile.location.cityName || localLoc.cityName,
                areaName: cloudProfile.location.areaName || localLoc.areaName,
                countryName: cloudProfile.location.countryName || localLoc.countryName,
                countryCode: cloudProfile.location.countryCode || localLoc.countryCode,
              },
            }
          : cloudProfile;
        const normalized = normalizeProfileLocation(mergedCloudProfile);
        setHasCloudProfile(true);
        setProfile(normalized);
        saveLocalProfile(normalized);
      } else {
        setHasCloudProfile(false);
        const seed: UserProfile = {
          ...profile,
          uid,
          displayName: firebaseUser.displayName || profile.displayName || 'PrayFirst User',
          email: firebaseUser.email || undefined,
        };
        setProfile(seed);
        saveLocalProfile(seed);
        saveUserProfileCloud(uid, seed, true).catch(() => {});
      }
    });

    const unsubHistory = subscribePrayerHistory(uid, (cloudHistory) => {
      const merged = applyMissedFlagsToHistoryMap(
        cloudHistory,
        missedPrayersRef.current,
        lockEventsRef.current,
      );
      historyMapRef.current = merged;
      setHistoryMap(merged);
      saveLocalHistory(merged);
    });

    const unsubFocus = subscribeFocusSessions(uid, (cloudSessions) => {
      setFocusSessions(cloudSessions);
      saveLocalFocusSessions(cloudSessions);
    });

    const unsubQuran = subscribeQuranProgress(uid, (cloudQuran) => {
      if (cloudQuran) {
        setQuranProgress(cloudQuran);
        saveLocalQuranProgress(cloudQuran);
      } else {
        const seedQuran = { ...quranProgress, userId: uid };
        saveQuranProgressCloud(uid, seedQuran).catch(() => {});
      }
    });

    const unsubFamily = subscribeFamilyLinks(uid, setFamilyLinks);
    const unsubLockEvents = subscribeLockEvents(uid, (cloudEvents) => {
      lockEventsRef.current = cloudEvents;
      setLockEvents(cloudEvents);
      saveLocalLockEvents(cloudEvents);
      setHistoryMap((prev) => {
        const hydrated = applyMissedFlagsToHistoryMap(
          prev,
          missedPrayersRef.current,
          cloudEvents,
        );
        if (hydrated !== prev) {
          historyMapRef.current = hydrated;
          saveLocalHistory(hydrated);
        }
        return hydrated;
      });
    });

    return () => {
      unsubProfile();
      unsubHistory();
      unsubFocus();
      unsubQuran();
      unsubFamily();
      unsubLockEvents();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser?.uid]);

  // 6. Compute daily prayer schedule from user location + settings + central appClock
  const simulatorEnabled = isSimulatorFeatureEnabled();
  const effectiveLocation = useMemo(() => {
    if (simulatorEnabled && clockMode === 'simulated') {
      return {
        ...profile.location,
        timezone: appClock.getCurrentTimezone(profile.location.timezone),
      };
    }
    return profile.location;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulatorEnabled, clockMode, clockVersion, profile.location]);

  const schedule = useMemo(
    () =>
      computeDailySchedule(
        effectiveNow,
        effectiveLocation,
        profile.prayerSettings,
        profile.lockSettings,
      ),
    [effectiveNow, effectiveLocation, profile.prayerSettings, profile.lockSettings],
  );

  // 7. Calm local notification dispatch check (bucketed every 15s + schedule transitions)
  const notificationBucket = Math.floor(effectiveNow.getTime() / 15000);
  useEffect(() => {
    if (!profile.onboardingCompleted || !profile.prayerSettings.notificationsEnabled) return;
    const nowMs = effectiveNowRef.current.getTime();
    const beforeMin = profile.prayerSettings.notifyBeforeMinutes;

    schedule.prayers.forEach((slot) => {
      const startMs = slot.time.getTime();
      const diffMin = (startMs - nowMs) / 60000;

      if (beforeMin > 0 && diffMin <= beforeMin && diffMin > beforeMin - 1) {
        const key = `${schedule.dateKey}_${slot.key}_before`;
        if (!notifiedEventsRef.current.has(key)) {
          notifiedEventsRef.current.add(key);
          sendCalmLocalNotification(
            'PrayFirst',
            CALM_NOTIFICATION_COPY.approaching(slot.name, beforeMin),
          );
        }
      }

      if (profile.prayerSettings.notifyAtStart && Math.abs(nowMs - startMs) < 15000) {
        const key = `${schedule.dateKey}_${slot.key}_start`;
        if (!notifiedEventsRef.current.has(key)) {
          notifiedEventsRef.current.add(key);
          sendCalmLocalNotification('PrayFirst', CALM_NOTIFICATION_COPY.beginning(slot.name));
        }
      }
    });
  }, [notificationBucket, clockVersion, profile.onboardingCompleted, profile.prayerSettings, schedule]);

  const scheduledIsoMap = useMemo(
    () => ({
      fajr: schedule.prayers[0]?.time?.toISOString?.() ?? '',
      dhuhr: schedule.prayers[1]?.time?.toISOString?.() ?? '',
      asr: schedule.prayers[2]?.time?.toISOString?.() ?? '',
      maghrib: schedule.prayers[3]?.time?.toISOString?.() ?? '',
      isha: schedule.prayers[4]?.time?.toISOString?.() ?? '',
    }),
    [schedule.prayers],
  );

  const todayHistory: PrayerHistoryDay = useMemo(
    () =>
      historyMap[schedule.dateKey] ??
      createEmptyPrayerHistoryDay(profile.uid, schedule.dateKey, scheduledIsoMap),
    [historyMap, profile.uid, schedule.dateKey, scheduledIsoMap],
  );

  const effectivePendingLocks = useMemo(() => {
    const filtered =
      clockMode === 'real'
        ? pendingPrayerLocks.filter((l) => !l.simulated)
        : pendingPrayerLocks;
    return syncPendingPrayerLockQueue({
      currentPendingLocks: filtered,
      now: effectiveNow,
      profile,
      schedule,
      todayHistory,
      historyMap,
      simulated: clockMode === 'simulated',
      nativeActivePendingLocks:
        protectionHealth.activePendingLocks ??
        (protectionHealth.activePendingLock ? [protectionHealth.activePendingLock] : []),
      lastAliveMs:
        clockMode === 'real' && profile.onboardingCompleted
          ? initialLastAliveRef.current
          : null,
    });
  }, [
    pendingPrayerLocks,
    effectiveNow,
    profile,
    schedule,
    todayHistory,
    historyMap,
    clockMode,
    protectionHealth.activePendingLocks,
    protectionHealth.activePendingLock,
  ]);

  const effectivePendingLock = effectivePendingLocks[0] ?? null;

  const overduePendingLocks = useMemo(() => {
    if (!profile.onboardingCompleted) return [];
    return getOverduePendingPrayerLocks(
      effectivePendingLocks,
      effectiveNow,
      schedule,
      todayHistory,
      historyMap,
    );
  }, [
    profile.onboardingCompleted,
    effectivePendingLocks,
    effectiveNow,
    schedule,
    todayHistory,
    historyMap,
  ]);

  useEffect(() => {
    if (!arePendingLocksEqual(effectivePendingLocks, pendingPrayerLocks)) {
      pendingPrayerLocksRef.current = effectivePendingLocks;
      setPendingPrayerLocks(effectivePendingLocks);
      saveLocalPendingPrayerLocks(effectivePendingLocks);
    }
  }, [effectivePendingLocks, pendingPrayerLocks]);

  const rawSalahLockState = useMemo(
    () =>
      evaluateSalahLockState({
        now: effectiveNow,
        profile,
        schedule,
        todayHistory,
        health: protectionHealth,
        pendingLock: effectivePendingLock,
        historyMap,
      }),
    [effectiveNow, profile, schedule, todayHistory, protectionHealth, effectivePendingLock, historyMap],
  );

  const prevStableLockStateRef = useRef(rawSalahLockState);
  const salahLockState = useMemo(() => {
    const prev = prevStableLockStateRef.current;
    const prevRemainingMin = prev.remaining
      ? Math.ceil(prev.remaining.differenceMilliseconds / 60000)
      : null;
    const nextRemainingMin = rawSalahLockState.remaining
      ? Math.ceil(rawSalahLockState.remaining.differenceMilliseconds / 60000)
      : null;
    const sameCore =
      prev.enabled === rawSalahLockState.enabled &&
      prev.appsSelectedCount === rawSalahLockState.appsSelectedCount &&
      prev.status === rawSalahLockState.status &&
      prev.activePrayer?.key === rawSalahLockState.activePrayer?.key &&
      prevRemainingMin === nextRemainingMin &&
      prev.canUnlock === rawSalahLockState.canUnlock &&
      prev.needsAttention === rawSalahLockState.needsAttention &&
      prev.headline === rawSalahLockState.headline &&
      prev.subheadline === rawSalahLockState.subheadline &&
      prev.attentionIssues.length === rawSalahLockState.attentionIssues.length &&
      prev.attentionIssues.every(
        (issue, idx) => issue.code === rawSalahLockState.attentionIssues[idx]?.code,
      ) &&
      prev.setupChecklist.length === rawSalahLockState.setupChecklist.length &&
      prev.setupChecklist.every(
        (item, idx) =>
          item.id === rawSalahLockState.setupChecklist[idx]?.id &&
          item.ready === rawSalahLockState.setupChecklist[idx]?.ready,
      );
    if (sameCore) return prev;
    prevStableLockStateRef.current = rawSalahLockState;
    return rawSalahLockState;
  }, [rawSalahLockState]);

  const futureNativeDays = useMemo(() => {
    const dhuhrIso = scheduledIsoMap.dhuhr;
    const baseDhuhrMs = dhuhrIso ? Date.parse(dhuhrIso) : Number.NaN;
    if (!Number.isFinite(baseDhuhrMs)) return [];
    const days: ReturnType<typeof computeDailySchedule>[] = [];
    for (let dayOffset = 1; dayOffset <= 2; dayOffset++) {
      days.push(
        computeDailySchedule(
          new Date(baseDhuhrMs + dayOffset * 86_400_000),
          effectiveLocation,
          profile.prayerSettings,
          profile.lockSettings,
        ),
      );
    }
    return days;
  }, [scheduledIsoMap.dhuhr, effectiveLocation, profile.prayerSettings, profile.lockSettings]);

  const nativeLockWindows = useMemo(() => {
    const day0Windows = schedule.prayers.map((slot) => ({
      key: slot.key,
      name: slot.name,
      dateKey: schedule.dateKey,
      startIso: slot.time.toISOString(),
      endIso: slot.lockEndTime.toISOString(),
      completed: Boolean(todayHistory.prayers[slot.key]?.completed),
      missed: Boolean(
        todayHistory.prayers[slot.key]?.missed && !todayHistory.prayers[slot.key]?.completed,
      ),
    }));
    const upcomingWindows = futureNativeDays.flatMap((daySched) => {
      const dayHistory = historyMap[daySched.dateKey];
      return daySched.prayers.map((slot) => ({
        key: slot.key,
        name: slot.name,
        dateKey: daySched.dateKey,
        startIso: slot.time.toISOString(),
        endIso: slot.lockEndTime.toISOString(),
        completed: Boolean(dayHistory?.prayers[slot.key]?.completed),
        missed: Boolean(
          dayHistory?.prayers[slot.key]?.missed && !dayHistory?.prayers[slot.key]?.completed,
        ),
      }));
    });
    return [...day0Windows, ...upcomingWindows];
    // Anchor Day 0 timestamps on primitive scheduledIsoMap strings so 1-second clock ticks do not churn native sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    schedule.dateKey,
    scheduledIsoMap.fajr,
    scheduledIsoMap.dhuhr,
    scheduledIsoMap.asr,
    scheduledIsoMap.maghrib,
    scheduledIsoMap.isha,
    profile.lockSettings.durations,
    todayHistory.prayers,
    futureNativeDays,
    historyMap,
  ]);

  const nativeSyncSignature = useMemo(() => {
    if (!androidBridge.isNativeAndroidRuntime()) return '';
    if (!profile.onboardingCompleted && profile.protectedAppIds.length === 0) return '';
    const activeKey = salahLockState.status === 'active' ? salahLockState.activePrayer?.key ?? '' : '';
    const activeEnd =
      salahLockState.status === 'active'
        ? salahLockState.activePrayer?.lockEndTime.toISOString() ?? ''
        : '';
    const windowsSig = nativeLockWindows
      .map(
        (w) =>
          `${w.dateKey ?? ''}:${w.key}:${w.startIso}:${w.endIso}:${w.completed ? 1 : 0}:${w.missed ? 1 : 0}`,
      )
      .join('|');
    return [
      profile.onboardingCompleted ? 1 : 0,
      profile.lockSettings.enabled !== false ? 1 : 0,
      profile.protectedAppIds.join(','),
      profile.lockSettings.lockStyle,
      profile.lockSettings.gracePeriodMinutes,
      schedule.dateKey,
      schedule.timezone,
      activeKey,
      activeEnd,
      protectionHealth.missingPermissions.length,
      protectionHealth.protectionServiceRunning ? 1 : 0,
      windowsSig,
    ].join('#');
  }, [
    profile.onboardingCompleted,
    profile.lockSettings.enabled,
    profile.protectedAppIds,
    profile.lockSettings.lockStyle,
    profile.lockSettings.gracePeriodMinutes,
    schedule.dateKey,
    schedule.timezone,
    salahLockState.status,
    salahLockState.activePrayer,
    protectionHealth.missingPermissions.length,
    protectionHealth.protectionServiceRunning,
    nativeLockWindows,
  ]);

  // Sync schedule & Salah Lock state to native Android bridge only when meaningful payload changes
  useEffect(() => {
    if (!nativeSyncSignature) return;

    if (androidBridge.isDebugHost()) {
      const anchors = appClock.getDebugSyncAnchors();
      androidBridge.syncDebugSimulatedClock(
        anchors.active,
        anchors.baseSimulatedMs,
        anchors.baseRealMs,
      );
    }

    androidBridge
      .syncLockScheduleToNative({
        enabled: profileRef.current.lockSettings.enabled !== false,
        protectedPackages: profileRef.current.protectedAppIds,
        lockStyle: profileRef.current.lockSettings.lockStyle,
        gracePeriodMinutes: profileRef.current.lockSettings.gracePeriodMinutes,
        scheduleDateKey: schedule.dateKey,
        timezone: schedule.timezone,
        activePrayerKey:
          salahLockState.status === 'active' ? salahLockState.activePrayer?.key ?? null : null,
        lockEndsAtIso:
          salahLockState.status === 'active'
            ? salahLockState.activePrayer?.lockEndTime.toISOString() ?? null
            : null,
        windows: nativeLockWindows,
      })
      .catch(() => {});
  }, [nativeSyncSignature, schedule.dateKey, schedule.timezone, salahLockState.status, salahLockState.activePrayer, nativeLockWindows]);

  // Automatically record Salah Lock window lifecycle (start / end / interruption) locally & in Firestore
  useEffect(() => {
    if (!profile.onboardingCompleted) return;
    const activePrayer = salahLockState.activePrayer;
    const ownerUid = firebaseUser?.uid || profile.uid;
    const currentLockEvents = lockEventsRef.current;

    if (salahLockState.status === 'active' && activePrayer) {
      const lockDateKey =
        effectivePendingLock?.prayerKey === activePrayer.key
          ? effectivePendingLock.dateKey
          : schedule.dateKey;
      const eventId = `lock_${lockDateKey}_${activePrayer.key}`;
      const existing = currentLockEvents.find((ev) => ev.id === eventId);
      if (!existing) {
        const newEvent: SalahLockEventRecord = {
          id: eventId,
          userId: ownerUid,
          prayerKey: activePrayer.key,
          prayerName: activePrayer.name,
          dateKey: lockDateKey,
          lockStartedAtIso: effectiveNowRef.current.toISOString(),
          completed: false,
          completionMethod: 'none',
          durationMinutes: activePrayer.lockDurationMinutes,
          status: 'active',
        };
        setLockEvents((prev) => {
          if (prev.some((e) => e.id === eventId)) return prev;
          const next = [newEvent, ...prev];
          lockEventsRef.current = next;
          saveLocalLockEvents(next);
          return next;
        });
        if (firebaseUser) {
          createLockEventCloud(firebaseUser.uid, newEvent).catch(() => {});
        }
      }
      return;
    }

    // Close any stale active lock events when lock is explicitly completed or disabled
    const activeEvent = currentLockEvents.find((ev) => ev.status === 'active');
    if (activeEvent) {
      const eventDay =
        historyMap[activeEvent.dateKey] ??
        (activeEvent.dateKey === schedule.dateKey ? todayHistory : undefined);
      const isEventPrayerCompleted = Boolean(eventDay?.prayers[activeEvent.prayerKey]?.completed);
      const nextStatus: SalahLockEventRecord['status'] =
        salahLockState.status === 'disabled' || salahLockState.status === 'no_apps'
          ? 'interrupted'
          : isEventPrayerCompleted
            ? 'completed'
            : 'ended';
      const unlockedAtIso = effectiveNowRef.current.toISOString();
      const completed = nextStatus === 'completed';
      const completionMethod = completed
        ? eventDay?.prayers[activeEvent.prayerKey]?.method ?? 'honor'
        : 'none';

      setLockEvents((prev) => {
        const next = prev.map((ev) =>
          ev.id === activeEvent.id
            ? { ...ev, status: nextStatus, completed, completionMethod, unlockedAtIso }
            : ev,
        );
        lockEventsRef.current = next;
        saveLocalLockEvents(next);
        return next;
      });
      if (firebaseUser) {
        finishLockEventCloud(firebaseUser.uid, activeEvent.id, {
          status: nextStatus,
          completed,
          completionMethod,
          unlockedAtIso,
        }).catch(() => {});
      }
    }
  }, [
    profile.onboardingCompleted,
    profile.uid,
    firebaseUser,
    salahLockState.status,
    salahLockState.activePrayer?.key,
    salahLockState.activePrayer?.name,
    salahLockState.activePrayer?.lockDurationMinutes,
    effectivePendingLock?.prayerKey,
    effectivePendingLock?.dateKey,
    schedule.dateKey,
    todayHistory,
    historyMap,
  ]);

  const updateProfile = useCallback(
    (updater: (prev: UserProfile) => UserProfile) => {
      setProfile((prev) => {
        const next = updater(prev);
        profileRef.current = next;
        saveLocalProfile(next);
        if (firebaseUserRef.current) {
          const isOnboardingTransition = !prev.onboardingCompleted && next.onboardingCompleted;
          scheduleCloudProfileSave(
            firebaseUserRef.current.uid,
            next,
            !hasCloudProfileRef.current,
            isOnboardingTransition,
          );
        }
        return next;
      });
    },
    [scheduleCloudProfileSave],
  );

  const removePendingLockItem = useCallback((prayerKey: PrayerKey, dateKey: string) => {
    setPendingPrayerLocks((prev) => {
      const next = prev.filter(
        (item) => !(item.prayerKey === prayerKey && item.dateKey === dateKey),
      );
      if (next.length === prev.length) return prev;
      pendingPrayerLocksRef.current = next;
      saveLocalPendingPrayerLocks(next);
      return next;
    });
  }, []);

  const scheduledIsoMapRef = useRef(scheduledIsoMap);
  scheduledIsoMapRef.current = scheduledIsoMap;
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const resolvePrayerDecision = useCallback(
    (
      prayerKey: PrayerKey,
      decision: 'completed' | 'missed' | 'uncompleted',
      mode: CompletionMode | 'none' = profileRef.current.lockSettings.completionMode,
      targetDateKey: string = scheduleRef.current.dateKey,
    ) => {
      const currentSchedule = scheduleRef.current;
      const currentIsoMap = scheduledIsoMapRef.current;
      const decisionKey = `${targetDateKey}_${prayerKey}_${decision}`;
      const realNowMs = Date.now();
      const lastAttemptMs = decisionInFlightRef.current.get(decisionKey) ?? 0;
      if (decision !== 'uncompleted' && realNowMs - lastAttemptMs < 800) {
        removePendingLockItem(prayerKey, targetDateKey);
        return;
      }
      decisionInFlightRef.current.set(decisionKey, realNowMs);

      const baseDay =
        historyMapRef.current[targetDateKey] ??
        createEmptyPrayerHistoryDay(
          firebaseUserRef.current?.uid || profileRef.current.uid,
          targetDateKey,
          currentIsoMap,
        );

      const currentEntry = baseDay.prayers[prayerKey];
      const wasCompleted = Boolean(currentEntry?.completed);
      const wasMissed = Boolean(currentEntry?.missed && !wasCompleted);

      if (decision === 'completed' && wasCompleted) {
        removePendingLockItem(prayerKey, targetDateKey);
        return;
      }
      if (decision === 'missed' && wasMissed) {
        removePendingLockItem(prayerKey, targetDateKey);
        return;
      }

      const slotDuration = profileRef.current.lockSettings.durations[prayerKey] || 25;
      let protectedMinutes = baseDay.protectedMinutes;
      let distractionsBlocked = baseDay.distractionsBlocked;

      if (decision === 'completed' && !wasCompleted) {
        protectedMinutes = Math.min(1440, protectedMinutes + slotDuration);
        distractionsBlocked = Math.min(
          5000,
          distractionsBlocked + Math.max(1, profileRef.current.protectedAppIds.length),
        );
      } else if (decision !== 'completed' && wasCompleted) {
        protectedMinutes = Math.max(0, protectedMinutes - slotDuration);
      }

      const nowIso = appClock.now().toISOString();
      const isCompleted = decision === 'completed';
      const isMissed = decision === 'missed';
      const effectiveMode: CompletionMode =
        mode === 'none' ? profileRef.current.lockSettings.completionMode : mode;

      const updatedDay: PrayerHistoryDay = {
        ...baseDay,
        userId: firebaseUserRef.current?.uid || profileRef.current.uid,
        prayers: {
          ...baseDay.prayers,
          [prayerKey]: {
            completed: isCompleted,
            completedAtIso: isCompleted ? nowIso : '',
            method: isCompleted ? effectiveMode : 'none',
            scheduledTimeIso:
              targetDateKey === currentSchedule.dateKey
                ? currentIsoMap[prayerKey]
                : currentEntry?.scheduledTimeIso || currentIsoMap[prayerKey],
            missed: isMissed,
            missedAtIso: isMissed ? nowIso : undefined,
          },
        },
        protectedMinutes,
        distractionsBlocked,
      };

      const nextHistory = { ...historyMapRef.current, [targetDateKey]: updatedDay };
      historyMapRef.current = nextHistory;
      setHistoryMap(nextHistory);
      saveLocalHistory(nextHistory);

      const nextMissedMap = setLocalPrayerMissedStatus(
        targetDateKey,
        prayerKey,
        isMissed,
        nowIso,
      );
      missedPrayersRef.current = nextMissedMap;
      setMissedPrayersMap(nextMissedMap);

      if (firebaseUserRef.current) {
        savePrayerHistoryDayCloud(firebaseUserRef.current.uid, updatedDay).catch(() => {});
      }

      if (isCompleted || isMissed) {
        removePendingLockItem(prayerKey, targetDateKey);
        if (isCompleted) {
          androidBridge.notifyNativePrayerCompleted(prayerKey, targetDateKey).catch(() => {});
        } else {
          androidBridge.notifyNativePrayerMissed(prayerKey, targetDateKey).catch(() => {});
        }

        const eventId = `lock_${targetDateKey}_${prayerKey}`;
        const existingEvent = lockEventsRef.current.find((ev) => ev.id === eventId);
        const nextStatus: SalahLockEventRecord['status'] = isCompleted ? 'completed' : 'ended';
        const nextMethod: SalahLockEventRecord['completionMethod'] = isCompleted
          ? effectiveMode
          : 'none';

        if (existingEvent) {
          if (
            existingEvent.status === 'active' ||
            existingEvent.completed !== isCompleted ||
            existingEvent.status !== nextStatus
          ) {
            setLockEvents((prev) => {
              const next = prev.map((ev) =>
                ev.id === eventId
                  ? {
                      ...ev,
                      status: nextStatus,
                      completed: isCompleted,
                      completionMethod: nextMethod,
                      unlockedAtIso: nowIso,
                    }
                  : ev,
              );
              lockEventsRef.current = next;
              saveLocalLockEvents(next);
              return next;
            });
            if (firebaseUserRef.current) {
              finishLockEventCloud(firebaseUserRef.current.uid, eventId, {
                status: nextStatus,
                completed: isCompleted,
                completionMethod: nextMethod,
                unlockedAtIso: nowIso,
              }).catch(() => {});
            }
          }
        } else {
          const displayName =
            currentSchedule.prayers.find((p) => p.key === prayerKey)?.name ??
            prayerKey.charAt(0).toUpperCase() + prayerKey.slice(1);
          const createdRecord: SalahLockEventRecord = {
            id: eventId,
            userId: firebaseUserRef.current?.uid || profileRef.current.uid,
            prayerKey,
            prayerName: displayName,
            dateKey: targetDateKey,
            lockStartedAtIso: updatedDay.prayers[prayerKey].scheduledTimeIso || nowIso,
            unlockedAtIso: nowIso,
            completed: isCompleted,
            completionMethod: nextMethod,
            durationMinutes: slotDuration,
            status: nextStatus,
          };
          setLockEvents((prev) => {
            if (prev.some((ev) => ev.id === eventId)) return prev;
            const next = [createdRecord, ...prev];
            lockEventsRef.current = next;
            saveLocalLockEvents(next);
            return next;
          });
        }
      }
    },
    [removePendingLockItem],
  );

  const recordPrayerCompletion = useCallback(
    (
      prayerKey: PrayerKey,
      completed: boolean,
      mode: CompletionMode = profileRef.current.lockSettings.completionMode,
      targetDateKey: string = scheduleRef.current.dateKey,
    ) => {
      resolvePrayerDecision(
        prayerKey,
        completed ? 'completed' : 'uncompleted',
        mode,
        targetDateKey,
      );
    },
    [resolvePrayerDecision],
  );

  // Synchronize any Salah decisions ("I Prayed" or "I Didn't Pray") performed from the native Android overlay back into web state
  useEffect(() => {
    if (!androidBridge.isNativeAndroidRuntime()) return;

    const processNativeEvent = async (ev: NativePendingCompletionEvent) => {
      try {
        const targetDecision = ev.outcome === 'missed' ? 'missed' : 'completed';
        const existingEntry = historyMapRef.current[ev.dateKey]?.prayers[ev.prayerKey];
        const alreadyRecorded =
          targetDecision === 'missed'
            ? Boolean(existingEntry?.missed && !existingEntry?.completed)
            : Boolean(existingEntry?.completed);
        if (!alreadyRecorded) {
          resolvePrayerDecision(
            ev.prayerKey,
            targetDecision,
            profileRef.current.lockSettings.completionMode,
            ev.dateKey,
          );
        } else {
          removePendingLockItem(ev.prayerKey, ev.dateKey);
        }
        await androidBridge.acknowledgeNativeCompletion(ev.eventId);
        void refreshProtectionHealth();
      } catch {
        // Ignore bridge failure during completion drain
      }
    };

    const drainPending = async () => {
      try {
        const pending = await androidBridge.getPendingNativeCompletions();
        for (const ev of pending) {
          await processNativeEvent(ev);
        }
      } catch {
        // Ignore bridge failure during polling
      }
    };

    void drainPending();
    const unsub = subscribeNativePrayerCompleted((ev) => {
      void processNativeEvent(ev);
    });
    window.addEventListener('focus', drainPending);
    document.addEventListener('visibilitychange', drainPending);
    return () => {
      unsub();
      window.removeEventListener('focus', drainPending);
      document.removeEventListener('visibilitychange', drainPending);
    };
  }, [resolvePrayerDecision, removePendingLockItem, refreshProtectionHealth]);

  const todayHistoryRef = useRef(todayHistory);
  todayHistoryRef.current = todayHistory;

  const handleTogglePrayerComplete = useCallback(
    (prayerKey: PrayerKey) => {
      const current = todayHistoryRef.current.prayers[prayerKey].completed;
      recordPrayerCompletion(
        prayerKey,
        !current,
        profileRef.current.lockSettings.completionMode,
      );
    },
    [recordPrayerCompletion],
  );

  const handleUpdateQuranProgress = useCallback(
    (updater: (prev: QuranProgressState) => QuranProgressState) => {
      setQuranProgress((prev) => {
        const next = updater({ ...prev, userId: firebaseUserRef.current?.uid || prev.userId });
        saveLocalQuranProgress(next);
        if (firebaseUserRef.current) {
          saveQuranProgressCloud(firebaseUserRef.current.uid, next).catch(() => {});
        }
        return next;
      });
    },
    [],
  );

  const syncFocusStateWithNative = useCallback(
    async (incomingEvents: NativePendingFocusEvent[] = []) => {
      const isNative = androidBridge.isNativeAndroidRuntime();
      const currentRealMs = Date.now();
      try {
        const nativeState = isNative ? await androidBridge.getNativeFocusSessionState() : null;
        const queuedEvents = isNative ? await androidBridge.getPendingNativeFocusEvents() : [];
        const mergedEvents = [...incomingEvents, ...queuedEvents];
        const currentUser = firebaseUserRef.current;
        const ownerUid = currentUser?.uid || profileRef.current.uid;

        setFocusSessions((prev) => {
          const reconciled = reconcileFocusSessionsState({
            sessions: prev,
            userId: ownerUid,
            isNativeAndroid: isNative,
            nativeState,
            pendingEvents: mergedEvents,
            nowMs: currentRealMs,
          });
          if (!reconciled.changed) return prev;
          focusSessionsRef.current = reconciled.sessions;
          saveLocalFocusSessions(reconciled.sessions);
          if (currentUser) {
            for (const tr of reconciled.endedTransitions) {
              finishFocusSessionCloud(currentUser.uid, tr.sessionId, tr.status, tr.endedAtIso).catch(
                () => {},
              );
            }
          }
          return reconciled.sessions;
        });

        if (isNative) {
          for (const ev of mergedEvents) {
            await androidBridge.acknowledgeNativeFocusEvent(ev.eventId);
          }
        }
      } catch {
        // Recover safely if native bridge check fails
      }
    },
    [],
  );
  syncFocusStateWithNativeRef.current = syncFocusStateWithNative;

  // Reconcile Focus Mode on mount, resume, native callback, and timer expiration
  useEffect(() => {
    void syncFocusStateWithNative();
    if (!androidBridge.isNativeAndroidRuntime()) return;
    const unsub = subscribeNativeFocusEvent((ev) => {
      void syncFocusStateWithNative([ev]);
    });
    return () => {
      unsub();
    };
  }, [firebaseUser?.uid, profile.uid, syncFocusStateWithNative]);

  const isFocusExpired =
    activeFocusExpiresAtMs !== null && realNow.getTime() >= activeFocusExpiresAtMs;

  useEffect(() => {
    if (!isFocusExpired) return;
    const currentSessions = focusSessionsRef.current;
    const currentUser = firebaseUserRef.current;
    const reconciled = reconcileFocusSessionsState({
      sessions: currentSessions,
      userId: currentUser?.uid || profileRef.current.uid,
      isNativeAndroid: false,
      nowMs: Date.now(),
    });
    if (reconciled.changed) {
      if (androidBridge.isNativeAndroidRuntime()) {
        void syncFocusStateWithNative();
      } else {
        focusSessionsRef.current = reconciled.sessions;
        setFocusSessions(reconciled.sessions);
        saveLocalFocusSessions(reconciled.sessions);
        if (currentUser) {
          for (const tr of reconciled.endedTransitions) {
            finishFocusSessionCloud(currentUser.uid, tr.sessionId, tr.status, tr.endedAtIso).catch(
              () => {},
            );
          }
        }
      }
    }
  }, [isFocusExpired, syncFocusStateWithNative]);

  const handleStartFocusSession = useCallback(
    async (
      category: FocusCategory,
      durationMinutes: number,
      blockedAppIds: string[],
    ): Promise<boolean> => {
      const durCheck = validateFocusDuration(durationMinutes);
      if (!durCheck.valid || !durCheck.normalizedMinutes) {
        setFocusError(durCheck.error ?? 'Select a valid Focus Mode duration.');
        return false;
      }
      const cleanPackages = Array.from(
        new Set(blockedAppIds.map((id) => id.trim()).filter(Boolean)),
      );
      if (cleanPackages.length === 0) {
        setFocusError('Select at least one installed app to block during Focus Mode.');
        return false;
      }

      setFocusError(null);
      const sessionId = `focus_${Date.now()}`;
      const validMinutes = durCheck.normalizedMinutes;
      const isNative = androidBridge.isNativeAndroidRuntime();
      const currentUser = firebaseUserRef.current;
      const ownerUid = currentUser?.uid || profileRef.current.uid;

      if (isNative) {
        const nativeState = await androidBridge.startNativeFocusSession({
          sessionId,
          category,
          durationMinutes: validMinutes,
          protectedPackages: cleanPackages,
        });
        if (!nativeState.nativeAvailable || !nativeState.active) {
          setFocusError(
            nativeState.errorMessage ||
              'Native Android Focus protection could not start. Check permissions and selected apps.',
          );
          return false;
        }
        const newSession: FocusSessionRecord = {
          id: nativeState.sessionId || sessionId,
          userId: ownerUid,
          category: nativeState.category || category,
          durationMinutes: nativeState.durationMinutes || validMinutes,
          blockedAppIds: nativeState.protectedPackages || cleanPackages,
          status: 'active',
          startedAtIso: nativeState.startedAtIso || new Date().toISOString(),
          expiresAtIso:
            nativeState.expiresAtIso ||
            new Date(Date.now() + validMinutes * 60_000).toISOString(),
        };
        setRealNow(new Date());
        setFocusSessions((prev) => {
          const next = [newSession, ...prev.filter((s) => s.id !== newSession.id)];
          focusSessionsRef.current = next;
          saveLocalFocusSessions(next);
          return next;
        });
        if (currentUser) {
          createFocusSessionCloud(currentUser.uid, newSession).catch(() => {});
        }
        void refreshProtectionHealth();
        return true;
      }

      const nowMs = Date.now();
      const newSession: FocusSessionRecord = {
        id: sessionId,
        userId: ownerUid,
        category,
        durationMinutes: validMinutes,
        blockedAppIds: cleanPackages,
        status: 'active',
        startedAtIso: new Date(nowMs).toISOString(),
        expiresAtIso: new Date(nowMs + validMinutes * 60_000).toISOString(),
      };
      setRealNow(new Date(nowMs));
      setFocusSessions((prev) => {
        const next = [newSession, ...prev];
        focusSessionsRef.current = next;
        saveLocalFocusSessions(next);
        return next;
      });
      if (currentUser) {
        createFocusSessionCloud(currentUser.uid, newSession).catch(() => {});
      }
      return true;
    },
    [refreshProtectionHealth],
  );

  const handleEndFocusSession = useCallback(
    async (sessionId: string, status: 'completed' | 'cancelled') => {
      setFocusError(null);
      if (androidBridge.isNativeAndroidRuntime()) {
        await androidBridge.stopNativeFocusSession(sessionId, status);
        void refreshProtectionHealth();
      }
      const endedAtIso = new Date().toISOString();
      setFocusSessions((prev) => {
        const next = prev.map((s) => (s.id === sessionId ? { ...s, status, endedAtIso } : s));
        focusSessionsRef.current = next;
        saveLocalFocusSessions(next);
        return next;
      });
      if (firebaseUserRef.current) {
        finishFocusSessionCloud(firebaseUserRef.current.uid, sessionId, status, endedAtIso).catch(
          () => {},
        );
      }
    },
    [refreshProtectionHealth],
  );

  const handleResolveAttention = useCallback(
    (action: SalahLockAttentionIssue['recoveryAction']) => {
      if (action === 'sync') {
        setDeviceTimeJumpDetected(false);
        setNow(appClock.now());
        void refreshProtectionHealth();
        return;
      }
      if (action === 'setup') {
        setProfileSection('android');
        setActiveTab('profile');
        return;
      }
      if (action === 'apps') {
        setProfileSection('apps');
        setActiveTab('profile');
        return;
      }
      setProfileSection('lock');
      setActiveTab('profile');
    },
    [refreshProtectionHealth],
  );

  const handleDeleteAllData = useCallback(async () => {
    flushPendingCloudProfile();
    if (firebaseUserRef.current) {
      await deleteAllCloudUserData(firebaseUserRef.current.uid);
      await signOutAccount();
    }
    clearAllLocalCache();
    try {
      localStorage.removeItem(LOCAL_LAST_ALIVE_KEY);
    } catch {
      // Ignore
    }
    initialLastAliveRef.current = null;
    const fresh = createDefaultProfile();
    profileRef.current = fresh;
    setProfile(fresh);
    historyMapRef.current = {};
    setHistoryMap({});
    missedPrayersRef.current = {};
    setMissedPrayersMap({});
    focusSessionsRef.current = [];
    setFocusSessions([]);
    lockEventsRef.current = [];
    setLockEvents([]);
    pendingPrayerLocksRef.current = [];
    setPendingPrayerLocks([]);
    setQuranProgress(createDefaultQuranProgress());
    setActiveTab('home');
  }, [flushPendingCloudProfile]);

  const cycleTheme = useCallback(() => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    updateProfile((prev) => ({ ...prev, theme: isCurrentlyDark ? 'light' : 'dark' }));
  }, [updateProfile]);

  const handleNavigateTab = useCallback((tab: MainTab) => {
    setActiveTab(tab);
    if (tab === 'profile') setProfileSection('menu');
  }, []);

  const handleOpenProtectedApps = useCallback(() => {
    setProfileSection('apps');
    setActiveTab('profile');
  }, []);

  const handleOpenLockSettings = useCallback(() => {
    setProfileSection('lock');
    setActiveTab('profile');
  }, []);

  const handleOpenLockSetup = useCallback(() => {
    setProfileSection('android');
    setActiveTab('profile');
  }, []);

  const handleTriggerLockPreview = useCallback(
    (slot: ComputedPrayerSlot, isPreview = true) => {
      setLockModalState({ slot, isPreview });
    },
    [],
  );

  const handleTriggerSalahPreview = useCallback((slot: ComputedPrayerSlot) => {
    setLockModalState({ slot, isPreview: true });
  }, []);

  const handleCloseLockModal = useCallback(() => {
    setLockModalState(null);
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const handleCreateFamilyLink = useCallback(async (childUid: string, childLabel: string) => {
    if (!firebaseUserRef.current) return;
    await createFamilyLinkCloud(firebaseUserRef.current.uid, childUid, childLabel);
  }, []);

  const handleReopenOnboarding = useCallback(() => {
    updateProfile((prev) => ({ ...prev, onboardingCompleted: false }));
  }, [updateProfile]);

  const handleUpdateDraft = useCallback(
    (updater: (prev: UserProfile) => UserProfile) => {
      setProfile((prev) => updater(prev));
    },
    [],
  );

  const handleCompleteOnboarding = useCallback(() => {
    updateProfile((prev) => ({ ...prev, onboardingCompleted: true }));
  }, [updateProfile]);

  const protectedAppNames = useMemo(() => {
    const selectedSet = new Set(profile.protectedAppIds);
    return installedAppsResult.apps
      .filter((a) => selectedSet.has(a.id))
      .map((a) => a.name);
  }, [installedAppsResult.apps, profile.protectedAppIds]);

  // Show Onboarding if not completed yet
  if (!profile.onboardingCompleted) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111311]" />}>
        <OnboardingFlow
          profile={profile}
          installedAppsResult={installedAppsResult}
          appsLoading={appsLoading}
          onRefreshInstalledApps={refreshInstalledApps}
          onToggleAutoBlockNewApps={handleToggleAutoBlockNewApps}
          onUpdateDraft={handleUpdateDraft}
          onComplete={handleCompleteOnboarding}
        />
      </Suspense>
    );
  }

  const isNativeAndroid = androidBridge.isNativeAndroidRuntime();

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111311] text-[#1C1D1B] dark:text-[#F2F2EE] flex flex-col lg:flex-row">
      {/* Desktop Sidebar Rail */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] px-5 py-6 justify-between">
        <div className="space-y-8">
          <div className="space-y-1">
            <span className="text-xl font-semibold tracking-tight text-[#1B4D3E] dark:text-[#2E7D63]">
              PrayFirst
            </span>
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              Pray First. Everything Else Later.
            </p>
          </div>

          <nav className="space-y-1.5" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'profile') setProfileSection('menu');
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                      : 'text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] hover:text-[#1C1D1B] dark:hover:text-[#F2F2EE]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-[#E5E4DE] dark:border-[#2A2E2A]">
          <button
            type="button"
            onClick={() =>
              setLockModalState({
                slot: schedule.currentPrayer ?? schedule.nextPrayer,
                isPreview: true,
              })
            }
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center gap-2 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
          >
            <Shield className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />
            <span>Preview Salah Lock</span>
          </button>
          {simulatorEnabled && (
            <button
              type="button"
              onClick={() => setDevTesterOpen(true)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C] flex items-center gap-2 hover:bg-[#F3F2EE] dark:hover:bg-[#212521] hover:text-[#1C1D1B] dark:hover:text-[#F2F2EE]"
            >
              <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />
              <span>Test Prayer Time</span>
            </button>
          )}
          <button
            type="button"
            onClick={cycleTheme}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C] flex items-center gap-2 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
          >
            <Sun className="w-4 h-4 hidden dark:block" />
            <Moon className="w-4 h-4 block dark:hidden" />
            <span>Switch Appearance</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-[#FAF9F6] dark:bg-[#111311] border-b border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between gap-4">
        <span className="text-base font-semibold tracking-tight text-[#1B4D3E] dark:text-[#2E7D63] whitespace-nowrap shrink-0">
          PrayFirst
        </span>
        <div className="flex items-center gap-1">
          {simulatorEnabled && (
            <button
              type="button"
              onClick={() => setDevTesterOpen(true)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] text-[11px] font-medium text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] whitespace-nowrap"
            >
              Test Prayer Time
            </button>
          )}
          <button
            type="button"
            onClick={cycleTheme}
            aria-label="Toggle dark mode"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B5E58] dark:text-[#A0A49C]"
          >
            <Sun className="w-4 h-4 hidden dark:block" />
            <Moon className="w-4 h-4 block dark:hidden" />
          </button>
          <button
            type="button"
            onClick={() =>
              setLockModalState({
                slot: schedule.currentPrayer ?? schedule.nextPrayer,
                isPreview: true,
              })
            }
            aria-label="Preview Salah Lock"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#1B4D3E] dark:text-[#2E7D63]"
          >
            <Shield className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {(() => {
            const tabContent = (
              <>
                {activeTab === 'home' && (
                  <HomeView
                    profile={profile}
                    schedule={schedule}
                    todayHistory={todayHistory}
                    allHistory={historyMap}
                    salahLockState={salahLockState}
                    onNavigateTab={handleNavigateTab}
                    onOpenProtectedApps={handleOpenProtectedApps}
                    onOpenLockSettings={handleOpenLockSettings}
                    onOpenLockSetup={handleOpenLockSetup}
                    onResolveAttention={handleResolveAttention}
                    onTriggerLockPreview={handleTriggerLockPreview}
                    onTogglePrayerComplete={handleTogglePrayerComplete}
                  />
                )}

                {activeTab === 'salah' && (
                  <SalahView
                    profile={profile}
                    schedule={schedule}
                    todayHistory={todayHistory}
                    allHistory={historyMap}
                    quranProgress={quranProgress}
                    now={effectiveNow}
                    onTogglePrayerComplete={handleTogglePrayerComplete}
                    onTriggerLockPreview={handleTriggerSalahPreview}
                    onUpdateProfile={updateProfile}
                  />
                )}

                {activeTab === 'quran' && (
                  <QuranView
                    quranProgress={quranProgress}
                    onUpdateProgress={handleUpdateQuranProgress}
                  />
                )}

                {activeTab === 'focus' && (
                  <FocusView
                    profile={profile}
                    sessions={focusSessions}
                    isNativeAndroid={isNativeAndroid}
                    availableApps={installedAppsResult.apps}
                    appsLoading={appsLoading}
                    appsError={
                      installedAppsResult.discoveryFailed
                        ? installedAppsResult.errorMessage ??
                          'Unable to load installed apps from this device. Tap Retry to scan again.'
                        : null
                    }
                    missingPermissions={protectionHealth.missingPermissions}
                    focusError={focusError}
                    initialCategory={focusPrefs.category}
                    initialDurationMinutes={focusPrefs.durationMinutes}
                    initialSelectedAppIds={focusPrefs.selectedAppIds}
                    now={hasActiveFocus ? realNow : IDLE_FOCUS_DATE}
                    onStartSession={handleStartFocusSession}
                    onEndSession={handleEndFocusSession}
                    onRetryInstalledApps={refreshInstalledApps}
                    onOpenPermissionsSetup={handleOpenLockSetup}
                    onPreferencesChange={saveFocusPreferences}
                  />
                )}

                {activeTab === 'profile' && (
                  <ProfileView
                    profile={profile}
                    firebaseUser={firebaseUser}
                    familyLinks={familyLinks}
                    lockEvents={lockEvents}
                    salahLockState={salahLockState}
                    installedAppsResult={installedAppsResult}
                    appsLoading={appsLoading}
                    initialSection={profileSection}
                    onUpdateProfile={updateProfile}
                    onRefreshHealth={refreshProtectionHealth}
                    onRefreshInstalledApps={refreshInstalledApps}
                    onToggleAutoBlockNewApps={handleToggleAutoBlockNewApps}
                    onGoogleSignIn={handleGoogleSignIn}
                    onSignOut={signOutAccount}
                    onCreateFamilyLink={handleCreateFamilyLink}
                    onUpdateFamilyLinkStatus={updateFamilyLinkStatusCloud}
                    onDeleteAllData={handleDeleteAllData}
                    onReopenOnboarding={handleReopenOnboarding}
                  />
                )}
              </>
            );

            if (simulatorEnabled) {
              return (
                <DevPrayerTimeTester
                  configuredTimezone={profile.location.timezone}
                  clockVersion={clockVersion}
                  open={devTesterOpen}
                  onOpenChange={setDevTesterOpen}
                >
                  {tabContent}
                </DevPrayerTimeTester>
              );
            }

            return tabContent;
          })()}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar (5 tabs, 62px height) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[62px] bg-white dark:bg-[#191C19] border-t border-[#E5E4DE] dark:border-[#2A2E2A] grid grid-cols-5 items-center"
        aria-label="Bottom navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigateTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                active
                  ? 'text-[#1B4D3E] dark:text-[#2E7D63]'
                  : 'text-[#5B5E58] dark:text-[#A0A49C]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Pending Prayer Decision Screen (when a prayer window ended unresolved or recovered after restart) */}
      {overduePendingLocks.length > 0 && !lockModalState && (
        <PendingPrayerDecisionModal
          pendingLock={overduePendingLocks[0]}
          totalPendingCount={overduePendingLocks.length}
          timezone={schedule.timezone}
          protectedAppNames={protectedAppNames}
          focusSessionActive={hasActiveFocus}
          onPrayed={(lock) => {
            resolvePrayerDecision(
              lock.prayerKey,
              'completed',
              profile.lockSettings.completionMode,
              lock.dateKey,
            );
          }}
          onDidntPray={(lock) => {
            resolvePrayerDecision(lock.prayerKey, 'missed', 'none', lock.dateKey);
          }}
        />
      )}

      {/* Salah Lock Screen Modal */}
      {lockModalState && (
        <SalahLockModal
          prayer={lockModalState.slot}
          now={effectiveNow}
          lockSettings={profile.lockSettings}
          protectedAppIds={profile.protectedAppIds}
          availableApps={installedAppsResult.apps}
          isNativeAndroid={isNativeAndroid}
          isPreviewMode={lockModalState.isPreview}
          onCompleteSalah={(mode) => {
            const matchedPending = !lockModalState.isPreview
              ? effectivePendingLocks.find((l) => l.prayerKey === lockModalState.slot.key)
              : null;
            const targetDateKey = matchedPending?.dateKey ?? schedule.dateKey;
            recordPrayerCompletion(lockModalState.slot.key, true, mode, targetDateKey);
            setLockModalState(null);
          }}
          onMissedSalah={() => {
            const matchedPending = !lockModalState.isPreview
              ? effectivePendingLocks.find((l) => l.prayerKey === lockModalState.slot.key)
              : null;
            const targetDateKey = matchedPending?.dateKey ?? schedule.dateKey;
            resolvePrayerDecision(lockModalState.slot.key, 'missed', 'none', targetDateKey);
            setLockModalState(null);
          }}
          onDismissPreviewOrGentle={handleCloseLockModal}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PrayFirstShell />
    </ErrorBoundary>
  );
}
