import { SELECTABLE_APPS } from '../data/catalog';
import type {
  AppCategory,
  FocusCategory,
  LockStyle,
  PrayerKey,
  SelectableAppItem,
} from '../types/prayfirst';

/**
 * Native Android Architecture Bridge
 *
 * Browser environments cannot intercept or block other installed Android apps
 * (such as YouTube, Instagram, or games). When running inside the Android Kotlin
 * container (e.g., via WebView JavascriptInterface `window.PrayFirstNative` or
 * Capacitor native plugin), this service delegates to user-consented Android APIs:
 *
 * 1. PackageManager -> Enumerate user-installed launchable apps
 * 2. UsageStatsManager (PACKAGE_USAGE_STATS) -> Detect foreground app launches
 * 3. AccessibilityService / SYSTEM_ALERT_WINDOW -> Present the calm Salah Lock screen
 * 4. AlarmManager (SCHEDULE_EXACT_ALARM) + Foreground Service -> Trigger locks at exact prayer times
 * 5. NotificationManager (POST_NOTIFICATIONS) -> Deliver Salah reminders & lock status
 *
 * Respects user control and Android platform policies: no uninstall blocking,
 * no hidden system bypasses, and transparent recovery when permissions are revoked.
 */

export type AndroidPermissionKey =
  | 'usage_stats'
  | 'display_over_apps'
  | 'exact_alarms'
  | 'notifications'
  | 'battery_optimization';

export interface AndroidPermissionStatus {
  key: AndroidPermissionKey;
  androidPermission: string;
  label: string;
  purpose: string;
  requiredForBlocking: boolean;
  granted: boolean;
}

export interface InstalledAppsResult {
  isDemoCatalog: boolean;
  sourceLabel: string;
  apps: SelectableAppItem[];
  discoveryFailed?: boolean;
  errorMessage?: string;
  autoBlockNewApps?: boolean;
  newlyAutoBlockedPackages?: string[];
  removedPackages?: string[];
}

export type NativeRecoveryState =
  | 'browser_preview'
  | 'healthy'
  | 'needs_setup'
  | 'permission_revoked'
  | 'service_stopped'
  | 'schedule_missing';

export interface ActivePendingLockPayload {
  dateKey: string;
  prayerKey: PrayerKey;
  prayerName: string;
  startIso?: string;
  endIso?: string;
  lockedSinceIso?: string;
}

export interface ProtectionHealthSnapshot {
  isNativeAndroid: boolean;
  bridgeConnected?: boolean;
  protectionServiceRunning: boolean;
  permissions: AndroidPermissionStatus[];
  missingPermissions: AndroidPermissionKey[];
  revokedPermissions: AndroidPermissionKey[];
  unavailableAppIds: string[];
  deviceTimeJumpDetected: boolean;
  scheduleSynchronized?: boolean;
  scheduleDateKey?: string | null;
  lastHeartbeatMs?: number | null;
  batteryOptimizationExempt?: boolean;
  recoveryState?: NativeRecoveryState;
  activePendingLock?: ActivePendingLockPayload | null;
  activePendingLocks?: ActivePendingLockPayload[];
}

export interface NativePendingCompletionEvent {
  eventId: string;
  prayerKey: PrayerKey;
  prayerName?: string;
  dateKey: string;
  completedAtIso: string;
  outcome?: 'completed' | 'missed';
  source: 'native_overlay';
}

export interface SyncLockSchedulePayload {
  enabled: boolean;
  protectedPackages: string[];
  lockStyle: LockStyle;
  gracePeriodMinutes: number;
  scheduleDateKey: string;
  timezone?: string;
  activePrayerKey?: PrayerKey | null;
  lockEndsAtIso?: string | null;
  windows?: {
    key: PrayerKey;
    name: string;
    dateKey?: string;
    startIso: string;
    endIso: string;
    completed: boolean;
    missed?: boolean;
  }[];
}

