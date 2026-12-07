import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { CardShadow, ContentLayout, Layout, Radius, safeBottomPadding, Spacing, Surface, Typeface, Typography } from '@/constants/theme';
import { activeSession, nextWorkout, startFreeSession, startSession } from '@/data/sessions';
import { useTheme } from '@/hooks/use-theme';
import { mutate, useActiveProgram, useLocalAlways } from '@/lib/local';
import { nativeTiming } from '@/lib/motion';
import { useRestTimer } from '@/lib/rest-timer';

import { EntranceView } from './entrance';
import { GraffitiIcon } from './graffiti-icon';
import { AccentGradient } from './gradients';
import { SlidingUnderline } from './header-strip';
import { RestTimer } from './rest-timer';
import { ThemedText } from './themed-text';

export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const color = theme.accent;
  const resting = useRestTimer((state) => state.endsAt !== null);
  const sessionId = useLocalAlways(activeSession)?.id;
  const [trackWidth, setTrackWidth] = useState(0);
  const trackPadding = width < 400 ? Spacing.xs : Layout.gutter;
  const tabWidth = Math.max(Layout.touchTarget, (trackWidth - 2 * trackPadding) / state.routes.length);
  const position = useSharedValue(state.index);
  useEffect(() => {
    position.set(withTiming(state.index, nativeTiming));
  }, [position, state.index]);

  return (
    <EntranceView pointerEvents="box-none" style={styles.bar}>
      {resting ? <TabRestTimer sessionId={sessionId} /> : state.routes[state.index]?.name === 'index' &&
        <HomeActions running={sessionId !== undefined} />}
      <View
        style={[
          styles.surface,
          {
            backgroundColor: theme.tabBar,
            borderTopColor: theme.separator,
            paddingBottom: safeBottomPadding(insets.bottom),
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}>
        <View accessibilityRole="tablist" style={[styles.track, { paddingHorizontal: trackPadding }]}
          onLayout={({ nativeEvent }) => setTrackWidth(nativeEvent.layout.width)}>
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key]!;
            const focused = state.index === index;
            const tint = focused ? color : theme.textSecondary;
            const title = options.title ?? route.name;
            const press = () => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                aria-selected={focused}
                accessibilityLabel={title}
                onPress={press}
                onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
                {options.tabBarIcon?.({ focused, color: tint, size: 24 })}
                <ThemedText
                  style={[styles.label, width < 350 && styles.compactLabel, focused && styles.chosen, { color: tint }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}>
                  {title}
                </ThemedText>
              </Pressable>
            );
          })}
          {trackWidth > 0 && (
            <SlidingUnderline position={position} firstCenter={trackPadding + tabWidth / 2} step={tabWidth} />
          )}
        </View>
      </View>
    </EntranceView>
  );
}

function TabRestTimer({ sessionId }: { sessionId?: string }) {
  const router = useRouter();
  return (
    <View pointerEvents="box-none" style={styles.actionInset}>
      <RestTimer
        onResume={sessionId ? () => router.navigate({ pathname: '/workout/[id]', params: { id: sessionId } }) : undefined}
      />
    </View>
  );
}

function HomeActions({ running }: { running: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();

  function openWorkout() {
    const { id } = mutate((ctx) => {
      const current = activeSession(ctx);
      if (current) return current;
      const programId = useActiveProgram.getState().id;
      const next = programId ? nextWorkout(ctx, programId) : null;
      return programId && next ? startSession(ctx, programId, next.day.id) : startFreeSession(ctx);
    });
    router.navigate({ pathname: '/workout/[id]', params: { id } });
  }

  const workoutTitle = t(running ? 'today.resumeWorkout' : 'today.start');
  const foodTitle = t('food.record');
  return (
    <View pointerEvents="box-none" style={styles.actionInset}>
      <View style={[styles.actionsShadow, { backgroundColor: theme.action }]}>
        <View style={styles.actions}>
          <AccentGradient />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={workoutTitle}
            onPress={openWorkout}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <GraffitiIcon name={running ? 'play' : 'workout'} size={16} color={theme.onAction} />
            <ThemedText type="smallBold" style={[styles.actionLabel, { color: theme.onAction }]}>
              {workoutTitle}
            </ThemedText>
          </Pressable>
          <View pointerEvents="none" style={[styles.divider, { backgroundColor: theme.onAction }]} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={foodTitle}
            onPress={() => router.navigate('/food')}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <GraffitiIcon name="food" size={16} color={theme.onAction} />
            <ThemedText type="smallBold" style={[styles.actionLabel, { color: theme.onAction }]}>
              {foodTitle}
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  surface: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.sm,
    ...Platform.select({
      web: { boxShadow: `0 -${Spacing.sm}px ${Spacing.xxl}px ${Surface.shadow}0F` },
      default: {
        shadowColor: Surface.shadow,
        shadowOpacity: 0.06,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: -Spacing.sm },
        elevation: 8,
      },
    }),
  },
  actionInset: {
    paddingHorizontal: Layout.gutter,
    paddingBottom: Spacing.lg,
    alignItems: 'center',
  },
  actionsShadow: {
    ...CardShadow,
    width: '100%',
    maxWidth: 352,
    borderRadius: Radius.card,
  },
  actions: {
    flexDirection: 'row',
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  action: {
    flex: 1,
    minWidth: 0,
    minHeight: Layout.touchTarget,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  actionLabel: { flexShrink: 1, textAlign: 'center', ...Typography.caption },
  divider: {
    marginVertical: Spacing.sm,
    width: StyleSheet.hairlineWidth,
    opacity: 0.3,
  },
  track: {
    flexDirection: 'row',
    ...ContentLayout.frame,
  },
  item: {
    flex: 1,
    minWidth: Layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    minHeight: 52,
    paddingBottom: Spacing.xs,
  },
  label: {
    maxWidth: '100%',
    fontSize: 10,
    lineHeight: 14,
    fontFamily: Typeface.medium,
  },
  compactLabel: {
    fontSize: 9,
  },
  chosen: {
    fontFamily: Typeface.semibold,
  },
  pressed: {
    opacity: 0.6,
  },
});
