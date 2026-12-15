import { AppIcon as Ionicons } from '@/components/app-icon';
import { hasFeature, substitutedWeight } from '@mvp/domain';
import type { Exercise, SetLogRow } from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentProps, Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScrollEdge } from '@/components/scroll-edge';
import { useScreenScroll } from '@/components/scroll-motion';
import { elementExit } from '@/components/entrance';
import { ScreenGlow } from '@/components/gradients';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ExerciseSets, type SetHint } from '@/components/exercise-sets';
import { FreeWorkout } from '@/components/free-workout';
import { MuscleMap } from '@/components/muscle-map';
import { ScreenHeader } from '@/components/screen-header';
import { SupersetBlock } from '@/components/superset-block';
import { ThemedText } from '@/components/themed-text';
import { WorkoutExerciseSwipe } from '@/components/workout-exercise-swipe';
import { WorkoutRestPanel } from '@/components/workout-rest-panel';
import { CardShadow, ContentLayout, Layout, Radius, Spacing, Surface, Typeface } from '@/constants/theme';
import { afterSet } from '@/data/flow';
import {
  abandonSession,
  finishSession,
  getSession,
  getSessionProgramTitle,
  lastPerformances,
  logSet,
  recordsOfSet,
  type SessionExerciseView,
  type SetRecords,
  type SetValues,
} from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { useWorkoutMountLimit } from '@/hooks/use-workout-mount-limit';
import { useCatalog } from '@/lib/catalog';
import { haptic } from '@/lib/feedback';
import { formatRange } from '@/lib/format';
import { itemDefaults } from '@/lib/item-defaults';
import { useScreenAwake } from '@/lib/keep-awake';
import { mutate, useLocal } from '@/lib/local';
import { useRestTimer } from '@/lib/rest-timer';
import { syncNow } from '@/lib/sync';
import { useUnits, useWeightFormat } from '@/lib/units';
import { explainPlan, useExerciseFacts, useRecordText } from '@/lib/workout';
import { useWorkoutExerciseFocus } from '@/lib/workout-exercise-focus';

/** RIR is marked in one tap: 0, 1, 2, 3 or "4 and more". */
const RIR_OPTIONS = [0, 1, 2, 3, 4] as const;

const groupOf = ({ item }: SessionExerciseView) =>
  item?.superset_group != null ? `${item.program_day_id}:${item.superset_group}` : null;

function exerciseBlocks(exercises: readonly SessionExerciseView[]) {
  const blocks: SessionExerciseView[][] = [];
  const groups = new Map<string, SessionExerciseView[]>();
  for (const entry of exercises) {
    const group = groupOf(entry);
    const existing = group === null ? undefined : groups.get(group);
    if (existing) {
      existing.push(entry);
    } else {
      const block = [entry];
      blocks.push(block);
      if (group !== null) groups.set(group, block);
    }
  }
  return blocks;
}