export interface NativeFocusSessionState {
  nativeAvailable: boolean;
  active: boolean;
  sessionId?: string;
  category?: FocusCategory;
  durationMinutes?: number;
  protectedPackages?: string[];
  startedAtIso?: string;
  expiresAtIso?: string;
  startedAtMs?: number;
  expiresAtMs?: number;
  remainingMs?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface NativePendingFocusEvent {
  eventId: string;
  sessionId: string;
  category: FocusCategory;
  durationMinutes: number;
  blockedAppIds: string[];
  startedAtIso: string;
  endedAtIso: string;
  status: 'completed' | 'cancelled';
}

export interface NativeLocationResult {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  provider?: string;
  cityName?: string;
  areaName?: string;
  countryName?: string;
  countryCode?: string;
  label?: string;
}

export interface AndroidAppBlockerInterface {
  isNativeAndroidRuntime(): boolean;
  getInstalledApps(): Promise<InstalledAppsResult>;
  getPermissionStatuses(): Promise<AndroidPermissionStatus[]>;
  getProtectionHealth(
    selectedAppIds: string[],
    options?: { deviceTimeJumpDetected?: boolean },
  ): Promise<ProtectionHealthSnapshot>;
  requestAndroidPermission(
    key: AndroidPermissionKey,
  ): Promise<{ openedSystemSettings: boolean; message: string }>;
  restartProtectionService(): Promise<{ restarted: boolean; message: string }>;
  syncLockScheduleToNative(
    payload: SyncLockSchedulePayload,
  ): Promise<{ syncedToNative: boolean; message: string }>;
  startNativeFocusSession(payload: {
    sessionId: string;
    category: FocusCategory;
    durationMinutes: number;
    protectedPackages: string[];
  }): Promise<NativeFocusSessionState>;
  stopNativeFocusSession(
    sessionId: string,
    reason: 'completed' | 'cancelled',
  ): Promise<NativeFocusSessionState>;
  getNativeFocusSessionState(): Promise<NativeFocusSessionState>;
  getPendingNativeFocusEvents(): Promise<NativePendingFocusEvent[]>;
  acknowledgeNativeFocusEvent(eventId: string): Promise<void>;
  getPendingNativeCompletions(): Promise<NativePendingCompletionEvent[]>;
  acknowledgeNativeCompletion(eventId: string): Promise<void>;
  notifyNativePrayerCompleted(prayerKey: PrayerKey, dateKey: string): Promise<void>;
  notifyNativePrayerMissed(prayerKey: PrayerKey, dateKey: string): Promise<void>;
  isAutoBlockNewAppsEnabled(): boolean;
  setAutoBlockNewApps(enabled: boolean): boolean;
  acknowledgeInstalledAppsDiff(): void;
  isNativeLocationSupported(): boolean;
  hasNativeLocationPermission(): boolean;
  requestNativeLocation(): Promise<NativeLocationResult>;
  isNativeGoogleSignInSupported(): boolean;
  signInWithNativeGoogle(): Promise<{ idToken: string }>;
  signOutNativeGoogle(): void;
  isDebugHost(): boolean;
  syncDebugSimulatedClock(active: boolean, baseSimulatedMs: number, baseRealMs: number): void;
}

export interface PrayFirstNativeApi {
  getPermissionStatusJson?: () => string;
  getInstalledAppsJson?: () => string;
  getInstalledAppsResultJson?: () => string;
  isAutoBlockNewAppsEnabled?: () => boolean;
  setAutoBlockNewApps?: (enabled: boolean) => boolean;
  acknowledgeInstalledAppsDiff?: () => void;
  getProtectionHealthJson?: () => string;
  isProtectionServiceRunning?: () => boolean;
  restartProtectionService?: () => boolean;
  openPermissionSettings?: (permissionKey: string) => void;
  syncSchedule?: (jsonPayload: string) => void;
  startFocusSession?: (jsonPayload: string) => string;
  stopFocusSession?: (sessionId: string, reason: string) => string;
  getFocusSessionStateJson?: () => string;
  getPendingFocusEventsJson?: () => string;
  acknowledgePendingFocusEvent?: (eventId: string) => void;
  getPendingCompletionsJson?: () => string;
  acknowledgePendingCompletion?: (eventId: string) => void;
  markPrayerCompleted?: (prayerKey: string, dateKey: string) => void;
  markPrayerMissed?: (prayerKey: string, dateKey: string) => void;
  hasLocationPermission?: () => boolean;
  requestCurrentLocation?: () => void;
  startGoogleSignIn?: () => void;
  signOutNativeGoogle?: () => void;
  isDebugBuild?: () => boolean;
  setDebugSimulatedClock?: (active: boolean, baseSimulatedMs: number, baseRealMs: number) => void;
}

interface PrayFirstNativeWindow extends Window {
  PrayFirstNative?: PrayFirstNativeApi;
  __prayFirstOnNativePrayerCompleted?: (payloadJson: string) => void;
  __prayFirstOnNativeFocusEvent?: (payloadJson: string) => void;
  __prayFirstOnNativeGoogleAuthResult?: (payloadJson: string) => void;
  __prayFirstOnNativeLocationResult?: (payloadJson: string) => void;
  __prayFirstOnInstalledAppsChanged?: (payloadJson: string) => void;
}

const GRANTED_HISTORY_STORAGE_KEY = 'prayfirst_granted_perms_v1';

function readPreviouslyGrantedKeys(): AndroidPermissionKey[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(GRANTED_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AndroidPermissionKey[]) : [];
  } catch {
    return [];
  }
}

function recordPreviouslyGrantedKeys(keys: AndroidPermissionKey[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = readPreviouslyGrantedKeys();
    const merged = Array.from(new Set([...prev, ...keys]));
    localStorage.setItem(GRANTED_HISTORY_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
}

function buildDefaultPermissions(
  notifGranted: boolean,
  includeBatteryOption = false,
): AndroidPermissionStatus[] {
  const perms: AndroidPermissionStatus[] = [
    {
      key: 'usage_stats',
      androidPermission: 'android.permission.PACKAGE_USAGE_STATS',
      label: 'Usage Access',
      purpose: 'Detects when a selected app opens during prayer time.',
      requiredForBlocking: true,
      granted: false,
    },
    {
      key: 'display_over_apps',
      androidPermission: 'android.permission.SYSTEM_ALERT_WINDOW',
      label: 'Display Over Other Apps',
      purpose: 'Shows the calm Salah Lock screen while your prayer is in progress.',
      requiredForBlocking: true,
      granted: false,
    },
    {
      key: 'exact_alarms',
      androidPermission: 'android.permission.SCHEDULE_EXACT_ALARM',
      label: 'Exact Alarms & Reminders',
      purpose: 'Starts Salah Lock at exact local prayer times even when offline.',
      requiredForBlocking: false,
      granted: false,
    },
    {
      key: 'notifications',
      androidPermission: 'android.permission.POST_NOTIFICATIONS',
      label: 'Notifications',
      purpose: 'Delivers gentle reminders before Salah and when lock begins.',
      requiredForBlocking: false,
      granted: notifGranted,
    },
  ];

  if (includeBatteryOption) {
    perms.push({
      key: 'battery_optimization',
      androidPermission: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
      label: 'Unrestricted Battery Usage (Recommended)',
      purpose:
        'Optional setting so Android does not pause prayer-time protection in the background.',
      requiredForBlocking: false,
      granted: false,
    });
  }

  return perms;
}

const VALID_PRAYER_KEYS = new Set<PrayerKey>(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
const VALID_APP_CATEGORIES = new Set<AppCategory>([
  'Social',
  'Video',
  'Games',
  'Entertainment',
  'Browsers',
  'Other',
]);

function normalizeAppCategory(raw: unknown): AppCategory {
  if (typeof raw === 'string' && VALID_APP_CATEGORIES.has(raw as AppCategory)) {
    return raw as AppCategory;
  }
  return 'Other';
}

export function isAndroidHostEnvironment(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const host = window.location?.hostname?.toLowerCase() ?? '';
      if (host === 'appassets.androidplatform.net') return true;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
      return /Android/i.test(navigator.userAgent);
    }
  } catch {
    // Ignore environment detection errors
  }
  return false;
}

function parseInstalledAppsArray(rawList: unknown[]): SelectableAppItem[] {
  const seenPackages = new Set<string>();
  const apps: SelectableAppItem[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawPackage = typeof rec.packageName === 'string' ? rec.packageName.trim() : '';
    if (!rawPackage) continue;
    if (rec.launchable === false || rec.installed === false) continue;

    const dedupeKey = rawPackage.toLowerCase();
    if (seenPackages.has(dedupeKey)) continue;

    const rawName =
      typeof rec.name === 'string' && rec.name.trim().length > 0
        ? rec.name.trim()
        : typeof rec.appName === 'string' && rec.appName.trim().length > 0
          ? rec.appName.trim()
          : '';
    if (!rawName) continue;

    seenPackages.add(dedupeKey);
    apps.push({
      id: typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : rawPackage,
      packageName: rawPackage,
      name: rawName,
      category: normalizeAppCategory(rec.category),
      iconRef:
        typeof rec.iconRef === 'string' && rec.iconRef.trim().length > 0
          ? rec.iconRef.trim()
          : undefined,
      launchable: true,
      installed: true,
    });
  }
  apps.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return apps;
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())),
  );
}

