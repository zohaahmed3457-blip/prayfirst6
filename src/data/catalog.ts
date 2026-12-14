import type { SelectableAppItem } from '../types/prayfirst';

export const SELECTABLE_APPS: SelectableAppItem[] = [
  // Social
  { id: 'com.instagram.android', packageName: 'com.instagram.android', name: 'Instagram', category: 'Social' },
  { id: 'com.zhiliaoapp.musically', packageName: 'com.zhiliaoapp.musically', name: 'TikTok', category: 'Social' },
  { id: 'com.twitter.android', packageName: 'com.twitter.android', name: 'X (Twitter)', category: 'Social' },
  { id: 'com.snapchat.android', packageName: 'com.snapchat.android', name: 'Snapchat', category: 'Social' },
  { id: 'com.facebook.katana', packageName: 'com.facebook.katana', name: 'Facebook', category: 'Social' },
  { id: 'com.reddit.frontpage', packageName: 'com.reddit.frontpage', name: 'Reddit', category: 'Social' },

  // Video
  { id: 'com.google.android.youtube', packageName: 'com.google.android.youtube', name: 'YouTube', category: 'Video' },
  { id: 'com.netflix.mediaclient', packageName: 'com.netflix.mediaclient', name: 'Netflix', category: 'Video' },
  { id: 'tv.twitch.android.app', packageName: 'tv.twitch.android.app', name: 'Twitch', category: 'Video' },
  { id: 'com.amazon.avod.thirdpartyclient', packageName: 'com.amazon.avod.thirdpartyclient', name: 'Prime Video', category: 'Video' },

  // Games
  { id: 'com.tencent.ig', packageName: 'com.tencent.ig', name: 'PUBG Mobile', category: 'Games' },
  { id: 'com.supercell.clashroyale', packageName: 'com.supercell.clashroyale', name: 'Clash Royale', category: 'Games' },
  { id: 'com.mojang.minecraftpe', packageName: 'com.mojang.minecraftpe', name: 'Minecraft', category: 'Games' },
  { id: 'com.roblox.client', packageName: 'com.roblox.client', name: 'Roblox', category: 'Games' },

  // Entertainment
  { id: 'com.spotify.music', packageName: 'com.spotify.music', name: 'Spotify', category: 'Entertainment' },
  { id: 'com.pinterest', packageName: 'com.pinterest', name: 'Pinterest', category: 'Entertainment' },
  { id: 'com.discord', packageName: 'com.discord', name: 'Discord', category: 'Entertainment' },

  // Browsers
  { id: 'com.android.chrome', packageName: 'com.android.chrome', name: 'Google Chrome', category: 'Browsers' },
  { id: 'org.mozilla.firefox', packageName: 'org.mozilla.firefox', name: 'Firefox', category: 'Browsers' },
  { id: 'com.sec.android.app.sbrowser', packageName: 'com.sec.android.app.sbrowser', name: 'Samsung Internet', category: 'Browsers' },

  // Other
  { id: 'com.amazon.mShop.android.shopping', packageName: 'com.amazon.mShop.android.shopping', name: 'Amazon Shopping', category: 'Other' },
  { id: 'com.flipboard.app', packageName: 'com.flipboard.app', name: 'News Feed', category: 'Other' },
];

export interface SurahSummary {
  number: number;
  name: string;
  arabicName: string;
  englishMeaning: string;
  ayahCount: number;
  juz: number;
  revelationType: 'Meccan' | 'Medinan';
}

export interface QuranAyah {
  numberInSurah: number;
  arabic: string;
  translation: string;
}

