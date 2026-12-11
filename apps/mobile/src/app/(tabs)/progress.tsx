import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, type ScrollViewInstance, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ScreenGlow } from '@/components/gradients';
import { HeaderStrip } from '@/components/header-strip';
import { type ChartPoint, LineChart } from '@/components/line-chart';
import { ProgressExercisePicker } from '@/components/progress-exercise-picker';
import { type ProgressRecord, ProgressRecords } from '@/components/progress-records';
import { ProgressWorkoutHistory } from '@/components/progress-workout-history';
import { ScreenHeader } from '@/components/screen-header';
import { ScrollEdge } from '@/components/scroll-edge';
import { SwipePage, SwipeViewport, useSwipePager } from '@/components/swipe-pager';
import { ThemedText } from '@/components/themed-text';
import { WeightCard } from '@/components/weight-card';
import { Card, IconPlate, LinkRow, PictureNote, ScreenScroll, Section } from '@/components/ui';
import { Pictures } from '@/constants/pictures';
import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { listActivities } from '@/data/activities';
import { listWeights } from '@/data/body';
import type { DataContext } from '@/data/context';
import {
  cardioProgress,
  exerciseProgress,
  type ExerciseProgressPoint,
  finishedWorkoutCount,
  listWorkoutTotals,
  performedExerciseIds,
  recentWorkoutLinks,
  repetitionProgress,
} from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useWorkoutMountLimit } from '@/hooks/use-workout-mount-limit';
import { useCatalog } from '@/lib/catalog';
import { useLocal } from '@/lib/local';
import { toUnits, useUnits, useWeightFormat } from '@/lib/units';
import { activityName, formatActivity, formatDistance, formatDuration, formatNumber } from '@/lib/format';

const TABS = ['weight', 'exercises', 'history'] as const;
type ProgressTab = (typeof TABS)[number];