export function parseInstalledAppsResultPayload(payloadJson: string): InstalledAppsResult | null {
  try {
    const parsed = JSON.parse(payloadJson);
    if (Array.isArray(parsed)) {
      return {
        isDemoCatalog: false,
        sourceLabel: 'Installed Android Apps',
        apps: parseInstalledAppsArray(parsed),
      };
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.apps)) return null;
    const success = obj.success !== false;
    return {
      isDemoCatalog: false,
      sourceLabel: 'Installed Android Apps',
      apps: success ? parseInstalledAppsArray(obj.apps) : [],
      discoveryFailed: !success,
      errorMessage:
        !success && typeof obj.errorMessage === 'string' && obj.errorMessage.trim().length > 0
          ? obj.errorMessage.trim()
          : !success
            ? 'Unable to load installed apps from this device. Tap Retry to scan again.'
            : undefined,
      autoBlockNewApps:
        typeof obj.autoBlockNewApps === 'boolean' ? obj.autoBlockNewApps : undefined,
      newlyAutoBlockedPackages: parseStringArray(obj.newlyAutoBlockedPackages),
      removedPackages: parseStringArray(obj.removedPackages),
    };
  } catch {
    return null;
  }
}

export function getInitialInstalledAppsResult(isNativeAndroid: boolean): InstalledAppsResult {
  return {
    isDemoCatalog: !isNativeAndroid,
    sourceLabel: isNativeAndroid
      ? 'Installed Android Apps'
      : 'Demo / Test App List (Browser Preview)',
    apps: isNativeAndroid ? [] : SELECTABLE_APPS,
  };
}

export function resolveInstalledAppsResult(
  result: InstalledAppsResult,
  isNativeAndroid: boolean,
): InstalledAppsResult {
  if (isNativeAndroid && result.isDemoCatalog) {
    return {
      isDemoCatalog: false,
      sourceLabel: 'Installed Android Apps',
      apps: [],
      discoveryFailed: true,
      errorMessage:
        'Demo app catalog is disabled on Android. Tap Retry to load your installed apps.',
    };
  }
  return result;
}

export function reconcileProtectedAppIds(
  selectedIds: string[],
  installedAppsResult: InstalledAppsResult,
  isNativeAndroid: boolean,
): string[] {
  const dedupedSelected = Array.from(
    new Set(selectedIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );
  if (!isNativeAndroid || installedAppsResult.isDemoCatalog || installedAppsResult.discoveryFailed) {
    return dedupedSelected;
  }
  const availableKeys = new Set<string>();
  for (const app of installedAppsResult.apps) {
    if (app.installed === false || app.launchable === false) continue;
    availableKeys.add(app.id.trim().toLowerCase());
    availableKeys.add(app.packageName.trim().toLowerCase());
  }
  return dedupedSelected.filter((id) => availableKeys.has(id.toLowerCase()));
}

export interface AutoBlockStateReconciliationInput {
  installedAppsResult: InstalledAppsResult;
  isNativeAndroid: boolean;
  autoBlockNewApps: boolean;
  previousKnownAppIds: string[] | null;
  protectedAppIds: string[];
  activeFocusBlockedAppIds?: string[] | null;
  ownPackageName?: string;
}

export interface AutoBlockStateReconciliationResult {
  nextKnownAppIds: string[] | null;
  newlyAutoBlockedIds: string[];
  removedIds: string[];
  updatedProtectedAppIds: string[];
  updatedActiveFocusBlockedAppIds: string[] | null;
  protectedChanged: boolean;
  focusChanged: boolean;
}

export function reconcileAutoBlockCatalogDiff(
  input: AutoBlockStateReconciliationInput,
): AutoBlockStateReconciliationResult {
  const {
    installedAppsResult,
    isNativeAndroid,
    autoBlockNewApps,
    previousKnownAppIds,
    protectedAppIds,
    activeFocusBlockedAppIds = null,
    ownPackageName = 'com.prayfirst.android',
  } = input;

  if (!isNativeAndroid || installedAppsResult.isDemoCatalog || installedAppsResult.discoveryFailed) {
    return {
      nextKnownAppIds: previousKnownAppIds,
      newlyAutoBlockedIds: [],
      removedIds: [],
      updatedProtectedAppIds: protectedAppIds,
      updatedActiveFocusBlockedAppIds: activeFocusBlockedAppIds,
      protectedChanged: false,
      focusChanged: false,
    };
  }

  const eligibleIds = installedAppsResult.apps
    .filter(
      (a) =>
        a.installed !== false &&
        a.launchable !== false &&
        a.id.trim().toLowerCase() !== ownPackageName.toLowerCase(),
    )
    .map((a) => a.id.trim());
  const eligibleSet = new Set(eligibleIds);
  const eligibleLowerSet = new Set(eligibleIds.map((id) => id.toLowerCase()));

  const nativeAdded = (installedAppsResult.newlyAutoBlockedPackages ?? []).filter((id) =>
    eligibleLowerSet.has(id.toLowerCase()),
  );

  let jsNewlyInstalled: string[] = [];
  let jsRemoved: string[] = [];
  if (previousKnownAppIds !== null) {
    const prevLower = new Set(previousKnownAppIds.map((id) => id.trim().toLowerCase()));
    jsNewlyInstalled = eligibleIds.filter((id) => !prevLower.has(id.toLowerCase()));
    jsRemoved = previousKnownAppIds.filter((id) => !eligibleLowerSet.has(id.trim().toLowerCase()));
  }

  const additions = autoBlockNewApps
    ? Array.from(new Set([...nativeAdded, ...jsNewlyInstalled]))
    : [];
  const removedIds = Array.from(
    new Set([...(installedAppsResult.removedPackages ?? []), ...jsRemoved]),
  );
  const removedLowerSet = new Set(removedIds.map((id) => id.toLowerCase()));

  const cleanedProtected = protectedAppIds
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && eligibleSet.has(id) && !removedLowerSet.has(id.toLowerCase()));
  const updatedProtectedAppIds = Array.from(new Set([...cleanedProtected, ...additions]));
  const protectedChanged =
    updatedProtectedAppIds.length !== protectedAppIds.length ||
    updatedProtectedAppIds.some((id, idx) => id !== protectedAppIds[idx]);

  let updatedActiveFocusBlockedAppIds: string[] | null = activeFocusBlockedAppIds;
  let focusChanged = false;
  if (activeFocusBlockedAppIds !== null) {
    const cleanedFocus = activeFocusBlockedAppIds
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && eligibleSet.has(id) && !removedLowerSet.has(id.toLowerCase()));
    const nextFocus = Array.from(new Set([...cleanedFocus, ...additions]));
    focusChanged =
      nextFocus.length !== activeFocusBlockedAppIds.length ||
      nextFocus.some((id, idx) => id !== activeFocusBlockedAppIds[idx]);
    updatedActiveFocusBlockedAppIds = nextFocus;
  }

  return {
    nextKnownAppIds: eligibleIds,
    newlyAutoBlockedIds: additions,
    removedIds,
    updatedProtectedAppIds,
    updatedActiveFocusBlockedAppIds,
    protectedChanged,
    focusChanged,
  };
}

