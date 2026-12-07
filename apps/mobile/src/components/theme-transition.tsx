import { type ComponentRef, type PropsWithChildren, useEffect, useRef, useState } from 'react';
import { Animated, Appearance, Easing, Image, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { usePreferences } from '@/lib/preferences';

import { saveTheme, type ThemePreference, ThemeTransitionContext } from './theme-transition-context';

function effectiveTheme(theme: ThemePreference) {
  return theme === 'system' ? Appearance.getColorScheme() ?? 'light' : theme;
}

export function ThemeTransition({ children }: PropsWithChildren) {
  const content = useRef<ComponentRef<typeof View>>(null);
  const [opacity] = useState(() => new Animated.Value(1));
  const current = useRef<{ theme: ThemePreference; committed: boolean } | null>(null);
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      current.current = null;
      if (loadTimeout.current !== null) clearTimeout(loadTimeout.current);
      opacity.stopAnimation();
    };
  }, [opacity]);

  useEffect(() => {
    if (!snapshot) return;
    return () => releaseCapture(snapshot);
  }, [snapshot]);

  function finish() {
    current.current = null;
    setSnapshot(null);
  }

  async function changeTheme(theme: ThemePreference) {
    if (current.current) {
      current.current.theme = theme;
      if (current.current.committed) saveTheme(theme);
      return;
    }

    const previous = usePreferences.getState().theme;
    if (theme === previous) return;
    if (reducedMotion || effectiveTheme(theme) === effectiveTheme(previous) || !content.current) {
      saveTheme(theme);
      return;
    }

    const transition = { theme, committed: false };
    current.current = transition;
    opacity.setValue(1);
    try {
      const uri = await captureRef(content, { format: 'png' });
      if (!mounted.current || current.current !== transition) {
        releaseCapture(uri);
        return;
      }
      loadTimeout.current = setTimeout(() => showNewTheme(false), 350);
      setSnapshot(uri);
    } catch {
      if (current.current !== transition) return;
      saveTheme(transition.theme);
      finish();
    }
  }

  function showNewTheme(animate: boolean) {
    const transition = current.current;
    if (!transition || transition.committed) return;
    if (loadTimeout.current !== null) {
      clearTimeout(loadTimeout.current);
      loadTimeout.current = null;
    }
    transition.committed = true;
    saveTheme(transition.theme);
    if (!animate) {
      finish();
      return;
    }
    requestAnimationFrame(() => {
      if (current.current !== transition) return;
      Animated.timing(opacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && current.current === transition) finish();
      });
    });
  }

  return (
    <ThemeTransitionContext.Provider value={changeTheme}>
      <View style={styles.fill}>
        <View ref={content} collapsable={false} style={styles.fill}>
          {children}
        </View>
        {snapshot && (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
            <Image source={{ uri: snapshot }} style={StyleSheet.absoluteFill} resizeMode="stretch" fadeDuration={0} aria-hidden
              onLoad={() => showNewTheme(true)} onError={() => showNewTheme(false)} />
          </Animated.View>
        )}
      </View>
    </ThemeTransitionContext.Provider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
