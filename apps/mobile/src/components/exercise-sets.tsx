import Ionicons from '@expo/vector-icons/Ionicons';
import { parseNumber } from '@mvp/domain';
import type { Exercise, SetLogRow } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { CardioSet } from '@/components/cardio-set';
import { ThemedText } from '@/components/themed-text';
import { TextField } from '@/components/ui';
import { Radius, Spacing, Typeface } from '@/constants/theme';
import { MotionPressable } from '@/components/motion';
import {
  removeLastSet,
  type SessionExerciseView,
  setPlannedSets,
  type SetValues,
  updateSet,
} from '@/data/sessions';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { haptic } from '@/lib/feedback';
import { formatCardio, formatNumber } from '@/lib/format';
import { mutate } from '@/lib/local';
import { fromUnits, toUnits, useUnits, useWeightFormat } from '@/lib/units';

/** The most sets an exercise can be planned with. */
const MAX_SETS = 20;
const SET_CONTROL_HEIGHT = 36;

/** What a set needs written down. */
const LIMITS = { weightKg: 1000, reps: 200, seconds: 3600 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** What the fields of a set suggest. */
export type SetHint = Pick<SetLogRow, 'weight_kg' | 'reps' | 'duration_sec'>;

/** An exercise of a workout as a card with a table of sets, the same with a program or without. */
export function ExerciseSets({
  entry,
  exercise,
  weighted,
  last,
  hintOf,
  plannedMinutes,
  leading,
  trailing,
  active = true,
  paired = false,
  plan,
  onOptions,
  onSave,
}: {
  entry: SessionExerciseView;
  exercise: Exercise | undefined;
  /** The sets take a weight. */
  weighted: boolean;
  /** The sets of the exercise the last time. */
  last: readonly SetLogRow[];
  /** What the fields of a set suggest, by its index from 0. */
  hintOf: (index: number) => SetHint | undefined;
  plannedMinutes: number | null;
  /** Before the name of the exercise. */
  leading?: ReactNode;
  /** After the name of the exercise. */
  trailing?: ReactNode;
  active?: boolean;
  paired?: boolean;
  plan?: string;
  onOptions?: () => void;
  onSave: (values: SetValues) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const locale = useLocale();
  const units = useUnits();
  const { exercise: row, sets, plannedSets } = entry;
  const [expanded, setExpanded] = useState(!paired);

  const tracking = exercise?.tracking ?? 'weight_reps';
  const unit = t(units === 'lb' ? 'units.lb' : 'units.kg', { value: '' }).trim();
  const rows = Math.max(plannedSets, sets.length);
  const visibleSet = Math.min(sets.length, rows - 1);
  const showWeight = weighted || (plan !== undefined && (tracking === 'weight_reps' || tracking === 'reps'));
  const addSet = () => {
    haptic('tap');
    mutate((ctx) => setPlannedSets(ctx, row.id, rows + 1));
    setExpanded(true);
  };
  const saveSet = (values: SetValues) => {
    onSave(values);
    if (paired) setExpanded(false);
  };

  return (
    <View style={[styles.card, paired && styles.pairedCard,
      { backgroundColor: theme.backgroundElement, borderColor: `${theme.text}0A` }]}>
      <View style={styles.cardHeader}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded, selected: paired ? active : undefined }}
          accessibilityActions={onOptions ? [{ name: 'options', label: t('workout.exerciseActions') }] : undefined}
          onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'options') onOptions?.(); }}
          onLongPress={onOptions}
          onPress={() => setExpanded(!expanded)}
          style={styles.cardHeading}>
          {leading}
          <View style={styles.headingText}>
            <ThemedText style={styles.name} numberOfLines={paired ? 2 : 1}>
              {exercise?.translations[locale].name ?? t('program.unknownExercise')}
            </ThemedText>
            {plan !== undefined && (
              <View style={styles.plan}>
                <Ionicons name="barbell-outline" size={14} color={theme.textSecondary} />
                <ThemedText themeColor="textSecondary" style={styles.previousText} numberOfLines={1}>{plan}</ThemedText>
              </View>
            )}
          </View>
          {paired && !expanded && <ThemedText themeColor="textSecondary" style={styles.previousText}>
            {sets.length}/{rows}
          </ThemedText>}
          <View style={styles.chevron}>
            <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={16} color={theme.textSecondary} />
          </View>
        </Pressable>
        {exercise && (
          <Pressable accessibilityRole="link" accessibilityLabel={`${t('exercise.technique')}, ${exercise.translations[locale].name}`}
            onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: exercise.id, source: 'workout' } })}
            hitSlop={{ top: Spacing.sm, bottom: Spacing.sm, left: Spacing.xs, right: Spacing.xs }}
            style={({ pressed }) => [styles.technique, pressed && styles.pressed]}>
            <Ionicons name="information-circle-outline" size={16} color={theme.accent} aria-hidden />
          </Pressable>
        )}
        {trailing}
      </View>
      <View style={[styles.table, paired && styles.pairedTable, !paired && !expanded && styles.collapsed]}>
        <View style={[styles.row, styles.tableHeader]}>
          <ThemedText themeColor="textSecondary" style={[styles.number, styles.columnLabel]}>
            {t('workout.setNumber')}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={[styles.last, styles.columnLabel]} numberOfLines={1} adjustsFontSizeToFit>
            {t('workout.lastColumn')}
          </ThemedText>
          {showWeight && (
            <ThemedText themeColor="textSecondary" style={[styles.weight, styles.columnLabel]}>
              {unit}
            </ThemedText>
          )}
          {tracking !== 'distance_time' && (
            <ThemedText themeColor="textSecondary" style={[styles.column, styles.columnLabel]}>
              {t(tracking === 'time' ? 'workout.secondsColumn' : 'workout.repsColumn')}
            </ThemedText>
          )}
          <View style={[styles.column, styles.checkColumn]}>
            <Ionicons name="checkmark" size={16} color={theme.textSecondary} style={styles.columnLabel} />
          </View>
        </View>

        <View style={styles.sets}>{Array.from({ length: rows }, (_, index) => {
          if (paired && !expanded && index !== visibleSet) return null;
          const done = sets[index];
          return (
            <SetRow
              // A new set starts from its own hints.
              key={`${index}:${sets.length}`}
              number={index + 1}
              tracking={tracking}
              weighted={weighted}
              showWeight={showWeight}
              active={active}
              done={done}
              current={index === sets.length}
              canUndo={index === sets.length - 1}
              before={last[index]}
              hint={hintOf(index)}
              onSave={saveSet}
              onEdit={(values) => {
                if (done) mutate((ctx) => updateSet(ctx, done.id, values));
              }}
              onUndo={() => mutate((ctx) => removeLastSet(ctx, row.id))}
            />
          );
        })}</View>

        {tracking === 'distance_time' && sets.length < rows && (
          <CardioSet
            key={sets.length}
            watchKey={row.id}
            exercise={exercise}
            plannedMinutes={plannedMinutes}
            previous={sets.at(-1)}
            last={sets.length === 0 ? last : []}
            onSave={saveSet}
          />
        )}
        {expanded && <MotionPressable accessibilityRole="button" accessibilityLabel={t('workout.addSet')}
          disabled={rows >= MAX_SETS} onPress={addSet}
          style={[styles.addSet, { backgroundColor: theme.background }, rows >= MAX_SETS && styles.disabled]}>
          <Ionicons name="add" size={18} color={theme.accent} />
          <ThemedText themeColor="accent" style={styles.addSetText}>{t('workout.setLabel')}</ThemedText>
        </MotionPressable>}
      </View>
    </View>
  );
}

