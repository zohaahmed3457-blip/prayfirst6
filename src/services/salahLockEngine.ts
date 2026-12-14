import { formatCountdown } from './prayerEngine';
import type { ProtectionHealthSnapshot } from './nativeAndroidBridge';
import type {
  ComputedPrayerSlot,
  CountdownParts,
  DailyPrayerSchedule,
  PendingPrayerLockRecord,
  PrayerHistoryDay,
  SalahLockAttentionIssue,
  SalahLockChecklistItem,
  SalahLockRuntimeState,
  UserProfile,
} from '../types/prayfirst';

export interface EvaluateSalahLockInput {
  now: Date;
  profile: UserProfile;
  schedule: DailyPrayerSchedule;
  todayHistory: PrayerHistoryDay;
  health?: ProtectionHealthSnapshot;
  pendingLock?: PendingPrayerLockRecord | null;
  historyMap?: Record<string, PrayerHistoryDay>;
}

export interface SyncPendingPrayerLockInput {
  currentPendingLock: PendingPrayerLockRecord | null;
  now: Date;
  profile: UserProfile;
  schedule: DailyPrayerSchedule;
  todayHistory: PrayerHistoryDay;
  historyMap?: Record<string, PrayerHistoryDay>;
  simulated?: boolean;
  nativeActivePendingLock?: ProtectionHealthSnapshot['activePendingLock'];
}

export interface SyncPendingPrayerQueueInput {
  currentPendingLocks: PendingPrayerLockRecord[];
  now: Date;
  lastAliveMs?: number | null;
  profile: UserProfile;
  schedule: DailyPrayerSchedule;
  todayHistory: PrayerHistoryDay;
  historyMap?: Record<string, PrayerHistoryDay>;
  missedMap?: Record<string, string>;
  simulated?: boolean;
  nativeActivePendingLock?: ProtectionHealthSnapshot['activePendingLock'];
  nativeActivePendingLocks?: ProtectionHealthSnapshot['activePendingLocks'];
}

export function isPendingLockResolved(
  pending: PendingPrayerLockRecord,
  schedule: DailyPrayerSchedule,
  todayHistory: PrayerHistoryDay,
  historyMap?: Record<string, PrayerHistoryDay>,
  missedMap?: Record<string, string>,
): boolean {
  const dayRecord =
    historyMap?.[pending.dateKey] ??
    (pending.dateKey === schedule.dateKey ? todayHistory : undefined);
  const entry = dayRecord?.prayers?.[pending.prayerKey];
  if (entry?.completed || entry?.missed) return true;
  if (missedMap) {
    const composite = `${pending.dateKey.trim()}_${pending.prayerKey.trim().toLowerCase()}`;
    if (Boolean(missedMap[composite])) return true;
  }
  return false;
}

function isPendingLockCompleted(
  pending: PendingPrayerLockRecord,
  schedule: DailyPrayerSchedule,
  todayHistory: PrayerHistoryDay,
  historyMap?: Record<string, PrayerHistoryDay>,
  missedMap?: Record<string, string>,
): boolean {
  return isPendingLockResolved(pending, schedule, todayHistory, historyMap, missedMap);
}

function slotFromPendingLock(
  pending: PendingPrayerLockRecord,
  schedule: DailyPrayerSchedule,
): ComputedPrayerSlot {
  if (pending.dateKey === schedule.dateKey) {
    const matched = schedule.prayers.find((p) => p.key === pending.prayerKey);
    if (matched) return matched;
  }
  return {
    key: pending.prayerKey,
    name: pending.prayerName,
    arabicName: pending.arabicName || pending.prayerName,
    time: new Date(pending.scheduledTimeIso),
    formattedTime: pending.formattedTime,
    lockDurationMinutes: pending.lockDurationMinutes,
    lockEndTime: new Date(pending.lockEndTimeIso),
  };
}

