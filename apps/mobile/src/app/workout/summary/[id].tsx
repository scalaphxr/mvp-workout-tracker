import Slider from '@react-native-community/slider';
import { hasFeature, setsByMuscleGroup } from '@mvp/domain';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/app-icon';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ScreenHeader } from '@/components/screen-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ConfirmButton, Group, LinkRow, Panel, Screen, ScreenActions, TextField } from '@/components/ui';
import { ContentLayout, Layout, Radius, safeBottomPadding, Spacing, Typography } from '@/constants/theme';
import { deleteWorkout, updateWorkoutDetails } from '@/data/history';
import { getProgramTree } from '@/data/programs';
import {
  resolveIncrease,
  resolveReduction,
  saveSessionAsProgram,
  sessionSummary,
  startDeload,
} from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { formatDistance, formatDuration, formatNumber } from '@/lib/format';
import { itemDefaults } from '@/lib/item-defaults';
import { mutate, useActiveProgram, useLocal } from '@/lib/local';
import { syncNow } from '@/lib/sync';
import { useUnits, useWeightFormat } from '@/lib/units';
import { explainPlan } from '@/lib/workout';
import { formatJournalDuration, loggedSetMeasurements, workoutDetailMode, workoutElapsedClock, workoutJournalTitle } from '@/lib/workout-journal';

