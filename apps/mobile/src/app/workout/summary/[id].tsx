import Slider from '@react-native-community/slider';
import { hasFeature, setsByMuscleGroup } from '@mvp/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardLabel, ConfirmButton, Group, LinkRow, Panel, Screen, ScreenActions, TextField } from '@/components/ui';
import { Pictures } from '@/constants/pictures';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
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
import { formatCardio, formatDistance, formatDuration, formatNumber } from '@/lib/format';
import { itemDefaults } from '@/lib/item-defaults';
import { mutate, useActiveProgram, useLocal } from '@/lib/local';
import { syncNow } from '@/lib/sync';
import { useUnits, useWeightFormat } from '@/lib/units';
import { explainPlan } from '@/lib/workout';

/** What a workout came to: volume, records, and the plan for next time with its reasons. */
export default function WorkoutSummaryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const router = useRouter();
  const { exerciseById, muscleByCode } = useCatalog();
  const units = useUnits();
  const kg = useWeightFormat();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const summary = useLocal((ctx) => sessionSummary(ctx, id), [id]);
  const programIdForSummary = summary?.session.program_id;
  const dayIdForSummary = summary?.session.program_day_id;
  const title = useLocal((ctx) => {
    const tree = programIdForSummary ? getProgramTree(ctx, programIdForSummary) : null;
    return tree?.days.find((day) => day.id === dayIdForSummary)?.title ?? tree?.program.title;
  }, [programIdForSummary, dayIdForSummary]);
  const [deloadAccepted, setDeloadAccepted] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editor, setEditor] = useState<'note' | 'program' | null>(null);
  const [footerHeight, setFooterHeight] = useState(0);

  if (!summary) {
    return <EmptyState title={t('workout.notFoundTitle')} text={t('workout.notFoundText')} />;
  }
  const { session } = summary;
  const { program_id: programId } = session;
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
  const planned = summary.exercises.filter((entry) => entry.plan !== null);
  const muscles = setsByMuscleGroup(
    summary.exercises.flatMap(({ exercise, sets }) => {
      const known = exerciseById.get(exercise.exercise_id);
      const work = sets.filter((set) => !set.is_warmup).length;
      return known ? [{ exercise: known, sets: work }] : [];
    }),
  );
  // Cardio has no plan for next time: what was done is what there is to show.
  const cardio = summary.exercises.filter(
    ({ exercise, sets }) =>
      sets.length > 0 && exerciseById.get(exercise.exercise_id)?.tracking === 'distance_time',
  );

  const footer = (
    <View
      pointerEvents="box-none"
      onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}
      style={[
        styles.footer,
        {
          paddingLeft: Math.max(insets.left, Spacing.three),
          paddingRight: Math.max(insets.right, Spacing.three),
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}>
      <View pointerEvents="box-none" style={styles.footerContent}>
        {actionsOpen && (
          <ScrollView style={styles.actions} keyboardShouldPersistTaps="handled">
            <Card>
              <LinkRow
                icon="share-social-outline"
                title={t('report.share')}
                onPress={() => {
                  setActionsOpen(false);
                  router.push({ pathname: '/report', params: { kind: 'session', id: session.id } });
                }}
              />
              {session.status === 'finished' && (
                <>
                  <LinkRow icon="create-outline" title={t(session.notes ? 'stitch.editWorkoutNote' : 'stitch.addWorkoutNote')}
                    onPress={() => { setActionsOpen(false); setEditor('note'); }} />
                  {canSaveProgram && <LinkRow icon="list-outline" title={t('summary.saveTitle')}
                    onPress={() => { setActionsOpen(false); setEditor('program'); }} />}
                  <ConfirmButton
                    title={t('summary.deleteWorkout')}
                    onConfirm={() => {
                      change((ctx) => deleteWorkout(ctx, session.id));
                      if (router.canGoBack()) router.back();
                      else router.replace('/');
                    }}
                  />
                </>
              )}
            </Card>
          </ScrollView>
        )}
        <View pointerEvents="box-none" style={styles.controls}>
          <Button
            compact
            title={t('summary.actions')}
            aria-expanded={actionsOpen}
            onPress={() => setActionsOpen((open) => !open)}
          />
          <View style={styles.mainAction}>
            <Button compact title={t('stitch.done')} onPress={() => router.dismissTo('/')} />
          </View>
        </View>
        {session.status === 'finished' && (
          <View style={[styles.wellbeing, { backgroundColor: theme.backgroundElement }]}>
            <View style={styles.wellbeingTitle}>
              <ThemedText type="small" style={styles.wellbeingLabel}>{t('stitch.wellbeing')}</ThemedText>
              <ThemedText type="smallBold" themeColor="accent">{session.wellbeing ?? '—'}</ThemedText>
            </View>
            <Slider accessibilityLabel={t('stitch.wellbeing')} minimumValue={1} maximumValue={5} step={1}
              value={session.wellbeing ?? 3} minimumTrackTintColor={theme.accent}
              maximumTrackTintColor={theme.backgroundSelected} thumbTintColor={theme.accent}
              onSlidingComplete={(wellbeing) => change((ctx) => updateWorkoutDetails(ctx, session.id, { wellbeing }))}
              style={styles.slider} />
          </View>
        )}
      </View>
    </View>
  );

  return (
    <Screen footer={footer}>
      <Panel>
        <CardLabel icon="checkmark-circle-outline" title={t('stitch.sessionCompleted')} color={theme.accent} />
        <ThemedText type="largeTitle" accessibilityRole="header">{t('stitch.wellDone')}</ThemedText>
        <ThemedText themeColor="textSecondary">{title ?? t('workout.freeTitle')}</ThemedText>
      </Panel>
      {!!session.notes && <Panel title={t('stitch.workoutNote')}><ThemedText>{session.notes}</ThemedText></Panel>}

      <View style={styles.totals}>
        {/* A workout of cardio alone has no volume to speak of. */}
        {summary.volumeKg > 0 && (
          <Total label={t('summary.volume')} value={kg(Math.round(summary.volumeKg))} />
        )}
        <Total label={t('summary.duration')} value={formatDuration(t, summary.durationSec)} />
        <Total
          label={t('summary.kcal')}
          value={summary.kcal !== null ? t('summary.kcalValue', { kcal: formatNumber(summary.kcal, locale) }) : '—'}
          note={summary.kcal === null ? t('summary.kcalNoWeight') : undefined}
        />
      </View>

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

      {records.length > 0 && (
        <View style={[styles.records, { backgroundColor: theme.highlightSoft }]}>
          <View style={styles.recordsHeader}>
            <Image source={Pictures.trophy} style={styles.trophy} accessibilityIgnoresInvertColors />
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

      {summary.exercises.some(({ sets }) => sets.length > 0) && (
        <Panel title={t('tabs.exercises')}>
          {summary.exercises.filter(({ sets }) => sets.length > 0).map(({ exercise, sets }) => (
            <LinkRow key={exercise.id} icon="barbell-outline" title={name(exercise.exercise_id)}
              subtitle={t('summary.sets', { count: sets.length })}
              onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: exercise.exercise_id } })} />
          ))}
        </Panel>
      )}

      {cardio.length > 0 && (
        <Group title={t('summary.cardio')}>
          {cardio.map(({ exercise, sets }) => (
            <ThemedView key={exercise.id} type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">{name(exercise.exercise_id)}</ThemedText>
              {sets.map((set) => (
                <ThemedText key={set.id}>{formatCardio(t, locale, set)}</ThemedText>
              ))}
            </ThemedView>
          ))}
        </Group>
      )}

      {planned.length > 0 && (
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

      {summary.offerDeload && programId !== null && hasFeature(null, 'deload') && (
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

      <View style={{ height: footerHeight }} />
      {editor && (
        <Modal presentationStyle="formSheet" animationType="slide" onRequestClose={() => setEditor(null)}>
          <SafeAreaView edges={['top']} style={[styles.editorScreen, { backgroundColor: theme.background }]}>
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
  );
}

function NoteEditor({ initial, onSave }: Readonly<{ initial: string; onSave: (notes: string) => void }>) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState(initial);
  return (
    <Panel title={t('stitch.workoutNote')}>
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
    <Group title={t('summary.saveTitle')}>
      <TextField label={t('summary.saveName')} value={title} maxLength={120} onChangeText={setTitle} />
      <Button title={t('summary.save')} disabled={title.trim() === ''} onPress={save} />
    </Group>
  );
}

/** One of the totals; the `large` one, the volume, takes a row of its own. */
function Total({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.total}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="metric" themeColor="highlight" style={styles.totalValue}>
        {value}
      </ThemedText>
      {note && (
        <ThemedText type="small" themeColor="textSecondary">
          {note}
        </ThemedText>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 1,
    maxHeight: '60%',
    paddingTop: Spacing.two,
  },
  footerContent: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
    flexShrink: 1,
    gap: Spacing.two,
  },
  actions: { flexGrow: 0, flexShrink: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  mainAction: { flex: 1 },
  wellbeing: { paddingHorizontal: Spacing.three, paddingTop: Spacing.one, borderRadius: Radius.field },
  wellbeingTitle: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  wellbeingLabel: { flex: 1 },
  slider: { minHeight: 44, width: '100%' },
  editorScreen: { flex: 1 },
  noteInput: { minHeight: 120, paddingVertical: Spacing.two, textAlignVertical: 'top' },
  totals: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  total: {
    flexGrow: 1,
    flexBasis: 86,
    padding: Spacing.two,
    borderRadius: Radius.field,
  },
  totalValue: {
    fontSize: 24,
    lineHeight: 30,
  },
  records: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.card,
  },
  recordsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  trophy: {
    width: 72,
    height: 72,
  },
  recordsHeading: {
    flex: 1,
  },
  record: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  recordDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 8,
  },
  recordText: {
    flex: 1,
  },
  muscleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  muscleTrack: { height: Spacing.two, flexDirection: 'row', overflow: 'hidden', borderRadius: Radius.pill },
  muscleText: {
    flex: 1,
  },
  muscleSets: {
    fontWeight: 700,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Radius.card,
    gap: Spacing.one,
  },
  next: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: 700,
  },
  choice: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
});
