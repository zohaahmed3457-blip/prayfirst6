import tzlookup from 'tz-lookup';
import type { LocationConfig } from '../types/prayfirst';
import {
  androidBridge,
  type AndroidAppBlockerInterface,
  type NativeLocationResult,
} from './nativeAndroidBridge';

export interface CityPreset {
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export interface ReverseGeocodeDetails {
  cityName?: string;
  areaName?: string;
  countryName?: string;
  countryCode?: string;
}

export const GLOBAL_CITY_PRESETS: CityPreset[] = [
  { label: 'Makkah, Saudi Arabia', latitude: 21.4225, longitude: 39.8262, timezone: 'Asia/Riyadh' },
  { label: 'Madinah, Saudi Arabia', latitude: 24.4672, longitude: 39.6111, timezone: 'Asia/Riyadh' },
  { label: 'London, United Kingdom', latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' },
  { label: 'New York, NY, USA', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
  { label: 'Chicago, IL, USA', latitude: 41.8781, longitude: -87.6298, timezone: 'America/Chicago' },
  { label: 'Los Angeles, CA, USA', latitude: 34.0522, longitude: -118.2437, timezone: 'America/Los_Angeles' },
  { label: 'Toronto, Canada', latitude: 43.6532, longitude: -79.3832, timezone: 'America/Toronto' },
  { label: 'Istanbul, Turkey', latitude: 41.0082, longitude: 28.9784, timezone: 'Europe/Istanbul' },
  { label: 'Cairo, Egypt', latitude: 30.0444, longitude: 31.2357, timezone: 'Africa/Cairo' },
  { label: 'Dubai, UAE', latitude: 25.2048, longitude: 55.2708, timezone: 'Asia/Dubai' },
  { label: 'Karachi, Pakistan', latitude: 24.8607, longitude: 67.0011, timezone: 'Asia/Karachi' },
  { label: 'Lahore, Pakistan', latitude: 31.5204, longitude: 74.3587, timezone: 'Asia/Karachi' },
  { label: 'Islamabad, Pakistan', latitude: 33.6844, longitude: 73.0479, timezone: 'Asia/Karachi' },
  { label: 'Dhaka, Bangladesh', latitude: 23.8103, longitude: 90.4125, timezone: 'Asia/Dhaka' },
  { label: 'Kuala Lumpur, Malaysia', latitude: 3.139, longitude: 101.6869, timezone: 'Asia/Kuala_Lumpur' },
  { label: 'Jakarta, Indonesia', latitude: -6.2088, longitude: 106.8456, timezone: 'Asia/Jakarta' },
  { label: 'Singapore', latitude: 1.3521, longitude: 103.8198, timezone: 'Asia/Singapore' },
  { label: 'Paris, France', latitude: 48.8566, longitude: 2.3522, timezone: 'Europe/Paris' },
  { label: 'Berlin, Germany', latitude: 52.52, longitude: 13.405, timezone: 'Europe/Berlin' },
  { label: 'Sydney, Australia', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
];

const validZoneCache = new Map<string, boolean>();
const timezoneFormatterCheck = (zone: string): boolean => {
  const cached = validZoneCache.get(zone);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(0);
    validZoneCache.set(zone, true);
    return true;
  } catch {
    validZoneCache.set(zone, false);
    return false;
  }
};

export function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function resolveTimezoneForCoordinates(
  latitude: number,
  longitude: number,
  fallbackTimezone?: string,
): string {
  if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
    try {
      const lookedUp = tzlookup(latitude, longitude);
      if (lookedUp && timezoneFormatterCheck(lookedUp)) {
        return lookedUp;
      }
    } catch {
      // Fall through to validated fallback
    }
  }
  if (fallbackTimezone && timezoneFormatterCheck(fallbackTimezone)) {
    return fallbackTimezone;
  }
  return detectBrowserTimezone();
}

function cleanText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number,
): Promise<ReverseGeocodeDetails | null> {
  if (typeof fetch !== 'function' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), 4500)
      : null;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude.toFixed(5),
    )}&lon=${encodeURIComponent(longitude.toFixed(5))}&zoom=18&addressdetails=1`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller?.signal,
    });

    if (!response.ok) return null;
    const data = (await response.json()) as {
      address?: Record<string, unknown>;
    };
    const addr = data?.address;
    if (!addr || typeof addr !== 'object') return null;

    const cityName =
      cleanText(addr.city) ||
      cleanText(addr.town) ||
      cleanText(addr.village) ||
      cleanText(addr.municipality) ||
      cleanText(addr.state_district) ||
      cleanText(addr.county) ||
      cleanText(addr.state);

    const rawArea =
      cleanText(addr.suburb) ||
      cleanText(addr.neighbourhood) ||
      cleanText(addr.quarter) ||
      cleanText(addr.residential) ||
      cleanText(addr.city_district) ||
      cleanText(addr.hamlet);

    const areaName =
      rawArea && rawArea.toLowerCase() !== cityName?.toLowerCase() ? rawArea : undefined;

    const countryName = cleanText(addr.country);
    const countryCode = cleanText(addr.country_code)?.toUpperCase();

    if (!cityName && !areaName && !countryName) {
      return null;
    }

    return {
      cityName,
      areaName,
      countryName,
      countryCode,
    };
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export function buildLocationFromCoordinates(input: {
  latitude: number;
  longitude: number;
  cityName?: string;
  areaName?: string;
  countryName?: string;
  countryCode?: string;
  label?: string;
  timezone?: string;
  mode?: 'auto' | 'manual';
}): LocationConfig {
  const latitude = Number(input.latitude.toFixed(4));
  const longitude = Number(input.longitude.toFixed(4));
  const cityName = cleanText(input.cityName);
  const rawArea = cleanText(input.areaName);
  const areaName =
    rawArea && rawArea.toLowerCase() !== cityName?.toLowerCase() ? rawArea : undefined;
  const countryName = cleanText(input.countryName);
  const countryCode = cleanText(input.countryCode)?.toUpperCase();
  const timezone =
    input.timezone && timezoneFormatterCheck(input.timezone)
      ? input.timezone
      : resolveTimezoneForCoordinates(latitude, longitude, detectBrowserTimezone());

  const formattedLabel =
    cityName && areaName
      ? `${cityName} · ${areaName}`
      : cityName && countryName
        ? `${cityName}, ${countryName}`
        : cityName
          ? cityName
          : cleanText(input.label) || `GPS Location (${latitude.toFixed(2)}, ${longitude.toFixed(2)})`;

  return {
    mode: input.mode ?? 'auto',
    label: formattedLabel,
    latitude,
    longitude,
    timezone,
    ...(countryCode ? { countryCode } : {}),
    ...(countryName ? { countryName } : {}),
    ...(cityName ? { cityName } : {}),
    ...(areaName ? { areaName } : {}),
  };
}

export function extractLocationDisplayParts(location: LocationConfig): {
  cityName: string;
  areaName: string | null;
  countryName: string | null;
  isGpsDetected: boolean;
} {
  const isGpsDetected = location.mode === 'auto';
  const rawLabel = (location.label || '').trim();

  let parsedCity = cleanText(location.cityName);
  let parsedArea = cleanText(location.areaName);
  const parsedCountry = cleanText(location.countryName);

  if (rawLabel.includes(' · ')) {
    const [left, right] = rawLabel.split(' · ').map((p) => p.trim());
    if (!parsedCity && left) parsedCity = left;
    if (!parsedArea && right) parsedArea = right;
  } else if (!parsedCity && rawLabel.includes(',')) {
    const first = rawLabel.split(',')[0]?.trim();
    if (first && !first.startsWith('Current location') && !first.startsWith('GPS Location')) {
      parsedCity = first;
    }
  } else if (
    !parsedCity &&
    rawLabel &&
    !rawLabel.startsWith('Current location') &&
    !rawLabel.startsWith('GPS Location')
  ) {
    parsedCity = rawLabel;
  }

  return {
    cityName:
      parsedCity ||
      `${location.latitude.toFixed(2)}, ${location.longitude.toFixed(2)}`,
    areaName: parsedArea || null,
    countryName: parsedCountry || null,
    isGpsDetected,
  };
}

async function resolveNearestOfflineCity(
  latitude: number,
  longitude: number,
): Promise<ReverseGeocodeDetails | null> {
  try {
    const mod = await import('./locationService');
    const nearest = mod.findNearestCityForCoordinates(latitude, longitude);
    if (!nearest) return null;
    return {
      cityName: nearest.name,
      countryName: nearest.countryName,
      countryCode: nearest.countryCode,
    };
  } catch {
    return null;
  }
}

export interface RequestCurrentLocationOptions {
  bridge?: Pick<
    AndroidAppBlockerInterface,
    'isNativeLocationSupported' | 'requestNativeLocation'
  >;
  reverseGeocodeFn?: (lat: number, lon: number) => Promise<ReverseGeocodeDetails | null>;
}

async function finalizeGpsCoordinates(
  raw: Pick<
    NativeLocationResult,
    'latitude' | 'longitude' | 'cityName' | 'areaName' | 'countryName' | 'countryCode' | 'label'
  >,
  reverseGeocodeFn: (lat: number, lon: number) => Promise<ReverseGeocodeDetails | null>,
): Promise<LocationConfig> {
  let cityName = cleanText(raw.cityName);
  let areaName = cleanText(raw.areaName);
  let countryName = cleanText(raw.countryName);
  let countryCode = cleanText(raw.countryCode)?.toUpperCase();

  // Enrich with reverse geocoding whenever city or neighborhood area is missing
  if (!cityName || !areaName) {
    const geocoded = await reverseGeocodeFn(raw.latitude, raw.longitude);
    if (geocoded) {
      cityName = cityName || geocoded.cityName;
      areaName = areaName || geocoded.areaName;
      countryName = countryName || geocoded.countryName;
      countryCode = countryCode || geocoded.countryCode;
    }
  }

  // Offline city fallback from bundled worldwide city dataset when network geocoding isn't reachable
  if (!cityName) {
    const offlineCity = await resolveNearestOfflineCity(raw.latitude, raw.longitude);
    if (offlineCity) {
      cityName = offlineCity.cityName;
      countryName = countryName || offlineCity.countryName;
      countryCode = countryCode || offlineCity.countryCode;
    }
  }

  return buildLocationFromCoordinates({
    latitude: raw.latitude,
    longitude: raw.longitude,
    cityName,
    areaName,
    countryName,
    countryCode,
    label: raw.label,
    mode: 'auto',
  });
}

export async function requestCurrentLocation(
  options: RequestCurrentLocationOptions = {},
): Promise<LocationConfig> {
  const bridge = options.bridge ?? androidBridge;
  const reverseGeocodeFn = options.reverseGeocodeFn ?? reverseGeocodeCoordinates;

  if (bridge.isNativeLocationSupported()) {
    const nativeLoc = await bridge.requestNativeLocation();
    return finalizeGpsCoordinates(nativeLoc, reverseGeocodeFn);
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error("PrayFirst couldn't access GPS on this device. Choose your city manually.");
  }

  const coords = await new Promise<{ latitude: number; longitude: number }>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (err) => {
        if (err?.code === 1) {
          reject(
            new Error(
              'Location permission denied. Allow location access or choose your city manually.',
            ),
          );
          return;
        }
        if (err?.code === 2) {
          reject(
            new Error(
              'Device GPS / Location is unavailable. Turn on Location or choose your city manually.',
            ),
          );
          return;
        }
        if (err?.code === 3) {
          reject(
            new Error(
              'GPS location request timed out. Try again or choose your city manually.',
            ),
          );
          return;
        }
        reject(
          new Error("PrayFirst couldn't determine your location. Choose your location manually."),
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });

  return finalizeGpsCoordinates(coords, reverseGeocodeFn);
}