// Offline bundled public-domain Quran verses (Uthmani Arabic + Pickthall 1930 public-domain English)
export const OFFLINE_SURAH_VERSES: Record<number, QuranAyah[]> = {
  1: [
    { numberInSurah: 1, arabic: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', translation: 'In the name of Allah, the Beneficent, the Merciful.' },
    { numberInSurah: 2, arabic: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', translation: 'Praise be to Allah, Lord of the Worlds,' },
    { numberInSurah: 3, arabic: 'الرَّحْمَٰنِ الرَّحِيمِ', translation: 'The Beneficent, the Merciful.' },
    { numberInSurah: 4, arabic: 'مَالِكِ يَوْمِ الدِّينِ', translation: 'Master of the Day of Judgment,' },
    { numberInSurah: 5, arabic: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', translation: 'Thee (alone) we worship; Thee (alone) we ask for help.' },
    { numberInSurah: 6, arabic: 'اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ', translation: 'Show us the straight path,' },
    { numberInSurah: 7, arabic: 'صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ', translation: 'The path of those whom Thou hast favoured; Not the (path) of those who earn Thine anger nor of those who go astray.' },
  ],
  112: [
    { numberInSurah: 1, arabic: 'قُلْ هُوَ اللَّهُ أَحَدٌ', translation: 'Say: He is Allah, the One!' },
    { numberInSurah: 2, arabic: 'اللَّهُ الصَّمَدُ', translation: 'Allah, the eternally Besought of all!' },
    { numberInSurah: 3, arabic: 'لَمْ يَلِدْ وَلَمْ يُولَدْ', translation: 'He begetteth not nor was begotten.' },
    { numberInSurah: 4, arabic: 'وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ', translation: 'And there is none comparable unto Him.' },
  ],
  113: [
    { numberInSurah: 1, arabic: 'قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ', translation: 'Say: I seek refuge in the Lord of the Daybreak' },
    { numberInSurah: 2, arabic: 'مِن شَرِّ مَا خَلَقَ', translation: 'From the evil of that which He created;' },
    { numberInSurah: 3, arabic: 'وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ', translation: 'From the evil of the darkness when it is intense,' },
    { numberInSurah: 4, arabic: 'وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ', translation: 'And from the evil of malignant witchcraft,' },
    { numberInSurah: 5, arabic: 'وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ', translation: 'And from the evil of the envier when he envieth.' },
  ],
  114: [
    { numberInSurah: 1, arabic: 'قُلْ أَعُوذُ بِرَبِّ النَّاسِ', translation: 'Say: I seek refuge in the Lord of mankind,' },
    { numberInSurah: 2, arabic: 'مَلِكِ النَّاسِ', translation: 'The King of mankind,' },
    { numberInSurah: 3, arabic: 'إِلَٰهِ النَّاسِ', translation: 'The God of mankind,' },
    { numberInSurah: 4, arabic: 'مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ', translation: 'From the evil of the sneaking whisperer,' },
    { numberInSurah: 5, arabic: 'الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ', translation: 'Who whispereth in the hearts of mankind,' },
    { numberInSurah: 6, arabic: 'مِنَ الْجِنَّةِ وَالنَّاسِ', translation: 'Of the jinn and of mankind.' },
  ],
};

// Complete 114 Surah catalog
const RAW_SURAHS: [number, string, string, string, number, number, 'Meccan' | 'Medinan'][] = [
  [1, 'Al-Fatihah', 'الفاتحة', 'The Opening', 7, 1, 'Meccan'],
  [2, 'Al-Baqarah', 'البقرة', 'The Cow', 286, 1, 'Medinan'],
  [3, 'Aal-E-Imran', 'آل عمران', 'Family of Imran', 200, 3, 'Medinan'],
  [4, 'An-Nisa', 'النساء', 'The Women', 176, 4, 'Medinan'],
  [5, 'Al-Maidah', 'المائدة', 'The Table Spread', 120, 6, 'Medinan'],
  [6, 'Al-Anam', 'الأنعام', 'The Cattle', 165, 7, 'Meccan'],
  [7, 'Al-Araf', 'الأعراف', 'The Heights', 206, 8, 'Meccan'],
  [8, 'Al-Anfal', 'الأنفال', 'The Spoils of War', 75, 9, 'Medinan'],
  [9, 'At-Tawbah', 'التوبة', 'The Repentance', 129, 10, 'Medinan'],
  [10, 'Yunus', 'يونس', 'Jonah', 109, 11, 'Meccan'],
  [11, 'Hud', 'هود', 'Hud', 123, 11, 'Meccan'],
  [12, 'Yusuf', 'يوسف', 'Joseph', 111, 12, 'Meccan'],
  [13, 'Ar-Rad', 'الرعد', 'The Thunder', 43, 13, 'Medinan'],
  [14, 'Ibrahim', 'إبراهيم', 'Abraham', 52, 13, 'Meccan'],
  [15, 'Al-Hijr', 'الحجر', 'The Rocky Tract', 99, 14, 'Meccan'],
  [16, 'An-Nahl', 'النحل', 'The Bee', 128, 14, 'Meccan'],
  [17, 'Al-Isra', 'الإسراء', 'The Night Journey', 111, 15, 'Meccan'],
  [18, 'Al-Kahf', 'الكهف', 'The Cave', 110, 15, 'Meccan'],
  [19, 'Maryam', 'مريم', 'Mary', 98, 16, 'Meccan'],
  [20, 'Taha', 'طه', 'Ta-Ha', 135, 16, 'Meccan'],
  [21, 'Al-Anbiya', 'الأنبياء', 'The Prophets', 112, 17, 'Meccan'],
  [22, 'Al-Hajj', 'الحج', 'The Pilgrimage', 78, 17, 'Medinan'],
  [23, 'Al-Muminun', 'المؤمنون', 'The Believers', 118, 18, 'Meccan'],
  [24, 'An-Nur', 'النور', 'The Light', 64, 18, 'Medinan'],
  [25, 'Al-Furqan', 'الفرقان', 'The Criterion', 77, 18, 'Meccan'],
  [26, 'Ash-Shuara', 'الشعراء', 'The Poets', 227, 19, 'Meccan'],
  [27, 'An-Naml', 'النمل', 'The Ant', 93, 19, 'Meccan'],
  [28, 'Al-Qasas', 'القصص', 'The Stories', 88, 20, 'Meccan'],
  [29, 'Al-Ankabut', 'العنكبوت', 'The Spider', 69, 20, 'Meccan'],
  [30, 'Ar-Rum', 'الروم', 'The Romans', 60, 21, 'Meccan'],
  [31, 'Luqman', 'لقمان', 'Luqman', 34, 21, 'Meccan'],
  [32, 'As-Sajdah', 'السجدة', 'The Prostration', 30, 21, 'Meccan'],
  [33, 'Al-Ahzab', 'الأحزاب', 'The Combined Forces', 73, 21, 'Medinan'],
  [34, 'Saba', 'سبإ', 'Sheba', 54, 22, 'Meccan'],
  [35, 'Fatir', 'فاطر', 'Originator', 45, 22, 'Meccan'],
  [36, 'Ya-Sin', 'يس', 'Ya Sin', 83, 22, 'Meccan'],
  [37, 'As-Saffat', 'الصافات', 'Those Ranged in Ranks', 182, 23, 'Meccan'],
  [38, 'Sad', 'ص', 'The Letter Sad', 88, 23, 'Meccan'],
  [39, 'Az-Zumar', 'الزمر', 'The Troops', 75, 23, 'Meccan'],
  [40, 'Ghafir', 'غافر', 'The Forgiver', 85, 24, 'Meccan'],
  [41, 'Fussilat', 'فصلت', 'Explained in Detail', 54, 24, 'Meccan'],
  [42, 'Ash-Shuraa', 'الشورى', 'The Consultation', 53, 25, 'Meccan'],
  [43, 'Az-Zukhruf', 'الزخرف', 'The Gold Adornments', 89, 25, 'Meccan'],
  [44, 'Ad-Dukhan', 'الدخان', 'The Smoke', 59, 25, 'Meccan'],
  [45, 'Al-Jathiyah', 'الجاثية', 'The Crouching', 37, 25, 'Meccan'],
  [46, 'Al-Ahqaf', 'الأحقاف', 'The Wind-Curved Sandhills', 35, 26, 'Meccan'],
  [47, 'Muhammad', 'محمد', 'Muhammad', 38, 26, 'Medinan'],
  [48, 'Al-Fath', 'الفتح', 'The Victory', 29, 26, 'Medinan'],
  [49, 'Al-Hujurat', 'الحجرات', 'The Rooms', 18, 26, 'Medinan'],
  [50, 'Qaf', 'ق', 'The Letter Qaf', 45, 26, 'Meccan'],
  [51, 'Adh-Dhariyat', 'الذاريات', 'The Winnowing Winds', 60, 26, 'Meccan'],
  [52, 'At-Tur', 'الطور', 'The Mount', 49, 27, 'Meccan'],
  [53, 'An-Najm', 'النجم', 'The Star', 62, 27, 'Meccan'],
  [54, 'Al-Qamar', 'القمر', 'The Moon', 55, 27, 'Meccan'],
  [55, 'Ar-Rahman', 'الرحمن', 'The Beneficent', 78, 27, 'Medinan'],
  [56, 'Al-Waqiah', 'الواقعة', 'The Inevitable', 96, 27, 'Meccan'],
  [57, 'Al-Hadid', 'الحديد', 'The Iron', 29, 27, 'Medinan'],
  [58, 'Al-Mujadila', 'المجادلة', 'The Pleading Woman', 22, 28, 'Medinan'],
  [59, 'Al-Hashr', 'الحشر', 'The Exile', 24, 28, 'Medinan'],
  [60, 'Al-Mumtahanah', 'الممتحنة', 'She That is Examined', 13, 28, 'Medinan'],
  [61, 'As-Saf', 'الصف', 'The Ranks', 14, 28, 'Medinan'],
  [62, 'Al-Jumuah', 'الجمعة', 'The Congregation, Friday', 11, 28, 'Medinan'],
  [63, 'Al-Munafiqun', 'المنافقون', 'The Hypocrites', 11, 28, 'Medinan'],
  [64, 'At-Taghabun', 'التغابن', 'The Mutual Disillusion', 18, 28, 'Medinan'],
  [65, 'At-Talaq', 'الطلاق', 'The Divorce', 12, 28, 'Medinan'],
  [66, 'At-Tahrim', 'التحريم', 'The Prohibition', 12, 28, 'Medinan'],
  [67, 'Al-Mulk', 'الملك', 'The Sovereignty', 30, 29, 'Meccan'],
  [68, 'Al-Qalam', 'القلم', 'The Pen', 52, 29, 'Meccan'],
  [69, 'Al-Haqqah', 'الحاقة', 'The Reality', 52, 29, 'Meccan'],
  [70, 'Al-Maarij', 'المعارج', 'The Ascending Stairways', 44, 29, 'Meccan'],
  [71, 'Nuh', 'نوح', 'Noah', 28, 29, 'Meccan'],
  [72, 'Al-Jinn', 'الجن', 'The Jinn', 28, 29, 'Meccan'],
  [73, 'Al-Muzzammil', 'المزمل', 'The Enshrouded One', 20, 29, 'Meccan'],
  [74, 'Al-Muddaththir', 'المدثر', 'The Cloaked One', 56, 29, 'Meccan'],
  [75, 'Al-Qiyamah', 'القيامة', 'The Resurrection', 40, 29, 'Meccan'],
  [76, 'Al-Insan', 'الإنسان', 'The Man', 31, 29, 'Medinan'],
  [77, 'Al-Mursalat', 'المرسلات', 'The Emissaries', 50, 29, 'Meccan'],
  [78, 'An-Naba', 'النبإ', 'The Tidings', 40, 30, 'Meccan'],
  [79, 'An-Naziat', 'النازعات', 'Those Who Drag Forth', 46, 30, 'Meccan'],
  [80, 'Abasa', 'عبس', 'He Frowned', 42, 30, 'Meccan'],
  [81, 'At-Takwir', 'التكوير', 'The Overthrowing', 29, 30, 'Meccan'],
  [82, 'Al-Infitar', 'الإنفطار', 'The Cleaving', 19, 30, 'Meccan'],
  [83, 'Al-Mutaffifin', 'المطففين', 'The Defrauding', 36, 30, 'Meccan'],
  [84, 'Al-Inshiqaq', 'الإنشقاق', 'The Sundering', 25, 30, 'Meccan'],
  [85, 'Al-Buruj', 'البروج', 'The Mansions of the Stars', 22, 30, 'Meccan'],
  [86, 'At-Tariq', 'الطارق', 'The Nightcomer', 17, 30, 'Meccan'],
  [87, 'Al-Ala', 'الأعلى', 'The Most High', 19, 30, 'Meccan'],
  [88, 'Al-Ghashiyah', 'الغاشية', 'The Overwhelming', 26, 30, 'Meccan'],
  [89, 'Al-Fajr', 'الفجر', 'The Dawn', 30, 30, 'Meccan'],
  [90, 'Al-Balad', 'البلد', 'The City', 20, 30, 'Meccan'],
  [91, 'Ash-Shams', 'الشمس', 'The Sun', 15, 30, 'Meccan'],
  [92, 'Al-Layl', 'الليل', 'The Night', 21, 30, 'Meccan'],
  [93, 'Ad-Duha', 'الضحى', 'The Morning Hours', 11, 30, 'Meccan'],
  [94, 'Ash-Sharh', 'الشرح', 'The Relief', 8, 30, 'Meccan'],
  [95, 'At-Tin', 'التين', 'The Fig', 8, 30, 'Meccan'],
  [96, 'Al-Alaq', 'العلق', 'The Clot', 19, 30, 'Meccan'],
  [97, 'Al-Qadr', 'القدر', 'The Power', 5, 30, 'Meccan'],
  [98, 'Al-Bayyinah', 'البينة', 'The Clear Proof', 8, 30, 'Medinan'],
  [99, 'Az-Zalzalah', 'الزلزلة', 'The Earthquake', 8, 30, 'Medinan'],
  [100, 'Al-Adiyat', 'العاديات', 'The Courser', 11, 30, 'Meccan'],
  [101, 'Al-Qariah', 'القارعة', 'The Calamity', 11, 30, 'Meccan'],
  [102, 'At-Takathur', 'التكاثر', 'The Rivalry in World Increase', 8, 30, 'Meccan'],
  [103, 'Al-Asr', 'العصر', 'The Declining Day', 3, 30, 'Meccan'],
  [104, 'Al-Humazah', 'الهمزة', 'The Traducer', 9, 30, 'Meccan'],
  [105, 'Al-Fil', 'الفيل', 'The Elephant', 5, 30, 'Meccan'],
  [106, 'Quraysh', 'قريش', 'Quraysh', 4, 30, 'Meccan'],
  [107, 'Al-Maun', 'الماعون', 'The Small Kindnesses', 7, 30, 'Meccan'],
  [108, 'Al-Kawthar', 'الكوثر', 'The Abundance', 3, 30, 'Meccan'],
  [109, 'Al-Kafirun', 'الكافرون', 'The Disbelievers', 6, 30, 'Meccan'],
  [110, 'An-Nasr', 'النصر', 'The Divine Support', 3, 30, 'Medinan'],
  [111, 'Al-Masad', 'المسد', 'The Palm Fiber', 5, 30, 'Meccan'],
  [112, 'Al-Ikhlas', 'الإخلاص', 'The Sincerity', 4, 30, 'Meccan'],
  [113, 'Al-Falaq', 'الفلق', 'The Daybreak', 5, 30, 'Meccan'],
  [114, 'An-Nas', 'الناس', 'Mankind', 6, 30, 'Meccan'],
];

export const SURAHS_INDEX: SurahSummary[] = RAW_SURAHS.map(
  ([number, name, arabicName, englishMeaning, ayahCount, juz, revelationType]) => ({
    number,
    name,
    arabicName,
    englishMeaning,
    ayahCount,
    juz,
    revelationType,
  }),
);

export type DuaCategory =
  | 'Morning'
  | 'Evening'
  | 'After Salah'
  | 'Before sleeping'
  | 'Travel'
  | 'Protection'
  | 'Gratitude';

export interface DuaItem {
  id: string;
  category: DuaCategory;
  title: string;
  arabic: string;
  transliteration: string;
  translation: string;
  reference: string;
  targetCount: number;
}

export const DUA_CATEGORIES: DuaCategory[] = [
  'Morning',
  'Evening',
  'After Salah',
  'Before sleeping',
  'Travel',
  'Protection',
  'Gratitude',
];

export const VERIFIED_DUAS: DuaItem[] = [
  {
    id: 'morning_1',
    category: 'Morning',
    title: 'Entering the morning upon the fitrah',
    arabic: 'أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ',
    transliteration: 'Asbahna wa asbahal-mulku lillah, walhamdu lillah, la ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu wa huwa ala kulli shay-in qadir.',
    translation: 'We have reached the morning and at this very time all sovereignty belongs to Allah, and all praise is for Allah. None has the right to be worshipped except Allah, alone, without partner; to Him belongs all sovereignty and praise, and He is over all things omnipotent.',
    reference: 'Sahih Muslim 2723',
    targetCount: 1,
  },
  {
    id: 'evening_1',
    category: 'Evening',
    title: 'Entering the evening in remembrance',
    arabic: 'أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ',
    transliteration: 'Amsayna wa amsal-mulku lillah, walhamdu lillah, la ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu wa huwa ala kulli shay-in qadir.',
    translation: 'We have reached the evening and at this very time all sovereignty belongs to Allah, and all praise is for Allah. None has the right to be worshipped except Allah, alone, without partner.',
    reference: 'Sahih Muslim 2723',
    targetCount: 1,
  },
  {
    id: 'after_salah_1',
    category: 'After Salah',
    title: 'Seeking forgiveness and peace after Salah',
    arabic: 'أَسْتَغْفِرُ اللَّهَ (ثَلَاثًا) اللَّهُمَّ أَنْتَ السَّلَامُ وَمِنْكَ السَّلَامُ، تَبَارَكْتَ يَا ذَا الْجَلَالِ وَالْإِكْرَامِ',
    transliteration: 'Astaghfirullah (3x). Allahumma Antas-Salamu wa minkas-salam, tabarakta ya Dhal-Jalali wal-Ikram.',
    translation: 'I seek the forgiveness of Allah (three times). O Allah, You are Peace and from You comes peace. Blessed are You, O Possessor of Majesty and Honor.',
    reference: 'Sahih Muslim 591',
    targetCount: 3,
  },
  {
    id: 'after_salah_tasbih',
    category: 'After Salah',
    title: 'SubhanAllah, Alhamdulillah, Allahu Akbar',
    arabic: 'سُبْحَانَ اللَّهِ، وَالْحَمْدُ لِلَّهِ، وَاللَّهُ أَكْبَرُ',
    transliteration: 'SubhanAllah (33), Alhamdulillah (33), Allahu Akbar (33)',
    translation: 'Glory be to Allah, all praise is for Allah, Allah is the Greatest.',
    reference: 'Sahih Muslim 597',
    targetCount: 33,
  },
  {
    id: 'sleep_1',
    category: 'Before sleeping',
    title: 'Before sleeping',
    arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا',
    transliteration: 'Bismika Allahumma amutu wa ahya.',
    translation: 'In Your name, O Allah, I die and I live.',
    reference: 'Sahih al-Bukhari 6324',
    targetCount: 1,
  },
  {
    id: 'travel_1',
    category: 'Travel',
    title: 'Supplication when setting out on a journey',
    arabic: 'سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَٰذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ وَإِنَّا إِلَىٰ رَبِّنَا لَمُنقَلِبُونَ',
    transliteration: 'Subhanalladhi sakh-khara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina lamunqalibun.',
    translation: 'Glory to Him who has subjected this to us, and we could never have it (by our efforts), and surely to our Lord we are returning.',
    reference: 'Quran 43:13-14 · Sahih Muslim 1342',
    targetCount: 1,
  },
  {
    id: 'protection_1',
    category: 'Protection',
    title: 'Seeking refuge in the name of Allah',
    arabic: 'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ',
    transliteration: "Bismillahilladhi la yadurru ma'as-mihi shay-un fil-ardi wa la fis-sama-i wa huwas-Sami'ul-'Alim.",
    translation: 'In the name of Allah, with whose name nothing on earth or in heaven can cause harm, and He is the All-Hearing, the All-Knowing.',
    reference: 'Abu Dawud 5088 · At-Tirmidhi 3388',
    targetCount: 3,
  },
  {
    id: 'gratitude_1',
    category: 'Gratitude',
    title: 'Gratitude for every blessing',
    arabic: 'رَبِّ أَوْزِعْنِي أَنْ أَشْكُرَ نِعْمَتَكَ الَّتِي أَنْعَمْتَ عَلَيَّ وَعَلَىٰ وَالِدَيَّ وَأَنْ أَعْمَلَ صَالِحًا تَرْضَاهُ',
    transliteration: "Rabbi awzi'ni an ashkura ni'matakallati an'amta 'alayya wa 'ala walidayya wa an a'mala salihan tardah.",
    translation: 'My Lord, enable me to be grateful for Your favor which You have bestowed upon me and upon my parents and to do righteousness of which You approve.',
    reference: 'Quran 27:19',
    targetCount: 1,
  },
];
