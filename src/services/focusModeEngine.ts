import type {
  NativeFocusSessionState,
  NativePendingFocusEvent,
} from './nativeAndroidBridge';
import type { FocusCategory, FocusSessionRecord } from '../types/prayfirst';

export const FOCUS_DURATION_PRESETS = [15, 25, 30, 45, 60, 90] as const;
export const MIN_FOCUS_DURATION_MINUTES = 1;
export const MAX_FOCUS_DURATION_MINUTES = 480;

const FOCUS_PREFS_STORAGE_KEY = 'prayfirst_focus_prefs_v1';
const VALID_CATEGORIES = new Set<FocusCategory>(['quran', 'study', 'work', 'reading', 'sleep']);

export interface FocusPreferences {
  category: FocusCategory;
  durationMinutes: number;
  selectedAppIds: string[];
}

export function validateFocusDuration(rawMinutes: unknown): {
  valid: boolean;
  normalizedMinutes?: number;
  error?: string;
} {
  const num = typeof rawMinutes === 'number' ? rawMinutes : Number(rawMinutes);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return {
      valid: false,
      error: 'Enter a whole number of minutes between 1 and 480.',
    };
  }
  if (num < MIN_FOCUS_DURATION_MINUTES || num > MAX_FOCUS_DURATION_MINUTES) {
    return {
      valid: false,
      error: `Focus duration must be between ${MIN_FOCUS_DURATION_MINUTES} and ${MAX_FOCUS_DURATION_MINUTES} minutes.`,
    };
  }
  return { valid: true, normalizedMinutes: num };
}

export function loadFocusPreferences(fallbackAppIds: string[]): FocusPreferences {
  const defaults: FocusPreferences = {
    category: 'quran',
    durationMinutes: 25,
    selectedAppIds: Array.from(new Set(fallbackAppIds)),
  };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(FOCUS_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const cat =
      typeof parsed.category === 'string' && VALID_CATEGORIES.has(parsed.category as FocusCategory)
        ? (parsed.category as FocusCategory)
        : defaults.category;
    const durCheck = validateFocusDuration(parsed.durationMinutes);
    const selectedAppIds = Array.isArray(parsed.selectedAppIds)
      ? Array.from(
          new Set(
            parsed.selectedAppIds
              .filter((item): item is string => typeof item === 'string')
              .map((s) => s.trim())
              .filter((s) => s.length > 0),
          ),
        )
      : defaults.selectedAppIds;
    return {
      category: cat,
      durationMinutes: durCheck.normalizedMinutes ?? defaults.durationMinutes,
      selectedAppIds,
    };
  } catch {
    return defaults;
  }
}

