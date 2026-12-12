import { AppIcon as Ionicons } from '@/components/app-icon';
import { useRouter } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { CardShadow, Layout, Radius, Spacing, Surface } from '@/constants/theme';
import { removeWorkoutExercise, setPlannedSets, type SessionExerciseView } from '@/data/sessions';
import { nativeSpring } from '@/lib/motion';
import { useTheme } from '@/hooks/use-theme';
import { haptic } from '@/lib/feedback';
import { mutate } from '@/lib/local';

const ACTION_DISTANCE = 80;
const MAX_OFFSET = 120;

export function WorkoutExerciseSwipe({
  entry,
  children,
  onRemoved,
  menuContent,
  paired = false,
}: {
  entry: SessionExerciseView;
  children: (actions: ReactNode, openActions: () => void) => ReactNode;
  onRemoved?: () => void;
  menuContent?: ReactNode;
  paired?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const offset = useSharedValue(0);
  const [menu, setMenu] = useState<'closed' | 'actions' | 'confirm'>('closed');
  const id = entry.exercise.id;

  const replace = () => {
    haptic('tap');
    setMenu('closed');
    router.push({ pathname: '/workout/replace/[id]', params: { id } });
  };
  const remove = (includeSets = false) => {
    setMenu('closed');
    if (mutate((ctx) => removeWorkoutExercise(ctx, id, { includeSets }))) onRemoved?.();
  };
  const requestRemove = () => {
    haptic('tap');
    if (entry.sets.length > 0) setMenu('confirm');
    else remove();
  };
  const removePlannedSet = () => {
    haptic('tap');
    mutate((ctx) => setPlannedSets(ctx, id, entry.plannedSets - 1));
    setMenu('closed');
  };

  const swipe = usePanGesture({
    enabled: menu === 'closed',
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    maxPointers: 1,
    onUpdate: ({ translationX }) => {
      'worklet';
      const distance = Math.abs(translationX);
      const resisted = Math.min(MAX_OFFSET, distance <= ACTION_DISTANCE
        ? distance
        : ACTION_DISTANCE + (distance - ACTION_DISTANCE) * 0.28);
      offset.set(Math.sign(translationX) * resisted);
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      'worklet';
      offset.set(withSpring(0, nativeSpring));
      const committed = Math.abs(translationX) >= ACTION_DISTANCE ||
        (Math.abs(translationX) >= 44 && velocityX * Math.sign(translationX) >= 650);
      if (!canceled && committed) {
        if (translationX < 0) scheduleOnRN(replace);
        else scheduleOnRN(requestRemove);
      }
    },
  });

  const card = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const deleteHint = useAnimatedStyle(() => ({
    opacity: interpolate(Math.max(0, offset.get()), [0, 45], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(Math.max(0, offset.get()), [0, ACTION_DISTANCE], [0.88, 1], 'clamp') }],
  }));
  const replaceHint = useAnimatedStyle(() => ({
    opacity: interpolate(Math.max(0, -offset.get()), [0, 45], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(Math.max(0, -offset.get()), [0, ACTION_DISTANCE], [0.88, 1], 'clamp') }],
  }));

  const actionButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('workout.exerciseActions')}
      accessibilityState={{ expanded: menu !== 'closed' }}
      hitSlop={Spacing.sm}
      onPress={() => setMenu(menu === 'closed' ? 'actions' : 'closed')}
      style={styles.menuButton}>
      <Ionicons name="ellipsis-horizontal" size={22} color={theme.textSecondary} />
    </Pressable>
  );

  return (
    <View style={!paired && styles.shadow}>
      <GestureDetector gesture={swipe} touchAction="pan-y">
        <View collapsable={false} style={styles.swipe}>
          <Animated.View
            aria-hidden
            pointerEvents="none"
            style={[styles.action, styles.delete, { backgroundColor: theme.nutritionSoft }, deleteHint]}>
            <Ionicons name="trash-outline" size={25} color={theme.danger} />
            <ThemedText type="smallBold" themeColor="danger">{t('workout.deleteAction')}</ThemedText>
          </Animated.View>
          <Animated.View
            aria-hidden
            pointerEvents="none"
            style={[styles.action, styles.replace, { backgroundColor: theme.accentSoft }, replaceHint]}>
            <Ionicons name="swap-horizontal" size={25} color={theme.accent} />
            <ThemedText type="smallBold" themeColor="accent">{t('workout.replaceAction')}</ThemedText>
          </Animated.View>
          <Animated.View style={card}>{children(actionButton, () => setMenu('actions'))}</Animated.View>
        </View>
      </GestureDetector>
      {menu !== 'closed' && (
        <Modal
          transparent
          animationType={reduceMotion ? 'none' : 'fade'}
          onRequestClose={() => setMenu('closed')}>
          <View style={styles.backdrop}>
            <View
              accessibilityViewIsModal
              style={[styles.actionMenu, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText type="smallBold" accessibilityRole="header">
                {t(menu === 'confirm' ? 'workout.confirmRemoveExercise' : 'workout.exerciseActions')}
              </ThemedText>
              {menu === 'actions' && menuContent}
              <View style={styles.buttons}>
                {menu === 'actions' && (
                  <Button variant="secondary" title={t('workout.replaceAction')} onPress={replace} />
                )}
                {menu === 'actions' && entry.plannedSets > Math.max(1, entry.sets.length) && (
                  <Button variant="secondary" title={t('workout.removePlannedSet')} onPress={removePlannedSet} />
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={menu === 'confirm' ? () => remove(true) : requestRemove}
                  style={({ pressed }) => [
                    styles.deleteButton, { backgroundColor: theme.nutritionSoft }, pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" themeColor="danger">{t('workout.deleteAction')}</ThemedText>
                </Pressable>
                <Button variant="secondary" title={t('common.cancel')} onPress={() => setMenu('closed')} />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { borderRadius: Radius.exerciseCard, ...CardShadow },
  swipe: { borderRadius: Radius.exerciseCard, overflow: 'hidden' },
  action: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: MAX_OFFSET,
    gap: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  delete: { left: 0, alignItems: 'flex-start', paddingLeft: Spacing.lg },
  replace: { right: 0, alignItems: 'flex-end', paddingRight: Spacing.lg },
  menuButton: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  backdrop: {
    flex: 1,
    backgroundColor: Surface.scrim,
    padding: Layout.gutter,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionMenu: {
    ...CardShadow,
    width: '100%',
    maxWidth: 400,
    padding: Layout.cardPadding,
    borderRadius: Radius.modal,
    gap: Spacing.lg,
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, alignItems: 'center' },
  deleteButton: {
    minHeight: 44,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
});
