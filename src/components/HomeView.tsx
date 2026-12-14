import React, { memo, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Lock,
  MapPin,
  Shield,
  XCircle,
} from 'lucide-react';
import { CALCULATION_METHODS } from '../services/prayerEngine';
import {
  evaluateSalahLockState,
  formatRemainingLockMinutes,
} from '../services/salahLockEngine';
import type {
  ComputedPrayerSlot,
  DailyPrayerSchedule,
  MainTab,
  PrayerHistoryDay,
  PrayerKey,
  SalahLockAttentionIssue,
  SalahLockRuntimeState,
  UserProfile,
} from '../types/prayfirst';

interface HomeViewProps {
  profile: UserProfile;
  schedule: DailyPrayerSchedule;
  todayHistory: PrayerHistoryDay;
  allHistory: Record<string, PrayerHistoryDay>;
  salahLockState?: SalahLockRuntimeState;
  onNavigateTab: (tab: MainTab) => void;
  onOpenProtectedApps: () => void;
  onOpenLockSettings?: () => void;
  onOpenLockSetup?: () => void;
  onResolveAttention?: (action: SalahLockAttentionIssue['recoveryAction']) => void;
  onTriggerLockPreview: (slot: ComputedPrayerSlot, isPreview?: boolean) => void;
  onTogglePrayerComplete: (prayerKey: PrayerKey) => void;
}