export function saveFocusPreferences(prefs: FocusPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      FOCUS_PREFS_STORAGE_KEY,
      JSON.stringify({
        category: VALID_CATEGORIES.has(prefs.category) ? prefs.category : 'quran',
        durationMinutes: validateFocusDuration(prefs.durationMinutes).normalizedMinutes ?? 25,
        selectedAppIds: Array.from(new Set(prefs.selectedAppIds)),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getFocusExpirationMs(session: Pick<FocusSessionRecord, 'startedAtIso' | 'durationMinutes' | 'expiresAtIso'>): number {
  if (session.expiresAtIso) {
    const parsed = Date.parse(session.expiresAtIso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const startMs = Date.parse(session.startedAtIso);
  if (Number.isFinite(startMs) && startMs > 0) {
    return startMs + session.durationMinutes * 60_000;
  }
  return 0;
}

export function isFocusSessionExpired(
  session: Pick<FocusSessionRecord, 'startedAtIso' | 'durationMinutes' | 'expiresAtIso' | 'status'>,
  nowMs: number,
): boolean {
  if (session.status !== 'active') return true;
  const expiresMs = getFocusExpirationMs(session);
  if (expiresMs <= 0) return true;
  return nowMs >= expiresMs;
}

export function formatFocusEndTime(expiresAtMs: number): string {
  try {
    return new Date(expiresAtMs).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function reconcileFocusSessionsState(params: {
  sessions: FocusSessionRecord[];
  userId: string;
  isNativeAndroid: boolean;
  nativeState?: NativeFocusSessionState | null;
  pendingEvents?: NativePendingFocusEvent[];
  nowMs: number;
}): {
  sessions: FocusSessionRecord[];
  changed: boolean;
  endedTransitions: { sessionId: string; status: 'completed' | 'cancelled'; endedAtIso: string }[];
} {
  const { sessions, userId, isNativeAndroid, nativeState, pendingEvents = [], nowMs } = params;
  let next = [...sessions];
  let changed = false;
  const endedTransitions: { sessionId: string; status: 'completed' | 'cancelled'; endedAtIso: string }[] = [];

  // 1. Apply any pending native Focus completion / early-finish events first
  for (const ev of pendingEvents) {
    const idx = next.findIndex((s) => s.id === ev.sessionId);
    if (idx >= 0) {
      const existing = next[idx];
      if (existing.status !== ev.status || existing.endedAtIso !== ev.endedAtIso) {
        next[idx] = {
          ...existing,
          status: ev.status,
          endedAtIso: ev.endedAtIso,
        };
        changed = true;
        endedTransitions.push({
          sessionId: existing.id,
          status: ev.status,
          endedAtIso: ev.endedAtIso,
        });
      }
    } else {
      next = [
        {
          id: ev.sessionId,
          userId,
          category: ev.category,
          durationMinutes: ev.durationMinutes,
          blockedAppIds: ev.blockedAppIds,
          status: ev.status,
          startedAtIso: ev.startedAtIso,
          endedAtIso: ev.endedAtIso,
        },
        ...next,
      ];
      changed = true;
    }
  }

  // 2. Synchronize active session strictly with native Android when on Android
  if (isNativeAndroid && nativeState) {
    if (nativeState.nativeAvailable && nativeState.active && nativeState.sessionId) {
      const expiresAtIso =
        nativeState.expiresAtIso ??
        (nativeState.expiresAtMs ? new Date(nativeState.expiresAtMs).toISOString() : undefined);
      const startedAtIso =
        nativeState.startedAtIso ??
        (nativeState.startedAtMs ? new Date(nativeState.startedAtMs).toISOString() : new Date(nowMs).toISOString());

      // Close any conflicting stale 'active' record that does not match native authority
      next = next.map((s) => {
        if (s.status === 'active' && s.id !== nativeState.sessionId) {
          changed = true;
          const expired = isFocusSessionExpired(s, nowMs);
          const status = expired ? 'completed' : 'cancelled';
          const endedAtIso = expired
            ? new Date(getFocusExpirationMs(s) || nowMs).toISOString()
            : new Date(nowMs).toISOString();
          endedTransitions.push({ sessionId: s.id, status, endedAtIso });
          return { ...s, status, endedAtIso };
        }
        return s;
      });

      const activeIdx = next.findIndex((s) => s.id === nativeState.sessionId);
      if (activeIdx >= 0) {
        const cur = next[activeIdx];
        const nextPackages = nativeState.protectedPackages ?? cur.blockedAppIds;
        if (
          cur.status !== 'active' ||
          cur.expiresAtIso !== expiresAtIso ||
          cur.blockedAppIds.length !== nextPackages.length
        ) {
          next[activeIdx] = {
            ...cur,
            status: 'active',
            startedAtIso,
            expiresAtIso,
            blockedAppIds: nextPackages,
            durationMinutes: nativeState.durationMinutes ?? cur.durationMinutes,
            category: nativeState.category ?? cur.category,
          };
          changed = true;
        }
      } else {
        next = [
          {
            id: nativeState.sessionId,
            userId,
            category: nativeState.category ?? 'quran',
            durationMinutes: nativeState.durationMinutes ?? 25,
            blockedAppIds: nativeState.protectedPackages ?? [],
            status: 'active',
            startedAtIso,
            expiresAtIso,
          },
          ...next,
        ];
        changed = true;
      }
    } else {
      // Native authority says Focus Mode is OFF (expired, finished on overlay, or bridge unavailable):
      // never leave a stale local/cloud session showing as active.
      next = next.map((s) => {
        if (s.status !== 'active') return s;
        changed = true;
        const expMs = getFocusExpirationMs(s);
        const expired = expMs > 0 && nowMs >= expMs;
        const status: 'completed' | 'cancelled' = expired ? 'completed' : 'cancelled';
        const endedAtIso = expired ? new Date(expMs).toISOString() : new Date(nowMs).toISOString();
        endedTransitions.push({ sessionId: s.id, status, endedAtIso });
        return { ...s, status, endedAtIso };
      });
    }
    return { sessions: next, changed, endedTransitions };
  }

  // 3. Browser / non-native preview timer expiration
  next = next.map((s) => {
    if (s.status === 'active' && isFocusSessionExpired(s, nowMs)) {
      changed = true;
      const expMs = getFocusExpirationMs(s);
      const endedAtIso = new Date(expMs > 0 ? expMs : nowMs).toISOString();
      endedTransitions.push({ sessionId: s.id, status: 'completed', endedAtIso });
      return { ...s, status: 'completed', endedAtIso };
    }
    return s;
  });

  return { sessions: next, changed, endedTransitions };
}
