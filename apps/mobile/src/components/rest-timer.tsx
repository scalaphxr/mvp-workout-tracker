import Ionicons from '@expo/vector-icons/Ionicons';
import { useIsFocused } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { beep, haptic } from '@/lib/feedback';
import { usePreferences } from '@/lib/preferences';
import { useRestTimer } from '@/lib/rest-timer';

import { EntranceView } from './entrance';
import { AccentGradient } from './gradients';
import { ThemedText } from './themed-text';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function RestTimer({ aside, onResume }: { aside?: ReactNode; onResume?: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const focused = useIsFocused();
  const endsAt = useRestTimer((state) => state.endsAt);
  const add = useRestTimer((state) => state.add);
  const stop = useRestTimer((state) => state.stop);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focused || endsAt === null) return;
    const tick = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= endsAt && useRestTimer.getState().endsAt === endsAt) {
        // The notification covers a locked screen; this is for a phone in the hand.
        if (usePreferences.getState().restAlerts) {
          beep();
          haptic('alarm');
        }
        stop();
      }
    }, 250);
    return () => clearInterval(tick);
  }, [endsAt, focused, stop]);

  if (endsAt === null) return null;
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const time = clock(left);
  const tint = theme.onAction;
  const countdown = (
    <>
      <Ionicons name="timer-outline" size={17} color={tint} aria-hidden />
      <ThemedText type="smallBold" style={[styles.time, { color: tint }]} numberOfLines={1}>
        {time}
      </ThemedText>
    </>
  );

  return (
    <EntranceView
      testID="rest-timer"
      style={[styles.capsule, { backgroundColor: theme.action }]}>
      <AccentGradient />
      {aside && <View style={[styles.aside, { backgroundColor: theme.backgroundElement }]}>{aside}</View>}
      {onResume ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('rest.title')}, ${time}. ${t('today.resumeWorkout')}`}
          onPress={onResume}
          style={({ pressed }) => [styles.count, pressed && styles.pressed]}>
          {countdown}
        </Pressable>
      ) : (
        <View accessible accessibilityRole="timer" accessibilityLabel={`${t('rest.title')}, ${time}`} style={styles.count}>
          {countdown}
        </View>
      )}
      <View style={[styles.divider, { backgroundColor: tint }]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('rest.less')}
        onPress={() => add(-15)}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <ThemedText type="smallBold" style={{ color: tint }}>−15</ThemedText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('rest.more')}
        onPress={() => add(15)}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <ThemedText type="smallBold" style={{ color: tint }}>+15</ThemedText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('rest.skip')}
        onPress={stop}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <Ionicons name="play-skip-forward-outline" size={18} color={tint} aria-hidden />
      </Pressable>
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  capsule: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 352,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  aside: {
    marginLeft: Spacing.one,
    borderRadius: Radius.pill,
  },
  count: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  time: {
    fontSize: 20,
    lineHeight: 25,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  divider: {
    height: 22,
    width: StyleSheet.hairlineWidth,
    opacity: 0.3,
  },
  action: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.65 },
});
