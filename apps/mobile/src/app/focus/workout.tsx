import Ionicons from '@expo/vector-icons/Ionicons';
import { planFocusWorkout } from '@mvp/domain';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { CardLabel, Panel, Screen, ScreenActions, Section } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { startFocusSession } from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { useFocusContext, useFocusEdits } from '@/lib/focus-workout';
import { useLibraryFilters } from '@/lib/library-filters';
import { mutate } from '@/lib/local';

const DURATIONS = [30, 45, 60, 75, 90] as const;

/** One workout for the chosen muscles: its length, a look at the exercises, the start. */
export default function FocusWorkoutScreen() {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ muscles?: string }>();
  const { exerciseById, muscleByCode } = useCatalog();
  const context = useFocusContext();
  const [duration, setDuration] = useState<(typeof DURATIONS)[number]>(60);
  const [order, setOrder] = useState<string[]>([]);
  const { replaced, removed, added, remove, reset } = useFocusEdits();

  // The picker narrows the library down to one muscle: back here, the library is as it was.
  useFocusEffect(
    useCallback(() => {
      useLibraryFilters.getState().reset();
    }, []),
  );

  const muscles = params.muscles ? params.muscles.split(',') : [];
  const plan = planFocusWorkout(muscles, duration, context);
  const nameOf = (code: string) => muscleByCode.get(code)?.name[locale] ?? code;

  const seen = new Set<string>();
  const items = [...plan.items, ...added].flatMap((item) => {
    if (removed.includes(item.exercise_id)) return [];
    const id = replaced[item.exercise_id] ?? item.exercise_id;
    // The same exercise picked twice is done once, as anywhere in a free workout.
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ ...item, planned_id: item.exercise_id, exercise_id: id }];
  });
  const positions = new Map(order.map((id, index) => [id, index]));
  items.sort((a, b) => (positions.get(a.planned_id) ?? order.length) - (positions.get(b.planned_id) ?? order.length));

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= items.length) return;
    const next = items.map((item) => item.planned_id);
    [next[index], next[target]] = [next[target]!, next[index]!];
    setOrder(next);
  };

  const start = () => {
    const session = mutate((ctx) => startFocusSession(ctx, items));
    router.dismissTo('/');
    router.push({ pathname: '/workout/[id]', params: { id: session.id } });
  };

  return (
    <Screen footer={<ScreenActions>
      <Button title={t('focus.start')} disabled={items.length === 0} onPress={start} />
    </ScreenActions>}>
      <ThemedText type="largeTitle">{muscles.map(nameOf).join(' · ') || t('focus.workoutTitle')}</ThemedText>
      <Panel title={t('focus.duration')}>
        <View style={styles.chips}>
          {DURATIONS.map((option) => (
            <Chip
              key={option}
              label={t('units.min', { value: option })}
              selected={duration === option}
              onPress={() => {
                reset();
                setOrder([]);
                setDuration(option);
              }}
            />
          ))}
        </View>
        <View style={styles.chips}>
          <CardLabel icon="barbell-outline" title={t('programs.exercises', { count: items.length })} />
          <CardLabel icon="layers-outline" title={t('summary.sets', { count: items.reduce((sum, item) => sum + item.sets, 0) })} />
          <CardLabel icon="time-outline" title={t('units.min', { value: duration })} />
        </View>
      </Panel>

      {plan.dropped.length > 0 && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('focus.dropped', { muscles: plan.dropped.map(nameOf).join(', ') })}
        </ThemedText>
      )}
      {plan.short && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('focus.short')}
        </ThemedText>
      )}

      <Section title={t('focus.exercises')}>
        {items.map((item, index) => (
          <ThemedView key={item.planned_id} type="backgroundElement" style={styles.item}>
            <View style={styles.itemTop}>
              <View style={styles.grow}>
                <CardLabel icon="barbell-outline"
                  title={`${index + 1}. ${exerciseById.get(item.exercise_id)?.translations[locale].name ?? t('program.unknownExercise')}`} />
              </View>
              {([-1, 1] as const).map((by) => {
                const disabled = index + by < 0 || index + by >= items.length;
                return <Pressable key={by} accessibilityRole="button" accessibilityState={{ disabled }}
                  accessibilityLabel={t(by === -1 ? 'program.moveUp' : 'program.moveDown')} disabled={disabled}
                  onPress={() => move(index, by)}
                  style={({ pressed }) => [styles.move, (disabled || pressed) && styles.muted]}>
                  <Ionicons name={by === -1 ? 'chevron-up' : 'chevron-down'} size={20} color={theme.accent} />
                </Pressable>;
              })}
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {t('focus.itemPlan', { muscle: nameOf(item.muscle), count: item.sets })}
            </ThemedText>
            <View style={styles.itemActions}>
              <View style={styles.grow}>
                <Button
                  variant="secondary"
                  title={t('focus.replace')}
                  onPress={() => {
                    useLibraryFilters.getState().setMuscles([item.muscle]);
                    router.push({
                      pathname: '/exercise-picker',
                      params: { focusItem: item.planned_id },
                    });
                  }}
                />
              </View>
              <View style={styles.grow}>
                <Button
                  variant="secondary"
                  title={t('focus.remove')}
                  onPress={() => remove(item.planned_id)}
                />
              </View>
            </View>
          </ThemedView>
        ))}
        {items.length === 0 && (
          <ThemedText themeColor="textSecondary">{t('focus.empty')}</ThemedText>
        )}
        <Button variant="secondary" title={t('program.addExercise')} onPress={() => {
          useLibraryFilters.getState().setMuscles(muscles);
          router.push({ pathname: '/exercise-picker', params: { focusAdd: '1' } });
        }} />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  item: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Radius.card,
  },
  itemActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  itemTop: { flexDirection: 'row', alignItems: 'center' },
  move: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  muted: { opacity: 0.35 },
  grow: {
    flex: 1,
  },
});