export function syncPendingPrayerLockQueue({
  currentPendingLocks,
  now,
  lastAliveMs = null,
  profile,
  schedule,
  todayHistory,
  historyMap,
  missedMap,
  simulated = false,
  nativeActivePendingLock = null,
  nativeActivePendingLocks = [],
}: SyncPendingPrayerQueueInput): PendingPrayerLockRecord[] {
  const enabled = profile.lockSettings.enabled !== false;
  if (!enabled || profile.protectedAppIds.length === 0) {
    return [];
  }

  const queueMap = new Map<string, PendingPrayerLockRecord>();
  const addIfUnresolved = (item: PendingPrayerLockRecord) => {
    if (isPendingLockResolved(item, schedule, todayHistory, historyMap, missedMap)) {
      return;
    }
    const key = `${item.dateKey.trim()}_${item.prayerKey.trim().toLowerCase()}`;
    if (!queueMap.has(key)) {
      queueMap.set(key, item);
    }
  };

  for (const lock of currentPendingLocks) {
    addIfUnresolved(lock);
  }

  if (!simulated) {
    const nativeList =
      nativeActivePendingLocks && nativeActivePendingLocks.length > 0
        ? nativeActivePendingLocks
        : nativeActivePendingLock
          ? [nativeActivePendingLock]
          : [];
    for (const nativeItem of nativeList) {
      const matchingSlot = schedule.prayers.find((p) => p.key === nativeItem.prayerKey);
      addIfUnresolved({
        dateKey: nativeItem.dateKey,
        prayerKey: nativeItem.prayerKey,
        prayerName: nativeItem.prayerName,
        arabicName: matchingSlot?.arabicName ?? nativeItem.prayerName,
        formattedTime: matchingSlot?.formattedTime ?? '',
        scheduledTimeIso: nativeItem.startIso ?? now.toISOString(),
        lockEndTimeIso: nativeItem.endIso ?? now.toISOString(),
        lockDurationMinutes:
          profile.lockSettings.durations[nativeItem.prayerKey] ?? 25,
        activatedAtIso: nativeItem.lockedSinceIso ?? now.toISOString(),
        state: 'PENDING',
        simulated: false,
      });
    }
  }

  // Catch any windows that occurred while phone/app was off since lastAliveMs
  const nowMs = now.getTime();
  if (!simulated && lastAliveMs !== null && lastAliveMs > 0 && nowMs > lastAliveMs) {
    for (const slot of schedule.prayers) {
      const startMs = slot.time.getTime();
      const endMs = slot.lockEndTime.getTime();
      if (startMs <= nowMs && endMs > lastAliveMs) {
        const entry = todayHistory.prayers[slot.key];
        const composite = `${schedule.dateKey.trim()}_${slot.key}`;
        if (!entry?.completed && !entry?.missed && !missedMap?.[composite]) {
          addIfUnresolved({
            dateKey: schedule.dateKey,
            prayerKey: slot.key,
            prayerName: slot.name,
            arabicName: slot.arabicName,
            formattedTime: slot.formattedTime,
            scheduledTimeIso: slot.time.toISOString(),
            lockEndTimeIso: slot.lockEndTime.toISOString(),
            lockDurationMinutes: slot.lockDurationMinutes,
            activatedAtIso: slot.time.toISOString(),
            state: 'PENDING',
            simulated: false,
          });
        }
      }
    }
  }

  const activeSlot = schedule.activeLockPrayer;
  if (activeSlot) {
    const entry = todayHistory.prayers[activeSlot.key];
    const composite = `${schedule.dateKey.trim()}_${activeSlot.key}`;
    if (!entry?.completed && !entry?.missed && !missedMap?.[composite]) {
      addIfUnresolved({
        dateKey: schedule.dateKey,
        prayerKey: activeSlot.key,
        prayerName: activeSlot.name,
        arabicName: activeSlot.arabicName,
        formattedTime: activeSlot.formattedTime,
        scheduledTimeIso: activeSlot.time.toISOString(),
        lockEndTimeIso: activeSlot.lockEndTime.toISOString(),
        lockDurationMinutes: activeSlot.lockDurationMinutes,
        activatedAtIso: now.toISOString(),
        state: 'PENDING',
        simulated,
      });
    }
  }

  return Array.from(queueMap.values()).sort((a, b) => {
    const diff = Date.parse(a.scheduledTimeIso) - Date.parse(b.scheduledTimeIso);
    if (!Number.isNaN(diff) && diff !== 0) return diff;
    return a.dateKey.localeCompare(b.dateKey);
  });
}

export function getOverduePendingPrayerLocks(
  pendingLocks: PendingPrayerLockRecord[],
  now: Date,
  schedule?: DailyPrayerSchedule,
  todayHistory?: PrayerHistoryDay,
  historyMap?: Record<string, PrayerHistoryDay>,
  missedMap?: Record<string, string>,
): PendingPrayerLockRecord[] {
  const nowMs = now.getTime();
  return pendingLocks.filter((lock) => {
    if (schedule && todayHistory && isPendingLockResolved(lock, schedule, todayHistory, historyMap, missedMap)) {
      return false;
    }
    const endMs = Date.parse(lock.lockEndTimeIso);
    return !Number.isNaN(endMs) && nowMs >= endMs;
  });
}