function SetRow({
  number,
  tracking,
  weighted,
  showWeight,
  active,
  done,
  current,
  canUndo,
  before,
  hint,
  onSave,
  onEdit,
  onUndo,
}: {
  number: number;
  tracking: Exercise['tracking'];
  weighted: boolean;
  showWeight: boolean;
  active: boolean;
  done: SetLogRow | undefined;
  /** This is the next set to do: only it can be filled in. */
  current: boolean;
  /** This is the last set done: only it can be taken back. */
  canUndo: boolean;
  /** The same set the last time. */
  before: SetLogRow | undefined;
  /** What the fields suggest. */
  hint: SetHint | undefined;
  onSave: (values: SetValues) => void;
  /** A set already done was corrected. */
  onEdit: (values: Pick<SetValues, 'weight_kg' | 'reps' | 'duration_sec'>) => void;
  onUndo: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const locale = useLocale();
  const units = useUnits();
  const kg = useWeightFormat();
  const inUnits = (kilos: number) => Math.round(toUnits(kilos, units) * 100) / 100;
  const [weight, setWeight] = useState(() =>
    done?.weight_kg != null ? formatNumber(inUnits(done.weight_kg), locale) : '',
  );
  const [count, setCount] = useState(() => {
    const doneCount = tracking === 'time' ? done?.duration_sec : done?.reps;
    return doneCount != null ? String(doneCount) : '';
  });

  const shown = (set: SetLogRow | undefined) => {
    if (!set) return '–';
    if (set.reps !== null) return `${showWeight ? `${kg(set.weight_kg ?? 0)} × ` : ''}${set.reps}`;
    return formatCardio(t, locale, set);
  };

  // What an empty field shows: a set already done keeps what is stored for it.
  const suggested = done ?? hint;
  const hintWeight = suggested?.weight_kg != null ? inUnits(suggested.weight_kg) : null;
  const hintCount =
    tracking === 'time' ? (suggested?.duration_sec ?? null) : (suggested?.reps ?? null);

  // A field left empty takes what it suggests: one tap repeats the set before.
  const typedCount = parseNumber(count) ?? hintCount;
  const canSave = current && typedCount !== null && typedCount >= 1;
  const marked = done !== undefined;
  const highlighted = active && current;
  const fieldColors = {
    backgroundColor: theme.backgroundElement,
    borderColor: highlighted ? `${theme.accent}99` : `${theme.separator}99`,
  };

  const save = () => {
    if (!canSave) return;
    if (tracking === 'time') {
      onSave({ duration_sec: clamp(Math.round(typedCount), 1, LIMITS.seconds) });
      return;
    }
    const entered = parseNumber(weight);
    // The hint is stored as it was: through the units and back it would drift.
    const kilos = entered !== null ? fromUnits(entered, units) : (hint?.weight_kg ?? 0);
    onSave({
      // A weight left at zero means it was not entered: the set counts by reps alone.
      weight_kg: weighted && kilos > 0 ? clamp(kilos, 0, LIMITS.weightKg) : null,
      reps: clamp(Math.round(typedCount), 1, LIMITS.reps),
    });
  };

  // A set already done changes as it is typed: there is nothing more to press, and a field
  // still open when the workout is finished loses nothing.
  const changeWeight = (text: string) => {
    setWeight(text);
    if (!done) return;
    const entered = parseNumber(text);
    if (entered === null && text.trim() !== '') return;
    const kilos = entered !== null ? fromUnits(entered, units) : 0;
    onEdit({ weight_kg: kilos > 0 ? clamp(kilos, 0, LIMITS.weightKg) : null });
  };

  const changeCount = (text: string) => {
    setCount(text);
    const entered = parseNumber(text);
    if (!done || entered === null || entered < 1) return;
    onEdit(
      tracking === 'time'
        ? { duration_sec: clamp(Math.round(entered), 1, LIMITS.seconds) }
        : { reps: clamp(Math.round(entered), 1, LIMITS.reps) },
    );
  };

  const field = (
    label: string,
    value: string,
    onChange: (text: string) => void,
    placeholder: number | null,
    keyboardType: 'decimal-pad' | 'number-pad',
    column: typeof styles.weight | typeof styles.column,
  ) => (
    <TextField
      label={t('workout.setField', { field: label, number })}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder === null ? '–' : formatNumber(placeholder, locale)}
      placeholderTextColor={`${theme.textSecondary}73`}
      keyboardType={keyboardType}
      returnKeyType="done"
      selectTextOnFocus
      style={[styles.field, column, fieldColors, marked && { color: theme.accent }]}
    />
  );

  const value = (text: string | number | null, column: typeof styles.weight | typeof styles.column) => (
    <View style={[styles.readOnlyField, column, fieldColors]}>
      <ThemedText style={[styles.setNumber, { color: marked ? theme.accent : `${theme.textSecondary}73` }]}
        numberOfLines={1} adjustsFontSizeToFit>{text ?? '–'}</ThemedText>
    </View>
  );

  // A cardio set is written under the table: a row only shows how it went.
  const cardio = tracking === 'distance_time';
  const editable = current || marked;
  const weightCell = weighted && editable
    ? field(t('workout.weight'), weight, changeWeight, hintWeight, 'decimal-pad', styles.weight)
    : value(weighted && hintWeight !== null ? formatNumber(hintWeight, locale) : weighted ? null : 0, styles.weight);
  const countCell = editable
    ? field(t(tracking === 'time' ? 'workout.seconds' : 'workout.reps'), count, changeCount, hintCount, 'number-pad', styles.column)
    : value(hintCount, styles.column);

  const enabled = marked ? canUndo : canSave && !cardio;
  return (
    <View style={[styles.row, styles.setRow, {
      backgroundColor: marked ? `${theme.accentSoft}80` : highlighted ? `${theme.accentSoft}4D` : `${theme.background}CC`,
      borderColor: marked ? `${theme.accent}33` : highlighted ? theme.accent : 'transparent',
    }]}>
      <ThemedText themeColor={marked || highlighted ? 'accent' : 'textSecondary'}
        style={[styles.number, styles.setNumber]} numberOfLines={1}>{number}</ThemedText>
      <ThemedText themeColor="textSecondary" style={[styles.last, styles.previousText, styles.center]}
        numberOfLines={2}>
        {cardio && done ? formatCardio(t, locale, done) : shown(before)}
      </ThemedText>
      {showWeight && weightCell}
      {!cardio && countCell}
      <View style={styles.column}>
        <Pressable
          accessibilityRole="checkbox"
          aria-checked={marked}
          accessibilityLabel={t(marked ? 'workout.unmarkSet' : 'workout.markSet', { number })}
          hitSlop={Spacing.xs}
          disabled={!enabled}
          onPress={marked ? onUndo : save}
          style={({ pressed }) => [
            styles.tick,
            {
              backgroundColor: marked ? theme.accent : theme.backgroundElement,
              borderColor: marked || enabled ? theme.accent : theme.separator,
              borderWidth: marked ? 2 : 1,
            },
            pressed && styles.pressed,
          ]}>
          {marked && (
            <Svg width={20} height={20} viewBox="0 0 24 24" aria-hidden>
              <Path d="M4 12l5 5L20 6" fill="none" stroke={theme.onAccent}
                strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.exerciseCard,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  pairedCard: { padding: Spacing.md, gap: Spacing.xs },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 40, gap: Spacing.md },
  headingText: { flex: 1, minWidth: 0 },
  technique: {
    width: 28, height: 28, alignItems: 'center', justifyContent: 'center',
  },
  chevron: { width: 32, alignItems: 'center' },
  plan: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: 2 },
  table: { gap: 14, paddingTop: Spacing.xs },
  pairedTable: { gap: Spacing.xs },
  collapsed: { display: 'none' },
  name: { fontSize: 19, lineHeight: 24, fontFamily: Typeface.bold },
  sets: { gap: Spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: 10,
  },
  tableHeader: { minHeight: 18 },
  columnLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center', opacity: 0.8 },
  setRow: { borderRadius: Radius.control, borderWidth: 1, paddingVertical: Spacing.xs },
  number: { flexBasis: 0, flexGrow: 1, minWidth: 0, textAlign: 'center' },
  last: { flexBasis: 24, flexGrow: 4, minWidth: 0 },
  weight: { flexBasis: 16, flexGrow: 3, minWidth: 0 },
  column: { flexBasis: 8, flexGrow: 2, minWidth: 0 },
  center: { textAlign: 'center' },
  setNumber: { fontSize: 16, lineHeight: 20, fontFamily: Typeface.semibold, fontVariant: ['tabular-nums'] },
  previousText: { fontSize: 12, lineHeight: 16, minWidth: 0 },
  field: {
    minHeight: SET_CONTROL_HEIGHT,
    paddingVertical: 0,
    paddingHorizontal: 2,
    borderRadius: Radius.control,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 16,
    fontFamily: Typeface.semibold,
    fontVariant: ['tabular-nums'],
  },
  readOnlyField: {
    minHeight: SET_CONTROL_HEIGHT,
    borderRadius: Radius.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkColumn: { alignItems: 'center' },
  tick: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: SET_CONTROL_HEIGHT,
    height: SET_CONTROL_HEIGHT,
    borderRadius: Radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.72 },
  addSet: {
    minHeight: 40,
    borderRadius: Radius.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addSetText: { fontFamily: Typeface.semibold, fontSize: 14, lineHeight: 20 },
  disabled: { opacity: 0.5 },
});
