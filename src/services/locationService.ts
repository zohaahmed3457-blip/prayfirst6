import { City, Country, State, type ICity, type ICountry } from 'country-state-city';
import type { LocationConfig } from '../types/prayfirst';
import {
  buildLocationFromCoordinates,
  detectBrowserTimezone,
  extractLocationDisplayParts,
  GLOBAL_CITY_PRESETS,
  requestCurrentLocation,
  resolveTimezoneForCoordinates,
  reverseGeocodeCoordinates,
  type CityPreset,
  type ReverseGeocodeDetails,
} from './locationPresets';

export {
  buildLocationFromCoordinates,
  detectBrowserTimezone,
  extractLocationDisplayParts,
  GLOBAL_CITY_PRESETS,
  requestCurrentLocation,
  resolveTimezoneForCoordinates,
  reverseGeocodeCoordinates,
  type CityPreset,
  type ReverseGeocodeDetails,
};

export interface CountryOption {
  isoCode: string;
  name: string;
  latitude: number;
  longitude: number;
  defaultTimezone: string;
}

export interface CityOption extends CityPreset {
  id: string;
  name: string;
  countryCode: string;
  countryName: string;
  stateCode?: string;
  isMajor?: boolean;
}

interface CuratedCitySpec {
  name: string;
  aliases?: string[];
  stateCode?: string;
  latitude?: number;
  longitude?: number;
  timezone?: string;
}