export function syncPendingPrayerLockState({
  currentPendingLock,
  now,
  profile,
  schedule,
  todayHistory,
  historyMap,
  simulated = false,
  nativeActivePendingLock = null,
}: SyncPendingPrayerLockInput): PendingPrayerLockRecord | null {
  const queue = syncPendingPrayerLockQueue({
    currentPendingLocks: currentPendingLock ? [currentPendingLock] : [],
    now,
    profile,
    schedule,
    todayHistory,
    historyMap,
    simulated,
    nativeActivePendingLock,
  });
  return queue[0] ?? null;
}

export function createDefaultHealthSnapshot(
  isNativeAndroid = false,
): ProtectionHealthSnapshot {
  return {
    isNativeAndroid,
    protectionServiceRunning: isNativeAndroid,
    permissions: [],
    missingPermissions: [],
    revokedPermissions: [],
    unavailableAppIds: [],
    deviceTimeJumpDetected: false,
  };
}

export function formatRemainingLockMinutes(remaining: CountdownParts | null): string {
  if (!remaining) return '';
  const totalMinutes = Math.ceil(remaining.differenceMilliseconds / 60000);
  if (totalMinutes <= 0) return 'Less than 1 min remaining';
  if (totalMinutes === 1) return '1 min remaining';
  return `${totalMinutes} min remaining`;
}

