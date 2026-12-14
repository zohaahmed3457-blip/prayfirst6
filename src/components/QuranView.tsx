import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Heart,
  Plus,
  RotateCcw,
  Search,
  Volume2,
} from 'lucide-react';
import {
  DUA_CATEGORIES,
  OFFLINE_SURAH_VERSES,
  SURAHS_INDEX,
  VERIFIED_DUAS,
  type DuaCategory,
  type QuranAyah,
  type SurahSummary,
} from '../data/catalog';
import type { QuranProgressState } from '../types/prayfirst';

interface QuranViewProps {
  quranProgress: QuranProgressState;
  onUpdateProgress: (updater: (prev: QuranProgressState) => QuranProgressState) => void;
}

const surahVersesCache = new Map<number, QuranAyah[]>();

export const QuranView: React.FC<QuranViewProps> = memo(({ quranProgress, onUpdateProgress }) => {
  const [mode, setMode] = useState<'quran' | 'dhikr'>('quran');
  const [searchQuery, setSearchQuery] = useState('');
  const [juzFilter, setJuzFilter] = useState<number | 'all'>('all');
  const [activeSurah, setActiveSurah] = useState<SurahSummary | null>(null);
  const [verses, setVerses] = useState<QuranAyah[]>([]);
  const [versesLoading, setVersesLoading] = useState(false);
  const [versesError, setVersesError] = useState('');
  const [showTranslation, setShowTranslation] = useState(true);

  const [duaCategory, setDuaCategory] = useState<DuaCategory | 'Favorites'>('Morning');
  const [duaCounts, setDuaCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!activeSurah) return;
    let cancelled = false;

    const loadSurah = async () => {
      setVersesError('');
      const offline = OFFLINE_SURAH_VERSES[activeSurah.number] ?? surahVersesCache.get(activeSurah.number);
      if (offline) {
        setVerses(offline);
        setVersesLoading(false);
        return;
      }

      setVerses([]);
      setVersesLoading(true);
      try {
        // Public-domain Pickthall English (1930) + Uthmani Arabic via open AlQuran Cloud endpoint
        const res = await fetch(
          `https://api.alquran.cloud/v1/surah/${activeSurah.number}/editions/quran-uthmani,en.pickthall`,
        );
        if (!res.ok) throw new Error('Network error');
        const json = (await res.json()) as {
          data?: Array<{
            ayahs?: Array<{ numberInSurah: number; text: string }>;
          }>;
        };
        const arabicList = json.data?.[0]?.ayahs ?? [];
        const englishList = json.data?.[1]?.ayahs ?? [];
        const combined: QuranAyah[] = arabicList.map((a, idx) => ({
          numberInSurah: a.numberInSurah,
          arabic: a.text,
          translation: englishList[idx]?.text ?? '',
        }));
        surahVersesCache.set(activeSurah.number, combined);
        if (!cancelled) {
          setVerses(combined);
        }
      } catch {
        if (!cancelled) {
          setVersesError(
            'Unable to fetch this Surah while offline. Surahs Al-Fatihah, Al-Ikhlas, Al-Falaq, and An-Nas are bundled offline.',
          );
        }
      } finally {
        if (!cancelled) {
          setVersesLoading(false);
        }
      }
    };

    loadSurah();
    return () => {
      cancelled = true;
    };
  }, [activeSurah]);

  const toggleBookmarkSurah = (surahNumber: number) => {
    onUpdateProgress((prev) => {
      const exists = prev.bookmarkedSurahs.includes(surahNumber);
      return {
        ...prev,
        bookmarkedSurahs: exists
          ? prev.bookmarkedSurahs.filter((n) => n !== surahNumber)
          : [...prev.bookmarkedSurahs, surahNumber],
      };
    });
  };

  const toggleDuaFavorite = (duaId: string) => {
    onUpdateProgress((prev) => {
      const exists = prev.duaFavoriteIds.includes(duaId);
      return {
        ...prev,
        duaFavoriteIds: exists
          ? prev.duaFavoriteIds.filter((id) => id !== duaId)
          : [...prev.duaFavoriteIds, duaId],
      };
    });
  };

  const bookmarkedSurahSet = useMemo(
    () => new Set(quranProgress.bookmarkedSurahs),
    [quranProgress.bookmarkedSurahs],
  );
  const duaFavoriteSet = useMemo(
    () => new Set(quranProgress.duaFavoriteIds),
    [quranProgress.duaFavoriteIds],
  );

  const lastSurahMeta = useMemo(
    () => SURAHS_INDEX.find((s) => s.number === quranProgress.lastSurah) ?? SURAHS_INDEX[0],
    [quranProgress.lastSurah],
  );

  const filteredSurahs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SURAHS_INDEX.filter((s) => {
      if (juzFilter !== 'all' && s.juz !== juzFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.englishMeaning.toLowerCase().includes(q) ||
        String(s.number) === q
      );
    });
  }, [juzFilter, searchQuery]);

  const filteredDuas = useMemo(
    () =>
      duaCategory === 'Favorites'
        ? VERIFIED_DUAS.filter((d) => duaFavoriteSet.has(d.id))
        : VERIFIED_DUAS.filter((d) => d.category === duaCategory),
    [duaCategory, duaFavoriteSet],
  );

  if (mode === 'quran' && activeSurah) {
    const isBookmarked = bookmarkedSurahSet.has(activeSurah.number);
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveSurah(null)}
            className="min-h-[44px] px-3 -ml-2 rounded-xl text-sm font-medium flex items-center gap-1.5 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Surahs</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTranslation((v) => !v)}
              className="min-h-[40px] px-3 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium"
            >
              {showTranslation ? 'Hide Translation' : 'Show Translation'}
            </button>
            <button
              type="button"
              onClick={() => toggleBookmarkSurah(activeSurah.number)}
              aria-label="Bookmark Surah"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-center"
            >
              <Bookmark
                className={`w-4 h-4 ${
                  isBookmarked ? 'fill-current text-[#1B4D3E] dark:text-[#2E7D63]' : ''
                }`}
              />
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              Surah {activeSurah.number} · Juz {activeSurah.juz} · {activeSurah.ayahCount} Ayahs
            </p>
            <h2 className="text-xl font-semibold mt-0.5">
              {activeSurah.name} ({activeSurah.englishMeaning})
            </h2>
          </div>
          <span className="text-2xl font-arabic">{activeSurah.arabicName}</span>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-[#F3F2EE] dark:bg-[#212521] px-4 py-3 text-xs text-[#5B5E58] dark:text-[#A0A49C]">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>Audio recitation playback integrates with licensed Qari audio streams in native mobile builds.</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateProgress((prev) => ({
                ...prev,
                lastSurah: activeSurah.number,
                lastAyah: 1,
                pagesReadToday: Math.min(604, prev.pagesReadToday + 1),
              }))
            }
            className="ml-3 min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#191C19] text-[#1C1D1B] dark:text-[#F2F2EE] font-medium whitespace-nowrap shrink-0"
          >
            Mark Page Read
          </button>
        </div>

        {versesLoading && (
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-8 text-center text-sm text-[#5B5E58] dark:text-[#A0A49C]">
            Loading Surah {activeSurah.name}...
          </div>
        )}

        {versesError && (
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 text-sm text-[#5B5E58] dark:text-[#A0A49C]">
            {versesError}
          </div>
        )}

        {!versesLoading && verses.length > 0 && (
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            {verses.map((ayah) => (
              <div key={ayah.numberInSurah} className="pf-list-item p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProgress((prev) => ({
                        ...prev,
                        lastSurah: activeSurah.number,
                        lastAyah: ayah.numberInSurah,
                      }))
                    }
                    className="text-xs text-[#5B5E58] dark:text-[#A0A49C] hover:text-[#1B4D3E] dark:hover:text-[#2E7D63] tabular-nums"
                  >
                    {activeSurah.number}:{ayah.numberInSurah} · Set last read
                  </button>
                </div>
                <p className="text-right text-2xl font-arabic leading-loose" dir="rtl" lang="ar">
                  {ayah.arabic}
                </p>
                {showTranslation && ayah.translation && (
                  <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                    {ayah.translation}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Quran &amp; Dhikr</h1>
          <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
            Public-domain Pickthall translation &amp; verified Sunnah Adhkar
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('quran')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-medium ${
              mode === 'quran' ? 'bg-white dark:bg-[#191C19]' : 'text-[#5B5E58] dark:text-[#A0A49C]'
            }`}
          >
            Quran
          </button>
          <button
            type="button"
            onClick={() => setMode('dhikr')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-medium ${
              mode === 'dhikr' ? 'bg-white dark:bg-[#191C19]' : 'text-[#5B5E58] dark:text-[#A0A49C]'
            }`}
          >
            Dhikr &amp; Duas
          </button>
        </div>
      </div>

      {mode === 'quran' ? (
        <div className="space-y-5">
          {/* Reading Progress & Resume Card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Daily Reading Goal</p>
                {quranProgress.pagesReadToday === 0 ? (
                  <p className="text-sm font-medium mt-1">
                    Start reading to track your progress.
                  </p>
                ) : (
                  <p className="text-2xl font-semibold tabular-nums mt-1">
                    {quranProgress.pagesReadToday} / {quranProgress.dailyGoalPages} pages
                  </p>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E4DE] dark:border-[#2A2E2A]">
                <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                  Goal: {quranProgress.dailyGoalPages} pages/day
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProgress((prev) => ({
                      ...prev,
                      pagesReadToday: Math.min(604, prev.pagesReadToday + 1),
                    }))
                  }
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>1 Page</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">Last Read</p>
                <p className="text-lg font-semibold mt-1">
                  {lastSurahMeta.number}. {lastSurahMeta.name}
                </p>
                <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                  Ayah {quranProgress.lastAyah} · {quranProgress.bookmarkedSurahs.length} bookmarks
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSurah(lastSurahMeta)}
                className="min-h-[40px] px-4 rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] text-xs font-medium flex items-center justify-center gap-2 hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Continue Reading</span>
              </button>
            </div>
          </div>

          {/* Search & Juz Filter */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5B5E58] dark:text-[#A0A49C]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Surah by name or number"
                className="w-full min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] pl-10 pr-4 text-sm"
              />
            </div>

            <select
              aria-label="Filter by Juz"
              value={juzFilter}
              onChange={(e) =>
                setJuzFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="min-h-[44px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] px-3.5 text-sm"
            >
              <option value="all">All 30 Juz</option>
              {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
                <option key={j} value={j}>
                  Juz {j}
                </option>
              ))}
            </select>
          </div>

          {/* Surah List */}
          <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] divide-y divide-[#E5E4DE] dark:divide-[#2A2E2A]">
            {filteredSurahs.map((surah) => {
              const bookmarked = bookmarkedSurahSet.has(surah.number);
              return (
                <button
                  key={surah.number}
                  type="button"
                  onClick={() => setActiveSurah(surah)}
                  className="pf-list-item w-full min-h-[60px] px-5 py-3 flex items-center justify-between gap-4 text-left hover:bg-[#F3F2EE]/60 dark:hover:bg-[#212521]/60 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-[#F3F2EE] dark:bg-[#212521] flex items-center justify-center text-xs font-semibold tabular-nums shrink-0">
                      {surah.number}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold truncate">{surah.name}</span>
                        {bookmarked && (
                          <Bookmark className="w-3.5 h-3.5 fill-current text-[#1B4D3E] dark:text-[#2E7D63] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                        {surah.englishMeaning} · {surah.ayahCount} ayahs · Juz {surah.juz}
                      </p>
                    </div>
                  </div>
                  <span className="text-lg font-arabic shrink-0" lang="ar">
                    {surah.arabicName}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[...DUA_CATEGORIES, 'Favorites' as const].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setDuaCategory(cat)}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  duaCategory === cat
                    ? 'bg-[#1B4D3E] dark:bg-[#2E7D63] text-white'
                    : 'bg-[#F3F2EE] dark:bg-[#212521] text-[#5B5E58] dark:text-[#A0A49C]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredDuas.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 text-center text-xs text-[#5B5E58] dark:text-[#A0A49C]">
              No favorite Duas saved yet. Tap the heart icon on any Dua to save it here.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredDuas.map((dua) => {
                const isFav = duaFavoriteSet.has(dua.id);
                const count = duaCounts[dua.id] ?? 0;
                return (
                  <article
                    key={dua.id}
                    className="rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-[#5B5E58] dark:text-[#A0A49C]">
                          {dua.category} · {dua.reference}
                        </p>
                        <h3 className="text-base font-semibold mt-0.5">{dua.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleDuaFavorite(dua.id)}
                        aria-label="Toggle favorite Dua"
                        className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl hover:bg-[#F3F2EE] dark:hover:bg-[#212521]"
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            isFav ? 'fill-current text-[#9A7B3E] dark:text-[#C4A564]' : 'text-[#5B5E58] dark:text-[#A0A49C]'
                          }`}
                        />
                      </button>
                    </div>

                    <p className="text-right text-2xl font-arabic leading-loose" dir="rtl" lang="ar">
                      {dua.arabic}
                    </p>
                    <p className="text-xs italic text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
                      {dua.transliteration}
                    </p>
                    <p className="text-sm leading-relaxed">{dua.translation}</p>

                    <div className="pt-3 border-t border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-between">
                      <span className="text-xs text-[#5B5E58] dark:text-[#A0A49C] tabular-nums">
                        Count: {count} / {dua.targetCount}
                      </span>
                      <div className="flex items-center gap-2">
                        {count > 0 && (
                          <button
                            type="button"
                            onClick={() => setDuaCounts((p) => ({ ...p, [dua.id]: 0 }))}
                            aria-label="Reset counter"
                            className="min-h-[40px] min-w-[40px] rounded-xl border border-[#E5E4DE] dark:border-[#2A2E2A] flex items-center justify-center"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDuaCounts((p) => ({ ...p, [dua.id]: (p[dua.id] ?? 0) + 1 }))
                          }
                          className="min-h-[40px] px-4 rounded-xl bg-[#1B4D3E] dark:bg-[#2E7D63] text-white text-xs font-medium tabular-nums"
                        >
                          Tap ({count})
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