export default function WorkoutScreen() {
  const theme = useTheme();
  return (
    <GestureHandlerRootView style={styles.fill}>
      <View style={[styles.fill, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <Workout />
      </View>
    </GestureHandlerRootView>
  );
}

function Workout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trackScroll = useScreenScroll();
  const reduceMotion = useReducedMotion();
  const { exerciseById } = useCatalog();
  const facts = useExerciseFacts();
  const startRest = useRestTimer((state) => state.start);
  const stopRest = useRestTimer((state) => state.stop);
  const view = useLocal((ctx) => getSession(ctx, id), [id]);
  const active = view?.session.status === 'active';
  const history = useLocal((ctx) => lastPerformances(ctx, active ? view.exercises.map((entry) => entry.exercise.exercise_id) : [], id), [view, id]);
  const programId = view?.session.program_id;
  const dayId = view?.session.program_day_id;
  const subtitle = useLocal((ctx) => {
    const title = active && programId ? getSessionProgramTitle(ctx, programId, dayId ?? null) : null;
    if (!title) return undefined;
    return title.day === null ? title.program : `${title.program} · ${title.day}`;
  }, [active, programId, dayId]);
  const scroll = useRef<ScrollViewInstance>(null);
  const positions = useRef(new Map<string, number>());
  const focusId = useWorkoutExerciseFocus((state) => state.id);
  const setFocus = useWorkoutExerciseFocus((state) => state.set);
  // A workout picked up again opens on the exercise it stopped at, once.
  const opened = useRef(false);
  // Where the last set led; otherwise the workout leads on by itself.
  const [chosenId, setChosenId] = useState<string | null>(null);
  // A record just set: shown over the next set for a few seconds.
  const [record, setRecord] = useState<{ text: string; at: number } | null>(null);
  const [muscleExercise, setMuscleExercise] = useState<Exercise | null>(null);
  const focusCard = useCallback((entryId: string) => {
    const y = positions.current.get(entryId);
    if (y === undefined) return;
    setChosenId(entryId);
    scroll.current?.scrollTo({ y: Math.max(0, y - Layout.gutter), animated: !reduceMotion });
    setFocus(null);
  }, [reduceMotion, setFocus]);
  useEffect(() => {
    if (focusId) focusCard(focusId);
  }, [focusId, focusCard]);
  useEffect(() => {
    if (!record) return;
    const hide = setTimeout(() => setRecord(null), 4000);
    return () => clearTimeout(hide);
  }, [record]);
  useScreenAwake();

  const blocks = active && programId ? exerciseBlocks(view.exercises) : [];
  const exercises = blocks.flat();
  const unfinished = (entry: SessionExerciseView) => entry.sets.length < entry.plannedSets;
  const nextBlock = blocks.find((block) => block.some(unfinished));
  const firstUnfinished = nextBlock?.filter(unfinished).reduce((next, entry) =>
    entry.sets.length < next.sets.length ? entry : next);
  const current = exercises.find((entry) => entry.exercise.id === chosenId) ?? firstUnfinished ?? exercises.at(-1);
  const currentExercise = current && exerciseById.get(current.exercise.exercise_id);
  const targetIndex = blocks.findIndex((block) => block.some((entry) => entry.exercise.id === (focusId ?? current?.exercise.id)));
  const visible = useWorkoutMountLimit(blocks.length, targetIndex);
  const header = (
    <ScreenHeader
      title={t('screenHeader.workout')}
      subtitle={active ? subtitle : undefined}
      compactTitle={active}
      backInTitle
      onBack={() => router.canGoBack() ? router.back() : router.replace('/')}
      trailing={active && view && <>
        <SessionTime startedAt={view.session.started_at} />
        <WorkoutQuickActions sessionId={view.session.id} programId={view.session.program_id} />
      </>}
    />
  );
  if (!view || !active) {
    return <>{header}<EmptyState title={t('workout.notFoundTitle')} text={t('workout.notFoundText')} /></>;
  }
  if (view.session.program_id === null) return <>{header}<FreeWorkout view={view} history={history} /></>;

  const onLogged = (entry: SessionExerciseView) => {
    haptic('done');
    const { nextId, rest_sec } = afterSet(
      exercises.map((other) => ({
        id: other.exercise.id,
        group: groupOf(other),
        // The screen still holds the state from before this set.
        done: other.sets.length + (other === entry ? 1 : 0),
        planned: other.plannedSets,
        rest_sec: trainingParams(other)?.rest_sec ?? 0,
      })),
      entry.exercise.id,
    );
    setChosenId(nextId);
    const group = groupOf(entry);
    const next = exercises.find((other) => other.exercise.id === nextId);
    const sameSuperset = group !== null && next !== undefined && groupOf(next) === group;
    if (nextId && nextId !== entry.exercise.id && !sameSuperset) {
      const y = positions.current.get(nextId);
      if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - Layout.gutter), animated: !reduceMotion });
      else setFocus(nextId);
    }
    if (rest_sec === 0) {
      stopRest();
      return;
    }
    startRest(rest_sec, {
      title: t('rest.overTitle'),
      body: t('rest.overBody'),
      channel: t('rest.channel'),
    });
  };

  const trainingParams = (entry: SessionExerciseView) => {
    const exercise = exerciseById.get(entry.exercise.exercise_id);
    const original = entry.item && exerciseById.get(entry.item.exercise_id);
    return exercise && (!entry.item || (original && original.tracking !== exercise.tracking))
      ? itemDefaults(exercise, null)
      : entry.item;
  };

  const finish = () => {
    stopRest();
    mutate((ctx) =>
      finishSession(ctx, view.session.id, facts, {
        smart: hasFeature(null, 'smart_progression'),
      }),
    );
    void syncNow();
    router.replace({ pathname: '/workout/summary/[id]', params: { id: view.session.id, justFinished: '1' } });
  };

  const abandon = () => {
    stopRest();
    mutate((ctx) => abandonSession(ctx, view.session.id));
    router.back();
  };

  return (
    <View style={styles.fill}>
      {header}
      {/* The fields of a set are typed in: the keyboard must not cover them. Only the list makes
          way for it: the panel under it stays where it is. */}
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
            {blocks.slice(0, visible).map((block) => {
              const paired = block.length > 1;
              const group = groupOf(block[0]!);
              const Container = paired ? SupersetBlock : Fragment;
              return (
                <Animated.View
                  key={group ?? block[0]!.exercise.id}
                  exiting={elementExit}
                  onLayout={({ nativeEvent }) => {
                    for (const entry of block) positions.current.set(entry.exercise.id, nativeEvent.layout.y);
                    if (focusId && block.some((entry) => entry.exercise.id === focusId)) {
                      opened.current = true;
                      focusCard(focusId);
                    } else if (current && block.includes(current) && !opened.current) {
                      opened.current = true;
                      const y = nativeEvent.layout.y - Layout.gutter;
                      if (y > 0) scroll.current?.scrollTo({ y, animated: false });
                    }
                  }}>
                  <Container>
                    {block.map((entry) => {
                      const exerciseId = entry.exercise.exercise_id;
                      const stepKg = entry.item
                        ? (exerciseId === entry.item.exercise_id ? entry.item.increment_kg : null) ??
                          facts(exerciseId, entry.item)?.step_kg ?? null
                        : null;
                      return (
                        <ExerciseCard
                          key={`${entry.exercise.id}:${exerciseId}`}
                          last={history.get(exerciseId) ?? []}
                          entry={entry}
                          number={exercises.indexOf(entry) + 1}
                          current={entry === current}
                          paired={paired}
                          exercise={exerciseById.get(exerciseId)}
                          stepKg={stepKg}
                          params={trainingParams(entry)}
                          onRemoved={() => positions.current.delete(entry.exercise.id)}
                          onLogged={() => onLogged(entry)}
                          onRecord={(text) => {
                            haptic('record');
                            setRecord({ text, at: Date.now() });
                          }}
                        />
                      );
                    })}
                  </Container>
                </Animated.View>
              );
            })}

          </ScrollView>
        </ScrollEdge>
      </KeyboardAvoidingView>

      <WorkoutRestPanel key={view.session.id} record={record?.text ?? null} exercises={view.exercises}
        aside={currentExercise && <ExerciseMuscles exercise={currentExercise} onOpen={() => setMuscleExercise(currentExercise)} />}
        onAdd={() => router.push({
          pathname: '/exercise-picker', params: { sessionId: view.session.id },
        })} onFinish={finish} onAbandon={abandon} finishPrimary={!firstUnfinished} />
      {muscleExercise && <WorkoutMuscleDetails exercise={muscleExercise} close={() => setMuscleExercise(null)} />}
    </View>
  );
}

