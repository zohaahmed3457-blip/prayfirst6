/**
 * Local-Only Janamaz Verification Service
 *
 * Privacy guarantees:
 * - Processes captured frame locally on an in-memory HTMLCanvasElement.
 * - Does NOT upload photos to any server or cloud bucket.
 * - Does NOT perform face recognition, person identification, or sensitive attribute inference.
 * - Only checks basic local visual capture readiness (non-black frame, sufficient visual detail)
 *   and explicitly states it verifies the configured completion signal—never claiming to judge prayer validity.
 */

export interface JanamazSignalResult {
  passed: boolean;
  averageLuminance: number;
  detailVariance: number;
  message: string;
}

export function evaluateJanamazFrameLocally(canvas: HTMLCanvasElement): JanamazSignalResult {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      passed: false,
      averageLuminance: 0,
      detailVariance: 0,
      message: 'Could not inspect captured frame locally.',
    };
  }

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  let sumLum = 0;
  let sumSqLum = 0;
  let samples = 0;

  // Sample every 16th pixel for fast local computation
  for (let i = 0; i < data.length; i += 64) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumLum += lum;
    sumSqLum += lum * lum;
    samples++;
  }

  if (samples === 0) {
    return {
      passed: false,
      averageLuminance: 0,
      detailVariance: 0,
      message: 'Captured frame appears empty. Please try again in good light.',
    };
  }

  const mean = sumLum / samples;
  const variance = Math.max(0, sumSqLum / samples - mean * mean);
  const stdDev = Math.sqrt(variance);

  if (mean < 18) {
    return {
      passed: false,
      averageLuminance: Math.round(mean),
      detailVariance: Math.round(stdDev),
      message: 'Frame is too dark to confirm. Move toward light and retake.',
    };
  }

  if (stdDev < 6) {
    return {
      passed: false,
      averageLuminance: Math.round(mean),
      detailVariance: Math.round(stdDev),
      message: 'Camera lens may be covered. Point at your prayer mat and retake.',
    };
  }

  return {
    passed: true,
    averageLuminance: Math.round(mean),
    detailVariance: Math.round(stdDev),
    message: 'Completion signal confirmed locally. Photo has not been uploaded.',
  };
}