/** What a workout came to: volume, records, and the plan for next time with its reasons. */
export default function WorkoutSummaryScreen() {
  const { id, justFinished } = useLocalSearchParams<{ id: string; justFinished?: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { exerciseById, muscleByCode } = useCatalog();
  const units = useUnits();
  const kg = useWeightFormat();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const summary = useLocal((ctx) => sessionSummary(ctx, id), [id]);
  const programIdForSummary = summary?.session.program_id;
  const dayIdForSummary = summary?.session.program_day_id;
  const titles = useLocal((ctx) => {
    const tree = programIdForSummary ? getProgramTree(ctx, programIdForSummary) : null;
    return { day: tree?.days.find((day) => day.id === dayIdForSummary)?.title ?? '', program: tree?.program.title ?? '' };
  }, [programIdForSummary, dayIdForSummary]);
  const [deloadAccepted, setDeloadAccepted] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editor, setEditor] = useState<'note' | 'program' | null>(null);

  if (!summary) {
    return <EmptyState title={t('workout.notFoundTitle')} text={t('workout.notFoundText')} />;
  }
  const { session } = summary;
  const { program_id: programId } = session;
  const finished = session.status === 'finished';
  const mode = workoutDetailMode(session.status, justFinished);
  const { title, program } = workoutJournalTitle(titles.day, titles.program,
    t(programId ? 'workoutHistoryJournal.workoutTitle' : 'workout.freeTitle'));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(session.started_at));
  const exerciseNumber = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 });
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const canSaveProgram = summary.exercises.some(({ exercise, sets }) => exerciseById.has(exercise.exercise_id) && sets.length > 0);
  const name = (exerciseId: string) =>
    exerciseById.get(exerciseId)?.translations[locale].name ?? t('program.unknownExercise');
  /** Answers of the user change rows that have to reach the server too. */
  const change = (write: Parameters<typeof mutate>[0]) => {
    mutate(write);
    void syncNow();
  };

  const records = summary.exercises.flatMap(({ exercise, records: found, cardioRecords }) => [
    ...found.map((record) => {
      const params = { name: name(exercise.exercise_id), weight: kg(record.weight_kg), reps: record.reps };
      return record.kind === 'weight'
        ? t('summary.recordWeight', params)
        : record.kind === 'reps_at_weight'
          ? t('summary.recordReps', params)
          : t('summary.recordE1rm', params);
    }),
    ...cardioRecords.map((record) =>
      record.kind === 'distance'
        ? t('summary.recordDistance', {
            name: name(exercise.exercise_id),
            distance: formatDistance(t, locale, record.value),
          })
        : t('summary.recordDuration', {
            name: name(exercise.exercise_id),
            duration: formatDuration(t, record.value),
          }),
    ),
  ]);
  const logged = summary.exercises.filter(({ sets }) => sets.length > 0);
  const planned = summary.exercises.filter((entry) => entry.plan !== null);
  const muscles = setsByMuscleGroup(
    summary.exercises.flatMap(({ exercise, sets }) => {
      const known = exerciseById.get(exercise.exercise_id);
      const work = sets.filter((set) => !set.is_warmup).length;
      return known ? [{ exercise: known, sets: work }] : [];
    }),
  );
  const footer = mode === 'celebration' ? (
    <View style={{ paddingLeft: insets.left + Layout.gutter, paddingRight: insets.right + Layout.gutter,
      paddingBottom: safeBottomPadding(insets.bottom, Spacing.lg) }}>
      <View style={ContentLayout.frame}>
        <Button title={t('stitch.done')} onPress={() => router.dismissTo('/')} />
      </View>
    </View>
  ) : undefined;
  const forward = I18nManager.isRTL ? 'chevron-back' : 'chevron-forward';

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen footer={footer}>
      <View style={[styles.toolbar, { borderColor: theme.separator }]}>
        <Pressable accessibilityRole="button" onPress={back}
          style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
          <AppIcon aria-hidden name={I18nManager.isRTL ? 'arrow-forward' : 'arrow-back'} size={19} color={theme.accent} />
          <ThemedText type="smallBold" themeColor="accent" style={styles.toolText}>{t('workoutHistoryJournal.back')}</ThemedText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: actionsOpen }}
          onPress={() => setActionsOpen((open) => !open)} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
          <ThemedText type="smallBold" themeColor="accent" style={styles.toolText}>{t('summary.actions')}</ThemedText>
          <AppIcon aria-hidden name={actionsOpen ? 'chevron-up' : 'chevron-down'} size={16} color={theme.accent} />
        </Pressable>
      </View>
      {actionsOpen && (
        <Panel>
          <LinkRow icon="share-social-outline" title={t('report.share')} onPress={() => {
            setActionsOpen(false);
            router.push({ pathname: '/report', params: { kind: 'session', id: session.id } });
          }} />
          {finished && <>
            <LinkRow icon="create-outline" title={t(session.notes ? 'stitch.editWorkoutNote' : 'stitch.addWorkoutNote')}
              onPress={() => { setActionsOpen(false); setEditor('note'); }} />
            {canSaveProgram && <LinkRow icon="list-outline" title={t('summary.saveTitle')}
              onPress={() => { setActionsOpen(false); setEditor('program'); }} />}
            <ConfirmButton title={t('summary.deleteWorkout')} confirmIcon="trash-outline" onConfirm={() => {
              change((ctx) => deleteWorkout(ctx, session.id));
              back();
            }} />
          </>}
        </Panel>
      )}

      <View style={styles.masthead}>
        <ThemedText type="smallBold" themeColor="textSecondary">{date}</ThemedText>
        <ThemedText type="heading" accessibilityRole="header" style={styles.reportTitle}>{title}</ThemedText>
        {!!program && <ThemedText themeColor="textSecondary">{program}</ThemedText>}
        {mode !== 'recorded' && (
          <ThemedText type="smallBold" themeColor={mode === 'celebration' ? 'accent' : 'textSecondary'}>
            {t(mode === 'celebration' ? 'stitch.sessionCompleted' : `workoutHistoryJournal.${mode}`)}
          </ThemedText>
        )}
      </View>
      <View style={styles.performance}>
        <View style={[styles.totals, { backgroundColor: theme.actionEnd }]}>
          <Total label={t('summary.duration')} value={session.finished_at ? workoutElapsedClock(summary.durationSec) : '—'}
            valueLabel={session.finished_at ? formatJournalDuration(t, summary.durationSec) : undefined} />
          <Total label={t('tabs.exercises')} value={formatNumber(summary.exerciseCount, locale)} />
          {summary.volumeKg > 0 && <Total label={t('summary.volume')} value={kg(summary.volumeKg)} />}
        </View>
        {finished && summary.kcal !== null && <ThemedText type="small" themeColor="textSecondary">
          {`${t('summary.kcal')} · ${t('summary.kcalValue', { kcal: formatNumber(summary.kcal, locale) })}`}
        </ThemedText>}
      </View>

      <Group title={t('workoutHistoryJournal.loggedSets')}>
        {logged.length === 0 && <ThemedText themeColor="textSecondary">{t('workoutHistoryJournal.noLoggedSets')}</ThemedText>}
        {logged.map(({ exercise, sets }, index) => {
          const exerciseName = name(exercise.exercise_id);
          const sequence = exerciseNumber.format(index + 1);
          const tracking = exerciseById.get(exercise.exercise_id)?.tracking;
          const rows = sets.map((set) => ({ set, ...loggedSetMeasurements(t, locale, kg, set, tracking) }));
          const fields = rows[0]?.fields ?? [];
          const compact = width >= 320 && fontScale <= 1.2 && fields.length > 0 && fields.length <= 2 &&
            rows.every((row) => row.fields.length === fields.length && row.fields.every((f, i) => f.key === fields[i]?.key));
          return (
            <View key={exercise.id} style={[styles.exercise, { borderColor: theme.separator }]}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${sequence}. ${exerciseName}`}
                onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: exercise.exercise_id } })}
                style={({ pressed }) => [styles.exerciseHeading, pressed && styles.pressed]}>
                <ThemedText type="heading" themeColor="accent" style={styles.exerciseNumber}>{sequence}.</ThemedText>
                <ThemedText type="heading" style={styles.exerciseTitle}>{exerciseName}</ThemedText>
                <AppIcon aria-hidden name={forward} size={16} color={theme.textSecondary} />
              </Pressable>
              {compact && <View aria-hidden style={[styles.loggedSet, styles.columnHead, { borderColor: theme.separator }]}>
                <View style={styles.setLabel} />
                <View style={styles.setData}>
                  <View style={styles.measurements}>
                    {fields.map(({ key, label }) => <ThemedText key={key} type="small" themeColor="textSecondary"
                      style={styles.measurement}>{label}</ThemedText>)}
                  </View>
                </View>
              </View>}
              {rows.map(({ set, fields, extra }) => {
                return (
                  <View key={set.id} style={[styles.loggedSet, { borderColor: theme.separator },
                    set.is_warmup && { backgroundColor: theme.accentSoft }]}>
                    <ThemedText type="smallBold" themeColor={set.is_warmup ? 'text' : 'textSecondary'} style={styles.setLabel}>
                      {t(set.is_warmup ? 'workoutHistoryJournal.warmupSet' : 'workoutHistoryJournal.set', {
                        number: formatNumber(set.set_number, locale),
                      })}
                    </ThemedText>
                    <View style={styles.setData}>
                      {fields.length > 0 && <View style={styles.measurements}>
                        {fields.map(({ key, label, value }) => <View key={key} style={styles.measurement}
                          accessible accessibilityLabel={`${label}: ${value}`}>
                          <ThemedText style={styles.setValue}>{value}</ThemedText>
                          {!compact && <ThemedText type="small" themeColor="textSecondary">{label}</ThemedText>}
                        </View>)}
                      </View>}
                      {!!extra && <ThemedText type="small" themeColor="textSecondary">{extra}</ThemedText>}
                      {fields.length === 0 && !extra && <ThemedText type="small" themeColor="textSecondary">
                        {t('workoutHistoryJournal.noSetMeasurements')}
                      </ThemedText>}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}
      </Group>

      {finished && summary.kcal === null && <ThemedText type="small" themeColor="textSecondary">
        {`${t('summary.kcal')} · ${t('summary.kcalNoWeight')}`}
      </ThemedText>}
      {!!session.notes && (
        <View style={[styles.reportNote, { borderColor: theme.separator }]}>
          <ThemedText type="smallBold" accessibilityRole="header">{t('stitch.workoutNote')}</ThemedText>
          <ThemedText>{session.notes}</ThemedText>
        </View>
      )}
      {finished && (
        <View style={[styles.reportNote, { borderColor: theme.separator }]}>
          <View style={styles.wellbeingTitle}>
            <ThemedText type="smallBold" style={styles.wellbeingLabel}>{t('stitch.wellbeing')}</ThemedText>
            <ThemedText type="smallBold" themeColor="accent">{session.wellbeing ?? '—'}</ThemedText>
          </View>
          <Slider accessibilityLabel={t('stitch.wellbeing')} minimumValue={1} maximumValue={5} step={1}
            value={session.wellbeing ?? 3} minimumTrackTintColor={theme.accent}
            maximumTrackTintColor={theme.backgroundSelected} thumbTintColor={theme.accent}
            onSlidingComplete={(wellbeing) => change((ctx) => updateWorkoutDetails(ctx, session.id, { wellbeing }))}
            style={styles.slider} />
        </View>
      )}

      {muscles.length > 0 && (
        <Group title={t('summary.muscles')}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <View style={styles.muscleTrack} aria-hidden>
              {muscles.map((group, index) => (
                <View key={group.category} style={{
                  flex: group.sets,
                  backgroundColor: [theme.accent, theme.activityInk, theme.highlight][index % 3],
                }} />
              ))}
            </View>
            {muscles.map((group) => {
              const detail = group.muscles.filter((muscle) => muscle.code !== group.category);
              return (
                <View key={group.category} style={styles.muscleRow}>
                  <View style={styles.muscleText}>
                    <ThemedText type="smallBold">{t(`muscleCategories.${group.category}`)}</ThemedText>
                    {detail.length > 0 && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {detail
                          .map((muscle) => `${muscleByCode.get(muscle.code)?.name[locale] ?? muscle.code} ${muscle.sets}`)
                          .join(' · ')}
                      </ThemedText>
                    )}
                  </View>
                  <ThemedText style={styles.muscleSets}>{t('summary.sets', { count: group.sets })}</ThemedText>
                </View>
              );
            })}
          </ThemedView>
        </Group>
      )}

      {finished && records.length > 0 && (
        <View style={[styles.reportNote, { borderColor: theme.separator }]}>
          <View style={styles.recordsHeader}>
            <AppIcon aria-hidden name="trophy-outline" size={28} color={theme.highlight} />
            <View style={styles.recordsHeading}>
              <ThemedText type="section">{t('summary.records')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('summary.recordsCount', { count: records.length })}
              </ThemedText>
            </View>
          </View>
          {records.map((record) => (
            <View key={record} style={styles.record}>
              <View style={[styles.recordDot, { backgroundColor: theme.highlight }]} />
              <ThemedText style={styles.recordText}>{record}</ThemedText>
            </View>
          ))}
        </View>
      )}

      {finished && planned.length > 0 && (
        <Group title={t('summary.next')}>
          {planned.map(({ exercise, plan }) => {
            if (!plan) return null;
            const offer = plan.reason_code === 'reduce_offer' ? plan.reason_params.reduced_weight_kg : undefined;
            const raise = plan.reason_code === 'increase_offer' ? plan.reason_params.increased_weight_kg : undefined;
            return (
              <ThemedView key={exercise.id} type="backgroundElement" style={styles.card}>
                <ThemedText type="smallBold">{name(exercise.exercise_id)}</ThemedText>
                <ThemedText style={styles.next}>
                  {plan.next_weight_kg !== null
                    ? t('summary.nextWeight', { weight: kg(plan.next_weight_kg), reps: plan.next_target_reps })
                    : t('summary.nextReps', { reps: plan.next_target_reps })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {explainPlan(t, locale, plan, units)}
                </ThemedText>
                {offer !== undefined && plan.next_weight_kg !== null && (
                  <View style={styles.choice}>
                    <Button
                      title={t('summary.reduceYes', { weight: kg(offer) })}
                      onPress={() => change((ctx) => resolveReduction(ctx, plan.program_item_id, true))}
                    />
                    <Button
                      variant="secondary"
                      title={t('summary.reduceNo', { weight: kg(plan.next_weight_kg) })}
                      onPress={() => change((ctx) => resolveReduction(ctx, plan.program_item_id, false))}
                    />
                  </View>
                )}
                {raise !== undefined && plan.next_weight_kg !== null && (
                  <View style={styles.choice}>
                    <Button
                      title={t('summary.increaseYes', { weight: kg(raise) })}
                      onPress={() => change((ctx) => resolveIncrease(ctx, plan.program_item_id, true))}
                    />
                    <Button
                      variant="secondary"
                      title={t('summary.reduceNo', { weight: kg(plan.next_weight_kg) })}
                      onPress={() => change((ctx) => resolveIncrease(ctx, plan.program_item_id, false))}
                    />
                  </View>
                )}
              </ThemedView>
            );
          })}
        </Group>
      )}

      {finished && summary.offerDeload && programId !== null && hasFeature(null, 'deload') && (
        <Group title={t('summary.deloadTitle')}>
          <ThemedText>{t('summary.deloadText')}</ThemedText>
          <Button
            variant="secondary"
            title={t('summary.deloadYes')}
            onPress={() => {
              change((ctx) => startDeload(ctx, programId));
              setDeloadAccepted(true);
            }}
          />
        </Group>
      )}
      {deloadAccepted && <ThemedText themeColor="textSecondary">{t('summary.deloadAccepted')}</ThemedText>}

      {editor && (
        <Modal presentationStyle="formSheet" animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => setEditor(null)}>
          <SafeAreaView edges={['top']} style={[styles.editorScreen, { backgroundColor: theme.background }]}>
            <ScreenHeader title={t(editor === 'program' ? 'summary.saveTitle' : 'stitch.workoutNote')}
              safeTop={false} topSpacing={Spacing.lg} backInTitle onBack={() => setEditor(null)} />
            <Screen footer={<ScreenActions>
              <Button compact variant="secondary" title={t('common.cancel')} onPress={() => setEditor(null)} />
            </ScreenActions>}>
              {editor === 'program' ? <SaveAsProgram sessionId={session.id} startedAt={session.started_at}
                onOpen={() => setEditor(null)} /> : <NoteEditor initial={session.notes} onSave={(notes) => {
                  change((ctx) => updateWorkoutDetails(ctx, session.id, { notes }));
                  setEditor(null);
                }} />}
            </Screen>
          </SafeAreaView>
        </Modal>
      )}
      </Screen>
    </SafeAreaView>
  );
}

function NoteEditor({ initial, onSave }: Readonly<{ initial: string; onSave: (notes: string) => void }>) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState(initial);
  return (
    <Panel>
      <TextField label={t('stitch.workoutNote')} value={notes} onChangeText={setNotes}
        maxLength={2000} multiline autoFocus style={styles.noteInput} />
      <Button title={t('stitch.saveWorkoutNote')} disabled={notes.trim() === initial} onPress={() => onSave(notes.trim())} />
    </Panel>
  );
}

/** The offer to turn a workout without a program into a program of one day. */
function SaveAsProgram({ sessionId, startedAt, onOpen }: { sessionId: string; startedAt: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { exerciseById } = useCatalog();
  const [title, setTitle] = useState(() =>
    t('summary.saveDefaultName', {
      date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(
        new Date(startedAt),
      ),
    }),
  );
  const [savedId, setSavedId] = useState<string | null>(null);

  const save = () => {
    const program = mutate((ctx) =>
      saveSessionAsProgram(ctx, sessionId, {
        title: title.trim(),
        dayTitle: t('programs.dayTitle', { number: 1 }),
        allowPlanned: true,
        params: (exerciseId) => {
          const exercise = exerciseById.get(exerciseId);
          return exercise ? itemDefaults(exercise, null) : null;
        },
      }),
    );
    if (!program) return;
    const active = useActiveProgram.getState();
    if (active.id === null) active.set(program.id);
    setSavedId(program.id);
    void syncNow();
  };

  if (savedId) {
    return (
      <Group title={t('summary.saved')}>
        <Button
          variant="secondary"
          title={t('summary.openProgram')}
          onPress={() => {
            onOpen();
            router.push({ pathname: '/program/[id]', params: { id: savedId } });
          }}
        />
      </Group>
    );
  }
  return (
    <Group>
      <TextField label={t('summary.saveName')} value={title} maxLength={120} onChangeText={setTitle} />
      <Button title={t('summary.save')} disabled={title.trim() === ''} onPress={save} />
    </Group>
  );
}

function Total({ label, value, valueLabel }: { label: string; value: string; valueLabel?: string }) {
  return (
    <View style={styles.total}>
      <ThemedText type="small" themeColor="onAction">
        {label}
      </ThemedText>
      <ThemedText type="metric" themeColor="onAction" style={styles.totalValue} accessibilityLabel={valueLabel}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth },
  tool: { minHeight: Layout.touchTarget, minWidth: Layout.touchTarget, flexDirection: 'row', alignItems: 'center',
    flexShrink: 1, gap: Spacing.xs, paddingVertical: Spacing.xs },
  toolText: { flexShrink: 1 },
  pressed: { opacity: 0.65 },
  masthead: { gap: Spacing.xs },
  reportTitle: { fontSize: 32, lineHeight: 39 },
  reportNote: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm, gap: Spacing.sm },
  wellbeingTitle: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm },
  wellbeingLabel: { flex: 1 },
  slider: { minHeight: 44, width: '100%' },
  editorScreen: { flex: 1 },
  noteInput: { minHeight: 120, paddingVertical: Spacing.sm, textAlignVertical: 'top' },
  performance: { gap: Spacing.xs },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md, padding: Spacing.lg, borderRadius: Radius.control },
  total: { flexGrow: 1, flexBasis: 96, gap: Spacing.xs },
  totalValue: { ...Typography.heading, fontVariant: ['tabular-nums'] },
  exercise: { borderTopWidth: StyleSheet.hairlineWidth },
  exerciseHeading: { minHeight: Layout.controlHeight, flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm,
    paddingVertical: Spacing.sm },
  exerciseNumber: { fontVariant: ['tabular-nums'] },
  exerciseTitle: { flex: 1, minWidth: 0 },
  loggedSet: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.sm, rowGap: Spacing.xs,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.xs, borderTopWidth: StyleSheet.hairlineWidth },
  columnHead: { paddingVertical: Spacing.xs },
  setLabel: { flexBasis: 80, flexGrow: 0 },
  setData: { flexBasis: 145, flexGrow: 1, minWidth: 0, gap: Spacing.xs },
  measurements: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  measurement: { flexBasis: 60, flexGrow: 1 },
  setValue: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  recordsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  recordsHeading: {
    flex: 1,
  },
  record: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  recordDot: {
    width: 8,
    height: 8,
    borderRadius: Radius.control,
    marginTop: Spacing.sm,
  },
  recordText: {
    flex: 1,
  },
  muscleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  muscleTrack: { height: Spacing.sm, flexDirection: 'row', overflow: 'hidden', borderRadius: Radius.card },
  muscleText: {
    flex: 1,
  },
  muscleSets: {
    fontWeight: 700,
  },
  card: {
    ...ContentLayout.card,
    gap: Spacing.xs,
  },
  next: {
    ...Typography.heading,
    fontWeight: 700,
  },
  choice: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
});
