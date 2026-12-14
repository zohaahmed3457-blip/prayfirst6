import {
  formatLocalDateTime,
  getBrowserTimezone,
  getLocalZonedParts,
  resolveValidTimezone,
} from './prayerEngine';

export type ClockMode = 'real' | 'simulated';

export interface DevClockConfig {
  mode: ClockMode;
  simulatedDate: string | null;
  simulatedTime: string | null;
  timezone: string | null;
}

export interface ClockSnapshot {
  mode: ClockMode;
  instantMs: number;
  now: Date;
  timezone: string;
  localDate: string;
  localTime: string;
  localDateTime: string;
}

function isSimulationAllowed(): boolean {
  try {
    if (import.meta.env && import.meta.env.DEV) {
      return true;
    }
    if (typeof process !== 'undefined' && process.env?.PRAYFIRST_DEV_SIMULATOR === '1') {
      return true;
    }
    if (typeof window !== 'undefined') {
      const nativeBridge = (
        window as { PrayFirstNative?: { isDebugBuild?: () => boolean } }
      ).PrayFirstNative;
      if (nativeBridge && typeof nativeBridge.isDebugBuild === 'function' && nativeBridge.isDebugBuild()) {
        return true;
      }
    }
  } catch {
    // Ignore when env is unavailable
  }
  return false;
}

export function isSimulatorFeatureEnabled(): boolean {
  return isSimulationAllowed();
}

/**
 * Converts a wall-clock YYYY-MM-DD + HH:mm in a target IANA timezone into an exact UTC Date.
 * Used exclusively by development/test simulation helpers.
 */
export function zonedWallTimeToDate(
  dateStr: string,
  timeStr: string,
  timezone: string,
): Date {
  const tz = resolveValidTimezone(timezone);
  const [yRaw, mRaw, dRaw] = dateStr.split('-').map(Number);
  const [hRaw, minRaw, secRaw] = timeStr.split(':').map(Number);

  const year = Number.isFinite(yRaw) ? yRaw : 2026;
  const month = Number.isFinite(mRaw) ? mRaw : 12;
  const day = Number.isFinite(dRaw) ? dRaw : 1;
  const hour = Number.isFinite(hRaw) ? hRaw : 0;
  const minute = Number.isFinite(minRaw) ? minRaw : 0;
  const second = Number.isFinite(secRaw) ? secRaw : 0;

  const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  let utcMs = desiredAsUtc;

  for (let pass = 0; pass < 2; pass++) {
    const z = getLocalZonedParts(new Date(utcMs), tz);
    const zonedAsUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second, 0);
    utcMs += desiredAsUtc - zonedAsUtc;
  }

  return new Date(utcMs);
}

class CentralClockService {
  private mode: ClockMode = 'real';
  private simulatedDate: string | null = null;
  private simulatedTime: string | null = null;
  private timezone: string | null = null;
  private baseSimulatedInstantMs: number | null = null;
  private startedAtRealMs: number | null = null;
  private version = 0;
  private listeners = new Set<() => void>();

  private emit(): void {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => {
    return this.version;
  };

  getMode(): ClockMode {
    if (!isSimulationAllowed()) return 'real';
    return this.mode;
  }

  getConfig(): DevClockConfig {
    if (!isSimulationAllowed() || this.mode !== 'simulated') {
      return {
        mode: 'real',
        simulatedDate: null,
        simulatedTime: null,
        timezone: getBrowserTimezone(),
      };
    }
    return {
      mode: this.mode,
      simulatedDate: this.simulatedDate,
      simulatedTime: this.simulatedTime,
      timezone: this.timezone,
    };
  }

  exitSimulation(): Date {
    this.mode = 'real';
    this.simulatedDate = null;
    this.simulatedTime = null;
    this.timezone = null;
    this.baseSimulatedInstantMs = null;
    this.startedAtRealMs = null;
    const freshRealNow = new Date();
    this.emit();
    return freshRealNow;
  }

  useRealDeviceTime(): void {
    this.exitSimulation();
  }

  setSimulatedDateTime(dateStr: string, timeStr: string, timezone: string): void {
    if (!isSimulationAllowed()) return;
    const validTz = resolveValidTimezone(timezone);
    const baseDate = zonedWallTimeToDate(dateStr, timeStr, validTz);
    this.mode = 'simulated';
    this.simulatedDate = dateStr;
    this.simulatedTime = timeStr;
    this.timezone = validTz;
    this.baseSimulatedInstantMs = baseDate.getTime();
    this.startedAtRealMs = Date.now();
    this.emit();
  }

  getCurrentInstant(): number {
    if (
      isSimulationAllowed() &&
      this.mode === 'simulated' &&
      this.baseSimulatedInstantMs !== null
    ) {
      const elapsed =
        this.startedAtRealMs !== null ? Math.max(0, Date.now() - this.startedAtRealMs) : 0;
      return this.baseSimulatedInstantMs + elapsed;
    }
    return Date.now();
  }

  now(): Date {
    if (
      isSimulationAllowed() &&
      this.mode === 'simulated' &&
      this.baseSimulatedInstantMs !== null
    ) {
      return new Date(this.getCurrentInstant());
    }
    return new Date();
  }

  getCurrentTimezone(configuredTimezone?: string): string {
    if (isSimulationAllowed() && this.mode === 'simulated' && this.timezone) {
      return resolveValidTimezone(this.timezone);
    }
    return resolveValidTimezone(configuredTimezone);
  }

  getCurrentDateTime(configuredTimezone?: string): {
    localDate: string;
    localTime: string;
    localDateTime: string;
  } {
    const tz = this.getCurrentTimezone(configuredTimezone);
    return formatLocalDateTime(this.now(), tz);
  }

  getDebugSyncAnchors(): { active: boolean; baseSimulatedMs: number; baseRealMs: number } {
    if (
      isSimulationAllowed() &&
      this.mode === 'simulated' &&
      this.baseSimulatedInstantMs !== null
    ) {
      return {
        active: true,
        baseSimulatedMs: this.baseSimulatedInstantMs,
        baseRealMs: this.startedAtRealMs ?? Date.now(),
      };
    }
    return { active: false, baseSimulatedMs: 0, baseRealMs: 0 };
  }

  getSnapshot(configuredTimezone?: string): ClockSnapshot {
    const effectiveMode = this.getMode();
    const currentNow = this.now();
    const tz = this.getCurrentTimezone(configuredTimezone);
    const zoned = formatLocalDateTime(currentNow, tz);

    return {
      mode: effectiveMode,
      instantMs: currentNow.getTime(),
      now: currentNow,
      timezone: tz,
      localDate: zoned.localDate,
      localTime: zoned.localTime,
      localDateTime: zoned.localDateTime,
    };
  }
}

export const appClock = new CentralClockService();