export default function ProgressScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [warmNeighbors, setWarmNeighbors] = useState(false);
  const direction = I18nManager.isRTL ? -1 : 1;
  const { page, position, width, gesture, jumpTo, turnTo } = useSwipePager(TABS.indexOf(view === 'history' ? 'history' : 'exercises'), {
    pageCount: TABS.length,
    direction,
    onPageChange: () => { if (view) router.setParams({ view: '' }); },
  });

  useFocusEffect(useCallback(() => {
    if (view === 'history') jumpTo(TABS.indexOf('history'));
  }, [jumpTo, view]));
  useFocusEffect(useCallback(() => {
    if (warmNeighbors) return;
    const timer = setTimeout(() => setWarmNeighbors(true), 240);
    return () => clearTimeout(timer);
  }, [warmNeighbors]));

  return (
    <GestureHandlerRootView style={styles.fill}>
      <View style={[styles.fill, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <ScreenHeader title={t('tabs.progress')}>
          <HeaderStrip tabs={{ count: TABS.length, position }}>
            {TABS.map((tab, index) => {
              const label = t(`progress.${tab}`);
              const selected = index === page;
              return (
                <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={label} aria-selected={selected}
                  onPress={() => turnTo(index)}
                  style={({ pressed }) => [
                    styles.headerTab,
                    { minHeight: Layout.touchTarget * Math.max(1, fontScale) },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold" numberOfLines={1} adjustsFontSizeToFit style={styles.headerTabLabel}>
                    {label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </HeaderStrip>
        </ScreenHeader>
        <ScrollEdge>
          <SwipeViewport gesture={gesture}>
            {TABS.map((tab, index) => (
              <SwipePage key={tab} index={index} active={index === page} position={position} width={width} direction={direction}>
                {(index === page || warmNeighbors) && (
                  <ProgressPage tab={tab} active={index === page} exerciseId={exerciseId} onChoose={setExerciseId}
                    onOpenHistory={() => turnTo(TABS.indexOf('history'))} />
                )}
              </SwipePage>
            ))}
          </SwipeViewport>
        </ScrollEdge>
      </View>
    </GestureHandlerRootView>
  );
}

function ProgressPage({ tab, active, exerciseId, onChoose, onOpenHistory }: {
  tab: ProgressTab;
  active: boolean;
  exerciseId: string | null;
  onChoose: (id: string) => void;
  onOpenHistory: () => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (!active) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [active]);

  return (
    <ScreenScroll tab active={active} scrollRef={scroll}>
      {tab === 'weight' && <Weight active={active} />}
      {tab === 'exercises' && <>
        <Exercises active={active} chosen={exerciseId} onChoose={onChoose} />
        <WorkoutHistoryPreview onOpenHistory={onOpenHistory} />
        <ProgressLinks />
      </>}
      {tab === 'history' && <><ProgressLinks /><History /></>}
    </ScreenScroll>
  );
}

function Weight({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const weights = useLocal(listWeights);
  const weight = useWeightFormat();
  const units = useUnits();

  return (
    <>
      {weights.length > 0 && (
        <LineChart
          active={active}
          points={weights.map((entry) => ({ date: new Date(entry.date + 'T00:00:00'), value: entry.weight_kg }))}
          format={weight}
          axis={t('progress.weightHistory')}
          unit={t(units === 'lb' ? 'units.lb' : 'units.kg', { value: '' }).trim()}
        />
      )}
      <WeightCard />
      {weights.length === 0 && <PictureNote picture={Pictures.stopwatch} text={t('weight.empty')} />}
    </>
  );
}

function Exercises({
  active,
  chosen,
  onChoose,
}: {
  active: boolean;
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const exerciseById = useCatalog((state) => state.exerciseById);
  const ids = useLocal(performedExerciseIds);
  const [open, setOpen] = useState(false);
  const options = ids
    .map((id) => ({ id, name: exerciseById.get(id)?.translations[locale].name ?? t('program.unknownExercise') }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const selected = options.find(({ id }) => id === chosen) ?? options[0];

  if (options.length === 0) {
    return <PictureNote picture={Pictures.dumbbell} text={t('progress.noExercises')} />;
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={selected ? `${t('progress.chooseExercise')}, ${selected.name}` : t('progress.chooseExercise')}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.picker,
          { backgroundColor: theme.backgroundElement, borderColor: theme.separator },
          pressed && styles.pressed,
        ]}>
        <IconPlate icon="barbell-outline" size={40} />
        <View style={styles.pickerText}>
          <ThemedText type="small" themeColor="textSecondary">{t('progress.exerciseLabel')}</ThemedText>
          <ThemedText type="smallBold">{selected?.name ?? t('progress.chooseExercise')}</ThemedText>
        </View>
        <Ionicons name="chevron-down" size={20} color={theme.accent} />
      </Pressable>
      {selected && (
        <ExerciseChart active={active} exerciseId={selected.id} tracking={exerciseById.get(selected.id)?.tracking} />
      )}
      <ProgressExercisePicker
        visible={open}
        options={options}
        selected={selected?.id ?? null}
        onClose={() => setOpen(false)}
        onSelect={onChoose}
      />
    </>
  );
}

type ExerciseMetric = 'e1rm' | 'repetitions' | 'distance' | 'time';

type ExerciseChartPoint = ChartPoint & { sourceSet?: ExerciseProgressPoint['e1rm_set'] };

function bestPoint<Point extends ChartPoint>(points: readonly Point[]) {
  return points.reduce<Point | undefined>((record, point) =>
    !record || point.value >= record.value ? point : record, undefined);
}

function exerciseSeries(ctx: DataContext, id: string, timed: boolean): {
  metric: ExerciseMetric;
  points: ExerciseChartPoint[];
  tonnage?: ChartPoint;
  tenReps?: ChartPoint;
} {
  if (!timed) {
    const weighted = exerciseProgress(ctx, id).filter((entry) => entry.weight_kg > 0);
    if (weighted.length) {
      return {
        metric: 'e1rm',
        points: weighted.map((entry) => ({ date: new Date(entry.date), value: entry.e1rm, sourceSet: entry.e1rm_set })),
        tonnage: bestPoint(weighted.map(({ date, volume_kg }) => ({ date: new Date(date), value: volume_kg }))),
        tenReps: bestPoint(weighted.filter((entry) => entry.ten_rep_weight_kg > 0)
          .map(({ date, ten_rep_weight_kg }) => ({ date: new Date(date), value: ten_rep_weight_kg }))),
      };
    }
    const reps = repetitionProgress(ctx, id);
    if (reps.length) {
      return {
        metric: 'repetitions',
        points: reps.map((entry) => ({ date: new Date(entry.date), value: entry.reps })),
      };
    }
  }

  const efforts = cardioProgress(ctx, id);
  const distances = efforts.filter((entry) => entry.distance_m > 0);
  return distances.length
    ? { metric: 'distance', points: distances.map((entry) => ({ date: new Date(entry.date), value: entry.distance_m })) }
    : {
      metric: 'time',
      points: efforts.filter((entry) => entry.duration_sec > 0)
        .map((entry) => ({ date: new Date(entry.date), value: entry.duration_sec })),
    };
}

function ExerciseChart({ active, exerciseId, tracking }: { active: boolean; exerciseId: string; tracking?: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const weight = useWeightFormat();
  const units = useUnits();
  const timed = tracking === 'distance_time' || tracking === 'time';
  const { metric, points, tonnage, tenReps } = useLocal((ctx) => exerciseSeries(ctx, exerciseId, timed), [exerciseId, timed]);
  const formatters: Record<ExerciseMetric, (value: number) => string> = {
    e1rm: (value) => weight(Math.round(value * 10) / 10),
    repetitions: (value) => formatNumber(Math.round(value), locale),
    distance: (value) => formatDistance(t, locale, value),
    time: (value) => formatDuration(t, Math.round(value)),
  };
  const best = bestPoint(points);
  const label = metric === 'e1rm' ? t('stitch.estimatedMax') : t(`progress.${metric}`);
  const unit = t(units === 'lb' ? 'units.lb' : 'units.kg', { value: '' }).trim();
  const decimals = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const recordWeight = (point: ChartPoint | undefined) => point ? decimals.format(toUnits(point.value, units)) : undefined;
  const sourceSet = best?.sourceSet;
  const records: ProgressRecord[] = metric === 'e1rm' ? [
    { kind: 'best', label, value: recordWeight(best), unit, date: best?.date,
      detail: sourceSet ? t('progress.sourceSet', {
        weight: weight(sourceSet.weight_kg), reps: formatNumber(sourceSet.reps, locale),
      }) : undefined },
    { kind: 'volume', label: t('progress.recordTonnage'), unit, date: tonnage?.date,
      value: tonnage ? formatNumber(Math.round(toUnits(tonnage.value, units)), locale) : undefined },
    { kind: 'repetitions', label: t('progress.recordTenReps'), value: recordWeight(tenReps), unit, date: tenReps?.date },
  ] : best ? [{ kind: 'best', label, value: formatters[metric](best.value), date: best.date }] : [];

  return (
    <>
      <LineChart active={active} points={points} axis={label} format={formatters[metric]}
        unit={metric === 'e1rm' ? unit : undefined} emptyMessage={t('progress.noExerciseData')} />
      {records.length > 0 && <ProgressRecords records={records} />}
    </>
  );
}

function WorkoutHistoryPreview({ onOpenHistory }: { onOpenHistory: () => void }) {
  const { workouts, total } = useLocal((ctx) => ({
    workouts: listWorkoutTotals(ctx, 3),
    total: finishedWorkoutCount(ctx),
  }));
  return workouts.length > 0
    ? <ProgressWorkoutHistory workouts={workouts} total={total} onOpenHistory={onOpenHistory} />
    : null;
}

function ProgressLinks() {
  const { t } = useTranslation();
  const router = useRouter();
  const { latest, programmed } = useLocal(recentWorkoutLinks);
  const programId = programmed?.program_id;
  return (
    <Card>
      <LinkRow icon="calendar" title={t('progress.weekReport')}
        onPress={() => router.push({ pathname: '/report', params: { kind: 'week' } })} />
      {programmed && programId && <LinkRow icon="repeat" title={t('progress.cycleReport')}
        onPress={() => router.push({ pathname: '/report', params: {
          kind: 'cycle', program: programId, cycle: String(programmed.cycle_number),
        } })} />}
      {latest && <LinkRow icon="stats-chart-outline" title={t('stitch.latestSummary')}
        onPress={() => router.push({ pathname: '/workout/summary/[id]', params: { id: latest.id } })} />}
      <LinkRow icon="walk-outline" title={t('activity.newTitle')} onPress={() => router.push('/activity')} />
    </Card>
  );
}

/** Workouts and free activities together, newest first. */
function History() {
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const workouts = useLocal(listWorkoutTotals);
  const weight = useWeightFormat();
  const activities = useLocal(listActivities);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const date = (iso: string) => dateFormat.format(new Date(iso));

  const entries = [
    ...workouts.map((workout) => ({
      key: workout.session.id,
      at: workout.session.started_at,
      title: `${t('progress.workout', { number: workout.number })}, ${workout.dayTitle || t('workout.freeTitle')}`,
      // The date, then what the workout took and gave: time, calories, weight lifted.
      subtitle: [
        date(workout.session.started_at),
        formatDuration(t, Math.max(60, Math.round(workout.durationSec / 60) * 60)),
        workout.kcal !== null ? t('summary.kcalValue', { kcal: formatNumber(workout.kcal, locale) }) : null,
        workout.volumeKg > 0 ? weight(Math.round(workout.volumeKg)) : null,
      ]
        .filter(Boolean)
        .join(' · '),
      open: () =>
        router.push({
          pathname: '/workout/summary/[id]',
          params: { id: workout.session.id },
        }),
    })),
    ...activities.map((activity) => ({
      key: activity.id,
      at: activity.started_at,
      title: activityName(t, activity.activity_type),
      subtitle: `${date(activity.started_at)}, ${formatActivity(t, locale, activity).split(': ').slice(1).join(': ')}`,
      open: () => router.push({ pathname: '/activity', params: { id: activity.id } }),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const visible = useWorkoutMountLimit(entries.length, 7);

  if (entries.length === 0) {
    return <PictureNote picture={Pictures.calendar} text={t('progress.noHistory')} />;
  }
  return (
    <>
      <Section title={t('progress.history')}>
        <Card>
          {entries.slice(0, visible).map((entry) => (
            <LinkRow key={entry.key} icon="calendar-outline" title={entry.title} subtitle={entry.subtitle} onPress={entry.open} />
          ))}
        </Card>
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  headerTab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xs },
  headerTabLabel: { ...Typography.caption, maxWidth: '100%' },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.control,
    minHeight: 64,
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  pickerText: { flex: 1, gap: Spacing.xs },
  pressed: { opacity: 0.7 },
});