export function evaluateSalahLockState({
  now,
  profile,
  schedule,
  todayHistory,
  health = createDefaultHealthSnapshot(false),
  pendingLock = null,
  historyMap,
}: EvaluateSalahLockInput): SalahLockRuntimeState {
  const enabled = profile.lockSettings.enabled !== false;
  const appsSelectedCount = profile.protectedAppIds.length;
  const activeSlot = schedule.activeLockPrayer;
  const activePrayerLog = activeSlot ? todayHistory.prayers[activeSlot.key] : null;
  const isActivePrayerCompleted = Boolean(activePrayerLog?.completed);
  const hasUncompletedPendingLock =
    Boolean(pendingLock) &&
    !isPendingLockCompleted(pendingLock!, schedule, todayHistory, historyMap);

  const attentionIssues: SalahLockAttentionIssue[] = [];

  if (enabled && appsSelectedCount > 0 && health.isNativeAndroid) {
    if (health.revokedPermissions.length > 0) {
      attentionIssues.push({
        code: 'permission_revoked',
        title: 'Protection permission turned off',
        description:
          'A required Android permission was revoked. Restore access so PrayFirst can protect your selected apps.',
        recoveryAction: 'setup',
        recoveryLabel: 'Set Up Protection',
      });
    } else if (health.missingPermissions.length > 0) {
      attentionIssues.push({
        code: 'permission_missing',
        title: 'Android protection permission required',
        description:
          'PrayFirst needs permission to protect selected apps during your prayer times.',
        recoveryAction: 'setup',
        recoveryLabel: 'Set Up Protection',
      });
    }

    if (!health.protectionServiceRunning && health.missingPermissions.length === 0) {
      attentionIssues.push({
        code: 'service_stopped',
        title: 'App protection service paused',
        description:
          'The background protection service stopped. Restart protection to resume prayer-time locks.',
        recoveryAction: 'setup',
        recoveryLabel: 'Set Up Protection',
      });
    }
  }

  if (enabled && health.unavailableAppIds.length > 0) {
    attentionIssues.push({
      code: 'apps_unavailable',
      title: 'Selected apps unavailable',
      description:
        `${health.unavailableAppIds.length} selected app${health.unavailableAppIds.length === 1 ? ' is' : 's are'} no longer available on this device.`,
      recoveryAction: 'apps',
      recoveryLabel: 'Review Selected Apps',
    });
  }

  if (enabled && health.deviceTimeJumpDetected) {
    attentionIssues.push({
      code: 'time_changed',
      title: 'Device time changed',
      description:
        'A significant time change was detected. Review your schedule so your prayer windows stay accurate.',
      recoveryAction: 'sync',
      recoveryLabel: 'Refresh Schedule',
    });
  }

  const scheduleReady = schedule.prayers.length === 5;
  const locationReady = Boolean(profile.location.label && profile.location.timezone);
  const permissionsReady = health.isNativeAndroid
    ? health.missingPermissions.length === 0 && health.revokedPermissions.length === 0
    : false;

  const setupChecklist: SalahLockChecklistItem[] = [
    {
      id: 'schedule',
      label: 'Prayer schedule ready',
      ready: scheduleReady,
      detail: scheduleReady
        ? `${schedule.dateKey} (${schedule.prayers.length} daily prayers calculated)`
        : 'Waiting for daily prayer calculation',
    },
    {
      id: 'location',
      label: 'Location ready',
      ready: locationReady,
      detail: locationReady ? `${profile.location.label} · ${schedule.timezone}` : 'Location needed',
    },
    {
      id: 'enabled',
      label: 'Salah Lock enabled',
      ready: enabled && appsSelectedCount > 0,
      detail: !enabled
        ? 'Currently off in Salah Lock settings'
        : appsSelectedCount === 0
          ? 'Enabled · Select distracting apps to protect'
          : `Enabled · ${appsSelectedCount} app${appsSelectedCount === 1 ? '' : 's'} selected`,
    },
    {
      id: 'permission',
      label: permissionsReady
        ? 'Android protection permission granted'
        : 'Android protection permission required',
      ready: permissionsReady,
      detail: health.isNativeAndroid
        ? permissionsReady
          ? 'Usage Access and Display Over Other Apps are active.'
          : 'Grant Android permissions to pause selected apps during prayer times.'
        : 'Browser preview cannot enforce Android app locks. Permissions apply in the Android build.',
    },
  ];

  const needsAttention = attentionIssues.length > 0;

  if (!enabled) {
    return {
      status: 'disabled',
      enabled: false,
      appsSelectedCount,
      activePrayer: activeSlot,
      remaining: null,
      headline: 'Salah Lock is off',
      subheadline: 'Turn on Salah Lock in Settings to protect your prayer time.',
      canUnlock: false,
      needsAttention: false,
      attentionIssues: [],
      setupChecklist,
    };
  }

  if (appsSelectedCount === 0) {
    return {
      status: 'no_apps',
      enabled: true,
      appsSelectedCount: 0,
      activePrayer: activeSlot,
      remaining: null,
      headline: 'Salah Lock',
      subheadline: 'Choose apps to restrict during your prayer times.',
      canUnlock: false,
      needsAttention,
      attentionIssues,
      setupChecklist,
    };
  }

  if (hasUncompletedPendingLock && pendingLock) {
    const resolvedSlot = slotFromPendingLock(pendingLock, schedule);
    const isWithinOriginalWindow = now.getTime() < resolvedSlot.lockEndTime.getTime();
    const remaining = isWithinOriginalWindow ? formatCountdown(resolvedSlot.lockEndTime, now) : null;
    return {
      status: 'active',
      enabled: true,
      appsSelectedCount,
      activePrayer: resolvedSlot,
      remaining,
      headline: 'Salah Lock Active',
      subheadline: isWithinOriginalWindow
        ? 'Complete your prayer to unlock'
        : 'Prayer window ended · Complete your prayer to unlock',
      canUnlock: true,
      needsAttention,
      attentionIssues,
      setupChecklist,
    };
  }

  if (activeSlot && isActivePrayerCompleted) {
    return {
      status: 'completed',
      enabled: true,
      appsSelectedCount,
      activePrayer: activeSlot,
      remaining: null,
      headline: 'Salah completed',
      subheadline: 'Your selected apps are unlocked',
      canUnlock: false,
      needsAttention,
      attentionIssues,
      setupChecklist,
    };
  }

  if (activeSlot && !isActivePrayerCompleted) {
    const remaining = formatCountdown(activeSlot.lockEndTime, now);
    return {
      status: 'active',
      enabled: true,
      appsSelectedCount,
      activePrayer: activeSlot,
      remaining,
      headline: 'Salah Lock Active',
      subheadline: 'Complete your prayer to unlock',
      canUnlock: true,
      needsAttention,
      attentionIssues,
      setupChecklist,
    };
  }

  if (needsAttention) {
    return {
      status: 'attention',
      enabled: true,
      appsSelectedCount,
      activePrayer: null,
      remaining: null,
      headline: 'Salah Lock needs attention',
      subheadline: attentionIssues[0].description,
      canUnlock: false,
      needsAttention: true,
      attentionIssues,
      setupChecklist,
    };
  }

  return {
    status: 'inactive',
    enabled: true,
    appsSelectedCount,
    activePrayer: null,
    remaining: null,
    headline: 'Salah Lock',
    subheadline: 'Ready for your next prayer',
    canUnlock: false,
    needsAttention: false,
    attentionIssues: [],
    setupChecklist,
  };
}

