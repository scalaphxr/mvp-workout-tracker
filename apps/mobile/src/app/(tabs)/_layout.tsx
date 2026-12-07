import { type Href, Tabs, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type ColorValue } from 'react-native';

import { GraffitiIcon, type GraffitiIconName } from '@/components/graffiti-icon';
import { FloatingTabBar } from '@/components/tab-bar';

function icon(name: GraffitiIconName) {
  return function TabIcon({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) {
    return <GraffitiIcon name={name} color={String(color)} size={size} emphasized={focused} />;
  };
}

const PREFETCH_TABS = ['/(tabs)/programs', '/(tabs)/exercises', '/(tabs)/progress', '/(tabs)/profile'] as const satisfies readonly Href[];

export default function TabsLayout() {
  const { t } = useTranslation();
  const router = useRouter();
  const next = useRef(0);
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>;
    const warmNext = () => {
      const tab = PREFETCH_TABS[next.current++];
      if (!tab) return;
      router.prefetch(tab);
      if (next.current < PREFETCH_TABS.length) timer = setTimeout(warmNext, 240);
    };
    if (next.current < PREFETCH_TABS.length) timer = setTimeout(warmNext, 180);
    return () => clearTimeout(timer);
  }, [router]));

  return (
    // Every tab draws its own large title, the way the system apps do.
    <Tabs
      backBehavior="history"
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false, animation: 'none' }}>
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.home'), tabBarIcon: icon('home') }}
      />
      <Tabs.Screen
        name="programs"
        options={{ title: t('tabs.programs'), tabBarIcon: icon('programs') }}
      />
      <Tabs.Screen
        name="exercises"
        options={{ title: t('stitch.libraryTab'), tabBarIcon: icon('workout') }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: t('tabs.progress'),
          tabBarIcon: icon('progress'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t('tabs.profile'), tabBarIcon: icon('profile') }}
      />
    </Tabs>
  );
}
