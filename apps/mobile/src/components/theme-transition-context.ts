import { createContext, useContext } from 'react';

import { type Preferences, usePreferences } from '@/lib/preferences';

export type ThemePreference = Preferences['theme'];

export function saveTheme(theme: ThemePreference) {
  usePreferences.getState().set({ theme });
}

export const ThemeTransitionContext = createContext(saveTheme);

export function useThemeTransition() {
  return useContext(ThemeTransitionContext);
}
