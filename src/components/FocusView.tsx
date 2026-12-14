import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, Play, Shield, Smartphone, Square } from 'lucide-react';
import {
  FOCUS_DURATION_PRESETS,
  formatFocusEndTime,
  getFocusExpirationMs,
  validateFocusDuration,
} from '../services/focusModeEngine';
import {
  androidBridge,
  getInitialInstalledAppsResult,
  type AndroidPermissionKey,
} from '../services/nativeAndroidBridge';
import { formatCountdown } from '../services/prayerEngine';
import type {
  FocusCategory,
  FocusSessionRecord,
  SelectableAppItem,
  UserProfile,
} from '../types/prayfirst';
import { AppIconBadge } from './AppIconBadge';

interface FocusViewProps {
  profile: UserProfile;
  sessions: FocusSessionRecord[];
  isNativeAndroid: boolean;
  availableApps?: SelectableAppItem[];
  appsLoading?: boolean;
  appsError?: string | null;
  missingPermissions?: AndroidPermissionKey[];
  focusError?: string | null;
  initialCategory?: FocusCategory;
  initialDurationMinutes?: number;
  initialSelectedAppIds?: string[];
  now: Date;
  onStartSession: (
    category: FocusCategory,
    durationMinutes: number,
    blockedAppIds: string[],
  ) => void | Promise<boolean | void>;
  onEndSession: (sessionId: string, status: 'completed' | 'cancelled') => void;
  onOpenPermissionsSetup?: () => void;
  onRetryInstalledApps?: () => Promise<unknown> | void;
  onPreferencesChange?: (prefs: {
    category: FocusCategory;
    durationMinutes: number;
    selectedAppIds: string[];
  }) => void;
}

const FOCUS_CATEGORIES: { id: FocusCategory; label: string; description: string }[] = [
  { id: 'quran', label: 'Quran', description: 'Uninterrupted recitation and reflection' },
  { id: 'study', label: 'Study', description: 'Deep learning without feeds or video' },
  { id: 'work', label: 'Work', description: 'Focused deep work block' },
  { id: 'reading', label: 'Reading', description: 'Quiet book or article reading' },
  { id: 'sleep', label: 'Sleep', description: 'Evening wind-down before rest' },
];

