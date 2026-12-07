import { hasFeature, setsByMuscleGroup, shiftDate } from '@mvp/domain';
import { setStringAsync } from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { shareAsync } from 'expo-sharing';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Share, StyleSheet, View, type ViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { IconPlate, Panel, Screen } from '@/components/ui';
import { Colors, ContentLayout, Spacing, Typography } from '@/constants/theme';
import { activitiesSince } from '@/data/activities';
import { listWeights } from '@/data/body';
import { getWorkout, workoutsOfCycle, workoutsSince } from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { useCatalog } from '@/lib/catalog';
import { formatDuration, toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { useUnits, useWeightFormat } from '@/lib/units';
import { buildReport, type ReportKind } from '@/lib/report';

/**
 * A report in one tap: for a workout, a round of a program or a week. It is shown as the text
 * that goes to a messenger and as a card that goes out as a picture.
 */
export default function ReportScreen() {
  const params = useLocalSearchParams<{ kind: string; id?: string; program?: string; cycle?: string }>();
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const { exerciseById } = useCatalog();
  const card = useRef<ViewInstance>(null);
  const [copied, setCopied] = useState(false);
  const [action, setAction] = useState<'share' | 'copy' | 'image' | null>(null);
  const [failed, setFailed] = useState(false);

  const today = toLocalDate(new Date());
  const report = useLocal((ctx): ReportKind | null => {
    if (params.kind === 'session') {
      const workout = params.id ? getWorkout(ctx, params.id) : null;
      return workout && { kind: 'session', workout };
    }
    if (params.kind === 'cycle' && params.program) {
      const workouts = workoutsOfCycle(ctx, params.program, Number(params.cycle ?? 1));
      return {
        kind: 'cycle',
        workouts,
        cycle: Number(params.cycle ?? 1),
        program: workouts[0]?.programTitle ?? '',
      };
    }
    // A week is the last 7 calendar days, today included.
    const since = new Date(`${shiftDate(today, -6)}T00:00:00`).toISOString();
    return {
      kind: 'week',
      workouts: workoutsSince(ctx, since),
      activities: activitiesSince(ctx, since),
      today,
    };
  }, [params.kind, params.id, params.program, params.cycle, today]);
  const weights = useLocal(listWeights);
  const units = useUnits();
  const weightFormat = useWeightFormat();

  if (!report) return <Screen>{<ThemedText>{t('report.empty')}</ThemedText>}</Screen>;
  const text = buildReport(
    {
      t,
      locale,
      weights,
      units,
      nameOf: (id) => exerciseById.get(id)?.translations[locale].name ?? t('program.unknownExercise'),
      exerciseOf: (id) => exerciseById.get(id),
    },
    report,
  );
  const [title, ...lines] = text.split('\n');
  const workouts = report.kind === 'session' ? [report.workout] : report.workouts;
  const totalVolume = workouts.reduce((acc, workout) => acc + workout.volumeKg, 0);
  const totalDuration = workouts.reduce((acc, workout) => acc + workout.durationSec, 0);
  const muscleGroups = setsByMuscleGroup(workouts.flatMap((workout) => workout.exercises.flatMap(({ exercise, sets }) => {
    const entry = exerciseById.get(exercise.exercise_id);
    return entry ? [{ exercise: entry, sets: sets.filter((set) => !set.is_warmup).length }] : [];
  })));

  const shareImage = async () => {
    const uri = await captureRef(card, { format: 'png', quality: 1 });
    await shareAsync(uri, { mimeType: 'image/png' });
  };
  const handleAction = async (name: NonNullable<typeof action>, task: () => Promise<unknown>) => {
    setAction(name);
    setFailed(false);
    try {
      await task();
    } catch {
      setFailed(true);
    } finally {
      setAction(null);
    }
  };

  return (
    <Screen>
      <Panel title={title}>
        <View style={styles.overview}>
          <IconPlate icon="barbell-outline" size={40} />
          <View style={styles.overviewText}>
            <ThemedText type="smallBold">{t('report.workouts', { count: workouts.length })}</ThemedText>
            {workouts.length > 0 && <ThemedText type="small" themeColor="textSecondary">
              {formatDuration(t, totalDuration)}{totalVolume > 0 ? ` · ${weightFormat(Math.round(totalVolume))}` : ''}
            </ThemedText>}
          </View>
        </View>
        {muscleGroups.length > 0 && (
          <View style={styles.overview}>
            <IconPlate icon="body-outline" size={40} />
            <View style={styles.overviewText}>
              <ThemedText type="smallBold">{t('summary.muscles')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {muscleGroups.map(({ category }) => t(`muscleCategories.${category}`)).join(' · ')}
              </ThemedText>
            </View>
          </View>
        )}
      </Panel>
      <View style={styles.actions}>
        <Button title={t('report.share')} loading={action === 'share'} disabled={action !== null}
          onPress={() => void handleAction('share', () => Share.share({ message: text }))} />
        <Button variant="secondary" title={copied ? t('report.copied') : t('report.copy')}
          loading={action === 'copy'} disabled={action !== null}
          onPress={() => void handleAction('copy', async () => {
            if (!(await setStringAsync(text))) throw new Error('Clipboard write failed');
            setCopied(true);
          })} />
        {Platform.OS !== 'web' && hasFeature(null, 'report_card') && (
          <Button variant="secondary" title={t('report.shareImage')} loading={action === 'image'}
            disabled={action !== null} onPress={() => void handleAction('image', shareImage)} />
        )}
        {failed && <ThemedText themeColor="danger" accessibilityRole="alert">{t('stitch.shareFailed')}</ThemedText>}
      </View>
      {/* The card is always light: it is a picture for someone else's screen. */}
      <View
        ref={card}
        collapsable={false}
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('report.cardLabel')}
        style={[styles.card, { borderColor: theme.separator }]}>
        <ThemedText type="section" style={styles.cardTitle}>{title}</ThemedText>
        {lines.map((line, index) =>
          line === '' ? (
            <View key={index} style={styles.gap} />
          ) : (
            <ThemedText key={index} style={styles.cardLine} selectable>
              {line}
            </ThemedText>
          ),
        )}
        <ThemedText style={styles.brand}>MVP</ThemedText>
      </View>

    </Screen>
  );
}

const styles = StyleSheet.create({
  overview: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  overviewText: { flex: 1, minWidth: 0 },
  card: {
    ...ContentLayout.card,
    backgroundColor: Colors.light.backgroundElement,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.backgroundSelected,
    gap: Spacing.xs,
  },
  cardTitle: {
    color: Colors.light.text,
    marginBottom: Spacing.xs,
  },
  cardLine: {
    color: Colors.light.text,
  },
  gap: {
    height: Spacing.sm,
  },
  brand: {
    color: Colors.light.textSecondary,
    fontSize: Typography.caption.fontSize,
    fontWeight: 700,
    letterSpacing: 2,
    marginTop: Spacing.lg,
  },
  actions: {
    gap: Spacing.sm,
  },
});