export async function loadUnifiedInstalledApps(
  bridge: Pick<AndroidAppBlockerInterface, 'getInstalledApps' | 'isNativeAndroidRuntime'>,
): Promise<InstalledAppsResult> {
  const isNativeAndroid = bridge.isNativeAndroidRuntime();
  try {
    const raw = await bridge.getInstalledApps();
    return resolveInstalledAppsResult(raw, isNativeAndroid);
  } catch {
    return isNativeAndroid
      ? {
          isDemoCatalog: false,
          sourceLabel: 'Installed Android Apps',
          apps: [],
          discoveryFailed: true,
          errorMessage: 'Unable to load installed apps from this device. Tap Retry to scan again.',
        }
      : getInitialInstalledAppsResult(false);
  }
}

export function subscribeInstalledAppsChanged(
  handler: (result: InstalledAppsResult) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as PrayFirstNativeWindow;
  const previous = win.__prayFirstOnInstalledAppsChanged;
  win.__prayFirstOnInstalledAppsChanged = (payloadJson: string) => {
    const parsed = parseInstalledAppsResultPayload(payloadJson);
    if (parsed) {
      handler(parsed);
    }
    if (previous) previous(payloadJson);
  };
  return () => {
    win.__prayFirstOnInstalledAppsChanged = previous;
  };
}

export function subscribeNativePrayerCompleted(
  handler: (event: NativePendingCompletionEvent) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as PrayFirstNativeWindow;
  const previous = win.__prayFirstOnNativePrayerCompleted;
  win.__prayFirstOnNativePrayerCompleted = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson);
      if (
        parsed &&
        typeof parsed.eventId === 'string' &&
        VALID_PRAYER_KEYS.has(parsed.prayerKey) &&
        typeof parsed.dateKey === 'string'
      ) {
        handler({
          eventId: parsed.eventId,
          prayerKey: parsed.prayerKey,
          prayerName: typeof parsed.prayerName === 'string' ? parsed.prayerName : undefined,
          dateKey: parsed.dateKey,
          completedAtIso:
            typeof parsed.completedAtIso === 'string'
              ? parsed.completedAtIso
              : new Date().toISOString(),
          outcome: parsed.outcome === 'missed' ? 'missed' : 'completed',
          source: 'native_overlay',
        });
      }
    } catch {
      // Ignore malformed native callback JSON
    }
    if (previous) previous(payloadJson);
  };
  return () => {
    win.__prayFirstOnNativePrayerCompleted = previous;
  };
}

const VALID_FOCUS_CATEGORIES = new Set<FocusCategory>(['quran', 'study', 'work', 'reading', 'sleep']);

function parseNativeFocusStateJson(raw: unknown): NativeFocusSessionState {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { nativeAvailable: false, active: false };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { nativeAvailable: false, active: false };
    }
    const nativeAvailable = parsed.nativeAvailable !== false;
    const active = Boolean(parsed.active);
    const categoryRaw = typeof parsed.category === 'string' ? parsed.category.trim().toLowerCase() : 'quran';
    const category = VALID_FOCUS_CATEGORIES.has(categoryRaw as FocusCategory)
      ? (categoryRaw as FocusCategory)
      : 'quran';
    const protectedPackages = Array.isArray(parsed.protectedPackages)
      ? parsed.protectedPackages.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : undefined;
    return {
      nativeAvailable,
      active,
      sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : undefined,
      category,
      durationMinutes:
        typeof parsed.durationMinutes === 'number' ? parsed.durationMinutes : undefined,
      protectedPackages,
      startedAtIso: typeof parsed.startedAtIso === 'string' ? parsed.startedAtIso : undefined,
      expiresAtIso: typeof parsed.expiresAtIso === 'string' ? parsed.expiresAtIso : undefined,
      startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : undefined,
      expiresAtMs: typeof parsed.expiresAtMs === 'number' ? parsed.expiresAtMs : undefined,
      remainingMs: typeof parsed.remainingMs === 'number' ? parsed.remainingMs : undefined,
      errorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : undefined,
      errorMessage: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : undefined,
    };
  } catch {
    return { nativeAvailable: false, active: false };
  }
}

function parseNativeFocusEventRecord(raw: unknown): NativePendingFocusEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const eventId = typeof item.eventId === 'string' ? item.eventId.trim() : '';
  const sessionId = typeof item.sessionId === 'string' ? item.sessionId.trim() : '';
  const status = item.status === 'completed' || item.status === 'cancelled' ? item.status : null;
  if (!eventId || !sessionId || !status) return null;
  const categoryRaw = typeof item.category === 'string' ? item.category.trim().toLowerCase() : 'quran';
  const category = VALID_FOCUS_CATEGORIES.has(categoryRaw as FocusCategory)
    ? (categoryRaw as FocusCategory)
    : 'quran';
  const blockedAppIds = Array.isArray(item.blockedAppIds)
    ? item.blockedAppIds.filter((pkg): pkg is string => typeof pkg === 'string' && pkg.trim().length > 0)
    : [];
  return {
    eventId,
    sessionId,
    category,
    durationMinutes:
      typeof item.durationMinutes === 'number' && item.durationMinutes > 0 ? item.durationMinutes : 25,
    blockedAppIds,
    startedAtIso:
      typeof item.startedAtIso === 'string' && item.startedAtIso.length > 0
        ? item.startedAtIso
        : new Date().toISOString(),
    endedAtIso:
      typeof item.endedAtIso === 'string' && item.endedAtIso.length > 0
        ? item.endedAtIso
        : new Date().toISOString(),
    status,
  };
}

