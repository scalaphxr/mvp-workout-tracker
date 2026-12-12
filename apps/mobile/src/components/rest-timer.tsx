import { AppIcon as Ionicons } from '@/components/app-icon';
import { useIsFocused } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Layout, Radius, Spacing, Typeface, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { beep, haptic } from '@/lib/feedback';
import { usePreferences } from '@/lib/preferences';
import { useRestTimer } from '@/lib/rest-timer';

import { EntranceView } from './entrance';
import { AccentGradient } from './gradients';
import { ThemedText } from './themed-text';

const clock = (seconds: number, minuteDigits = 1) =>
  `${String(Math.floor(seconds / 60)).padStart(minuteDigits, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export function RestTimer({ aside, onResume, workoutActions }: {
  aside?: ReactNode;
  onResume?: () => void;
  workoutActions?: { expanded: boolean; onToggle: () => void };
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const endsAt = useRestTimer((state) => state.endsAt);
  const add = useRestTimer((state) => state.add);
  const stop = useRestTimer((state) => state.stop);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focused || endsAt === null) return;
    const update = () => {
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
    };
    const initialTick = setTimeout(update, 0);
    const tick = setInterval(update, 250);
    return () => {
      clearTimeout(initialTick);
      clearInterval(tick);
    };
  }, [endsAt, focused, stop]);

  const actionIcon = workoutActions?.expanded ? 'chevron-down' : 'chevron-up';
  if (endsAt === null) {
    if (!workoutActions) return null;
    const label = t('rest.finished');
    return (
      <Pressable testID="rest-timer-idle" accessibilityRole="button" accessibilityLabel={label}
        accessibilityHint={t('rest.workoutActions')} accessibilityState={{ expanded: workoutActions.expanded }}
        onPress={workoutActions.onToggle}
        style={({ pressed }) => [styles.capsule, styles.idle, pressed && styles.pressed]}>
        <Ionicons name="timer-outline" size={18} color={theme.accent} aria-hidden />
        <ThemedText type="smallBold">{label}</ThemedText>
        <Ionicons name={actionIcon} size={16} color={theme.accent} aria-hidden />
      </Pressable>
    );
  }
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const time = clock(left, workoutActions ? 2 : 1);
  const capsuleWidth = Math.min(352, width - insets.left - insets.right - 2 * Layout.gutter);
  const countdownWidth = capsuleWidth - 3 * Layout.touchTarget - (aside ? Layout.touchTarget : 0) - 24;
  const workoutTimeSize = Math.max(16, Math.min(37, Math.floor(countdownWidth / (time.length * 0.72))));
  const foreground = workoutActions ? 'text' : 'onAction';
  const tint = workoutActions ? theme.accent : theme.onAction;
  const countdown = (
    <>
      <Ionicons name="timer-outline" size={17} color={tint} aria-hidden />
      <ThemedText type="smallBold" themeColor={foreground} style={styles.time} numberOfLines={1}>
        {time}
      </ThemedText>
    </>
  );

  return (
    <EntranceView
      testID="rest-timer"
      style={[styles.capsule, !workoutActions && { backgroundColor: theme.action }]}>
      {!workoutActions && <AccentGradient />}
      {aside && <View style={[styles.aside, !workoutActions && { backgroundColor: theme.backgroundElement }]}>{aside}</View>}
      {workoutActions ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('rest.title')}, ${time}`}
          accessibilityHint={t('rest.workoutActions')} accessibilityState={{ expanded: workoutActions.expanded }}
          onPress={workoutActions.onToggle}
          style={({ pressed }) => [styles.count, styles.workoutCount, pressed && styles.pressed]}>
          <View style={styles.workoutCountdown}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.workoutCaption}>{t('rest.title')}</ThemedText>
            <ThemedText themeColor="accent" numberOfLines={1} adjustsFontSizeToFit
              style={[styles.workoutTime, { fontSize: workoutTimeSize, lineHeight: workoutTimeSize + 6 }]}>
              {time}
            </ThemedText>
          </View>
          <Ionicons name={actionIcon} size={14} color={tint} aria-hidden />
        </Pressable>
      ) : onResume ? (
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
        <ThemedText type="smallBold" themeColor={foreground}>−15</ThemedText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('rest.more')}
        onPress={() => add(15)}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <ThemedText type="smallBold" themeColor={foreground}>+15</ThemedText>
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
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  aside: {
    marginLeft: Spacing.xs,
    borderRadius: Radius.card,
  },
  idle: { justifyContent: 'center', gap: Spacing.sm },
  count: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  time: {
    ...Typography.subheading,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  workoutCount: { justifyContent: 'flex-start', paddingStart: Spacing.xs },
  workoutCountdown: { flexShrink: 1, minWidth: 0 },
  workoutCaption: Typography.caption,
  workoutTime: { fontFamily: Typeface.display, fontVariant: ['tabular-nums'] },
  divider: {
    height: 22,
    width: StyleSheet.hairlineWidth,
    opacity: 0.3,
  },
  action: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.65 },
});