export const FocusView: React.FC<FocusViewProps> = memo(({
  profile,
  sessions,
  isNativeAndroid,
  availableApps,
  appsLoading = false,
  appsError = null,
  missingPermissions = [],
  focusError = null,
  initialCategory,
  initialDurationMinutes,
  initialSelectedAppIds,
  now,
  onStartSession,
  onEndSession,
  onOpenPermissionsSetup,
  onRetryInstalledApps,
  onPreferencesChange,
}) => {
  const effectiveNativeAndroid = isNativeAndroid || androidBridge.isNativeAndroidRuntime();
  const [category, setCategory] = useState<FocusCategory>(initialCategory ?? 'quran');
  const [durationMinutes, setDurationMinutes] = useState<number>(initialDurationMinutes ?? 25);
  const [isCustomDuration, setIsCustomDuration] = useState<boolean>(() => {
    const startDur = initialDurationMinutes ?? 25;
    return !FOCUS_DURATION_PRESETS.includes(startDur as (typeof FOCUS_DURATION_PRESETS)[number]);
  });
  const [customDurationInput, setCustomDurationInput] = useState<string>(
    String(initialDurationMinutes ?? 25),
  );
  const [selectedBlockedIds, setSelectedBlockedIds] = useState<string[]>(
    initialSelectedAppIds ?? profile.protectedAppIds,
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState(false);

  const appCatalog = useMemo(
    () => availableApps ?? getInitialInstalledAppsResult(effectiveNativeAndroid).apps,
    [availableApps, effectiveNativeAndroid],
  );
  const selectedBlockedSet = useMemo(
    () => new Set(selectedBlockedIds),
    [selectedBlockedIds],
  );
  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'active') ?? null,
    [sessions],
  );

  useEffect(() => {
    if (!effectiveNativeAndroid || appsLoading || appsError) return;
    if (appCatalog.length === 0) return;
    const validIds = new Set(appCatalog.map((a) => a.id));
    setSelectedBlockedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [effectiveNativeAndroid, appsLoading, appsError, appCatalog]);

  const didMountPrefsRef = useRef(false);
  useEffect(() => {
    if (!didMountPrefsRef.current) {
      didMountPrefsRef.current = true;
      return;
    }
    onPreferencesChange?.({
      category,
      durationMinutes,
      selectedAppIds: selectedBlockedIds,
    });
  }, [category, durationMinutes, selectedBlockedIds, onPreferencesChange]);

  useEffect(() => {
    if (!activeSession) {
      setFinishConfirmOpen(false);
    }
  }, [activeSession]);

  const toggleBlockedApp = (id: string) => {
    setValidationError(null);
    setSelectedBlockedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSelectPresetDuration = (mins: number) => {
    setIsCustomDuration(false);
    setDurationMinutes(mins);
    setCustomDurationInput(String(mins));
    setValidationError(null);
  };

  const handleCustomDurationChange = (value: string) => {
    setIsCustomDuration(true);
    setCustomDurationInput(value);
    const check = validateFocusDuration(value.trim() === '' ? NaN : Number(value));
    if (check.valid && check.normalizedMinutes) {
      setDurationMinutes(check.normalizedMinutes);
      setValidationError(null);
    }
  };

  const handleStartPressed = () => {
    const effectiveInput = isCustomDuration ? Number(customDurationInput) : durationMinutes;
    const durCheck = validateFocusDuration(effectiveInput);
    if (!durCheck.valid || !durCheck.normalizedMinutes) {
      setValidationError(durCheck.error ?? 'Select a valid Focus Mode duration.');
      return;
    }

    const validAppIds =
      effectiveNativeAndroid && appCatalog.length > 0
        ? selectedBlockedIds.filter((id) => appCatalog.some((a) => a.id === id))
        : selectedBlockedIds;

    if (validAppIds.length === 0) {
      setValidationError('Select at least one installed app to block during Focus Mode.');
      return;
    }

    setValidationError(null);
    void onStartSession(category, durCheck.normalizedMinutes, validAppIds);
  };

  const totalFocusMinutes = useMemo(() => {
    let total = 0;
    for (const s of sessions) {
      if (s.status === 'completed') total += s.durationMinutes;
    }
    return total;
  }, [sessions]);

  if (activeSession) {
    const expiresAtMs = getFocusExpirationMs(activeSession);
    const endDate = new Date(expiresAtMs);
    const remaining = formatCountdown(endDate, now);
    const isFinished = now.getTime() >= expiresAtMs;
    const activeBlockedSet = new Set(activeSession.blockedAppIds);
    const protectedAppObjects = appCatalog.filter((a) => activeBlockedSet.has(a.id));
    const endTimeLabel = formatFocusEndTime(expiresAtMs);

    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-[#1B4D3E] dark:border-[#2E7D63] bg-white dark:bg-[#191C19] p-6 space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4D3E] dark:text-[#9FD8C3]">
                <span className="w-2 h-2 rounded-full bg-[#1B4D3E] dark:bg-[#2E7D63]" />
                Focus Mode ON
              </span>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] capitalize">
                · {activeSession.category}
              </span>
            </div>
            <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
              {activeSession.durationMinutes} min session
            </span>
          </div>

          <div className="py-4 text-center space-y-2">
            <p className="text-5xl font-semibold tabular-nums tracking-tight">
              {isFinished ? '00:00:00' : remaining.hms}
            </p>
            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
              {isFinished
                ? 'Focus session complete. Unlocking protected apps...'
                : `Selected applications remain locked${endTimeLabel ? ` until ${endTimeLabel}` : ''}.`}
            </p>
          </div>

          <div className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-4 space-y-2 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            <p className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">
              Protected apps ({protectedAppObjects.length > 0 ? protectedAppObjects.length : activeSession.blockedAppIds.length})
            </p>
            {protectedAppObjects.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {protectedAppObjects.map((app) => (
                  <span
                    key={app.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#191C19] border border-[#E5E4DE] dark:border-[#2A2E2A] text-[#1C1D1B] dark:text-[#F2F2EE]"
                  >
                    <AppIconBadge name={app.name} iconRef={app.iconRef} />
                    <span>{app.name}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p>No specific apps selected for this session.</p>
            )}
            {!isNativeAndroid && (
              <p className="pt-1">
                Browser preview tracks your timer; real cross-app protection runs on Android when required permissions are granted.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFinishConfirmOpen(true)}
            className="w-full min-h-[48px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <Square className="w-4 h-4" />
            <span>Finish Focus Mode</span>
          </button>
        </div>

        {finishConfirmOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="focus-finish-dialog-title"
            className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 space-y-5 shadow-xl">
              <div className="space-y-2">
                <h2
                  id="focus-finish-dialog-title"
                  className="text-lg font-semibold tracking-tight text-[#1C1D1B] dark:text-[#F2F2EE]"
                >
                  Are you sure you want to finish Focus Mode?
                </h2>
                <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
                  Finishing now will unlock all your selected applications.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFinishConfirmOpen(false)}
                  className="min-h-[46px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Keep Focusing</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFinishConfirmOpen(false);
                    onEndSession(activeSession.id, 'cancelled');
                  }}
                  className="min-h-[46px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-sm font-medium text-[#1C1D1B] dark:text-[#F2F2EE] hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                >
                  Finish Mode
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">Focus Mode</h1>
            <span className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
              Focus Mode OFF
            </span>
          </div>
          <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            Create intentional distraction-free blocks beyond Salah times
          </p>
        </div>
        {totalFocusMinutes > 0 && (
          <span className="text-xs font-medium text-[#1B4D3E] dark:text-[#2E7D63] tabular-nums">
            {totalFocusMinutes} min completed
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Session Builder */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">Session Purpose</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {FOCUS_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium text-left transition-colors ${
                    category === cat.id
                      ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/20 text-[#1B4D3E] dark:text-[#9FD8C3]'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">Duration</p>
              <span className="text-xs font-semibold tabular-nums text-[#1B4D3E] dark:text-[#9FD8C3]">
                Selected: {durationMinutes} minutes
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {FOCUS_DURATION_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleSelectPresetDuration(mins)}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-medium tabular-nums ${
                    !isCustomDuration && durationMinutes === mins
                      ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] border-[#1B4D3E] dark:border-[#2E7D63] text-white'
                      : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setIsCustomDuration(true);
                  setValidationError(null);
                }}
                className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-medium ${
                  isCustomDuration
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] border-[#1B4D3E] dark:border-[#2E7D63] text-white'
                    : 'border-[#E5E4DE] dark:border-[#2A2E2A]'
                }`}
              >
                Custom
              </button>
            </div>

            {isCustomDuration && (
              <div className="flex items-center gap-2 pt-1">
                <label
                  htmlFor="focus-custom-duration"
                  className="text-xs text-[#5B5E58] dark:text-[#A0A49C]"
                >
                  Custom minutes (1–480):
                </label>
                <input
                  id="focus-custom-duration"
                  type="number"
                  min={1}
                  max={480}
                  inputMode="numeric"
                  value={customDurationInput}
                  onChange={(e) => handleCustomDurationChange(e.target.value)}
                  className="w-24 min-h-[38px] px-2.5 rounded-lg border border-[#E5E4DE] dark:border-[#2A2E2A] bg-transparent text-xs font-medium tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                Apps to block during session ({selectedBlockedIds.length})
              </p>
              <button
                type="button"
                onClick={() => {
                  setValidationError(null);
                  setSelectedBlockedIds(profile.protectedAppIds);
                }}
                className="text-xs text-[#1B4D3E] dark:text-[#2E7D63] font-medium"
              >
                Use Salah list
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
              {appsLoading ? (
                <div className="p-4 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  Loading installed apps...
                </div>
              ) : appsError ? (
                <div role="alert" className="p-4 text-center space-y-2.5">
                  <p className="text-xs text-amber-800 dark:text-amber-300">{appsError}</p>
                  {onRetryInstalledApps && (
                    <button
                      type="button"
                      onClick={() => void onRetryInstalledApps()}
                      className="min-h-[36px] px-3.5 rounded-lg bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium"
                    >
                      Retry
                    </button>
                  )}
                </div>
              ) : appCatalog.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                  No launchable installed apps detected on this device.
                </div>
              ) : (
                appCatalog.map((app) => {
                  const blocked = selectedBlockedSet.has(app.id);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => toggleBlockedApp(app.id)}
                      className="pf-list-item w-full min-h-[48px] px-3.5 py-2 flex items-center justify-between gap-3 text-left text-xs hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <AppIconBadge name={app.name} iconRef={app.iconRef} />
                        <span className="min-w-0">
                          <span className="block font-medium truncate text-[#1C1D1B] dark:text-[#F2F2EE]">
                            {app.name}
                          </span>
                          <span className="block text-[11px] text-[#5B5E58] dark:text-[#A0A49C] truncate">
                            {app.packageName} · {app.category}
                          </span>
                        </span>
                      </span>
                      <span
                        className={`font-medium shrink-0 ${
                          blocked
                            ? 'text-[#1B4D3E] dark:text-[#2E7D63]'
                            : 'text-[#5B5E58] dark:text-[#A0A49C]'
                        }`}
                      >
                        {blocked ? 'Blocked' : 'Allowed'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {isNativeAndroid && missingPermissions.length > 0 && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs">
              <div className="flex items-start gap-2 text-[#1C1D1B] dark:text-[#F2F2EE]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4D3E] dark:text-[#2E7D63]" />
                <p>
                  Grant Android Usage Access and Display Over Other Apps to enforce Focus Mode app blocking.
                </p>
              </div>
              {onOpenPermissionsSetup && (
                <button
                  type="button"
                  onClick={onOpenPermissionsSetup}
                  className="shrink-0 text-xs font-semibold text-[#1B4D3E] dark:text-[#9FD8C3] underline"
                >
                  Permissions
                </button>
              )}
            </div>
          )}

          {!isNativeAndroid && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                Focus timer runs in browser preview; real cross-app blocking requires the Android native service.
              </p>
            </div>
          )}

          {(validationError || focusError) && (
            <div
              role="alert"
              className="rounded-xl border border-[#D97706]/40 bg-[#D97706]/10 px-3.5 py-2.5 text-xs text-[#92400E] dark:text-[#FCD34D]"
            >
              {validationError || focusError}
            </div>
          )}

          <button
            type="button"
            onClick={handleStartPressed}
            className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" />
            <span>Start Focus Mode</span>
          </button>
        </section>

        {/* Session Log */}
        <section className="lg:col-span-5 rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent Focus Sessions</h2>
            <Shield className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C]" />
          </div>

          {sessions.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Clock className="w-6 h-6 mx-auto text-[#5B5E58] dark:text-[#A0A49C]" />
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Your completed focus sessions will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
              {sessions.slice(0, 8).map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium capitalize">{s.category}</p>
                    <p className="text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                      {new Date(s.startedAtIso).toLocaleDateString()} · {s.durationMinutes} min
                    </p>
                  </div>
                  <span
                    className={`capitalize font-medium ${
                      s.status === 'completed'
                        ? 'text-[#1B4D3E] dark:text-[#2E7D63]'
                        : 'text-[#5B5E58] dark:text-[#A0A49C]'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