export function subscribeNativeFocusEvent(
  handler: (event: NativePendingFocusEvent) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as PrayFirstNativeWindow;
  const previous = win.__prayFirstOnNativeFocusEvent;
  win.__prayFirstOnNativeFocusEvent = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson);
      const event = parseNativeFocusEventRecord(parsed);
      if (event) handler(event);
    } catch {
      // Ignore malformed native callback JSON
    }
    if (previous) previous(payloadJson);
  };
  return () => {
    win.__prayFirstOnNativeFocusEvent = previous;
  };
}

export function createAndroidBridge(
  nativeProvider?: () => PrayFirstNativeApi | undefined,
): AndroidAppBlockerInterface {
  const getNative = (): PrayFirstNativeApi | undefined => {
    try {
      if (nativeProvider) return nativeProvider();
      if (typeof window === 'undefined') return undefined;
      return (window as PrayFirstNativeWindow).PrayFirstNative;
    } catch {
      return undefined;
    }
  };

  let pendingNativeGoogleAuth: Promise<{ idToken: string }> | null = null;
  let pendingNativeLocation: Promise<NativeLocationResult> | null = null;

  const createCodedError = (message: string, code: string): Error & { code: string } => {
    const err = new Error(message) as Error & { code: string };
    err.code = code;
    return err;
  };

  return {
    isNativeAndroidRuntime(): boolean {
      if (getNative()) return true;
      return !nativeProvider && isAndroidHostEnvironment();
    },

    async getInstalledApps(): Promise<InstalledAppsResult> {
      const nativeApi = getNative();
      const onAndroid = Boolean(nativeApi) || (!nativeProvider && isAndroidHostEnvironment());

      if (nativeApi && typeof nativeApi.getInstalledAppsResultJson === 'function') {
        try {
          const parsed = parseInstalledAppsResultPayload(nativeApi.getInstalledAppsResultJson());
          if (parsed) {
            return parsed;
          }
        } catch {
          // Fall through cleanly to explicit Android failure state below
        }
        return {
          isDemoCatalog: false,
          sourceLabel: 'Installed Android Apps',
          apps: [],
          discoveryFailed: true,
          errorMessage: 'Unable to load installed apps from this device. Tap Retry to scan again.',
        };
      }

      if (nativeApi && typeof nativeApi.getInstalledAppsJson === 'function') {
        try {
          const parsed = JSON.parse(nativeApi.getInstalledAppsJson());
          if (Array.isArray(parsed)) {
            return {
              isDemoCatalog: false,
              sourceLabel: 'Installed Android Apps',
              apps: parseInstalledAppsArray(parsed),
            };
          }
        } catch {
          return {
            isDemoCatalog: false,
            sourceLabel: 'Installed Android Apps',
            apps: [],
            discoveryFailed: true,
            errorMessage: 'Unable to load installed apps from this device. Tap Retry to scan again.',
          };
        }
      }

      if (onAndroid) {
        return {
          isDemoCatalog: false,
          sourceLabel: 'Installed Android Apps',
          apps: [],
          discoveryFailed: true,
          errorMessage: 'Unable to load installed apps from Android right now. Tap Retry to scan again.',
        };
      }

      return {
        isDemoCatalog: true,
        sourceLabel: 'Demo / Test App List (Browser Preview)',
        apps: SELECTABLE_APPS,
      };
    },

    async getPermissionStatuses(): Promise<AndroidPermissionStatus[]> {
      const nativeApi = getNative();
      let notifGranted = false;
      try {
        notifGranted =
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted';
      } catch {
        notifGranted = false;
      }
      const defaults = buildDefaultPermissions(notifGranted, Boolean(nativeApi));

      if (nativeApi && typeof nativeApi.getPermissionStatusJson === 'function') {
        try {
          const parsed = JSON.parse(nativeApi.getPermissionStatusJson());
          if (Array.isArray(parsed)) {
            return defaults.map((def) => {
              const found = parsed.find((p) => p && p.key === def.key);
              return found ? { ...def, granted: Boolean(found.granted) } : def;
            });
          }
        } catch {
          // Fallback to defaults
        }
      }

      return defaults;
    },

    async getProtectionHealth(
      selectedAppIds: string[],
      options?: { deviceTimeJumpDetected?: boolean },
    ): Promise<ProtectionHealthSnapshot> {
      const nativeApi = getNative();
      const isNativeAndroid = Boolean(nativeApi);
      const permissions = await this.getPermissionStatuses();
      const { apps, isDemoCatalog } = await this.getInstalledApps();

      let nativeHealth: Record<string, unknown> | null = null;
      if (nativeApi && typeof nativeApi.getProtectionHealthJson === 'function') {
        try {
          const parsed = JSON.parse(nativeApi.getProtectionHealthJson());
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            nativeHealth = parsed as Record<string, unknown>;
          }
        } catch {
          nativeHealth = null;
        }
      }

      const currentlyGranted = permissions.filter((p) => p.granted).map((p) => p.key);
      if (isNativeAndroid && currentlyGranted.length > 0) {
        recordPreviouslyGrantedKeys(currentlyGranted);
      }

      const previouslyGranted = isNativeAndroid ? readPreviouslyGrantedKeys() : [];
      const requiredKeys: AndroidPermissionKey[] = ['usage_stats', 'display_over_apps'];

      const missingPermissions = permissions
        .filter((p) => p.requiredForBlocking && !p.granted)
        .map((p) => p.key);

      const nativeRevoked = Array.isArray(nativeHealth?.revokedPermissions)
        ? (nativeHealth?.revokedPermissions as AndroidPermissionKey[]).filter((k) =>
            requiredKeys.includes(k),
          )
        : [];
      const localRevoked = isNativeAndroid
        ? requiredKeys.filter(
            (key) =>
              previouslyGranted.includes(key) &&
              !permissions.find((p) => p.key === key)?.granted,
          )
        : [];
      const revokedPermissions = Array.from(new Set([...nativeRevoked, ...localRevoked]));

      const availableIds = new Set(apps.map((a) => a.id));
      const unavailableAppIds = isDemoCatalog
        ? []
        : selectedAppIds.filter((id) => !availableIds.has(id));

      let isServiceRunningFallback = missingPermissions.length === 0;
      if (nativeApi && typeof nativeApi.isProtectionServiceRunning === 'function') {
        try {
          isServiceRunningFallback = Boolean(nativeApi.isProtectionServiceRunning());
        } catch {
          isServiceRunningFallback = false;
        }
      }

      const protectionServiceRunning = isNativeAndroid
        ? typeof nativeHealth?.protectionServiceRunning === 'boolean'
          ? nativeHealth.protectionServiceRunning
          : isServiceRunningFallback
        : false;

      const scheduleSynchronized = isNativeAndroid
        ? typeof nativeHealth?.scheduleSynchronized === 'boolean'
          ? nativeHealth.scheduleSynchronized
          : true
        : true;

      const batteryPerm = permissions.find((p) => p.key === 'battery_optimization');
      const batteryOptimizationExempt =
        typeof nativeHealth?.batteryOptimizationExempt === 'boolean'
          ? nativeHealth.batteryOptimizationExempt
          : batteryPerm?.granted;

      const recoveryState: NativeRecoveryState = !isNativeAndroid
        ? 'browser_preview'
        : revokedPermissions.length > 0
          ? 'permission_revoked'
          : missingPermissions.length > 0
            ? 'needs_setup'
            : !protectionServiceRunning
              ? 'service_stopped'
              : !scheduleSynchronized
                ? 'schedule_missing'
                : 'healthy';

      const parsePendingLockObj = (raw: unknown): ActivePendingLockPayload | null => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const item = raw as Record<string, unknown>;
        if (
          typeof item.dateKey === 'string' &&
          VALID_PRAYER_KEYS.has(item.prayerKey as PrayerKey) &&
          typeof item.prayerName === 'string'
        ) {
          return {
            dateKey: item.dateKey,
            prayerKey: item.prayerKey as PrayerKey,
            prayerName: item.prayerName,
            startIso: typeof item.startIso === 'string' ? item.startIso : undefined,
            endIso: typeof item.endIso === 'string' ? item.endIso : undefined,
            lockedSinceIso:
              typeof item.lockedSinceIso === 'string' ? item.lockedSinceIso : undefined,
          };
        }
        return null;
      };

      const activePendingLock = parsePendingLockObj(nativeHealth?.activePendingLock);
      const rawPendingArray = Array.isArray(nativeHealth?.activePendingLocks)
        ? nativeHealth.activePendingLocks
        : [];
      const activePendingLocks = rawPendingArray
        .map((item) => parsePendingLockObj(item))
        .filter((item): item is ActivePendingLockPayload => item !== null);
      if (activePendingLock && activePendingLocks.length === 0) {
        activePendingLocks.push(activePendingLock);
      }

      return {
        isNativeAndroid,
        bridgeConnected: isNativeAndroid
          ? typeof nativeHealth?.bridgeConnected === 'boolean'
            ? nativeHealth.bridgeConnected
            : true
          : false,
        protectionServiceRunning,
        permissions,
        missingPermissions,
        revokedPermissions,
        unavailableAppIds,
        deviceTimeJumpDetected:
          Boolean(options?.deviceTimeJumpDetected) ||
          Boolean(nativeHealth?.deviceTimeJumpDetected),
        scheduleSynchronized,
        scheduleDateKey:
          typeof nativeHealth?.scheduleDateKey === 'string' ? nativeHealth.scheduleDateKey : null,
        lastHeartbeatMs:
          typeof nativeHealth?.lastHeartbeatMs === 'number' ? nativeHealth.lastHeartbeatMs : null,
        batteryOptimizationExempt,
        recoveryState,
        activePendingLock: activePendingLock ?? activePendingLocks[0] ?? null,
        activePendingLocks,
      };
    },

    async requestAndroidPermission(
      key: AndroidPermissionKey,
    ): Promise<{ openedSystemSettings: boolean; message: string }> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.openPermissionSettings === 'function') {
        try {
          nativeApi.openPermissionSettings(key);
          return {
            openedSystemSettings: true,
            message: 'Opened Android system permission screen.',
          };
        } catch {
          return {
            openedSystemSettings: false,
            message: 'Unable to open Android settings right now.',
          };
        }
      }

      if (key === 'notifications' && typeof window !== 'undefined' && 'Notification' in window) {
        try {
          const result = await Notification.requestPermission();
          return {
            openedSystemSettings: false,
            message:
              result === 'granted'
                ? 'Browser notification permission granted.'
                : 'You can enable notifications in Settings.',
          };
        } catch {
          return {
            openedSystemSettings: false,
            message: 'You can enable notifications in Settings.',
          };
        }
      }

      return {
        openedSystemSettings: false,
        message:
          'Browser preview mode: Android permission settings open automatically in the Android app build.',
      };
    },

    async restartProtectionService(): Promise<{ restarted: boolean; message: string }> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.restartProtectionService === 'function') {
        try {
          const ok = Boolean(nativeApi.restartProtectionService());
          return {
            restarted: ok,
            message: ok
              ? 'App protection service restarted.'
              : 'Unable to restart protection service. Check Android protection permissions.',
          };
        } catch {
          return {
            restarted: false,
            message: 'Unable to restart protection service right now.',
          };
        }
      }

      return {
        restarted: false,
        message: 'Protection service runs in the Android app build.',
      };
    },

    async syncLockScheduleToNative(
      payload: SyncLockSchedulePayload,
    ): Promise<{ syncedToNative: boolean; message: string }> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.syncSchedule === 'function') {
        try {
          nativeApi.syncSchedule(JSON.stringify(payload));
          return {
            syncedToNative: true,
            message: 'Schedule synced to Android AlarmManager and app protection service.',
          };
        } catch {
          return {
            syncedToNative: false,
            message: 'Schedule kept locally; native sync could not complete.',
          };
        }
      }

      return {
        syncedToNative: false,
        message:
          'Browser preview mode: Salah Lock schedule synced in app state. Native cross-app blocking activates on Android.',
      };
    },

    async startNativeFocusSession(payload): Promise<NativeFocusSessionState> {
      const nativeApi = getNative();
      if (!nativeApi) {
        return {
          nativeAvailable: false,
          active: false,
          errorCode: 'bridge_unavailable',
          errorMessage: 'Native Android protection bridge is unavailable.',
        };
      }
      if (typeof nativeApi.startFocusSession !== 'function') {
        return {
          nativeAvailable: false,
          active: false,
          errorCode: 'bridge_unavailable',
          errorMessage: 'Native Focus Mode bridge method is unavailable.',
        };
      }
      try {
        const raw = nativeApi.startFocusSession(JSON.stringify(payload));
        return parseNativeFocusStateJson(raw);
      } catch {
        return {
          nativeAvailable: false,
          active: false,
          errorCode: 'bridge_error',
          errorMessage: 'Failed to communicate with native Focus Mode protection.',
        };
      }
    },

    async stopNativeFocusSession(
      sessionId: string,
      reason: 'completed' | 'cancelled',
    ): Promise<NativeFocusSessionState> {
      const nativeApi = getNative();
      if (!nativeApi || typeof nativeApi.stopFocusSession !== 'function') {
        return { nativeAvailable: false, active: false };
      }
      try {
        const raw = nativeApi.stopFocusSession(sessionId, reason);
        return parseNativeFocusStateJson(raw);
      } catch {
        return { nativeAvailable: false, active: false };
      }
    },

    async getNativeFocusSessionState(): Promise<NativeFocusSessionState> {
      const nativeApi = getNative();
      if (!nativeApi || typeof nativeApi.getFocusSessionStateJson !== 'function') {
        return { nativeAvailable: false, active: false };
      }
      try {
        return parseNativeFocusStateJson(nativeApi.getFocusSessionStateJson());
      } catch {
        return { nativeAvailable: false, active: false };
      }
    },

    async getPendingNativeFocusEvents(): Promise<NativePendingFocusEvent[]> {
      const nativeApi = getNative();
      if (!nativeApi || typeof nativeApi.getPendingFocusEventsJson !== 'function') return [];
      try {
        const parsed = JSON.parse(nativeApi.getPendingFocusEventsJson());
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((item) => parseNativeFocusEventRecord(item))
          .filter((item): item is NativePendingFocusEvent => item !== null);
      } catch {
        return [];
      }
    },

    async acknowledgeNativeFocusEvent(eventId: string): Promise<void> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.acknowledgePendingFocusEvent === 'function') {
        try {
          nativeApi.acknowledgePendingFocusEvent(eventId);
        } catch {
          // Ignore bridge error safely
        }
      }
    },

    async getPendingNativeCompletions(): Promise<NativePendingCompletionEvent[]> {
      const nativeApi = getNative();
      if (!nativeApi || typeof nativeApi.getPendingCompletionsJson !== 'function') return [];
      try {
        const parsed = JSON.parse(nativeApi.getPendingCompletionsJson());
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(
            (ev) =>
              ev &&
              typeof ev.eventId === 'string' &&
              VALID_PRAYER_KEYS.has(ev.prayerKey) &&
              typeof ev.dateKey === 'string',
          )
          .map((ev) => ({
            eventId: ev.eventId,
            prayerKey: ev.prayerKey,
            prayerName: typeof ev.prayerName === 'string' ? ev.prayerName : undefined,
            dateKey: ev.dateKey,
            completedAtIso:
              typeof ev.completedAtIso === 'string' ? ev.completedAtIso : new Date().toISOString(),
            outcome: ev.outcome === 'missed' ? ('missed' as const) : ('completed' as const),
            source: 'native_overlay' as const,
          }));
      } catch {
        return [];
      }
    },

    async acknowledgeNativeCompletion(eventId: string): Promise<void> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.acknowledgePendingCompletion === 'function') {
        try {
          nativeApi.acknowledgePendingCompletion(eventId);
        } catch {
          // Ignore bridge error safely
        }
      }
    },

    async notifyNativePrayerCompleted(prayerKey: PrayerKey, dateKey: string): Promise<void> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.markPrayerCompleted === 'function') {
        try {
          nativeApi.markPrayerCompleted(prayerKey, dateKey);
        } catch {
          // Ignore bridge error safely
        }
      }
    },

    async notifyNativePrayerMissed(prayerKey: PrayerKey, dateKey: string): Promise<void> {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.markPrayerMissed === 'function') {
        try {
          nativeApi.markPrayerMissed(prayerKey, dateKey);
        } catch {
          // Ignore bridge error safely
        }
      }
    },

    isAutoBlockNewAppsEnabled(): boolean {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.isAutoBlockNewAppsEnabled === 'function') {
        try {
          return Boolean(nativeApi.isAutoBlockNewAppsEnabled());
        } catch {
          return false;
        }
      }
      return false;
    },

    setAutoBlockNewApps(enabled: boolean): boolean {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.setAutoBlockNewApps === 'function') {
        try {
          return Boolean(nativeApi.setAutoBlockNewApps(enabled));
        } catch {
          return enabled;
        }
      }
      return enabled;
    },

    acknowledgeInstalledAppsDiff(): void {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.acknowledgeInstalledAppsDiff === 'function') {
        try {
          nativeApi.acknowledgeInstalledAppsDiff();
        } catch {
          // Ignore bridge error safely
        }
      }
    },

    isNativeLocationSupported(): boolean {
      const nativeApi = getNative();
      return Boolean(nativeApi && typeof nativeApi.requestCurrentLocation === 'function');
    },

    hasNativeLocationPermission(): boolean {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.hasLocationPermission === 'function') {
        try {
          return Boolean(nativeApi.hasLocationPermission());
        } catch {
          return false;
        }
      }
      return false;
    },

    requestNativeLocation(): Promise<NativeLocationResult> {
      if (pendingNativeLocation) {
        return pendingNativeLocation;
      }
      const nativeApi = getNative();
      if (
        !nativeApi ||
        typeof nativeApi.requestCurrentLocation !== 'function' ||
        typeof window === 'undefined'
      ) {
        return Promise.reject(
          createCodedError(
            'Native Android GPS location is not available in this environment.',
            'location/unavailable',
          ),
        );
      }

      pendingNativeLocation = new Promise<NativeLocationResult>((resolve, reject) => {
        const win = window as PrayFirstNativeWindow;
        const previousHandler = win.__prayFirstOnNativeLocationResult;
        let settled = false;

        const cleanup = () => {
          win.__prayFirstOnNativeLocationResult = previousHandler;
          pendingNativeLocation = null;
        };

        const timeoutId = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            createCodedError(
              'GPS location request timed out. Please try again or choose your city manually.',
              'location/timeout',
            ),
          );
        }, 20_000);

        win.__prayFirstOnNativeLocationResult = (payloadJson: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          cleanup();
          try {
            const parsed = JSON.parse(payloadJson) as {
              status?: string;
              code?: string;
              message?: string;
              latitude?: number;
              longitude?: number;
              accuracyMeters?: number;
              provider?: string;
              cityName?: string;
              areaName?: string;
              countryName?: string;
              countryCode?: string;
              label?: string;
            };
            if (
              parsed?.status === 'success' &&
              typeof parsed.latitude === 'number' &&
              Number.isFinite(parsed.latitude) &&
              typeof parsed.longitude === 'number' &&
              Number.isFinite(parsed.longitude)
            ) {
              resolve({
                latitude: parsed.latitude,
                longitude: parsed.longitude,
                accuracyMeters:
                  typeof parsed.accuracyMeters === 'number' && Number.isFinite(parsed.accuracyMeters)
                    ? parsed.accuracyMeters
                    : undefined,
                provider: typeof parsed.provider === 'string' ? parsed.provider : undefined,
                cityName: typeof parsed.cityName === 'string' ? parsed.cityName : undefined,
                areaName: typeof parsed.areaName === 'string' ? parsed.areaName : undefined,
                countryName: typeof parsed.countryName === 'string' ? parsed.countryName : undefined,
                countryCode: typeof parsed.countryCode === 'string' ? parsed.countryCode : undefined,
                label: typeof parsed.label === 'string' ? parsed.label : undefined,
              });
              return;
            }
            const rawCode = parsed?.code || 'unavailable';
            const coded =
              rawCode === 'permission_denied'
                ? 'location/permission-denied'
                : rawCode === 'location_disabled'
                  ? 'location/disabled'
                  : rawCode === 'timeout'
                    ? 'location/timeout'
                    : 'location/unavailable';
            reject(
              createCodedError(
                parsed?.message || 'Unable to obtain your GPS location on this device.',
                coded,
              ),
            );
          } catch {
            reject(
              createCodedError(
                'Received an invalid GPS response from Android.',
                'location/invalid-response',
              ),
            );
          }
        };

        try {
          nativeApi.requestCurrentLocation?.();
        } catch {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeoutId);
            cleanup();
            reject(
              createCodedError(
                'Unable to start Android GPS location lookup.',
                'location/unavailable',
              ),
            );
          }
        }
      });

      return pendingNativeLocation;
    },

    isNativeGoogleSignInSupported(): boolean {
      const nativeApi = getNative();
      return Boolean(nativeApi && typeof nativeApi.startGoogleSignIn === 'function');
    },

    signInWithNativeGoogle(): Promise<{ idToken: string }> {
      if (pendingNativeGoogleAuth) {
        return pendingNativeGoogleAuth;
      }
      const nativeApi = getNative();
      if (
        !nativeApi ||
        typeof nativeApi.startGoogleSignIn !== 'function' ||
        typeof window === 'undefined'
      ) {
        return Promise.reject(
          createCodedError(
            'Native Android Google Sign-In is not available in this environment.',
            'auth/native-unavailable',
          ),
        );
      }

      pendingNativeGoogleAuth = new Promise<{ idToken: string }>((resolve, reject) => {
        const win = window as PrayFirstNativeWindow;
        const previousHandler = win.__prayFirstOnNativeGoogleAuthResult;
        let settled = false;

        const cleanup = () => {
          win.__prayFirstOnNativeGoogleAuthResult = previousHandler;
          pendingNativeGoogleAuth = null;
        };

        const timeoutId = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            createCodedError(
              'Google Sign-In timed out before completing. Please try again.',
              'auth/timeout',
            ),
          );
        }, 120_000);

        win.__prayFirstOnNativeGoogleAuthResult = (payloadJson: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          cleanup();
          try {
            const parsed = JSON.parse(payloadJson) as {
              status?: string;
              idToken?: string;
              code?: string;
              message?: string;
            };
            if (parsed?.status === 'success') {
              const token = typeof parsed.idToken === 'string' ? parsed.idToken.trim() : '';
              if (token.length > 0) {
                resolve({ idToken: token });
                return;
              }
              reject(
                createCodedError(
                  parsed.message || 'Google Sign-In did not return a valid ID token.',
                  parsed.code || 'auth/missing-id-token',
                ),
              );
              return;
            }
            if (parsed?.status === 'cancelled') {
              reject(
                createCodedError(
                  parsed.message || 'Google Sign-In was cancelled.',
                  parsed.code || 'auth/cancelled-by-user',
                ),
              );
              return;
            }
            reject(
              createCodedError(
                parsed?.message || 'Google Sign-In failed on Android.',
                parsed?.code || 'auth/native-sign-in-failed',
              ),
            );
          } catch {
            reject(
              createCodedError(
                'Received an invalid sign-in response from Android.',
                'auth/invalid-native-response',
              ),
            );
          }
        };

        try {
          nativeApi.startGoogleSignIn?.();
        } catch {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeoutId);
            cleanup();
            reject(
              createCodedError(
                'Unable to launch Android Google Sign-In.',
                'auth/native-launch-failed',
              ),
            );
          }
        }
      });

      return pendingNativeGoogleAuth;
    },

    signOutNativeGoogle(): void {
      const nativeApi = getNative();
      if (nativeApi && typeof nativeApi.signOutNativeGoogle === 'function') {
        try {
          nativeApi.signOutNativeGoogle();
        } catch {
          // Ignore native credential cleanup error safely
        }
      }
    },

    isDebugHost(): boolean {
      const nativeApi = getNative();
      try {
        return Boolean(
          nativeApi &&
            typeof nativeApi.isDebugBuild === 'function' &&
            nativeApi.isDebugBuild(),
        );
      } catch {
        return false;
      }
    },

    syncDebugSimulatedClock(
      active: boolean,
      baseSimulatedMs: number,
      baseRealMs: number,
    ): void {
      const nativeApi = getNative();
      if (
        nativeApi &&
        typeof nativeApi.isDebugBuild === 'function' &&
        nativeApi.isDebugBuild() &&
        typeof nativeApi.setDebugSimulatedClock === 'function'
      ) {
        try {
          nativeApi.setDebugSimulatedClock(active, baseSimulatedMs, baseRealMs);
        } catch {
          // Ignore bridge error safely
        }
      }
    },
  };
}

export const androidBridge: AndroidAppBlockerInterface = createAndroidBridge();