function WorkoutQuickActions({ sessionId, programId }: Readonly<{ sessionId: string; programId: string | null }>) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={t('summary.actions')}
        accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.menuButton, pressed && styles.menuPressed]}>
        <Ionicons name="ellipsis-vertical" size={22} color={theme.text} />
      </Pressable>
      {open && (
        <Modal transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
          <View style={[styles.menuOverlay, {
            paddingTop: insets.top + Spacing.sm,
            paddingLeft: insets.left + Spacing.sm,
            paddingRight: insets.right + Spacing.sm,
            paddingBottom: Math.max(insets.bottom, Spacing.sm),
          }]}>
            <Pressable accessible={false} aria-hidden style={StyleSheet.absoluteFill} onPress={close} />
            <View accessibilityViewIsModal style={[styles.actionPanel, { backgroundColor: theme.backgroundElement }]}>
              <ScrollView bounces={false} style={styles.actionPanelScroll} contentContainerStyle={styles.actionPanelContent}>
                <View style={styles.actionHeading}>
                  <ThemedText type="section" accessibilityRole="header" style={styles.actionHeadingText}>
                    {t('summary.actions')}
                  </ThemedText>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('summary.close')} onPress={close}
                    style={({ pressed }) => [styles.menuButton, styles.closeButton,
                      { backgroundColor: theme.background }, pressed && styles.quickActionPressed]}>
                    <Ionicons name="close" size={22} color={theme.text} />
                  </Pressable>
                </View>
                <WorkoutActionButton primary icon="add" label={t('program.addExercise')} onPress={() => {
                  close();
                  router.push({ pathname: '/exercise-picker', params: { sessionId } });
                }} />
                <View style={styles.secondaryActions}>
                  {programId && (
                    <WorkoutActionButton icon="clipboard-outline" label={t('stitch.manageProgram')} onPress={() => {
                      close();
                      router.push({ pathname: '/program/[id]', params: { id: programId } });
                    }} />
                  )}
                  <WorkoutActionButton icon="hourglass-outline" label={t('interval.title')} onPress={() => {
                    close();
                    router.push('/interval');
                  }} />
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

function WorkoutActionButton({ icon, label, onPress, primary = false }: Readonly<{
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  primary?: boolean;
}>) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.quickActionTarget, primary ? styles.primaryAction : styles.secondaryAction, {
        backgroundColor: primary ? theme.accent : theme.background,
        borderColor: primary ? theme.accent : theme.separator,
      }, pressed && styles.quickActionPressed]}>
      <View style={[styles.quickActionIcon, { backgroundColor: primary ? `${theme.onAccent}26` : theme.accentSoft }]}>
        <Ionicons name={icon} size={22} color={primary ? theme.onAccent : theme.accent} />
      </View>
      <ThemedText type="smallBold" themeColor={primary ? 'onAccent' : 'text'} style={primary && styles.primaryActionLabel}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function SessionTime({ startedAt }: Readonly<{ startedAt: string }>) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const elapsed = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  if (!Number.isFinite(elapsed)) return null;
  const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <ThemedText accessible accessibilityLabel={t('screenHeader.elapsed', { time })}
      type="small" style={styles.sessionTimeText}>
      {time}
    </ThemedText>
  );
}

