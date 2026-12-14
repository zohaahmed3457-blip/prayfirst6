import React, { Suspense, lazy, memo, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, Lock, ShieldAlert, Smartphone, X, XCircle } from 'lucide-react';
import { SELECTABLE_APPS } from '../data/catalog';
import { androidBridge } from '../services/nativeAndroidBridge';
import { formatCountdown } from '../services/prayerEngine';
import { formatRemainingLockMinutes } from '../services/salahLockEngine';
import type {
  CompletionMode,
  ComputedPrayerSlot,
  LockSettings,
  SelectableAppItem,
} from '../types/prayfirst';

const JanamazCameraModal = lazy(() =>
  import('./JanamazCameraModal').then((m) => ({ default: m.JanamazCameraModal })),
);

interface SalahLockModalProps {
  prayer: ComputedPrayerSlot;
  now: Date;
  lockSettings: LockSettings;
  protectedAppIds: string[];
  availableApps?: SelectableAppItem[];
  isNativeAndroid: boolean;
  isPreviewMode: boolean;
  onCompleteSalah: (mode: CompletionMode) => void;
  onMissedSalah?: () => void;
  onDismissPreviewOrGentle: () => void;
}

export const SalahLockModal: React.FC<SalahLockModalProps> = memo(({
  prayer,
  now,
  lockSettings,
  protectedAppIds,
  availableApps,
  isNativeAndroid,
  isPreviewMode,
  onCompleteSalah,
  onMissedSalah,
  onDismissPreviewOrGentle,
}) => {
  const [showCamera, setShowCamera] = useState(false);
  const [honorStepConfirmed, setHonorStepConfirmed] = useState(false);
  const [accountabilityPhrase, setAccountabilityPhrase] = useState('');
  const [accountabilityError, setAccountabilityError] = useState('');
  const [strictConfirmStep, setStrictConfirmStep] = useState(false);
  const decisionSubmittedRef = useRef(false);

  const effectiveNativeAndroid = isNativeAndroid || androidBridge.isNativeAndroidRuntime();
  const protectedApps = useMemo(() => {
    const catalog = availableApps ?? (effectiveNativeAndroid ? [] : SELECTABLE_APPS);
    const idSet = new Set(protectedAppIds);
    return catalog.filter((a) => idSet.has(a.id));
  }, [availableApps, effectiveNativeAndroid, protectedAppIds]);
  const isWindowOverdue = now.getTime() >= prayer.lockEndTime.getTime();
  const remaining = isWindowOverdue ? null : formatCountdown(prayer.lockEndTime, now);
  const remainingMinutesLabel = isWindowOverdue
    ? 'Pending completion'
    : formatRemainingLockMinutes(remaining);

  const handlePrimaryComplete = () => {
    if (decisionSubmittedRef.current) return;
    if (lockSettings.completionMode === 'janamaz') {
      setShowCamera(true);
      return;
    }
    if (lockSettings.completionMode === 'accountability') {
      if (accountabilityPhrase.trim().toLowerCase() !== 'i prayed') {
        setAccountabilityError('Type "I prayed" below to confirm completion.');
        return;
      }
      decisionSubmittedRef.current = true;
      onCompleteSalah('accountability');
      return;
    }
    if (!honorStepConfirmed) {
      setHonorStepConfirmed(true);
      return;
    }
    decisionSubmittedRef.current = true;
    onCompleteSalah('honor');
  };

  const handleMissedAction = () => {
    if (!onMissedSalah || decisionSubmittedRef.current) return;
    decisionSubmittedRef.current = true;
    onMissedSalah();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#FAF9F6] dark:bg-[#111311] text-[#1C1D1B] dark:text-[#F2F2EE] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="salah-lock-heading"
    >
      <div className="max-w-lg w-full mx-auto flex-1 flex flex-col justify-between px-6 py-8">
        {/* Top bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]">
            <Lock className="w-4 h-4 text-[#1B4D3E] dark:text-[#2E7D63]" />
            <span>
              {isPreviewMode ? 'Salah Lock Preview' : 'Salah Lock Active'}
            </span>
          </div>

          {(isPreviewMode || lockSettings.lockStyle === 'gentle') && (
            <button
              type="button"
              onClick={onDismissPreviewOrGentle}
              className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] flex items-center gap-1.5"
            >
              <X className="w-4 h-4" />
              {isPreviewMode ? 'Close Preview' : `Pause (${lockSettings.gracePeriodMinutes}m grace)`}
            </button>
          )}
        </div>

        {/* Center Calm Statement */}
        <div className="my-auto py-8 space-y-6">
          <div className="space-y-2">
            <p className="text-sm font-medium text-[#1B4D3E] dark:text-[#2E7D63]">
              Pray First
            </p>
            <h1 id="salah-lock-heading" className="text-3xl font-semibold tracking-tight">
              Salah Lock Active
            </h1>
            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C]">
              {isWindowOverdue
                ? `Did you pray ${prayer.name}?`
                : `It's time for ${prayer.name}. Complete Salah to unlock.`}
            </p>
          </div>

          {/* Prayer Details Card */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Prayer</p>
                <p className="text-2xl font-semibold mt-0.5">{prayer.name}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Start time</p>
                <p className="text-lg font-medium tabular-nums mt-0.5">{prayer.formattedTime}</p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              <span>Protection window</span>
              <span className="tabular-nums font-medium text-[#1C1D1B] dark:text-[#F2F2EE]">
                {prayer.lockDurationMinutes} min · {remainingMinutesLabel}
              </span>
            </div>
          </div>

          {/* Protected Apps List */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Protected apps ({protectedApps.length})</p>
              <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] capitalize">
                {lockSettings.lockStyle} mode
              </span>
            </div>

            {protectedApps.length > 0 ? (
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                {protectedApps.map((a) => a.name).join(' · ')}
              </p>
            ) : (
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                No distracting apps selected yet. Choose apps in Profile → Salah Lock → Apps to restrict.
              </p>
            )}

            {!effectiveNativeAndroid && (
              <div className="flex items-start gap-2.5 pt-2 border-t border-[#E5E4DE] dark:border-[#2A2E2A] text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  Browser preview mode simulates the Salah Lock experience. Real cross-app blocking runs on Android when native protection permissions are granted.
                </p>
              </div>
            )}
          </div>

          {lockSettings.completionMode === 'honor' && honorStepConfirmed && (
            <div className="rounded-2xl border border-[#1B4D3E]/30 dark:border-[#2E7D63]/40 bg-[#1B4D3E]/10 dark:bg-[#2E7D63]/15 p-4 space-y-1.5">
              <p className="text-xs font-semibold text-[#1B4D3E] dark:text-[#9FD8C3]">
                Confirm prayer completion
              </p>
              <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                Tap again below to mark {prayer.name} completed and unlock your selected apps.
              </p>
            </div>
          )}

          {lockSettings.completionMode === 'accountability' && (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-4 space-y-2">
              <label htmlFor="accountability-confirm" className="block text-xs font-medium">
                Accountability confirmation — type &ldquo;I prayed&rdquo;
              </label>
              <input
                id="accountability-confirm"
                type="text"
                value={accountabilityPhrase}
                onChange={(e) => {
                  setAccountabilityPhrase(e.target.value);
                  setAccountabilityError('');
                }}
                placeholder="I prayed"
                className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#111311] px-3 text-sm"
              />
              {accountabilityError && (
                <p className="text-xs text-amber-700 dark:text-amber-300">{accountabilityError}</p>
              )}
            </div>
          )}

          {lockSettings.lockStyle === 'strict' && lockSettings.antiBypassWarnings && strictConfirmStep && (
            <div className="rounded-xl bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>
                  Strict Mode reminder: ending protection early records an incomplete window in your Salah Lock history. System settings remain accessible.
                </p>
                <button
                  type="button"
                  onClick={onDismissPreviewOrGentle}
                  className="font-medium underline"
                >
                  Leave lock without marking completed
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Natural Thumb Zone CTA */}
        <div className="space-y-3 pt-4">
          <button
            type="button"
            onClick={handlePrimaryComplete}
            className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            {lockSettings.completionMode === 'janamaz' ? (
              <>
                <Camera className="w-4 h-4" />
                Complete Salah (Janamaz Verification)
              </>
            ) : lockSettings.completionMode === 'honor' && honorStepConfirmed ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Confirm — I Prayed &amp; Unlock
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                I Prayed
              </>
            )}
          </button>

          {!isPreviewMode && isWindowOverdue && onMissedSalah && (
            <button
              type="button"
              onClick={handleMissedAction}
              className="w-full min-h-[48px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] hover:bg-[#F3F2EE] dark:hover:bg-[#212521] text-sm font-medium text-[#1C1D1B] dark:text-[#F2F2EE] flex items-center justify-center gap-2 transition-colors"
            >
              <XCircle className="w-4 h-4 text-[#5B5E58] dark:text-[#A0A49C]" />
              <span>I Didn&apos;t Pray</span>
            </button>
          )}

          {!isPreviewMode && lockSettings.lockStyle === 'standard' && (
            <button
              type="button"
              onClick={onDismissPreviewOrGentle}
              className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]"
            >
              Use {lockSettings.gracePeriodMinutes}-minute grace period
            </button>
          )}

          {!isPreviewMode && lockSettings.lockStyle === 'strict' && !strictConfirmStep && (
            <button
              type="button"
              onClick={() => setStrictConfirmStep(true)}
              className="w-full min-h-[44px] rounded-xl text-xs font-medium text-[#5B5E58] dark:text-[#A0A49C]"
            >
              Need an emergency pause?
            </button>
          )}
        </div>
      </div>

      {showCamera && (
        <Suspense fallback={null}>
          <JanamazCameraModal
            prayerName={prayer.name}
            onCancel={() => setShowCamera(false)}
            onVerified={() => {
              if (decisionSubmittedRef.current) return;
              decisionSubmittedRef.current = true;
              setShowCamera(false);
              onCompleteSalah('janamaz');
            }}
          />
        </Suspense>
      )}
    </div>
  );
});
