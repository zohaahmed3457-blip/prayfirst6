import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Shield, XCircle } from 'lucide-react';
import type {
  FocusSessionRecord,
  PendingPrayerLockRecord,
} from '../types/prayfirst';

interface PendingPrayerDecisionModalProps {
  pendingLock: PendingPrayerLockRecord;
  totalPendingCount: number;
  timezone?: string;
  protectedAppNames?: string[];
  focusSessionActive?: boolean;
  activeFocusSession?: FocusSessionRecord | null;
  onPrayed: (lock: PendingPrayerLockRecord) => void;
  onDidntPray?: (lock: PendingPrayerLockRecord) => void;
  onDidNotPray?: (lock: PendingPrayerLockRecord) => void;
}

function formatPrayerDateDisplay(dateKey: string): string {
  const trimmed = dateKey.trim();
  const parsed = new Date(`${trimmed}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
    return `${formatted} (${trimmed})`;
  } catch {
    return trimmed;
  }
}

export const PendingPrayerDecisionModal: React.FC<PendingPrayerDecisionModalProps> = ({
  pendingLock,
  totalPendingCount,
  protectedAppNames = [],
  focusSessionActive = false,
  activeFocusSession = null,
  onPrayed,
  onDidntPray,
  onDidNotPray,
}) => {
  const [submittingAction, setSubmittingAction] = useState<'prayed' | 'missed' | null>(null);
  const decisionKey = `${pendingLock.dateKey}_${pendingLock.prayerKey}`;

  useEffect(() => {
    setSubmittingAction(null);
  }, [decisionKey]);

  const handlePrayed = () => {
    if (submittingAction !== null) return;
    setSubmittingAction('prayed');
    onPrayed(pendingLock);
  };

  const handleDidNotPray = () => {
    if (submittingAction !== null) return;
    setSubmittingAction('missed');
    const handler = onDidntPray ?? onDidNotPray;
    handler?.(pendingLock);
  };

  const isFocusActive = focusSessionActive || Boolean(activeFocusSession);

  const formattedDate = formatPrayerDateDisplay(pendingLock.dateKey);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#FAF9F6] dark:bg-[#111311] text-[#1C1D1B] dark:text-[#F2F2EE] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pending-prayer-decision-heading"
    >
      <div className="max-w-lg w-full mx-auto flex-1 flex flex-col justify-between px-6 py-8">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
            <Clock className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />
            <span>Pending Prayer Decision</span>
          </div>
          {totalPendingCount > 1 && (
            <span className="text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
              1 of {totalPendingCount} pending
            </span>
          )}
        </div>

        {/* Center Decision Card */}
        <div className="my-auto py-8 space-y-6">
          <div className="space-y-2">
            <p className="text-sm font-medium text-[#1B4D3E] dark:text-[#2E7D63]">
              Pray First
            </p>
            <h1
              id="pending-prayer-decision-heading"
              className="text-3xl font-semibold tracking-tight"
            >
              Did you pray {pendingLock.prayerName}?
            </h1>
            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
              The prayer window for {pendingLock.prayerName} has ended. Confirm your prayer honestly to close this Salah Lock session.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Prayer</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <p className="text-2xl font-semibold">{pendingLock.prayerName}</p>
                  {pendingLock.arabicName && (
                    <span className="text-sm text-[#5B5E58] dark:text-[#A0A49C] font-arabic">
                      {pendingLock.arabicName}
                    </span>
                  )}
                </div>
              </div>
              {pendingLock.formattedTime && (
                <div className="text-right">
                  <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Prayer time</p>
                  <p className="text-base font-medium tabular-nums mt-0.5">
                    {pendingLock.formattedTime}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between gap-2 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Prayer date</span>
              </span>
              <span className="font-medium text-[#1C1D1B] dark:text-[#F2F2EE] tabular-nums text-right">
                {formattedDate}
              </span>
            </div>
          </div>

          {protectedAppNames.length > 0 && (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-1.5">
              <p className="text-xs font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">
                Salah-protected apps ({protectedAppNames.length})
              </p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                {protectedAppNames.join(' · ')}
              </p>
            </div>
          )}

          {isFocusActive && (
            <div className="rounded-2xl border border-[#1B4D3E]/25 dark:border-[#2E7D63]/35 bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/15 p-4 flex items-start gap-2.5 text-xs text-[#1C1D1B] dark:text-[#F2F2EE]">
              <Shield className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Focus Mode is currently active and stays protected independently after you resolve this prayer.
              </p>
            </div>
          )}
        </div>

        {/* Bottom Decision Actions */}
        <div className="space-y-3 pt-4">
          <button
            type="button"
            disabled={submittingAction !== null}
            onClick={handlePrayed}
            className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>I Prayed</span>
          </button>

          <button
            type="button"
            disabled={submittingAction !== null}
            onClick={handleDidNotPray}
            className="w-full min-h-[48px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] text-[#1C1D1B] dark:text-[#F2F2EE] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <XCircle className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C]" />
            <span>I Didn&apos;t Pray</span>
          </button>
        </div>
      </div>
    </div>
  );
};
