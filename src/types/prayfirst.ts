export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type CalculationMethodId =
  | 'muslim_world_league'
  | 'isna'
  | 'umm_al_qura'
  | 'egyptian'
  | 'karachi'
  | 'moonsighting_committee'
  | 'dubai'
  | 'kuwait'
  | 'qatar'
  | 'singapore'
  | 'tehran'
  | 'turkey';

export type MadhabId = 'shafi' | 'hanafi';
export type LockStyle = 'gentle' | 'standard' | 'strict';
export type CompletionMode = 'honor' | 'janamaz' | 'accountability';
export type ThemeMode = 'light' | 'dark' | 'system';
export type AppCategory = 'Social' | 'Video' | 'Games' | 'Entertainment' | 'Browsers' | 'Other';
export type MainTab = 'home' | 'salah' | 'quran' | 'focus' | 'profile';
export type FocusCategory = 'quran' | 'study' | 'work' | 'reading' | 'sleep';

export interface LocationConfig {
  mode: 'auto' | 'manual';
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
  countryCode?: string;
  countryName?: string;
  cityName?: string;
  areaName?: string;
}

export interface PrayerAdjustments {
  fajr: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
}

export interface PrayerSettings {
  method: CalculationMethodId;
  madhab: MadhabId;
  adjustments: PrayerAdjustments;
  notificationsEnabled: boolean;
  notifyBeforeMinutes: number;
  notifyAtStart: boolean;
  notifyLockActive: boolean;
  notifyLockEnding: boolean;
}

export interface LockDurations {
  fajr: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
}

export interface LockSettings {
  enabled: boolean;
  lockStyle: LockStyle;
  completionMode: CompletionMode;
  gracePeriodMinutes: number;
  durations: LockDurations;
  jumuahModeEnabled: boolean;
  antiBypassWarnings: boolean;
  autoBlockNewApps?: boolean;
}

export interface RamadanSettings {
  enabled: boolean;
  suhoorReminderMinutes: number;
  iftarReminderMinutes: number;
  dailyQuranPagesGoal: number;
  lastTenNightsMode: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  onboardingCompleted: boolean;
  theme: ThemeMode;
  language: string;
  location: LocationConfig;
  prayerSettings: PrayerSettings;
  lockSettings: LockSettings;
  protectedAppIds: string[];
  ramadanSettings: RamadanSettings;
  subscriptionTier: 'free';
}

export interface PrayerEntryLog {
  completed: boolean;
  completedAtIso: string;
  method: CompletionMode | 'none';
  scheduledTimeIso: string;
  missed?: boolean;
  missedAtIso?: string;
}

export interface PrayerHistoryDay {
  userId: string;
  dateKey: string;
  prayers: Record<PrayerKey, PrayerEntryLog>;
  protectedMinutes: number;
  distractionsBlocked: number;
}

export interface FocusSessionRecord {
  id: string;
  userId: string;
  category: FocusCategory;
  durationMinutes: number;
  blockedAppIds: string[];
  status: 'active' | 'completed' | 'cancelled';
  startedAtIso: string;
  expiresAtIso?: string;
  endedAtIso?: string;
}

export interface QuranProgressState {
  userId: string;
  lastSurah: number;
  lastAyah: number;
  dailyGoalPages: number;
  pagesReadToday: number;
  bookmarkedSurahs: number[];
  duaFavoriteIds: string[];
}

export interface FamilyLinkRecord {
  id: string;
  parentUid: string;
  childUid: string;
  childLabel: string;
  status: 'pending' | 'active' | 'revoked';
  shareConsistencyOnly: true;
}

export interface SelectableAppItem {
  id: string;
  packageName: string;
  name: string;
  category: AppCategory;
  iconRef?: string;
  launchable?: boolean;
  installed?: boolean;
}

export interface ComputedPrayerSlot {
  key: PrayerKey;
  name: string;
  arabicName: string;
  time: Date;
  formattedTime: string;
  lockDurationMinutes: number;
  lockEndTime: Date;
}

export type SalahStatusPhase =
  | 'before_fajr'
  | 'fajr'
  | 'after_sunrise'
  | 'dhuhr'
  | 'asr'
  | 'maghrib'
  | 'isha';

export interface CountdownParts {
  hours: number;
  minutes: number;
  seconds: number;
  compact: string;
  hms: string;
  differenceMilliseconds: number;
}

export interface DailyPrayerSchedule {
  instantIso: string;
  dateKey: string;
  timezone: string;
  localDate: string;
  localTime: string;
  localDateTime: string;
  prayers: ComputedPrayerSlot[];
  sunrise: Date;
  statusPhase: SalahStatusPhase;
  statusHeading: string;
  statusLead: string;
  currentPrayer: ComputedPrayerSlot | null;
  nextPrayer: ComputedPrayerSlot;
  nextPrayerIsTomorrow: boolean;
  nextPrayerLocalDateTime: string;
  countdown: CountdownParts;
  isLockWindowActive: boolean;
  activeLockPrayer: ComputedPrayerSlot | null;
  qiblaBearing: number;
  kaabaDistanceKm: number;
}

export type SalahLockStatus =
  | 'disabled'
  | 'no_apps'
  | 'attention'
  | 'inactive'
  | 'active'
  | 'completed';

export type SalahLockAttentionCode =
  | 'permission_missing'
  | 'permission_revoked'
  | 'service_stopped'
  | 'time_changed'
  | 'apps_unavailable';

export interface SalahLockAttentionIssue {
  code: SalahLockAttentionCode;
  title: string;
  description: string;
  recoveryAction: 'setup' | 'apps' | 'settings' | 'sync';
  recoveryLabel: string;
}

export interface SalahLockChecklistItem {
  id: 'schedule' | 'location' | 'enabled' | 'apps' | 'permission';
  label: string;
  ready: boolean;
  detail: string;
}

export interface SalahLockRuntimeState {
  status: SalahLockStatus;
  enabled: boolean;
  appsSelectedCount: number;
  activePrayer: ComputedPrayerSlot | null;
  remaining: CountdownParts | null;
  headline: string;
  subheadline: string;
  canUnlock: boolean;
  needsAttention: boolean;
  attentionIssues: SalahLockAttentionIssue[];
  setupChecklist: SalahLockChecklistItem[];
}

export type SalahLockEventStatus = 'active' | 'completed' | 'ended' | 'interrupted';

export interface SalahLockEventRecord {
  id: string;
  userId: string;
  prayerKey: PrayerKey;
  prayerName: string;
  dateKey: string;
  lockStartedAtIso: string;
  unlockedAtIso?: string;
  completed: boolean;
  completionMethod: CompletionMode | 'none';
  durationMinutes: number;
  status: SalahLockEventStatus;
}

export interface PendingPrayerLockRecord {
  dateKey: string;
  prayerKey: PrayerKey;
  prayerName: string;
  arabicName: string;
  formattedTime: string;
  scheduledTimeIso: string;
  lockEndTimeIso: string;
  lockDurationMinutes: number;
  activatedAtIso: string;
  state: 'PENDING';
  simulated?: boolean;
}
