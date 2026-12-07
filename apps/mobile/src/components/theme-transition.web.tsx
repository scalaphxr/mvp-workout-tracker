import { type PropsWithChildren, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { usePreferences } from '@/lib/preferences';

import { saveTheme, type ThemePreference, ThemeTransitionContext } from './theme-transition-context';

export function ThemeTransition({ children }: PropsWithChildren) {
  const reducedMotion = useReducedMotion();
  const current = useColorScheme();
  const request = useRef(0);
  const active = useRef<ViewTransition | null>(null);
  const paint = useRef<(() => void) | null>(null);
  const [commit, setCommit] = useState(0);

  useLayoutEffect(() => {
    paint.current?.();
    paint.current = null;
  }, [commit]);

  function changeTheme(theme: ThemePreference) {
    const revision = ++request.current;
    active.current?.skipTransition();
    active.current = null;
    if (theme === usePreferences.getState().theme) return;
    const next = theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      : theme;
    if (reducedMotion || current === next || !document.startViewTransition) {
      saveTheme(theme);
      return;
    }
    const transition = document.startViewTransition(() => {
      if (revision !== request.current) return;
      return new Promise<void>((resolve) => {
        paint.current?.();
        paint.current = resolve;
        saveTheme(theme);
        setCommit(revision);
      });
    });
    active.current = transition;
    void transition.ready.catch(() => {});
    void transition.finished.then(() => {
      if (active.current === transition) active.current = null;
    }, () => {
      if (active.current !== transition) return;
      active.current = null;
      saveTheme(theme);
    });
  }

  return <ThemeTransitionContext.Provider value={changeTheme}>{children}</ThemeTransitionContext.Provider>;
}
