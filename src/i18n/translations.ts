export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  rtl: boolean;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', rtl: false },
  { code: 'ar', label: 'Arabic (Prepared)', nativeLabel: 'العربية', rtl: true },
  { code: 'ur', label: 'Urdu (Prepared)', nativeLabel: 'اردو', rtl: true },
  { code: 'id', label: 'Indonesian (Prepared)', nativeLabel: 'Bahasa Indonesia', rtl: false },
  { code: 'tr', label: 'Turkish (Prepared)', nativeLabel: 'Türkçe', rtl: false },
  { code: 'fr', label: 'French (Prepared)', nativeLabel: 'Français', rtl: false },
];

export const UI_STRINGS = {
  en: {
    brand: 'PrayFirst',
    tagline: 'Pray First. Everything Else Later.',
    tabs: {
      home: 'Home',
      salah: 'Salah',
      quran: 'Quran',
      focus: 'Focus',
      profile: 'Profile',
    },
    salahLock: {
      title: "It's time for Salah.",
      active: 'Salah Lock is active.',
      motto: 'Pray First',
      completeAction: 'Complete Salah',
    },
  },
};
