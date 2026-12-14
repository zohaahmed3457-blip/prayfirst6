import React, { useEffect, useMemo, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { appClock, isSimulatorFeatureEnabled } from '../services/clockService';
import { GLOBAL_CITY_PRESETS } from '../services/locationPresets';
import { resolveValidTimezone } from '../services/prayerEngine';

interface DevClockPreset {
  id: string;
  label: string;
  date: string;
  time: string;
}

export const DEV_CLOCK_PRESETS: DevClockPreset[] = [
  { id: 'before_fajr', label: 'Before Fajr', date: '2026-12-01', time: '05:00' },
  { id: 'morning', label: 'Morning', date: '2026-12-01', time: '10:14' },
  { id: 'before_dhuhr', label: 'Before Dhuhr', date: '2026-12-01', time: '12:15' },
  { id: 'after_dhuhr', label: 'After Dhuhr', date: '2026-12-01', time: '13:00' },
  { id: 'after_asr', label: 'After Asr', date: '2026-12-01', time: '16:30' },
  { id: 'after_maghrib', label: 'After Maghrib', date: '2026-12-01', time: '18:00' },
  { id: 'after_isha', label: 'After Isha', date: '2026-12-01', time: '22:30' },
];

interface DevPrayerTimeTesterProps {
  configuredTimezone: string;
  clockVersion: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}

export const DevPrayerTimeTester: React.FC<DevPrayerTimeTesterProps> = ({
  configuredTimezone,
  clockVersion,
  open,
  onOpenChange,
  children,
}) => {
  const [showControls, setShowControls] = useState(false);

  const initialSnapshot = useMemo(() => {
    void clockVersion;
    return appClock.getSnapshot(configuredTimezone);
  }, [clockVersion, configuredTimezone]);

  const [draftDate, setDraftDate] = useState(initialSnapshot.localDate);
  const [draftTime, setDraftTime] = useState(initialSnapshot.localTime.slice(0, 5));
  const [draftTimezone, setDraftTimezone] = useState(
    resolveValidTimezone(configuredTimezone),
  );

  const isSimulated = appClock.getMode() === 'simulated';
  const simulatorEnabled = isSimulatorFeatureEnabled();

  useEffect(() => {
    if (!open || !simulatorEnabled) return;
    const snap = appClock.getSnapshot(configuredTimezone);
    const cfg = appClock.getConfig();
    setDraftDate(cfg.mode === 'simulated' && cfg.simulatedDate ? cfg.simulatedDate : snap.localDate);
    setDraftTime(
      cfg.mode === 'simulated' && cfg.simulatedTime
        ? cfg.simulatedTime.slice(0, 5)
        : snap.localTime.slice(0, 5),
    );
    setDraftTimezone(snap.timezone);
    setShowControls(cfg.mode === 'simulated');
  }, [open, configuredTimezone, simulatorEnabled]);

  if (!simulatorEnabled) {
    return <>{children}</>;
  }

  const timezoneOptions = Array.from(
    new Set([
      resolveValidTimezone(configuredTimezone),
      'Asia/Karachi',
      ...GLOBAL_CITY_PRESETS.map((p) => p.timezone),
      'UTC',
    ]),
  );

  const openModal = (openControlsImmediately: boolean) => {
    const snap = appClock.getSnapshot(configuredTimezone);
    const cfg = appClock.getConfig();
    setDraftDate(cfg.mode === 'simulated' && cfg.simulatedDate ? cfg.simulatedDate : snap.localDate);
    setDraftTime(
      cfg.mode === 'simulated' && cfg.simulatedTime
        ? cfg.simulatedTime.slice(0, 5)
        : snap.localTime.slice(0, 5),
    );
    setDraftTimezone(snap.timezone);
    setShowControls(openControlsImmediately || appClock.getMode() === 'simulated');
    onOpenChange(true);
  };

  const handleUseSimulatedTime = () => {
    const snap = appClock.getSnapshot(configuredTimezone);
    const nextDate = draftDate || snap.localDate;
    const nextTime = draftTime || snap.localTime.slice(0, 5);
    const nextTz = draftTimezone || snap.timezone;
    setDraftDate(nextDate);
    setDraftTime(nextTime);
    setDraftTimezone(nextTz);
    appClock.setSimulatedDateTime(nextDate, nextTime, nextTz);
    setShowControls(true);
  };

  const handleExitSimulatedTime = () => {
    appClock.exitSimulation();
    const realSnap = appClock.getSnapshot(configuredTimezone);
    setDraftDate(realSnap.localDate);
    setDraftTime(realSnap.localTime.slice(0, 5));
    setDraftTimezone(realSnap.timezone);
    setShowControls(false);
    onOpenChange(false);
  };

  const applySimulation = (nextDate: string, nextTime: string, nextTz: string) => {
    setDraftDate(nextDate);
    setDraftTime(nextTime);
    setDraftTimezone(nextTz);
    appClock.setSimulatedDateTime(nextDate, nextTime, nextTz);
  };

  return (
    <>
      {/* Subtle development-only indicator at the top of the app only while simulated time is active */}
      {isSimulated && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#F3F2EE] dark:bg-[#191C19] px-3 py-1.5 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#1B4D3E] dark:bg-[#2E7D63]" />
              DEV · Simulated Time
            </span>
            <span className="tabular-nums">
              {initialSnapshot.localDate} {initialSnapshot.localTime.slice(0, 5)} ·{' '}
              {initialSnapshot.timezone}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openModal(true)}
              className="font-medium text-[#1B4D3E] dark:text-[#2E7D63] hover:underline"
            >
              Change
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleExitSimulatedTime}
              className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE] hover:underline"
            >
              Exit Simulated Time
            </button>
          </div>
        </div>
      )}

      {children}

      {/* Small Development Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-prayer-time-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 shadow-xl space-y-4 text-[#1C1D1B] dark:text-[#F2F2EE]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63] shrink-0" />
                <h2 id="dev-prayer-time-title" className="text-base font-semibold">
                  Test Prayer Time
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
              Use Simulated Time to test prayer states and next-prayer calculations.
            </p>

            <div className="rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
              <p className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">
                Testing prayer times?
              </p>
              <p className="mt-0.5">
                Select Simulated Time to preview how PrayFirst behaves at different times of the day.
              </p>
            </div>

            {!showControls ? (
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="min-h-[40px] px-4 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleUseSimulatedTime}
                  className="min-h-[40px] px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium"
                >
                  Use Simulated Time
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                    Quick Presets
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {DEV_CLOCK_PRESETS.map((preset) => {
                      const active =
                        isSimulated &&
                        draftDate === preset.date &&
                        draftTime === preset.time;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            applySimulation(preset.date, preset.time, draftTimezone)
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#1B4D3E] dark:border-[#2E7D63] bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                              : 'border-[#E5E4DE] dark:border-[#2A2E2A] hover:bg-[#F3F2EE] dark:hover:bg-[#212521]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                      Simulated Date
                    </span>
                    <input
                      type="date"
                      value={draftDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val) applySimulation(val, draftTime, draftTimezone);
                      }}
                      className="w-full rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#111311] px-3 py-2 text-xs tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                      Simulated Time
                    </span>
                    <input
                      type="time"
                      value={draftTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val) applySimulation(draftDate, val, draftTimezone);
                      }}
                      className="w-full rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#111311] px-3 py-2 text-xs tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
                    Simulated Timezone
                  </span>
                  <select
                    value={draftTimezone}
                    onChange={(e) =>
                      applySimulation(draftDate, draftTime, e.target.value)
                    }
                    className="w-full rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#111311] px-3 py-2 text-xs"
                  >
                    {timezoneOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E4DE] dark:border-[#2A2E2A]">
                  <button
                    type="button"
                    onClick={handleExitSimulatedTime}
                    className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                  >
                    Exit Simulated Time
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-xs font-medium"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