function getGreetingFromLocalTime(localTime: string): string {
  const hour = Number(localTime.split(':')[0]);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function computeActualStreakDays(
  historyMap: Record<string, PrayerHistoryDay>,
  todayKey: string,
): number {
  let hasAnyKey = false;
  for (const key in historyMap) {
    if (Object.prototype.hasOwnProperty.call(historyMap, key)) {
      hasAnyKey = true;
      break;
    }
  }
  if (!hasAnyKey) return 0;

  let streak = 0;
  let cursorMs = Date.parse(`${todayKey}T12:00:00Z`);

  for (let i = 0; i < 365; i++) {
    const key = new Date(cursorMs).toISOString().slice(0, 10);
    const day = historyMap[key];
    let completedCount = 0;
    if (day) {
      const p = day.prayers;
      if (p.fajr?.completed) completedCount++;
      if (p.dhuhr?.completed) completedCount++;
      if (p.asr?.completed) completedCount++;
      if (p.maghrib?.completed) completedCount++;
      if (p.isha?.completed) completedCount++;
    }

    if (completedCount === 5) {
      streak++;
      cursorMs -= 86400000;
    } else if (i === 0 && key === todayKey) {
      // Today may still be in progress; check yesterday
      cursorMs -= 86400000;
    } else {
      break;
    }
  }
  return streak;
}

export const HomeView: React.FC<HomeViewProps> = memo(({
  profile,
  schedule,
  todayHistory,
  allHistory,
  salahLockState,
  onNavigateTab,
  onOpenProtectedApps,
  onOpenLockSettings,
  onOpenLockSetup,
  onResolveAttention,
  onTriggerLockPreview,
  onTogglePrayerComplete,
}) => {
  const greeting = getGreetingFromLocalTime(schedule.localTime);
  const methodLabel = useMemo(
    () =>
      CALCULATION_METHODS.find((m) => m.id === profile.prayerSettings.method)?.name ??
      'Muslim World League',
    [profile.prayerSettings.method],
  );

  const completedTodayCount = useMemo(() => {
    const p = todayHistory.prayers;
    return (
      (p.fajr.completed ? 1 : 0) +
      (p.dhuhr.completed ? 1 : 0) +
      (p.asr.completed ? 1 : 0) +
      (p.maghrib.completed ? 1 : 0) +
      (p.isha.completed ? 1 : 0)
    );
  }, [todayHistory]);

  const streakDays = useMemo(
    () => computeActualStreakDays(allHistory, schedule.dateKey),
    [allHistory, schedule.dateKey],
  );

  const lockState =
    salahLockState ??
    evaluateSalahLockState({
      now: new Date(schedule.instantIso),
      profile,
      schedule,
      todayHistory,
    });
  const remainingLockText = formatRemainingLockMinutes(lockState.remaining) || 'Pending completion';
  const scheduleInstantMs = Date.parse(schedule.instantIso);

  return (
    <div className="space-y-6">

      {/* Greeting & Current Salah Status */}
      <section className="space-y-1.5">
        <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">{greeting}</p>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {schedule.statusHeading}
            </h1>
            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C] tabular-nums mt-0.5">
              {schedule.statusLead}
              <span aria-hidden="true"> · </span>
              <span>
                {schedule.nextPrayer.name} in {schedule.countdown.compact}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[200px]">{profile.location.label}</span>
          </div>
        </div>
      </section>

      {/* Active Salah Lock Banner (when enabled, apps selected, and active prayer window not yet completed) */}
      {lockState.status === 'active' && lockState.activePrayer && (
        <section className="rounded-2xl border border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E] dark:bg-[#2E7D63] text-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-white/90">
              <Lock className="w-3.5 h-3.5" />
              <span>Salah Lock Active</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{remainingLockText}</span>
            </div>
            <p className="text-lg font-semibold">
              {lockState.activePrayer.name} · Prayer time ({lockState.activePrayer.formattedTime})
            </p>
            <p className="text-xs text-white/85">
              Complete Salah to unlock · {lockState.appsSelectedCount} protected app
              {lockState.appsSelectedCount === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onTriggerLockPreview(lockState.activePrayer!, false)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white text-[#1B4D3E] text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-[#FAF9F6] transition-colors"
          >
            Complete Salah to Unlock
          </button>
        </section>
      )}

      {/* Primary Layout Grid: Next Prayer Card + Salah Lock Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Next Prayer Card */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">Next Prayer</p>
              <h2 className="text-3xl font-semibold tracking-tight">{schedule.nextPrayer.name}</h2>
              <p className="text-base text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                {schedule.nextPrayerIsTomorrow
                  ? `Tomorrow · ${schedule.nextPrayer.formattedTime}`
                  : schedule.nextPrayer.formattedTime}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Remaining</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B4D3E] dark:text-[#2E7D63] mt-0.5">
                {schedule.countdown.hms}
              </p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums mt-0.5">
                {schedule.countdown.compact} remaining
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E5E4DE] dark:border-[#2A2E2A] flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              {methodLabel}
              <span aria-hidden="true"> · </span>
              <span>{profile.prayerSettings.madhab === 'hanafi' ? 'Hanafi' : 'Standard'}</span>
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('salah')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <span>View Salah</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Salah Lock & Daily Progress Card */}
        <section className="lg:col-span-5 rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">
                {lockState.status === 'active'
                  ? 'Salah Lock Active'
                  : lockState.status === 'attention'
                    ? 'Salah Lock needs attention'
                    : 'Salah Lock'}
              </p>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] capitalize">
                {lockState.enabled ? `${profile.lockSettings.lockStyle} mode` : 'Off'}
              </span>
            </div>

            {lockState.status === 'disabled' ? (
              <div className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-4 space-y-2.5">
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                  {lockState.subheadline}
                </p>
                <button
                  type="button"
                  onClick={onOpenLockSettings ?? onOpenProtectedApps}
                  className="min-h-[40px] px-3.5 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] text-xs font-medium"
                >
                  Open Salah Lock Settings
                </button>
              </div>
            ) : lockState.status === 'no_apps' ? (
              <div className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-4 space-y-2.5">
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                  Choose the apps you want PrayFirst to protect during Salah.
                </p>
                <button
                  type="button"
                  onClick={onOpenProtectedApps}
                  className="min-h-[40px] px-3.5 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] text-xs font-medium"
                >
                  Select Protected Apps
                </button>
              </div>
            ) : lockState.status === 'active' && lockState.activePrayer ? (
              <div className="rounded-xl bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/15 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-[#1B4D3E] dark:text-[#9FD8C3]">
                  <span>{lockState.activePrayer.name} · Prayer time</span>
                  <span className="tabular-nums">{remainingLockText}</span>
                </div>
                <p className="text-sm font-semibold text-[#1C1D1B] dark:text-[#F2F2EE]">
                  Complete your prayer to unlock
                </p>
                <button
                  type="button"
                  onClick={() => onTriggerLockPreview(lockState.activePrayer!, false)}
                  className="min-h-[40px] px-3.5 rounded-lg bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium"
                >
                  Complete Salah
                </button>
              </div>
            ) : lockState.status === 'completed' ? (
              <div className="rounded-xl bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/15 p-4 space-y-1">
                <p className="text-sm font-semibold text-[#1B4D3E] dark:text-[#9FD8C3]">
                  Salah completed
                </p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Your selected apps are unlocked
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-2xl font-semibold tabular-nums">
                  {todayHistory.protectedMinutes > 0
                    ? `${todayHistory.protectedMinutes} min`
                    : `${profile.protectedAppIds.length} apps`}
                </p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  {lockState.status === 'attention'
                    ? lockState.subheadline
                    : todayHistory.protectedMinutes > 0
                      ? `Ready for your next prayer · ${todayHistory.protectedMinutes} min protected today.`
                      : `Ready for your next prayer · ${profile.protectedAppIds.length} apps selected.`}
                </p>
              </div>
            )}

            {lockState.needsAttention && lockState.attentionIssues.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 p-3 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Salah Lock needs attention
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      {lockState.attentionIssues[0].description}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const action = lockState.attentionIssues[0].recoveryAction;
                    if (onResolveAttention) {
                      onResolveAttention(action);
                    } else if (action === 'setup' && onOpenLockSetup) {
                      onOpenLockSetup();
                    } else {
                      onOpenProtectedApps();
                    }
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-[#191C19] border border-amber-500/30 text-[11px] font-medium whitespace-nowrap shrink-0"
                >
                  {lockState.attentionIssues[0].recoveryLabel}
                </button>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between gap-2">
            <div className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
              <span>{completedTodayCount}/5 prayers today</span>
              {streakDays > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[#9A7B3E] dark:text-[#C4A564] font-medium">
                    {streakDays} day streak
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onTriggerLockPreview(schedule.currentPrayer ?? schedule.nextPrayer, true)}
              className="min-h-[40px] px-3 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium hover:bg-[#F3F2EE] dark:hover:bg-[#212521] flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Shield className="w-3.5 h-3.5 text-[#1B4D3E] dark:text-[#2E7D63]" />
              <span>Preview Lock</span>
            </button>
          </div>
        </section>
      </div>

      {/* Today's Five Prayers */}
      <section className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Today&apos;s Prayers</h2>
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              Tap a prayer to record completion or review lock duration
            </p>
          </div>
          <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
            {completedTodayCount} of 5 completed
          </span>
        </div>

        <div className="divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
          {schedule.prayers.map((slot) => {
            const log = todayHistory.prayers[slot.key];
            const isPast = slot.time.getTime() <= scheduleInstantMs;
            const isNext = !schedule.nextPrayerIsTomorrow && schedule.nextPrayer.key === slot.key && !isPast;
            const isCurrent = schedule.currentPrayer?.key === slot.key;

            const isMissed = Boolean(log.missed && !log.completed);

            let statusLabel = 'Upcoming';
            if (log.completed) {
              statusLabel = 'Completed';
            } else if (isMissed) {
              statusLabel = 'Missed';
            } else if (isCurrent) {
              statusLabel = 'Current';
            } else if (isPast) {
              statusLabel = 'Not logged';
            }

            return (
              <div
                key={slot.key}
                className="px-5 py-3.5 min-h-[60px] flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => onTogglePrayerComplete(slot.key)}
                    aria-label={
                      log.completed
                        ? `Mark ${slot.name} as not completed`
                        : `Mark ${slot.name} as completed`
                    }
                    className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl hover:bg-[#F3F2EE] dark:hover:bg-[#212521] transition-colors shrink-0"
                  >
                    {log.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-[#1B4D3E] dark:text-[#2E7D63]" />
                    ) : isMissed ? (
                      <XCircle className="w-5 h-5 text-amber-700 dark:text-amber-300" />
                    ) : isCurrent || isNext ? (
                      <Clock className="w-5 h-5 text-[#9A7B3E] dark:text-[#C4A564]" />
                    ) : (
                      <Circle className="w-5 h-5 text-[#5B5E58]/50 dark:text-[#A0A49C]/50" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{slot.name}</span>
                      <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] font-arabic">
                        {slot.arabicName}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                      {statusLabel}
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{slot.lockDurationMinutes}m lock</span>
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-sm font-medium tabular-nums">{slot.formattedTime}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
});
