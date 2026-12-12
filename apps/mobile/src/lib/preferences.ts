import type { Answers } from '@mvp/domain';
import { create } from 'zustand';

import { settingsStorage } from './storage';
import type { NutritionProfile, NutritionTargets } from './nutrition-targets';

const STORAGE_KEY = 'preferences';

/** A reminder at a time of day, as "HH:MM" in the user's own time zone. */
export interface TimedReminder {
  enabled: boolean;
  time: string;
}

/** What the user set up on this phone: the onboarding, goals, reminders. */
export interface Preferences {
  /** The first-launch slides were seen and a way to start was picked. */
  onboarded: boolean;
  /** Workouts a week that make a week of the series; `null` – taken from the active program. */
  weeklyGoal: number | null;
  /** Daily targets, in kcal or grams. Manual targets from older versions remain valid. */
  nutritionGoals: NutritionTargets;
  nutritionProfile: NutritionProfile | null;
  nutritionTargetMode: 'manual' | 'estimated';
  heightCm: number | null;
  /** Units of weight; `null` – by the region of the phone. */
  units: 'kg' | 'lb' | null;
  /** Light or dark; `system` – as the phone is set. */
  theme: 'system' | 'light' | 'dark';
  /** Rest between sets of a new exercise; `null` – by the goal and the kind of exercise. */
  defaultRestSec: number | null;
  restAlerts: boolean;
  favoriteExerciseIds: string[];
  intervalFeedback: { sound: boolean; vibration: boolean; prepareSec: number };
  /** Off by default (spec 6.11): with it off there is not a single AI button. */
  aiEnabled: boolean;
  /** The last answers to the questionnaire: the next one starts from them. */
  lastAnswers: Answers | null;
  weightCheckInSkippedOn: string | null;
  weightReminderOffered: boolean;
  reminders: {
    /** Days of the week, 1 – Monday … 7 – Sunday. */
    workout: TimedReminder & { days: number[] };
    weight: TimedReminder;
    /** "It has been a while": after 7 days without a workout. */
    inactive: { enabled: boolean };
  };
}

export const DEFAULT_PREFERENCES: Preferences = {
  onboarded: false,
  weeklyGoal: null,
  nutritionGoals: {},
  nutritionProfile: null,
  nutritionTargetMode: 'manual',
  heightCm: null,
  units: null,
  theme: 'system',
  defaultRestSec: null,
  restAlerts: true,
  favoriteExerciseIds: [],
  intervalFeedback: { sound: true, vibration: true, prepareSec: 3 },
  aiEnabled: false,
  lastAnswers: null,
  weightCheckInSkippedOn: null,
  weightReminderOffered: false,
  reminders: {
    workout: { enabled: false, time: '18:00', days: [1, 3, 5] },
    weight: { enabled: false, time: '08:00' },
    inactive: { enabled: true },
  },
};

function read(): Preferences {
  try {
    const raw = settingsStorage.get(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const stored = JSON.parse(raw) as Partial<Preferences>;
    // A field added in a later version takes its default.
    return {
      ...DEFAULT_PREFERENCES,
      ...stored,
      reminders: { ...DEFAULT_PREFERENCES.reminders, ...stored.reminders },
      intervalFeedback: { ...DEFAULT_PREFERENCES.intervalFeedback, ...stored.intervalFeedback },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export const usePreferences = create<Preferences & {
  set(patch: Partial<Preferences>): void;
  setTheme(theme: Preferences['theme']): void;
}>((set, get) => {
  let themeWritePending = false;

  function persist() {
    themeWritePending = false;
    const { set: _set, setTheme: _setTheme, ...preferences } = get();
    settingsStorage.set(STORAGE_KEY, JSON.stringify(preferences));
  }

  return {
    ...read(),
    set(patch) {
      set(patch);
      persist();
    },
    setTheme(theme) {
      if (get().theme === theme) return;
      set({ theme });
      if (themeWritePending) return;
      themeWritePending = true;
      // Let the theme repaint before doing a synchronous settings write.
      const flush = () => { if (themeWritePending) persist(); };
      if (typeof requestIdleCallback === 'function') requestIdleCallback(flush, { timeout: 250 });
      else setTimeout(flush, 0);
    },
  };
});