const CURATED_MAJOR_CITIES_BY_COUNTRY: Record<string, CuratedCitySpec[]> = {
  PK: [
    { name: 'Karachi', stateCode: 'SD', latitude: 24.8607, longitude: 67.0011, timezone: 'Asia/Karachi' },
    { name: 'Lahore', stateCode: 'PB', latitude: 31.5204, longitude: 74.3587, timezone: 'Asia/Karachi' },
    { name: 'Islamabad', stateCode: 'IS', latitude: 33.6844, longitude: 73.0479, timezone: 'Asia/Karachi' },
  ],
  US: [
    { name: 'New York', aliases: ['New York City', 'NYC'], stateCode: 'NY', latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York' },
    { name: 'Los Angeles', aliases: ['LA'], stateCode: 'CA', latitude: 34.0522, longitude: -118.2437, timezone: 'America/Los_Angeles' },
    { name: 'Chicago', stateCode: 'IL', latitude: 41.8781, longitude: -87.6298, timezone: 'America/Chicago' },
  ],
  GB: [
    { name: 'London', stateCode: 'ENG', latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' },
    { name: 'Manchester', stateCode: 'ENG', latitude: 53.4808, longitude: -2.2426, timezone: 'Europe/London' },
    { name: 'Birmingham', stateCode: 'ENG', latitude: 52.4862, longitude: -1.8904, timezone: 'Europe/London' },
  ],
  IN: [
    { name: 'Mumbai', aliases: ['Bombay'], stateCode: 'MH', latitude: 19.076, longitude: 72.8777, timezone: 'Asia/Kolkata' },
    { name: 'Delhi', aliases: ['New Delhi'], stateCode: 'DL', latitude: 28.6139, longitude: 77.209, timezone: 'Asia/Kolkata' },
    { name: 'Bengaluru', aliases: ['Bangalore'], stateCode: 'KA', latitude: 12.9716, longitude: 77.5946, timezone: 'Asia/Kolkata' },
  ],
  SA: [
    { name: 'Riyadh', stateCode: '01', latitude: 24.7136, longitude: 46.6753, timezone: 'Asia/Riyadh' },
    { name: 'Jeddah', stateCode: '02', latitude: 21.4858, longitude: 39.1925, timezone: 'Asia/Riyadh' },
    { name: 'Makkah', aliases: ['Mecca'], stateCode: '02', latitude: 21.4225, longitude: 39.8262, timezone: 'Asia/Riyadh' },
  ],
  AE: [
    { name: 'Dubai', stateCode: 'DU', latitude: 25.2048, longitude: 55.2708, timezone: 'Asia/Dubai' },
    { name: 'Abu Dhabi', stateCode: 'AZ', latitude: 24.4539, longitude: 54.3773, timezone: 'Asia/Dubai' },
    { name: 'Sharjah', stateCode: 'SH', latitude: 25.3463, longitude: 55.4209, timezone: 'Asia/Dubai' },
  ],
  EG: [
    { name: 'Cairo', latitude: 30.0444, longitude: 31.2357, timezone: 'Africa/Cairo' },
    { name: 'Alexandria', latitude: 31.2001, longitude: 29.9187, timezone: 'Africa/Cairo' },
    { name: 'Giza', latitude: 30.0131, longitude: 31.2089, timezone: 'Africa/Cairo' },
  ],
  TR: [
    { name: 'Istanbul', latitude: 41.0082, longitude: 28.9784, timezone: 'Europe/Istanbul' },
    { name: 'Ankara', latitude: 39.9334, longitude: 32.8597, timezone: 'Europe/Istanbul' },
    { name: 'Izmir', aliases: ['İzmir'], latitude: 38.4237, longitude: 27.1428, timezone: 'Europe/Istanbul' },
  ],
  ID: [
    { name: 'Jakarta', latitude: -6.2088, longitude: 106.8456, timezone: 'Asia/Jakarta' },
    { name: 'Surabaya', latitude: -7.2575, longitude: 112.7521, timezone: 'Asia/Jakarta' },
    { name: 'Bandung', latitude: -6.9175, longitude: 107.6191, timezone: 'Asia/Jakarta' },
  ],
  MY: [
    { name: 'Kuala Lumpur', latitude: 3.139, longitude: 101.6869, timezone: 'Asia/Kuala_Lumpur' },
    { name: 'George Town', aliases: ['Penang'], latitude: 5.4141, longitude: 100.3288, timezone: 'Asia/Kuala_Lumpur' },
    { name: 'Johor Bahru', latitude: 1.4927, longitude: 103.7414, timezone: 'Asia/Kuala_Lumpur' },
  ],
  BD: [
    { name: 'Dhaka', latitude: 23.8103, longitude: 90.4125, timezone: 'Asia/Dhaka' },
    { name: 'Chattogram', aliases: ['Chittagong'], latitude: 22.3569, longitude: 91.7832, timezone: 'Asia/Dhaka' },
    { name: 'Sylhet', latitude: 24.8949, longitude: 91.8687, timezone: 'Asia/Dhaka' },
  ],
  CA: [
    { name: 'Toronto', stateCode: 'ON', latitude: 43.6532, longitude: -79.3832, timezone: 'America/Toronto' },
    { name: 'Montreal', aliases: ['Montréal'], stateCode: 'QC', latitude: 45.5017, longitude: -73.5673, timezone: 'America/Toronto' },
    { name: 'Vancouver', stateCode: 'BC', latitude: 49.2827, longitude: -123.1207, timezone: 'America/Vancouver' },
  ],
  AU: [
    { name: 'Sydney', stateCode: 'NSW', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
    { name: 'Melbourne', stateCode: 'VIC', latitude: -37.8136, longitude: 144.9631, timezone: 'Australia/Melbourne' },
    { name: 'Brisbane', stateCode: 'QLD', latitude: -27.4698, longitude: 153.0251, timezone: 'Australia/Brisbane' },
  ],
  FR: [
    { name: 'Paris' },
    { name: 'Marseille' },
    { name: 'Lyon' },
  ],
  DE: [
    { name: 'Berlin' },
    { name: 'Munich', aliases: ['München'] },
    { name: 'Hamburg' },
  ],
  QA: [
    { name: 'Doha', latitude: 25.2854, longitude: 51.531, timezone: 'Asia/Qatar' },
    { name: 'Al Rayyan', aliases: ['Ar Rayyan'] },
    { name: 'Al Wakrah' },
  ],
  KW: [
    { name: 'Kuwait City', aliases: ['Al Kuwayt'], latitude: 29.3759, longitude: 47.9774, timezone: 'Asia/Kuwait' },
    { name: 'Al Ahmadi' },
    { name: 'Hawalli', aliases: ['Ḩawallī'] },
  ],
  OM: [
    { name: 'Muscat' },
    { name: 'Salalah', aliases: ['Şalālah'] },
    { name: 'Sohar', aliases: ['Şuḩār'] },
  ],
  BH: [
    { name: 'Manama' },
    { name: 'Riffa', aliases: ['Ar Rifā‘'] },
    { name: 'Muharraq', aliases: ['Al Muḩarraq'] },
  ],
  JO: [
    { name: 'Amman' },
    { name: 'Zarqa' },
    { name: 'Irbid' },
  ],
  LB: [
    { name: 'Beirut' },
    { name: 'Tripoli' },
    { name: 'Sidon' },
  ],
  IQ: [
    { name: 'Baghdad' },
    { name: 'Basra', aliases: ['Al Başrah'] },
    { name: 'Erbil', aliases: ['Arbīl'] },
  ],
  IR: [
    { name: 'Tehran' },
    { name: 'Mashhad' },
    { name: 'Isfahan', aliases: ['Eşfahān'] },
  ],
  AF: [
    { name: 'Kabul' },
    { name: 'Kandahar' },
    { name: 'Herat', aliases: ['Herāt'] },
  ],
  MA: [
    { name: 'Casablanca' },
    { name: 'Rabat' },
    { name: 'Marrakesh', aliases: ['Marrakech'] },
  ],
  DZ: [
    { name: 'Algiers' },
    { name: 'Oran' },
    { name: 'Constantine' },
  ],
  TN: [
    { name: 'Tunis' },
    { name: 'Sfax' },
    { name: 'Sousse' },
  ],
  LY: [
    { name: 'Tripoli' },
    { name: 'Benghazi' },
    { name: 'Misrata', aliases: ['Mişrātah'] },
  ],
  SD: [
    { name: 'Khartoum' },
    { name: 'Omdurman' },
    { name: 'Port Sudan' },
  ],
  NG: [
    { name: 'Lagos' },
    { name: 'Abuja' },
    { name: 'Kano' },
  ],
  ZA: [
    { name: 'Johannesburg' },
    { name: 'Cape Town' },
    { name: 'Durban' },
  ],
  KE: [
    { name: 'Nairobi' },
    { name: 'Mombasa' },
    { name: 'Kisumu' },
  ],
  ET: [
    { name: 'Addis Ababa' },
    { name: 'Dire Dawa' },
    { name: 'Mekele', aliases: ["Mek'ele"] },
  ],
  GH: [
    { name: 'Accra' },
    { name: 'Kumasi' },
    { name: 'Tamale' },
  ],
  SN: [
    { name: 'Dakar' },
    { name: 'Touba' },
    { name: 'Thiès', aliases: ['Thies'] },
  ],
  SO: [
    { name: 'Mogadishu' },
    { name: 'Hargeisa', aliases: ['Hargeysa'] },
    { name: 'Kismayo', aliases: ['Kismaayo'] },
  ],
  UZ: [
    { name: 'Tashkent' },
    { name: 'Samarkand' },
    { name: 'Bukhara' },
  ],
  KZ: [
    { name: 'Almaty' },
    { name: 'Astana', aliases: ['Nur-Sultan'] },
    { name: 'Shymkent' },
  ],
  AZ: [
    { name: 'Baku' },
    { name: 'Ganja' },
    { name: 'Sumqayit', aliases: ['Sumqayıt'] },
  ],
  RU: [
    { name: 'Moscow' },
    { name: 'Saint Petersburg' },
    { name: 'Kazan' },
  ],
  CN: [
    { name: 'Beijing' },
    { name: 'Shanghai' },
    { name: 'Guangzhou' },
  ],
  JP: [
    { name: 'Tokyo' },
    { name: 'Osaka', aliases: ['Ōsaka'] },
    { name: 'Yokohama' },
  ],
  KR: [
    { name: 'Seoul' },
    { name: 'Busan' },
    { name: 'Incheon' },
  ],
  SG: [
    { name: 'Singapore', latitude: 1.3521, longitude: 103.8198, timezone: 'Asia/Singapore' },
    { name: 'Woodlands', latitude: 1.4382, longitude: 103.789, timezone: 'Asia/Singapore' },
    { name: 'Tampines', latitude: 1.3541, longitude: 103.9436, timezone: 'Asia/Singapore' },
  ],
  TH: [
    { name: 'Bangkok' },
    { name: 'Chiang Mai' },
    { name: 'Phuket' },
  ],
  PH: [
    { name: 'Manila' },
    { name: 'Quezon City' },
    { name: 'Davao' },
  ],
  VN: [
    { name: 'Ho Chi Minh City' },
    { name: 'Hanoi' },
    { name: 'Da Nang', aliases: ['Đà Nẵng'] },
  ],
  LK: [
    { name: 'Colombo' },
    { name: 'Kandy' },
    { name: 'Galle' },
  ],
  NP: [
    { name: 'Kathmandu' },
    { name: 'Pokhara' },
    { name: 'Lalitpur', aliases: ['Patan'] },
  ],
  NL: [
    { name: 'Amsterdam' },
    { name: 'Rotterdam' },
    { name: 'The Hague' },
  ],
  BE: [
    { name: 'Brussels' },
    { name: 'Antwerp', aliases: ['Antwerpen'] },
    { name: 'Ghent', aliases: ['Gent'] },
  ],
  ES: [
    { name: 'Madrid' },
    { name: 'Barcelona' },
    { name: 'Valencia' },
  ],
  IT: [
    { name: 'Rome' },
    { name: 'Milan', aliases: ['Milano'] },
    { name: 'Naples', aliases: ['Napoli'] },
  ],
  SE: [
    { name: 'Stockholm' },
    { name: 'Gothenburg', aliases: ['Göteborg'] },
    { name: 'Malmö', aliases: ['Malmo'] },
  ],
  NO: [
    { name: 'Oslo' },
    { name: 'Bergen' },
    { name: 'Trondheim' },
  ],
  DK: [
    { name: 'Copenhagen', aliases: ['København'] },
    { name: 'Aarhus', aliases: ['Århus'] },
    { name: 'Odense' },
  ],
  CH: [
    { name: 'Zurich', aliases: ['Zürich'] },
    { name: 'Geneva', aliases: ['Genève'] },
    { name: 'Basel' },
  ],
  AT: [
    { name: 'Vienna', aliases: ['Wien'] },
    { name: 'Graz' },
    { name: 'Linz' },
  ],
  PL: [
    { name: 'Warsaw', aliases: ['Warszawa'] },
    { name: 'Kraków', aliases: ['Krakow'] },
    { name: 'Gdańsk', aliases: ['Gdansk'] },
  ],
  IE: [
    { name: 'Dublin' },
    { name: 'Cork' },
    { name: 'Galway' },
  ],
  PT: [
    { name: 'Lisbon', aliases: ['Lisboa'] },
    { name: 'Porto' },
    { name: 'Braga' },
  ],
  GR: [
    { name: 'Athens' },
    { name: 'Thessaloniki' },
    { name: 'Patras', aliases: ['Pátra'] },
  ],
  BR: [
    { name: 'São Paulo', aliases: ['Sao Paulo'] },
    { name: 'Rio de Janeiro' },
    { name: 'Brasília', aliases: ['Brasilia'] },
  ],
  MX: [
    { name: 'Mexico City', aliases: ['Ciudad de México'] },
    { name: 'Guadalajara' },
    { name: 'Monterrey' },
  ],
  AR: [
    { name: 'Buenos Aires' },
    { name: 'Córdoba', aliases: ['Cordoba'] },
    { name: 'Rosario' },
  ],
  CO: [
    { name: 'Bogotá', aliases: ['Bogota'] },
    { name: 'Medellín', aliases: ['Medellin'] },
    { name: 'Cali' },
  ],
  CL: [
    { name: 'Santiago' },
    { name: 'Valparaíso', aliases: ['Valparaiso'] },
    { name: 'Concepción', aliases: ['Concepcion'] },
  ],
  PE: [
    { name: 'Lima' },
    { name: 'Arequipa' },
    { name: 'Cusco' },
  ],
  NZ: [
    { name: 'Auckland' },
    { name: 'Wellington' },
    { name: 'Christchurch' },
  ],
  PS: [
    { name: 'Jerusalem', latitude: 31.7683, longitude: 35.2137, timezone: 'Asia/Jerusalem' },
    { name: 'Gaza', latitude: 31.5017, longitude: 34.4668, timezone: 'Asia/Gaza' },
    { name: 'Ramallah', latitude: 31.9038, longitude: 35.2034, timezone: 'Asia/Hebron' },
  ],
  SY: [
    { name: 'Damascus' },
    { name: 'Aleppo' },
    { name: 'Homs' },
  ],
  YE: [
    { name: 'Sanaa', aliases: ['Sana’a', 'Şan‘ā’'] },
    { name: 'Aden' },
    { name: 'Taiz', aliases: ['Ta‘izz'] },
  ],
  BA: [
    { name: 'Sarajevo' },
    { name: 'Banja Luka' },
    { name: 'Tuzla' },
  ],
  AL: [
    { name: 'Tirana' },
    { name: 'Durrës', aliases: ['Durres'] },
    { name: 'Vlorë', aliases: ['Vlore'] },
  ],
  MV: [
    { name: 'Malé', aliases: ['Male'] },
    { name: 'Addu City', aliases: ['Hithadhoo'] },
    { name: 'Fuvahmulah' },
  ],
  BN: [
    { name: 'Bandar Seri Begawan' },
    { name: 'Kuala Belait' },
    { name: 'Seria' },
  ],
  UA: [
    { name: 'Kyiv', aliases: ['Kiev'] },
    { name: 'Kharkiv' },
    { name: 'Odesa', aliases: ['Odessa'] },
  ],
  FI: [
    { name: 'Helsinki' },
    { name: 'Tampere' },
    { name: 'Espoo' },
  ],
  CZ: [
    { name: 'Prague', aliases: ['Praha'] },
    { name: 'Brno' },
    { name: 'Ostrava' },
  ],
  HU: [
    { name: 'Budapest' },
    { name: 'Debrecen' },
    { name: 'Szeged' },
  ],
  RO: [
    { name: 'Bucharest', aliases: ['București'] },
    { name: 'Cluj-Napoca' },
    { name: 'Timișoara', aliases: ['Timisoara'] },
  ],
};

// Notable alternate city spellings searchable globally beyond the 3 defaults per country.
const SEARCH_CITY_ALIASES: Record<string, string[]> = {
  makkah: ['mecca'],
  mecca: ['makkah'],
  madinah: ['medina', 'al madinah'],
  medina: ['madinah'],
  bengaluru: ['bangalore'],
  bangalore: ['bengaluru'],
  mumbai: ['bombay'],
  bombay: ['mumbai'],
  kolkata: ['calcutta'],
  calcutta: ['kolkata'],
  chennai: ['madras'],
  madras: ['chennai'],
  delhi: ['new delhi'],
  nyc: ['new york'],
  'new york': ['new york city'],
  kyiv: ['kiev'],
  kiev: ['kyiv'],
  chattogram: ['chittagong'],
  chittagong: ['chattogram'],
  astana: ['nur-sultan'],
};

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  usa: 'US',
  'u.s.a.': 'US',
  'u.s.': 'US',
  'united states of america': 'US',
  uk: 'GB',
  'u.k.': 'GB',
  britain: 'GB',
  'great britain': 'GB',
  uae: 'AE',
  'u.a.e.': 'AE',
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

let cachedCountries: CountryOption[] | null = null;
let cachedCountryMap: Map<string, CountryOption> | null = null;
const cachedMajorCities = new Map<string, CityOption[]>();
const cachedCountryCities = new Map<string, ICity[]>();

function toCountryOption(raw: ICountry): CountryOption {
  const latitude = Number.parseFloat(raw.latitude || '0');
  const longitude = Number.parseFloat(raw.longitude || '0');
  const safeLat = Number.isFinite(latitude) ? Number(latitude.toFixed(4)) : 0;
  const safeLon = Number.isFinite(longitude) ? Number(longitude.toFixed(4)) : 0;
  const primaryZone = raw.timezones?.[0]?.zoneName;
  const defaultTimezone = resolveTimezoneForCoordinates(safeLat, safeLon, primaryZone || 'UTC');

  return {
    isoCode: raw.isoCode.toUpperCase(),
    name: raw.name.trim(),
    latitude: safeLat,
    longitude: safeLon,
    defaultTimezone,
  };
}

export function getAllCountries(): CountryOption[] {
  if (cachedCountries) return cachedCountries;
  const seen = new Set<string>();
  const list: CountryOption[] = [];
  for (const raw of Country.getAllCountries()) {
    const code = raw.isoCode?.toUpperCase().trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    list.push(toCountryOption(raw));
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  cachedCountries = list;
  cachedCountryMap = new Map(list.map((c) => [c.isoCode, c]));
  return list;
}

export function getCountryByCode(countryCode: string | undefined): CountryOption | undefined {
  if (!countryCode) return undefined;
  if (!cachedCountryMap) getAllCountries();
  return cachedCountryMap?.get(countryCode.toUpperCase().trim());
}

function getRawCitiesForCountry(countryCode: string): ICity[] {
  const code = countryCode.toUpperCase().trim();
  const cached = cachedCountryCities.get(code);
  if (cached) return cached;
  const cities = City.getCitiesOfCountry(code) ?? [];
  cachedCountryCities.set(code, cities);
  return cities;
}

function buildCityOption(
  name: string,
  country: CountryOption,
  latitude: number,
  longitude: number,
  opts?: {
    stateCode?: string;
    timezone?: string;
    includeStateInLabel?: boolean;
    isMajor?: boolean;
  },
): CityOption {
  const safeLat = Number(latitude.toFixed(4));
  const safeLon = Number(longitude.toFixed(4));
  const stateCode = opts?.stateCode?.trim() || undefined;
  const timezone =
    opts?.timezone ||
    resolveTimezoneForCoordinates(safeLat, safeLon, country.defaultTimezone);
  const label =
    opts?.includeStateInLabel && stateCode
      ? `${name}, ${stateCode}, ${country.name}`
      : name.toLowerCase() === country.name.toLowerCase()
        ? country.name
        : `${name}, ${country.name}`;

  return {
    id: `${country.isoCode}:${stateCode ?? ''}:${normalizeText(name)}`,
    name,
    countryCode: country.isoCode,
    countryName: country.name,
    stateCode,
    label,
    latitude: safeLat,
    longitude: safeLon,
    timezone,
    isMajor: opts?.isMajor,
  };
}

function findRawCityMatch(
  rawCities: ICity[],
  candidates: string[],
  preferredStateCode?: string,
): ICity | undefined {
  const normalizedCandidates = candidates.map(normalizeText);
  if (preferredStateCode) {
    const stateUpper = preferredStateCode.toUpperCase();
    const exactWithState = rawCities.find(
      (c) =>
        c.stateCode?.toUpperCase() === stateUpper &&
        normalizedCandidates.includes(normalizeText(c.name)),
    );
    if (exactWithState) return exactWithState;
  }
  return rawCities.find((c) => normalizedCandidates.includes(normalizeText(c.name)));
}

export function getMajorCitiesForCountry(countryCode: string): CityOption[] {
  const code = countryCode.toUpperCase().trim();
  const existing = cachedMajorCities.get(code);
  if (existing) return existing;

  const country = getCountryByCode(code);
  if (!country) return [];

  const rawCities = getRawCitiesForCountry(code);
  const result: CityOption[] = [];
  const seenNames = new Set<string>();

  const addUnique = (option: CityOption) => {
    const norm = normalizeText(option.name);
    if (seenNames.has(norm)) return;
    seenNames.add(norm);
    result.push(option);
  };

  // 1. Apply curated major cities first so populous capitals/hubs appear accurately.
  const curated = CURATED_MAJOR_CITIES_BY_COUNTRY[code] ?? [];
  for (const spec of curated) {
    if (result.length >= 3) break;
    if (typeof spec.latitude === 'number' && typeof spec.longitude === 'number') {
      addUnique(
        buildCityOption(spec.name, country, spec.latitude, spec.longitude, {
          stateCode: spec.stateCode,
          timezone: spec.timezone,
          isMajor: true,
        }),
      );
      continue;
    }

    const match = findRawCityMatch(rawCities, [spec.name, ...(spec.aliases ?? [])], spec.stateCode);
    if (match && match.latitude && match.longitude) {
      const lat = Number.parseFloat(match.latitude);
      const lon = Number.parseFloat(match.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        addUnique(
          buildCityOption(spec.name, country, lat, lon, {
            stateCode: match.stateCode || spec.stateCode,
            timezone: spec.timezone,
            isMajor: true,
          }),
        );
      }
    }
  }

  // 2. For remaining slots up to 3, pick cities spread across distinct states/regions.
  if (result.length < 3 && rawCities.length > 0) {
    const usedStates = new Set(result.map((c) => c.stateCode).filter(Boolean));
    for (const raw of rawCities) {
      if (result.length >= 3) break;
      const lat = Number.parseFloat(raw.latitude || '');
      const lon = Number.parseFloat(raw.longitude || '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (raw.stateCode && usedStates.has(raw.stateCode)) continue;
      const norm = normalizeText(raw.name);
      if (seenNames.has(norm)) continue;
      if (raw.stateCode) usedStates.add(raw.stateCode);
      addUnique(
        buildCityOption(raw.name.trim(), country, lat, lon, {
          stateCode: raw.stateCode,
          isMajor: true,
        }),
      );
    }

    // 3. If the country has fewer than 3 distinct states, fill with distinct remaining cities.
    if (result.length < 3) {
      for (const raw of rawCities) {
        if (result.length >= 3) break;
        const lat = Number.parseFloat(raw.latitude || '');
        const lon = Number.parseFloat(raw.longitude || '');
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        addUnique(
          buildCityOption(raw.name.trim(), country, lat, lon, {
            stateCode: raw.stateCode,
            isMajor: true,
          }),
        );
      }
    }
  }

  // 4. For territories/microstates with fewer than 3 cities in the dataset, check states with coordinates.
  if (result.length < 3) {
    const states = State.getStatesOfCountry(code) ?? [];
    for (const st of states) {
      if (result.length >= 3) break;
      const lat = Number.parseFloat(st.latitude || '');
      const lon = Number.parseFloat(st.longitude || '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      addUnique(
        buildCityOption(st.name.trim(), country, lat, lon, {
          stateCode: st.isoCode,
          isMajor: true,
        }),
      );
    }
  }

  // 5. Ultimate fallback for tiny territories/city-states with 0 cities and 0 states.
  if (result.length === 0) {
    addUnique(
      buildCityOption(country.name, country, country.latitude, country.longitude, {
        timezone: country.defaultTimezone,
        isMajor: true,
      }),
    );
  }

  cachedMajorCities.set(code, result);
  return result;
}

export function inferCountryCodeFromLocation(location: LocationConfig | undefined): string {
  if (!location) return 'GB';
  if (location.countryCode && getCountryByCode(location.countryCode)) {
    return location.countryCode.toUpperCase();
  }
  const label = location.label?.trim();
  if (!label) return 'GB';

  const parts = label.split(',').map((p) => normalizeText(p)).filter(Boolean);
  const lastPart = parts[parts.length - 1];
  if (lastPart) {
    const aliasCode = COUNTRY_NAME_ALIASES[lastPart];
    if (aliasCode && getCountryByCode(aliasCode)) return aliasCode;
    const countries = getAllCountries();
    const byName = countries.find((c) => normalizeText(c.name) === lastPart);
    if (byName) return byName.isoCode;
    const byCode = countries.find((c) => c.isoCode.toLowerCase() === lastPart);
    if (byCode) return byCode.isoCode;
  }

  return 'GB';
}

export interface SearchCitiesOptions {
  countryCode?: string;
  includeGlobal?: boolean;
  limit?: number;
}

function expandSearchTerms(normalizedQuery: string): string[] {
  const terms = new Set<string>([normalizedQuery]);
  for (const [key, aliases] of Object.entries(SEARCH_CITY_ALIASES)) {
    if (key.startsWith(normalizedQuery) || normalizedQuery === key) {
      for (const alias of aliases) terms.add(alias);
    }
  }
  return Array.from(terms);
}

function scoreMatch(cityNameNorm: string, countryNameNorm: string, terms: string[]): number {
  let best = 0;
  for (const term of terms) {
    if (cityNameNorm === term) {
      best = Math.max(best, 100);
    } else if (cityNameNorm.startsWith(term)) {
      best = Math.max(best, 80);
    } else if (cityNameNorm.includes(term)) {
      best = Math.max(best, 55);
    } else if (`${cityNameNorm}, ${countryNameNorm}`.includes(term)) {
      best = Math.max(best, 40);
    }
  }
  return best;
}

export function searchCities(query: string, options: SearchCitiesOptions = {}): CityOption[] {
  const limit = options.limit ?? 40;
  const includeGlobal = options.includeGlobal ?? true;
  const selectedCode = options.countryCode?.toUpperCase().trim() || undefined;
  const trimmed = query.trim();

  if (!trimmed) {
    if (selectedCode) {
      return getMajorCitiesForCountry(selectedCode);
    }
    return GLOBAL_CITY_PRESETS.map((preset) => {
      const inferred = inferCountryCodeFromLocation({ mode: 'manual', ...preset });
      const country = getCountryByCode(inferred);
      const cityName = preset.label.split(',')[0].trim();
      return {
        id: `${inferred}::${normalizeText(cityName)}`,
        name: cityName,
        countryCode: inferred,
        countryName: country?.name ?? '',
        label: preset.label,
        latitude: preset.latitude,
        longitude: preset.longitude,
        timezone: preset.timezone,
        isMajor: true,
      };
    });
  }

  const normQuery = normalizeText(trimmed);
  const terms = expandSearchTerms(normQuery);

  // Also check if query specifies "city, country" format.
  const commaParts = trimmed.split(',').map(normalizeText).filter(Boolean);
  const cityPart = commaParts[0] || normQuery;
  const countryFilterPart = commaParts.length >= 2 ? commaParts[commaParts.length - 1] : '';
  const cityTerms = commaParts.length >= 2 ? expandSearchTerms(cityPart) : terms;

  const countries = getAllCountries();
  const countriesToSearch: CountryOption[] = [];

  if (selectedCode) {
    const selectedCountry = getCountryByCode(selectedCode);
    if (selectedCountry) countriesToSearch.push(selectedCountry);
  }
  if (includeGlobal) {
    for (const c of countries) {
      if (c.isoCode !== selectedCode) countriesToSearch.push(c);
    }
  }

  interface ScoredCity {
    option: CityOption;
    score: number;
  }

  const scored: ScoredCity[] = [];
  const seenKeys = new Set<string>();

  const pushScored = (option: CityOption, score: number) => {
    const key = `${option.countryCode}:${normalizeText(option.name)}:${option.stateCode ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    scored.push({ option, score });
  };

  for (const country of countriesToSearch) {
    const countryNameNorm = normalizeText(country.name);
    const isSelectedCountry = country.isoCode === selectedCode;

    if (countryFilterPart) {
      const aliasTarget = COUNTRY_NAME_ALIASES[countryFilterPart];
      const matchesCountry =
        countryNameNorm.includes(countryFilterPart) ||
        country.isoCode.toLowerCase() === countryFilterPart ||
        aliasTarget === country.isoCode;
      if (!matchesCountry) continue;
    }

    // 1. Check curated / major cities for this country first.
    const majors = getMajorCitiesForCountry(country.isoCode);
    for (const major of majors) {
      const s = scoreMatch(normalizeText(major.name), countryNameNorm, cityTerms);
      if (s > 0) {
        pushScored(major, s + (isSelectedCountry ? 30 : 0) + 15);
      }
    }

    // 2. Check full dataset of cities for this country.
    const rawCities = getRawCitiesForCountry(country.isoCode);
    const matchedRaw: Array<{ raw: ICity; score: number }> = [];
    const nameCounts = new Map<string, number>();

    for (const raw of rawCities) {
      const rawNorm = normalizeText(raw.name);
      const s = scoreMatch(rawNorm, countryNameNorm, cityTerms);
      if (s <= 0) continue;
      matchedRaw.push({ raw, score: s });
      nameCounts.set(rawNorm, (nameCounts.get(rawNorm) ?? 0) + 1);
    }

    for (const { raw, score } of matchedRaw) {
      const lat = Number.parseFloat(raw.latitude || '');
      const lon = Number.parseFloat(raw.longitude || '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const rawNorm = normalizeText(raw.name);
      const duplicateInCountry = (nameCounts.get(rawNorm) ?? 0) > 1;
      // Skip raw copy if already included as a major city with same name & state
      const majorKeyNoState = `${country.isoCode}:${rawNorm}:`;
      const majorKeyWithState = `${country.isoCode}:${rawNorm}:${raw.stateCode ?? ''}`;
      if (seenKeys.has(majorKeyWithState) || (!duplicateInCountry && seenKeys.has(majorKeyNoState))) {
        continue;
      }
      // If major city already has this name in the same country & different empty state, skip duplicate within ~0.25 deg
      const nearExisting = scored.some(
        (item) =>
          item.option.countryCode === country.isoCode &&
          normalizeText(item.option.name) === rawNorm &&
          Math.abs(item.option.latitude - lat) < 0.25 &&
          Math.abs(item.option.longitude - lon) < 0.25,
      );
      if (nearExisting) continue;

      const opt = buildCityOption(raw.name.trim(), country, lat, lon, {
        stateCode: raw.stateCode,
        includeStateInLabel: duplicateInCountry,
      });
      pushScored(opt, score + (isSelectedCountry ? 30 : 0));
    }

    // Soft cap on intermediate matches once we already scanned selected country thoroughly
    if (!isSelectedCountry && scored.length >= limit * 6) {
      break;
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.option.label.localeCompare(b.option.label, 'en', { sensitivity: 'base' });
  });

  // Final deduplication by display label so no duplicate text rows ever render.
  const finalResults: CityOption[] = [];
  const seenLabels = new Set<string>();
  for (const item of scored) {
    const labelKey = normalizeText(item.option.label);
    if (seenLabels.has(labelKey)) continue;
    seenLabels.add(labelKey);
    finalResults.push(item.option);
    if (finalResults.length >= limit) break;
  }

  return finalResults;
}

export function resolveCityByNameAndCountry(
  cityName: string,
  countryCode: string,
): CityOption | null {
  const code = countryCode.toUpperCase().trim();
  const country = getCountryByCode(code);
  if (!country) return null;

  const normTarget = normalizeText(cityName);
  const terms = expandSearchTerms(normTarget);

  const majors = getMajorCitiesForCountry(code);
  const majorMatch = majors.find((c) => terms.includes(normalizeText(c.name)));
  if (majorMatch) return majorMatch;

  const rawCities = getRawCitiesForCountry(code);
  const rawMatch = rawCities.find((c) => terms.includes(normalizeText(c.name)));
  if (rawMatch && rawMatch.latitude && rawMatch.longitude) {
    const lat = Number.parseFloat(rawMatch.latitude);
    const lon = Number.parseFloat(rawMatch.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return buildCityOption(rawMatch.name.trim(), country, lat, lon, {
        stateCode: rawMatch.stateCode,
      });
    }
  }

  return null;
}

export function cityOptionToLocationConfig(city: CityOption): LocationConfig {
  return {
    mode: 'manual',
    label: city.label,
    latitude: city.latitude,
    longitude: city.longitude,
    timezone: city.timezone,
    countryCode: city.countryCode,
    countryName: city.countryName,
    cityName: city.name,
  };
}

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestCityForCoordinates(
  latitude: number,
  longitude: number,
  maxDistanceKm = 150,
): CityOption | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  let bestCity: CityOption | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  // 1. Check presets first for fast exact hubs
  for (const preset of GLOBAL_CITY_PRESETS) {
    const dist = haversineDistanceKm(latitude, longitude, preset.latitude, preset.longitude);
    if (dist < bestDistance) {
      bestDistance = dist;
      const code = inferCountryCodeFromLocation({ mode: 'manual', ...preset });
      const country = getCountryByCode(code);
      const cityName = preset.label.split(',')[0].trim();
      bestCity = {
        id: `${code}::${normalizeText(cityName)}`,
        name: cityName,
        countryCode: code,
        countryName: country?.name ?? '',
        label: preset.label,
        latitude: preset.latitude,
        longitude: preset.longitude,
        timezone: preset.timezone,
        isMajor: true,
      };
    }
  }

  if (bestCity && bestDistance <= 35) {
    return bestCity;
  }

  // 2. Scan cities inside top nearby countries based on bounding distance
  const countries = getAllCountries()
    .map((country) => ({
      country,
      distKm: haversineDistanceKm(latitude, longitude, country.latitude, country.longitude),
    }))
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, 6);

  for (const { country } of countries) {
    for (const major of getMajorCitiesForCountry(country.isoCode)) {
      const dist = haversineDistanceKm(latitude, longitude, major.latitude, major.longitude);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestCity = major;
      }
    }

    const rawCities = getRawCitiesForCountry(country.isoCode);
    for (const raw of rawCities) {
      const lat = Number.parseFloat(raw.latitude || '');
      const lon = Number.parseFloat(raw.longitude || '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const dist = haversineDistanceKm(latitude, longitude, lat, lon);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestCity = buildCityOption(raw.name.trim(), country, lat, lon, {
          stateCode: raw.stateCode,
        });
      }
    }
  }

  return bestCity && bestDistance <= maxDistanceKm ? bestCity : null;
}