/** The number of an exercise in the workout, in a circle: which one of the list this is. */
function ExerciseNumber({ number, current }: { number: number; current: boolean }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  return (
    <View
      style={[
        styles.number,
        { backgroundColor: current ? theme.accent : dark ? theme.backgroundSelected : '#F3F4F6' },
        current && { boxShadow: `0px 0px 0px 4px ${theme.accent}33, 0px 4px 10px ${theme.accent}40` },
      ]}>
      <ThemedText
        type="small"
        style={[styles.numberText, { color: current ? theme.onAccent : dark ? theme.textSecondary : '#374151' }]}>
        {number}
      </ThemedText>
    </View>
  );
}

function useExerciseMuscles(exercise: Exercise) {
  const muscleByCode = useCatalog((state) => state.muscleByCode);
  const muscles = (codes: readonly string[]) =>
    codes.flatMap((code) => muscleByCode.get(code) ?? []);
  return { primary: muscles(exercise.primary_muscles), secondary: muscles(exercise.secondary_muscles) };
}

/** A small body map next to the rest countdown. */
function ExerciseMuscles({ exercise, onOpen }: { exercise: Exercise; onOpen: () => void }) {
  const { t } = useTranslation();
  const { primary, secondary } = useExerciseMuscles(exercise);
  const label = t('summary.muscles');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen}
      style={({ pressed }) => [styles.menuButton, pressed && styles.menuPressed]}>
      <View pointerEvents="none" aria-hidden>
        <MuscleMap primary={primary} secondary={secondary} scale={0.1} label={label} />
      </View>
    </Pressable>
  );
}

