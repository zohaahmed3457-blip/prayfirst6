import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, RotateCcw, Shield, Trash2, X } from 'lucide-react';
import { evaluateJanamazFrameLocally, type JanamazSignalResult } from '../services/janamazService';

interface JanamazCameraModalProps {
  prayerName: string;
  onCancel: () => void;
  onVerified: () => void;
}

export const JanamazCameraModal: React.FC<JanamazCameraModalProps> = ({
  prayerName,
  onCancel,
  onVerified,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [step, setStep] = useState<'loading' | 'camera' | 'preview' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [verificationResult, setVerificationResult] = useState<JanamazSignalResult | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async () => {
    setStep('loading');
    setErrorMessage('');
    setVerificationResult(null);
    setCapturedDataUrl(null);
    stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStep('error');
      setErrorMessage('Camera permission is required for Janamaz Verification.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setStep('camera');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setStep('error');
      setErrorMessage('Camera permission is required for Janamaz Verification.');
    }
  };

  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
    };
  }, []);

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedDataUrl(dataUrl);
    stopCamera();
    setStep('preview');
  };

  const handleConfirmVerify = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const result = evaluateJanamazFrameLocally(canvas);
    setVerificationResult(result);
    if (result.passed) {
      // Immediately clear image data from memory once verified
      setCapturedDataUrl(null);
      setTimeout(() => {
        onVerified();
      }, 700);
    }
  };

  const handleDeletePhoto = () => {
    setCapturedDataUrl(null);
    setVerificationResult(null);
    startCamera();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="janamaz-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#FAF9F6] dark:bg-[#191C19] text-[#1C1D1B] dark:text-[#F2F2EE] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E4DE] dark:border-[#2A2E2A]">
          <div>
            <h2 id="janamaz-title" className="text-base font-semibold">
              Janamaz Verification
            </h2>
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              {prayerName} · Visual readiness check (does not verify prayer validity)
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onCancel();
            }}
            aria-label="Close camera verification"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B5E58] dark:text-[#A0A49C] hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] p-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            <Shield className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4D3E] dark:text-[#2E7D63]" />
            <p className="leading-relaxed">
              Processed locally on your device. Photos are never uploaded, face recognition is never used, and the capture is discarded immediately after confirmation.
            </p>
          </div>

          <canvas ref={canvasRef} className="hidden" />

          {step === 'loading' && (
            <div className="aspect-[4/3] w-full rounded-xl bg-[#F3F2EE] dark:bg-[#212521] flex items-center justify-center text-sm text-[#5B5E58] dark:text-[#A0A49C]">
              Opening camera...
            </div>
          )}

          {step === 'error' && (
            <div className="aspect-[4/3] w-full rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-[#F3F2EE] dark:bg-[#212521] p-5 flex flex-col items-center justify-center text-center gap-3">
              <Camera className="w-8 h-8 text-[#5B5E58] dark:text-[#A0A49C]" />
              <p className="text-sm font-medium">{errorMessage}</p>
              <button
                type="button"
                onClick={startCamera}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] text-sm font-medium"
              >
                Try Camera Again
              </button>
            </div>
          )}

          {step === 'camera' && (
            <div className="space-y-4">
              <div className="aspect-[4/3] w-full rounded-xl overflow-hidden bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              </div>
              <button
                type="button"
                onClick={handleCapture}
                className="w-full min-h-[48px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4" />
                Capture Prayer Mat Photo
              </button>
            </div>
          )}

          {step === 'preview' && (
            <div className="space-y-4">
              {capturedDataUrl ? (
                <div className="aspect-[4/3] w-full rounded-xl overflow-hidden bg-black">
                  <img
                    src={capturedDataUrl}
                    alt="Janamaz capture preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="aspect-[4/3] w-full rounded-xl bg-[#F3F2EE] dark:bg-[#212521] flex items-center justify-center text-sm text-[#1B4D3E] dark:text-[#2E7D63] font-medium">
                  Confirmed and temporary photo cleared
                </div>
              )}

              {verificationResult && (
                <div
                  className={`rounded-xl p-3 text-xs font-medium ${
                    verificationResult.passed
                      ? 'bg-[#1B4D3E]/10 text-[#1B4D3E] dark:bg-[#2E7D63]/20 dark:text-[#9FD8C3]'
                      : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {verificationResult.message}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleDeletePhoto}
                  className="min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#212521] text-sm font-medium flex items-center justify-center gap-2"
                >
                  {verificationResult && !verificationResult.passed ? (
                    <>
                      <RotateCcw className="w-4 h-4" />
                      Retake
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      Delete & Retake
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmVerify}
                  className="min-h-[44px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  Confirm
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
