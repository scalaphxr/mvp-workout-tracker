import type { SetLogRow } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { ExerciseSets } from '@/components/exercise-sets';
import { elementExit } from '@/components/entrance';
import { ThemedText } from '@/components/themed-text';
import { WorkoutExerciseSwipe } from '@/components/workout-exercise-swipe';
import { WorkoutRestPanel } from '@/components/workout-rest-panel';
import { ContentLayout, Spacing, Typography } from '@/constants/theme';
import {
  abandonSession,
  finishSession,
  logSet,
  recordsOfSet,
  type SessionExerciseView,
  type SessionView,
  type SetRecords,
  type SetValues,
} from '@/data/sessions';
import { useWorkoutMountLimit } from '@/hooks/use-workout-mount-limit';
import { useCatalog } from '@/lib/catalog';
import { haptic } from '@/lib/feedback';
import { itemDefaults } from '@/lib/item-defaults';
import { mutate } from '@/lib/local';
import { useRestTimer } from '@/lib/rest-timer';
import { syncNow } from '@/lib/sync';
import { useRecordText } from '@/lib/workout';
import { useWorkoutExerciseFocus } from '@/lib/workout-exercise-focus';

/** The workout without a program: the exercises the user picked, each with a table of sets. */
export function FreeWorkout({ view, history }: { view: SessionView; history: ReadonlyMap<string, SetLogRow[]> }) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trackScroll = useScreenScroll();
  const reduceMotion = useReducedMotion();
  const stopRest = useRestTimer((state) => state.stop);
  const focusId = useWorkoutExerciseFocus((state) => state.id);
  const clearFocus = useWorkoutExerciseFocus((state) => state.set);
  const scroll = useRef<ScrollViewInstance>(null);
  const positions = useRef(new Map<string, number>());
  // A record just set: shown for a few seconds.
  const [record, setRecord] = useState<string | null>(null);
  useEffect(() => {
    if (!record) return;
    const hide = setTimeout(() => setRecord(null), 4000);
    return () => clearTimeout(hide);
  }, [record]);

  const showCard = (id: string) => {
    const y = positions.current.get(id);
    if (y === undefined) return;
    scroll.current?.scrollTo({ y, animated: !reduceMotion });
    clearFocus(null);
  };
  // A card that was already there; a new one is shown once it has been laid out.
  useEffect(() => {
    if (focusId) showCard(focusId);
  });

  const { session, exercises } = view;
  const visible = useWorkoutMountLimit(exercises.length, exercises.findIndex((entry) => entry.exercise.id === focusId));

  const finish = () => {
    stopRest();
    // Nothing was done: there is no workout to keep, and it must not count for the streak.
    if (!exercises.some((entry) => entry.sets.length > 0)) {
      mutate((ctx) => abandonSession(ctx, session.id));
      router.back();
      return;
    }
    // The facts are for planning by a program, and this workout has none.
    mutate((ctx) => finishSession(ctx, session.id, () => null, { smart: false }));
    void syncNow();
    router.replace({ pathname: '/workout/summary/[id]', params: { id: session.id } });
  };

  const abandon = () => {
    stopRest();
    mutate((ctx) => abandonSession(ctx, session.id));
    router.back();
  };

  return (
    <View style={styles.fill}>
      {/* Only the list makes way for the keyboard: the panel under it stays where it is. */}
      <KeyboardAvoidingView
        style={[styles.fill, { marginLeft: insets.left, marginRight: insets.right }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollEdge>
          <ScrollView
            onScroll={trackScroll}
            scrollEventThrottle={16}
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.list, {
              paddingBottom: Spacing.xxl,
            }]}>
            <ThemedText type="heading" style={styles.title}>{t('workout.freeTitle')}</ThemedText>
            {exercises.length === 0 && (
              <ThemedText themeColor="textSecondary" style={styles.empty}>
                {t('workout.freeEmpty')}
              </ThemedText>
            )}
            {exercises.slice(0, visible).map((entry) => (
              <Animated.View
                key={entry.exercise.id}
                exiting={elementExit}
                onLayout={({ nativeEvent }) => {
                  positions.current.set(entry.exercise.id, nativeEvent.layout.y);
                  if (focusId === entry.exercise.id) showCard(entry.exercise.id);
                }}>
                <WorkoutExerciseSwipe entry={entry} onRemoved={() => positions.current.delete(entry.exercise.id)}>
                  {(actions) => (
                    <ExerciseCard
                      key={entry.exercise.exercise_id}
                      last={history.get(entry.exercise.exercise_id) ?? []}
                      entry={entry}
                      onRecord={setRecord}
                      actions={actions}
                    />
                  )}
                </WorkoutExerciseSwipe>
              </Animated.View>
            ))}
          </ScrollView>
        </ScrollEdge>
      </KeyboardAvoidingView>

      <WorkoutRestPanel key={session.id} record={record} exercises={exercises}
        onAdd={() => router.push({ pathname: '/exercise-picker', params: { sessionId: session.id } })}
        onFinish={finish} onAbandon={abandon} abandonLabel={t('workout.abandonFree')} />
    </View>
  );
}

function ExerciseCard({
  last,
  entry,
  onRecord,
  actions,
}: {
  last: readonly SetLogRow[];
  entry: SessionExerciseView;
  onRecord: (text: string) => void;
  actions: ReactNode;
}) {
  const { t } = useTranslation();
  const { exerciseById } = useCatalog();
  const startRest = useRestTimer((state) => state.start);
  const recordText = useRecordText();
  const { exercise: row, sets } = entry;
  const exercise = exerciseById.get(row.exercise_id);

  /** The set is in the database before the screen moves on, and checked for records first. */
  const save = (values: SetValues) => {
    haptic('done');
    const records: SetRecords = mutate((ctx) => {
      const found = recordsOfSet(ctx, row.id, values);
      logSet(ctx, row.id, values);
      return found;
    });
    const text = recordText(records);
    if (text) {
      haptic('record');
      onRecord(text);
    }
    if (exercise) {
      startRest(itemDefaults(exercise, null).rest_sec, {
        title: t('rest.overTitle'),
        body: t('rest.overBody'),
        channel: t('rest.channel'),
      });
    }
  };

  return (
    <ExerciseSets
      entry={entry}
      exercise={exercise}
      weighted={(exercise?.tracking ?? 'weight_reps') === 'weight_reps'}
      last={last}
      // The set before this one, else the same set the last time.
      hintOf={(index) => sets[index - 1] ?? last[index]}
      plannedMinutes={null}
      trailing={actions}
      onSave={save}
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  list: ContentLayout.screen,
  title: {
    ...Typography.title,
    fontWeight: 700,
  },
  empty: {
    textAlign: 'center',
    paddingVertical: Spacing.xxxl,
  },
});
