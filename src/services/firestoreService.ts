import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  FamilyLinkRecord,
  FocusSessionRecord,
  PendingPrayerLockRecord,
  PrayerHistoryDay,
  PrayerKey,
  QuranProgressState,
  SalahLockEventRecord,
  UserProfile,
} from '../types/prayfirst';
import { db, formatFirestoreError, handleFirestoreError, OperationType } from './firebase';

const LOCAL_PROFILE_KEY = 'prayfirst_profile_v1';
const LOCAL_HISTORY_KEY = 'prayfirst_history_v1';
const LOCAL_FOCUS_KEY = 'prayfirst_focus_v1';
const LOCAL_QURAN_KEY = 'prayfirst_quran_v1';
const LOCAL_LOCK_EVENTS_KEY = 'prayfirst_lock_events_v1';
const LOCAL_PENDING_LOCK_KEY = 'prayfirst_pending_lock_v1';
const LOCAL_PENDING_LOCKS_KEY = 'prayfirst_pending_locks_v1';
const LOCAL_MISSED_PRAYERS_KEY = 'prayfirst_missed_prayers_v1';
const LOCAL_AUTO_BLOCK_KEY = 'prayfirst_auto_block_new_apps_v1';

export function loadLocalAutoBlockNewApps(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(LOCAL_AUTO_BLOCK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveLocalAutoBlockNewApps(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCAL_AUTO_BLOCK_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function createDefaultProfile(uid = 'local-guest', displayName = 'Guest'): UserProfile {
  let detectedTz = 'UTC';
  try {
    detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    detectedTz = 'UTC';
  }

  return {
    uid,
    displayName: displayName.slice(0, 80) || 'PrayFirst User',
    onboardingCompleted: false,
    theme: 'system',
    language: 'en',
    location: {
      mode: 'manual',
      label: 'London, United Kingdom',
      latitude: 51.5074,
      longitude: -0.1278,
      timezone: detectedTz || 'Europe/London',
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
      autoBlockNewApps: loadLocalAutoBlockNewApps(),
    },
    protectedAppIds: [],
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

export function createEmptyPrayerHistoryDay(
  userId: string,
  dateKey: string,
  scheduledMap: Record<PrayerKey, string>,
): PrayerHistoryDay {
  return {
    userId,
    dateKey,
    prayers: {
      fajr: { completed: false, completedAtIso: '', method: 'none', scheduledTimeIso: scheduledMap.fajr },
      dhuhr: { completed: false, completedAtIso: '', method: 'none', scheduledTimeIso: scheduledMap.dhuhr },
      asr: { completed: false, completedAtIso: '', method: 'none', scheduledTimeIso: scheduledMap.asr },
      maghrib: { completed: false, completedAtIso: '', method: 'none', scheduledTimeIso: scheduledMap.maghrib },
      isha: { completed: false, completedAtIso: '', method: 'none', scheduledTimeIso: scheduledMap.isha },
    },
    protectedMinutes: 0,
    distractionsBlocked: 0,
  };
}

export function createDefaultQuranProgress(userId = 'local-guest'): QuranProgressState {
  return {
    userId,
    lastSurah: 1,
    lastAyah: 1,
    dailyGoalPages: 4,
    pagesReadToday: 0,
    bookmarkedSurahs: [],
    duaFavoriteIds: [],
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function sanitizeProfilePayload(profile: UserProfile, uid: string) {
  const payload: Record<string, unknown> = {
    uid,
    displayName: (profile.displayName || 'PrayFirst User').trim().slice(0, 80),
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    theme: ['light', 'dark', 'system'].includes(profile.theme) ? profile.theme : 'system',
    language: (profile.language || 'en').slice(0, 10),
    location: {
      mode: profile.location.mode === 'auto' ? 'auto' : 'manual',
      label: (profile.location.label || 'Selected Location').trim().slice(0, 120),
      latitude: clamp(Number(profile.location.latitude) || 0, -90, 90),
      longitude: clamp(Number(profile.location.longitude) || 0, -180, 180),
      timezone: (profile.location.timezone || 'UTC').slice(0, 64),
    },
    prayerSettings: {
      method: (profile.prayerSettings.method || 'karachi').slice(0, 40),
      madhab: profile.prayerSettings.madhab === 'hanafi' ? 'hanafi' : 'shafi',
      adjustments: {
        fajr: clamp(Math.round(profile.prayerSettings.adjustments.fajr), -60, 60),
        dhuhr: clamp(Math.round(profile.prayerSettings.adjustments.dhuhr), -60, 60),
        asr: clamp(Math.round(profile.prayerSettings.adjustments.asr), -60, 60),
        maghrib: clamp(Math.round(profile.prayerSettings.adjustments.maghrib), -60, 60),
        isha: clamp(Math.round(profile.prayerSettings.adjustments.isha), -60, 60),
      },
      notificationsEnabled: Boolean(profile.prayerSettings.notificationsEnabled),
      notifyBeforeMinutes: clamp(Math.round(profile.prayerSettings.notifyBeforeMinutes), 0, 60),
      notifyAtStart: Boolean(profile.prayerSettings.notifyAtStart),
      notifyLockActive: Boolean(profile.prayerSettings.notifyLockActive),
      notifyLockEnding: Boolean(profile.prayerSettings.notifyLockEnding),
    },
    lockSettings: {
      enabled: profile.lockSettings.enabled !== false,
      lockStyle: ['gentle', 'standard', 'strict'].includes(profile.lockSettings.lockStyle)
        ? profile.lockSettings.lockStyle
        : 'standard',
      completionMode: ['honor', 'janamaz', 'accountability'].includes(profile.lockSettings.completionMode)
        ? profile.lockSettings.completionMode
        : 'honor',
      gracePeriodMinutes: clamp(Math.round(profile.lockSettings.gracePeriodMinutes), 0, 15),
      durations: {
        fajr: clamp(Math.round(profile.lockSettings.durations.fajr), 5, 90),
        dhuhr: clamp(Math.round(profile.lockSettings.durations.dhuhr), 5, 90),
        asr: clamp(Math.round(profile.lockSettings.durations.asr), 5, 90),
        maghrib: clamp(Math.round(profile.lockSettings.durations.maghrib), 5, 90),
        isha: clamp(Math.round(profile.lockSettings.durations.isha), 5, 90),
      },
      jumuahModeEnabled: Boolean(profile.lockSettings.jumuahModeEnabled),
      antiBypassWarnings: Boolean(profile.lockSettings.antiBypassWarnings),
    },
    protectedAppIds: Array.from(new Set(profile.protectedAppIds))
      .slice(0, 40)
      .map((s) => String(s).slice(0, 100)),
    ramadanSettings: {
      enabled: Boolean(profile.ramadanSettings.enabled),
      suhoorReminderMinutes: clamp(Math.round(profile.ramadanSettings.suhoorReminderMinutes), 5, 90),
      iftarReminderMinutes: clamp(Math.round(profile.ramadanSettings.iftarReminderMinutes), 0, 60),
      dailyQuranPagesGoal: clamp(Math.round(profile.ramadanSettings.dailyQuranPagesGoal), 1, 100),
      lastTenNightsMode: Boolean(profile.ramadanSettings.lastTenNightsMode),
    },
    subscriptionTier: 'free',
  };

  if (profile.email) {
    payload.email = profile.email.slice(0, 160);
  }
  return payload;
}

export function normalizeProfileDefaults(raw: UserProfile): UserProfile {
  return {
    ...raw,
    lockSettings: {
      ...raw.lockSettings,
      enabled: raw.lockSettings?.enabled !== false,
      autoBlockNewApps:
        typeof raw.lockSettings?.autoBlockNewApps === 'boolean'
          ? raw.lockSettings.autoBlockNewApps
          : loadLocalAutoBlockNewApps(),
    },
  };
}

export function loadLocalProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (!raw) return null;
    return normalizeProfileDefaults(JSON.parse(raw) as UserProfile);
  } catch {
    return null;
  }
}

export function saveLocalProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalHistory(): Record<string, PrayerHistoryDay> {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, PrayerHistoryDay>;
  } catch {
    return {};
  }
}

export function saveLocalHistory(historyMap: Record<string, PrayerHistoryDay>): void {
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(historyMap));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalFocusSessions(): FocusSessionRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_FOCUS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as FocusSessionRecord[];
  } catch {
    return [];
  }
}

export function saveLocalFocusSessions(sessions: FocusSessionRecord[]): void {
  try {
    localStorage.setItem(LOCAL_FOCUS_KEY, JSON.stringify(sessions.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalQuranProgress(): QuranProgressState | null {
  try {
    const raw = localStorage.getItem(LOCAL_QURAN_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as QuranProgressState;
  } catch {
    return null;
  }
}

export function saveLocalQuranProgress(state: QuranProgressState): void {
  try {
    localStorage.setItem(LOCAL_QURAN_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalLockEvents(): SalahLockEventRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_LOCK_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SalahLockEventRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalLockEvents(events: SalahLockEventRecord[]): void {
  try {
    localStorage.setItem(LOCAL_LOCK_EVENTS_KEY, JSON.stringify(events.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPendingPrayerLock(): PendingPrayerLockRecord | null {
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPrayerLockRecord;
    if (!parsed || typeof parsed.dateKey !== 'string' || typeof parsed.prayerKey !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalPendingPrayerLock(lock: PendingPrayerLockRecord | null): void {
  try {
    if (!lock) {
      localStorage.removeItem(LOCAL_PENDING_LOCK_KEY);
    } else {
      localStorage.setItem(LOCAL_PENDING_LOCK_KEY, JSON.stringify(lock));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalPendingPrayerLocks(): PendingPrayerLockRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const rawList = localStorage.getItem(LOCAL_PENDING_LOCKS_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        return parsed
          .filter((item): item is PendingPrayerLockRecord => {
            if (!item || typeof item.dateKey !== 'string' || typeof item.prayerKey !== 'string') {
              return false;
            }
            const key = `${item.dateKey.trim()}_${item.prayerKey.trim().toLowerCase()}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .sort(
            (a, b) =>
              Date.parse(a.scheduledTimeIso || '') - Date.parse(b.scheduledTimeIso || ''),
          );
      }
    }
    const legacySingle = loadLocalPendingPrayerLock();
    return legacySingle ? [legacySingle] : [];
  } catch {
    return [];
  }
}

export function saveLocalPendingPrayerLocks(locks: PendingPrayerLockRecord[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const seen = new Set<string>();
    const normalized = locks
      .filter((item) => {
        const key = `${item.dateKey.trim()}_${item.prayerKey.trim().toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort(
        (a, b) => Date.parse(a.scheduledTimeIso || '') - Date.parse(b.scheduledTimeIso || ''),
      );
    if (normalized.length === 0) {
      localStorage.removeItem(LOCAL_PENDING_LOCKS_KEY);
      localStorage.removeItem(LOCAL_PENDING_LOCK_KEY);
    } else {
      localStorage.setItem(LOCAL_PENDING_LOCKS_KEY, JSON.stringify(normalized));
      localStorage.setItem(LOCAL_PENDING_LOCK_KEY, JSON.stringify(normalized[0]));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalMissedPrayers(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LOCAL_MISSED_PRAYERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function setLocalPrayerMissedStatus(
  dateKey: string,
  prayerKey: PrayerKey,
  missed: boolean,
  timestampIso: string = new Date().toISOString(),
): Record<string, string> {
  const map = { ...loadLocalMissedPrayers() };
  const compositeKey = `${dateKey.trim()}_${prayerKey.trim().toLowerCase()}`;
  if (missed) {
    if (!map[compositeKey]) {
      map[compositeKey] = timestampIso;
    }
  } else {
    delete map[compositeKey];
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_MISSED_PRAYERS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors
  }
  return map;
}

export function applyMissedFlagsToHistoryMap(
  historyMap: Record<string, PrayerHistoryDay>,
  missedMap: Record<string, string>,
  lockEvents: SalahLockEventRecord[] = [],
): Record<string, PrayerHistoryDay> {
  const result: Record<string, PrayerHistoryDay> = { ...historyMap };
  const missedEntries = new Map<string, string>(Object.entries(missedMap));
  for (const ev of lockEvents) {
    if (ev.status === 'ended' && !ev.completed) {
      const composite = `${ev.dateKey.trim()}_${ev.prayerKey}`;
      if (!missedEntries.has(composite)) {
        missedEntries.set(composite, ev.unlockedAtIso || ev.lockStartedAtIso);
      }
    }
  }

  for (const [composite, missedAtIso] of missedEntries.entries()) {
    const idx = composite.lastIndexOf('_');
    if (idx <= 0) continue;
    const dateKey = composite.slice(0, idx);
    const prayerKey = composite.slice(idx + 1) as PrayerKey;
    const day = result[dateKey];
    if (!day || !day.prayers?.[prayerKey] || day.prayers[prayerKey].completed) continue;
    result[dateKey] = {
      ...day,
      prayers: {
        ...day.prayers,
        [prayerKey]: {
          ...day.prayers[prayerKey],
          missed: true,
          missedAtIso: day.prayers[prayerKey].missedAtIso || missedAtIso,
        },
      },
    };
  }
  return result;
}

export function clearAllLocalCache(): void {
  try {
    localStorage.removeItem(LOCAL_PROFILE_KEY);
    localStorage.removeItem(LOCAL_HISTORY_KEY);
    localStorage.removeItem(LOCAL_FOCUS_KEY);
    localStorage.removeItem(LOCAL_QURAN_KEY);
    localStorage.removeItem(LOCAL_LOCK_EVENTS_KEY);
    localStorage.removeItem(LOCAL_PENDING_LOCK_KEY);
    localStorage.removeItem(LOCAL_PENDING_LOCKS_KEY);
    localStorage.removeItem(LOCAL_MISSED_PRAYERS_KEY);
    localStorage.removeItem('prayfirst_last_alive_ms_v1');
    localStorage.removeItem(LOCAL_AUTO_BLOCK_KEY);
  } catch {
    // Ignore
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(normalizeProfileDefaults(snap.data() as UserProfile));
    },
    (error) => {
      console.warn('Firestore profile listener fallback:', formatFirestoreError(error, OperationType.GET, path));
    },
  );
}

export async function saveUserProfileCloud(
  uid: string,
  profile: UserProfile,
  isNew: boolean,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const sanitized = sanitizeProfilePayload(profile, uid);

  try {
    if (isNew) {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          ...sanitized,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export function subscribePrayerHistory(
  uid: string,
  onData: (days: Record<string, PrayerHistoryDay>) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = `users/${uid}/prayerHistory`;
  const q = query(
    collection(db, 'users', uid, 'prayerHistory'),
    where('userId', '==', uid),
    orderBy('dateKey', 'desc'),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, PrayerHistoryDay> = {};
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as PrayerHistoryDay;
        map[d.dateKey] = d;
      });
      onData(map);
    },
    (error) => {
      console.warn('Firestore history listener fallback:', formatFirestoreError(error, OperationType.LIST, path));
    },
  );
}

export async function savePrayerHistoryDayCloud(
  uid: string,
  day: PrayerHistoryDay,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/prayerHistory/${day.dateKey}`;
  const ref = doc(db, 'users', uid, 'prayerHistory', day.dateKey);
  const sanitizeEntry = (entry: PrayerHistoryDay['prayers'][PrayerKey]) => ({
    completed: Boolean(entry.completed),
    completedAtIso: entry.completed ? entry.completedAtIso || '' : '',
    method: entry.completed ? entry.method : ('none' as const),
    scheduledTimeIso: entry.scheduledTimeIso || '',
  });
  try {
    await setDoc(ref, {
      userId: uid,
      dateKey: day.dateKey,
      prayers: {
        fajr: sanitizeEntry(day.prayers.fajr),
        dhuhr: sanitizeEntry(day.prayers.dhuhr),
        asr: sanitizeEntry(day.prayers.asr),
        maghrib: sanitizeEntry(day.prayers.maghrib),
        isha: sanitizeEntry(day.prayers.isha),
      },
      protectedMinutes: clamp(Math.round(day.protectedMinutes), 0, 1440),
      distractionsBlocked: clamp(Math.round(day.distractionsBlocked), 0, 5000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeFocusSessions(
  uid: string,
  onData: (sessions: FocusSessionRecord[]) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = `users/${uid}/focusSessions`;
  const q = query(
    collection(db, 'users', uid, 'focusSessions'),
    where('userId', '==', uid),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: FocusSessionRecord[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...(docSnap.data() as Omit<FocusSessionRecord, 'id'>) });
      });
      items.sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
      onData(items);
    },
    (error) => {
      console.warn('Firestore focus listener fallback:', formatFirestoreError(error, OperationType.LIST, path));
    },
  );
}

export async function createFocusSessionCloud(
  uid: string,
  session: FocusSessionRecord,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/focusSessions/${session.id}`;
  const ref = doc(db, 'users', uid, 'focusSessions', session.id);
  try {
    await setDoc(ref, {
      userId: uid,
      category: session.category,
      durationMinutes: clamp(Math.round(session.durationMinutes), 1, 480),
      blockedAppIds: session.blockedAppIds.slice(0, 40).map((s) => String(s).slice(0, 100)),
      status: 'active',
      startedAtIso: session.startedAtIso.slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function finishFocusSessionCloud(
  uid: string,
  sessionId: string,
  status: 'completed' | 'cancelled',
  endedAtIso: string,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/focusSessions/${sessionId}`;
  const ref = doc(db, 'users', uid, 'focusSessions', sessionId);
  try {
    await setDoc(
      ref,
      {
        status,
        endedAtIso: endedAtIso.slice(0, 40),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeLockEvents(
  uid: string,
  onData: (events: SalahLockEventRecord[]) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = `users/${uid}/lockEvents`;
  const q = query(collection(db, 'users', uid, 'lockEvents'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SalahLockEventRecord[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...(docSnap.data() as Omit<SalahLockEventRecord, 'id'>) });
      });
      items.sort((a, b) => b.lockStartedAtIso.localeCompare(a.lockStartedAtIso));
      onData(items);
    },
    (error) => {
      console.warn('Firestore lockEvents listener fallback:', formatFirestoreError(error, OperationType.LIST, path));
    },
  );
}

export async function createLockEventCloud(
  uid: string,
  event: SalahLockEventRecord,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/lockEvents/${event.id}`;
  const ref = doc(db, 'users', uid, 'lockEvents', event.id);
  try {
    await setDoc(ref, {
      userId: uid,
      prayerKey: event.prayerKey,
      prayerName: event.prayerName.slice(0, 24),
      dateKey: event.dateKey.slice(0, 10),
      lockStartedAtIso: event.lockStartedAtIso.slice(0, 40),
      completed: false,
      completionMethod: 'none',
      durationMinutes: clamp(Math.round(event.durationMinutes), 5, 90),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function finishLockEventCloud(
  uid: string,
  eventId: string,
  updates: {
    status: 'completed' | 'ended' | 'interrupted';
    completed: boolean;
    completionMethod: SalahLockEventRecord['completionMethod'];
    unlockedAtIso: string;
  },
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/lockEvents/${eventId}`;
  const ref = doc(db, 'users', uid, 'lockEvents', eventId);
  try {
    await setDoc(
      ref,
      {
        status: updates.status,
        completed: updates.completed,
        completionMethod: updates.completionMethod,
        unlockedAtIso: updates.unlockedAtIso.slice(0, 40),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeQuranProgress(
  uid: string,
  onData: (state: QuranProgressState | null) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = `users/${uid}/quranState/progress`;
  const ref = doc(db, 'users', uid, 'quranState', 'progress');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as QuranProgressState);
    },
    (error) => {
      console.warn('Firestore quran listener fallback:', formatFirestoreError(error, OperationType.GET, path));
    },
  );
}

export async function saveQuranProgressCloud(
  uid: string,
  state: QuranProgressState,
): Promise<void> {
  if (!db) return;
  const path = `users/${uid}/quranState/progress`;
  const ref = doc(db, 'users', uid, 'quranState', 'progress');
  try {
    await setDoc(ref, {
      userId: uid,
      lastSurah: clamp(Math.round(state.lastSurah), 1, 114),
      lastAyah: clamp(Math.round(state.lastAyah), 1, 286),
      dailyGoalPages: clamp(Math.round(state.dailyGoalPages), 1, 100),
      pagesReadToday: clamp(Math.round(state.pagesReadToday), 0, 604),
      bookmarkedSurahs: state.bookmarkedSurahs.slice(0, 114),
      duaFavoriteIds: state.duaFavoriteIds.slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createFamilyLinkCloud(
  parentUid: string,
  childUid: string,
  childLabel: string,
): Promise<void> {
  if (!db) return;
  const linkId = `link_${parentUid.slice(0, 16)}_${childUid.slice(0, 16)}_${Date.now()}`;
  const path = `familyLinks/${linkId}`;
  const ref = doc(db, 'familyLinks', linkId);
  try {
    await setDoc(ref, {
      parentUid,
      childUid: childUid.trim().slice(0, 128),
      childLabel: childLabel.trim().slice(0, 60) || 'Family Member',
      status: 'pending',
      shareConsistencyOnly: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeFamilyLinks(
  uid: string,
  onData: (links: FamilyLinkRecord[]) => void,
): Unsubscribe {
  if (!db) return () => {};
  const path = 'familyLinks';
  const qParent = query(collection(db, 'familyLinks'), where('parentUid', '==', uid));
  const qChild = query(collection(db, 'familyLinks'), where('childUid', '==', uid));

  let parentLinks: FamilyLinkRecord[] = [];
  let childLinks: FamilyLinkRecord[] = [];

  const emit = () => {
    const merged = new Map<string, FamilyLinkRecord>();
    [...parentLinks, ...childLinks].forEach((item) => merged.set(item.id, item));
    onData(Array.from(merged.values()));
  };

  const unsub1 = onSnapshot(
    qParent,
    (snap) => {
      parentLinks = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FamilyLinkRecord, 'id'>),
      }));
      emit();
    },
    (error) => {
      console.warn('Firestore familyLinks listener fallback:', formatFirestoreError(error, OperationType.LIST, path));
    },
  );

  const unsub2 = onSnapshot(
    qChild,
    (snap) => {
      childLinks = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FamilyLinkRecord, 'id'>),
      }));
      emit();
    },
    (error) => {
      console.warn('Firestore familyLinks listener fallback:', formatFirestoreError(error, OperationType.LIST, path));
    },
  );

  return () => {
    unsub1();
    unsub2();
  };
}

export async function updateFamilyLinkStatusCloud(
  linkId: string,
  status: 'active' | 'revoked',
): Promise<void> {
  if (!db) return;
  const path = `familyLinks/${linkId}`;
  try {
    await setDoc(
      doc(db, 'familyLinks', linkId),
      { status, updatedAt: serverTimestamp() },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAllCloudUserData(uid: string): Promise<void> {
  if (!db) return;
  const historySnap = await getDocs(
    query(collection(db, 'users', uid, 'prayerHistory'), where('userId', '==', uid)),
  );
  for (const d of historySnap.docs) {
    await deleteDoc(d.ref);
  }
  const focusSnap = await getDocs(
    query(collection(db, 'users', uid, 'focusSessions'), where('userId', '==', uid)),
  );
  for (const d of focusSnap.docs) {
    await deleteDoc(d.ref);
  }
  const quranSnap = await getDocs(
    query(collection(db, 'users', uid, 'quranState'), where('userId', '==', uid)),
  );
  for (const d of quranSnap.docs) {
    await deleteDoc(d.ref);
  }
  const lockEventsSnap = await getDocs(
    query(collection(db, 'users', uid, 'lockEvents'), where('userId', '==', uid)),
  );
  for (const d of lockEventsSnap.docs) {
    await deleteDoc(d.ref);
  }
  await deleteDoc(doc(db, 'users', uid));
}
