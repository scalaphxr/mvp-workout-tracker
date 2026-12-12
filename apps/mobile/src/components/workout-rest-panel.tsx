import { AppIcon as Ionicons } from '@/components/app-icon';
import { volumeKg } from '@mvp/domain';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import type { SessionExerciseView } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber } from '@/lib/format';
import { nativeTiming } from '@/lib/motion';
import { useWeightFormat } from '@/lib/units';

import { RecordBanner } from './record-banner';
import { RestTimer } from './rest-timer';
import { ThemedText } from './themed-text';
import { ConfirmButton, DestructiveTextButton, ScreenActions } from './ui';

export function WorkoutRestPanel({ aside, record, exercises, onAdd, onFinish, onAbandon, abandonLabel, finishPrimary }: Readonly<{
  aside?: ReactNode;
  record: string | null;
  exercises: readonly SessionExerciseView[];
  onAdd: () => void;
  onFinish: () => void;
  onAbandon: () => void;
  abandonLabel?: string;
  finishPrimary?: boolean;
}>) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { height: viewportHeight } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const open = useSharedValue(false);
  const progress = useSharedValue(0);
  const dragStart = useSharedValue(0);
  const actionsHeight = useSharedValue(0);

  function commitExpanded(next: boolean) {
    if (next) Keyboard.dismiss();
    setExpanded(next);
  }

  function settle(next: boolean) {
    'worklet';
    if (next !== open.get()) scheduleOnRN(commitExpanded, next);
    open.set(next);
    progress.set(withTiming(next ? 1 : 0, nativeTiming));
  }

  const gesture = usePanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-16, 16],
    maxPointers: 1,
    onActivate: () => {
      'worklet';
      cancelAnimation(progress);
      dragStart.set(progress.get());
    },
    onUpdate: ({ translationY }) => {
      'worklet';
      const height = actionsHeight.get();
      if (height > 0) progress.set(Math.max(0, Math.min(1, dragStart.get() - translationY / height)));
    },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      'worklet';
      const swipe = Math.abs(translationY) >= 32 || Math.abs(velocityY) >= 450;
      settle(!canceled && swipe ? translationY < 0 : open.get());
    },
  });
  const reveal = useAnimatedStyle(() => ({
    height: actionsHeight.get() * progress.get(),
    opacity: progress.get(),
  }));
  const webAccessibility = Platform.OS === 'web' ? { inert: !expanded } : undefined;
  const stopLabel = abandonLabel ?? t('workout.abandon');

  return (
    <ScreenActions>
      {record !== null && <RecordBanner text={record} />}
      <View style={styles.panel}>
        <GestureDetector gesture={gesture} touchAction="none">
          <View collapsable={false}>
            <RestTimer aside={aside} workoutActions={{ expanded, onToggle: () => scheduleOnUI(settle, !expanded) }} />
          </View>
        </GestureDetector>
        <Animated.View {...webAccessibility} aria-hidden={!expanded} accessibilityElementsHidden={!expanded}
          importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
          pointerEvents={expanded ? 'auto' : 'none'} style={[styles.reveal, reveal]}>
          <View style={styles.actions} onLayout={({ nativeEvent }) => actionsHeight.set(nativeEvent.layout.height)}>
            <ScrollView bounces={false} keyboardShouldPersistTaps="handled"
              style={[styles.actionScroll, { maxHeight: viewportHeight * 0.5 }]} contentContainerStyle={styles.actionContent}>
              {exercises.length > 0 && <WorkoutPanelStats exercises={exercises} />}
              <View style={styles.buttonRow}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('program.addExercise')} onPress={onAdd}
                  style={({ pressed }) => [styles.actionButton, { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
                  <Ionicons name="add" size={19} color={theme.accent} aria-hidden />
                  <ThemedText type="smallBold" themeColor="accent" style={styles.actionLabel}>
                    {t('workout.restAdd')}
                  </ThemedText>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('workout.finish')} onPress={onFinish}
                  style={({ pressed }) => [styles.actionButton, {
                    backgroundColor: finishPrimary ? theme.accent : theme.backgroundElement,
                    borderColor: finishPrimary ? theme.accent : theme.separator,
                  }, pressed && styles.pressed]}>
                  <Ionicons name="checkmark-circle-outline" size={18} color={finishPrimary ? theme.onAccent : theme.accent} aria-hidden />
                  <ThemedText type="smallBold" themeColor={finishPrimary ? 'onAccent' : 'text'} style={styles.actionLabel}>
                    {t('workout.restFinish')}
                  </ThemedText>
                </Pressable>
              </View>
              <ConfirmButton title={stopLabel} confirmIcon="close-circle-outline" onConfirm={onAbandon} renderTrigger={(ask) => (
                <DestructiveTextButton title={stopLabel} icon="close-circle-outline" onPress={ask} />
              )} />
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    </ScreenActions>
  );
}

function WorkoutPanelStats({ exercises }: Readonly<{ exercises: readonly SessionExerciseView[] }>) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const weight = useWeightFormat();
  const ratio = (done: number, total: number) => `${formatNumber(done, locale)}/${formatNumber(total, locale)}`;

  const sets = exercises.flatMap((entry) => entry.sets);
  const totalSets = exercises.reduce((sum, entry) => sum + Math.max(entry.plannedSets, entry.sets.length), 0);
  const doneExercises = exercises.filter((entry) => entry.sets.length > 0 && entry.sets.length >= entry.plannedSets).length;
  const volume = volumeKg(sets);
  const stats = [
    { key: 'sets', label: t('item.sets'), value: ratio(sets.length, totalSets) },
    { key: 'exercises', label: t('tabs.exercises'), value: ratio(doneExercises, exercises.length) },
  ];
  if (volume > 0) stats.push({ key: 'volume', label: t('summary.volume'), value: weight(Math.round(volume)) });

  return (
    <View style={[styles.stats, { borderColor: theme.separator }]}>
      {stats.map(({ key, label, value }) => (
        <View key={key} style={styles.stat} accessible accessibilityLabel={`${label}, ${value}`}>
          <ThemedText type="smallBold" style={styles.statValue}>{value}</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.statLabel}>{label}</ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignSelf: 'center', width: '100%', maxWidth: 352 },
  reveal: { overflow: 'hidden', height: 0 },
  actions: { position: 'absolute', top: 0, left: 0, right: 0 },
  actionScroll: { flexGrow: 0 },
  actionContent: { paddingTop: Spacing.xs, gap: Spacing.xs },
  stats: {
    flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs,
    paddingVertical: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth,
  },
  stat: { flexBasis: 68, flexGrow: 1, alignItems: 'center' },
  statValue: { textAlign: 'center', fontVariant: ['tabular-nums'] },
  statLabel: { ...Typography.caption, textAlign: 'center' },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  actionButton: {
    flexBasis: 112, flexGrow: 1, flexShrink: 1, minHeight: Layout.touchTarget,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs,
    paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs,
    borderRadius: Radius.control, borderWidth: 1, borderColor: 'transparent',
  },
  actionLabel: { flexShrink: 1, textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