function WorkoutMuscleDetails({ exercise, close }: { exercise: Exercise; close: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { primary, secondary } = useExerciseMuscles(exercise);
  const groups = [
    { key: 'exercise.primaryMuscles', color: theme.musclePrimary, list: primary },
    { key: 'exercise.secondaryMuscles', color: theme.muscleSecondary, list: secondary },
  ] as const;
  return (
    <Modal transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
      <View style={[styles.menuOverlay, {
        paddingTop: insets.top + Spacing.sm, paddingBottom: Math.max(insets.bottom, Spacing.sm),
        paddingLeft: insets.left + Spacing.sm, paddingRight: insets.right + Spacing.sm,
      }]}>
        <Pressable accessible={false} aria-hidden style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityViewIsModal style={[styles.actionPanel, { backgroundColor: theme.backgroundElement }]}>
          <ScrollView bounces={false} style={styles.actionPanelScroll} contentContainerStyle={styles.actionPanelContent}>
            <View style={styles.actionHeading}>
              <ThemedText type="heading" accessibilityRole="header" style={styles.actionHeadingText}>
                {exercise.translations[locale].name}
              </ThemedText>
              <Pressable accessibilityRole="button" accessibilityLabel={t('summary.close')} onPress={close}
                style={({ pressed }) => [styles.menuButton, styles.closeButton,
                  { backgroundColor: theme.background }, pressed && styles.quickActionPressed]}>
                <Ionicons name="close" size={22} color={theme.text} />
              </Pressable>
            </View>
            <View aria-hidden>
              <MuscleMap primary={primary} secondary={secondary} scale={0.42} label={t('summary.muscles')} />
            </View>
            {groups.filter(({ list }) => list.length > 0).map(({ key, color, list }) => (
              <View key={key} style={styles.muscleGroup}>
                <View style={styles.muscleHeading}>
                  <View aria-hidden style={[styles.muscleDot, { backgroundColor: color }]} />
                  <ThemedText type="smallBold">{t(key)}</ThemedText>
                </View>
                <ThemedText themeColor="textSecondary">{list.map((muscle) => muscle.name[locale]).join(', ')}</ThemedText>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** An exercise by the program: the table of sets of any workout, filled in from the plan. */
function ExerciseCard({
  last,
  entry,
  number,
  current,
  paired,
  exercise,
  stepKg,
  params,
  onRemoved,
  onLogged,
  onRecord,
}: {
  last: readonly SetLogRow[];
  entry: SessionExerciseView;
  /** Which exercise of the workout this is, from 1. */
  number: number;
  /** The workout is at this exercise. */
  current: boolean;
  paired: boolean;
  exercise: Exercise | undefined;
  stepKg: number | null;
  params: { rep_min: number; rep_max: number } | null;
  onRemoved: () => void;
  onLogged: () => void;
  /** A set beat everything before it: the text to celebrate it with. */
  onRecord: (text: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { exerciseById } = useCatalog();
  const { item, plan, sets } = entry;
  const units = useUnits();
  const kg = useWeightFormat();
  const recordText = useRecordText();
  const [rir, setRir] = useState<number | null>(null);

  const tracking = exercise?.tracking ?? 'weight_reps';
  const replaced = item !== null && entry.exercise.exercise_id !== item.exercise_id;
  const loaded = tracking === 'weight_reps' && (stepKg !== null || item === null || replaced);
  const counted = tracking === 'weight_reps' || tracking === 'reps';

  // A new or lighter weight starts from the bottom of the range; otherwise from last time.
  const freshWeight = plan?.reason_code === 'increase' || plan?.reason_code === 'increase_fast' || plan?.reason_code === 'reduced';

  /** What a set is planned with. */
  const plannedOf = (setIndex: number): SetHint => {
    const lastSame = last[setIndex] ?? last.at(-1);
    // The weight to start from. For a replacement: its own history, else the weight of the
    // planned exercise through the ratio of the hand-made link, else nothing ("find the weight").
    const link = replaced
      ? exerciseById.get(item.exercise_id)?.alternatives.find((alt) => alt.slug === exercise?.slug)
      : undefined;
    const swapped = replaced
      ? substitutedWeight({
          historyWeightKg: lastSame?.weight_kg ?? null,
          currentWeightKg: plan?.next_weight_kg ?? null,
          weightRatio: link?.weight_ratio ?? null,
          stepKg: stepKg ?? 0,
        })
      : null;
    return {
      weight_kg: swapped
        ? swapped.kind === 'find'
          ? null
          : swapped.weightKg
        : (plan?.next_weight_kg ?? lastSame?.weight_kg ?? null),
      reps: (freshWeight ? null : lastSame?.reps) ?? params?.rep_min ?? 10,
      duration_sec: params?.rep_min ?? 30,
    };
  };

  const hintOf = (index: number): SetHint => {
    const previous = sets[index - 1];
    const planned = plannedOf(index);
    return {
      weight_kg: previous?.weight_kg ?? planned.weight_kg,
      reps: previous?.reps ?? planned.reps,
      duration_sec: previous?.duration_sec ?? planned.duration_sec,
    };
  };

  const plannedWeight = plannedOf(sets.length).weight_kg;

  const save = (values: SetValues) => {
    const done = { ...values, ...(counted ? { rir } : {}) };
    // The set is in the database before the screen moves on; its records are checked before
    // it is saved, so it is not compared with itself.
    const records: SetRecords = mutate((ctx) => {
      const found = recordsOfSet(ctx, entry.exercise.id, done);
      logSet(ctx, entry.exercise.id, {
        planned_weight_kg: loaded ? plannedWeight : null,
        planned_rep_min: params?.rep_min ?? null,
        planned_rep_max: params?.rep_max ?? null,
        ...done,
      });
      return found;
    });
    setRir(null);
    onLogged();
    const text = recordText(records);
    if (text) onRecord(text);
  };

  const range = params ? formatRange(params.rep_min, params.rep_max) : '';
  const planLabel = !params || !counted ? undefined : t('workout.planPrefix', {
    plan: !loaded ? t('workout.planBodyweight', { range })
      : plannedWeight === null ? t('workout.planNoWeight', { range })
        : t('workout.plan', { weight: kg(plannedWeight), range }),
  });

  return (
    <WorkoutExerciseSwipe entry={entry} onRemoved={onRemoved} paired={paired}
      menuContent={
        <>
          {replaced && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('workout.replaced')}
            </ThemedText>
          )}
          {loaded && plannedWeight === null && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('workout.findWeight')}
            </ThemedText>
          )}
          {plan && !replaced && sets.length === 0 && (
            <ThemedText type="small" themeColor="textSecondary">
              {explainPlan(t, locale, plan, units)}
            </ThemedText>
          )}
          {counted && sets.length < entry.plannedSets && (
            <View style={styles.rir} accessibilityLabel={t('workout.rir')}>
              <ThemedText type="small" themeColor="textSecondary">
                RIR
              </ThemedText>
              {RIR_OPTIONS.map((option) => (
                <Chip
                  key={option}
                  label={option === 4 ? t('item.rirMore') : String(option)}
                  selected={rir === option}
                  onPress={() => {
                    haptic('tap');
                    setRir(rir === option ? null : option);
                  }}
                />
              ))}
            </View>
          )}
        </>
      }>
      {(_, openActions) => (
        <ExerciseSets
          entry={entry}
          exercise={exercise}
          weighted={loaded}
          last={last}
          hintOf={hintOf}
          plannedMinutes={params?.rep_min ?? null}
          leading={<ExerciseNumber number={number} current={current} />}
          active={current}
          paired={paired}
          plan={planLabel}
          onOptions={openActions}
          onSave={save}
        />
      )}
    </WorkoutExerciseSwipe>
  );
}

const styles = StyleSheet.create({
  menuButton: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  menuPressed: { opacity: 0.65 },
  menuOverlay: { flex: 1, backgroundColor: Surface.scrim, justifyContent: 'flex-end' },
  actionPanel: { ...CardShadow, width: '100%', maxWidth: 480, maxHeight: '100%', alignSelf: 'center', borderRadius: Radius.modal },
  actionPanelScroll: { flexGrow: 0 },
  actionPanelContent: { padding: Layout.cardPadding, gap: Spacing.sm },
  actionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  actionHeadingText: { flex: 1 },
  muscleGroup: { gap: Spacing.xs },
  muscleHeading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  muscleDot: { width: Spacing.sm, height: Spacing.sm, borderRadius: Radius.control },
  closeButton: { borderRadius: Radius.control },
  secondaryActions: { flexDirection: 'row', gap: Spacing.sm },
  quickActionTarget: { ...CardShadow, borderWidth: 1, borderRadius: Radius.control, gap: Spacing.sm, padding: Spacing.md },
  primaryAction: { flexDirection: 'row', alignItems: 'center' },
  primaryActionLabel: { flex: 1 },
  secondaryAction: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  quickActionIcon: { width: 36, height: 36, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  quickActionPressed: { opacity: 0.72 },
  sessionTimeText: { fontVariant: ['tabular-nums'] },
  fill: { flex: 1 },
  list: { ...ContentLayout.screen, gap: Spacing.lg },
  number: {
    width: 32,
    height: 32,
    borderRadius: Radius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberText: {
    fontFamily: Typeface.semibold,
    fontVariant: ['tabular-nums'],
  },
  rir: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
});
