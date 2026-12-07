import { MealSchema, type Meal, type RepeatMeal } from '@mvp/schemas';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useDiaryDay } from '@/hooks/use-diary-day';
import { diaryPeriod, moveDiaryPeriod, type DiaryPeriod } from '@/lib/diary-period';
import { foodApi } from '@/lib/food-api';
import { diaryAmount, type FoodCopy, nutritionNumber } from '@/lib/food-copy';
import { toLocalDate } from '@/lib/format';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate } from '@/lib/week';

import { Button } from './button';
import { Chip } from './chip';
import { ThemedText } from './themed-text';
import { LinkRow, Panel, TextField } from './ui';

export function DiaryHistory({ date, account, labels, locale, openDay }: {
  date: string; account: string; labels: FoodCopy; locale: string; openDay(date: string): void;
}) {
  const [anchor, setAnchor] = useState(date);
  const [period, setPeriod] = useState<DiaryPeriod>('week');
  const { dates, start, end } = diaryPeriod(anchor, period);
  const query = useQuery({
    queryKey: ['food-diary', account, 'history', start, end],
    queryFn: ({ signal }) => foodApi.history(start, end, account, signal),
  });
  const format = (day: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(parseWeekDate(day)!);
  const goal = query.data?.current_goals?.kcal_target;
  return <Panel>
    <View style={styles.options}>
      <Chip label={labels.weekHistory} selected={period === 'week'} onPress={() => setPeriod('week')} />
      <Chip label={labels.monthHistory} selected={period === 'month'} onPress={() => setPeriod('month')} />
    </View>
    <ThemedText type="smallBold">{format(start)} – {format(end)}</ThemedText>
    <View style={styles.options}>
      <Button compact variant="secondary" title={labels.previous} onPress={() => setAnchor(moveDiaryPeriod(anchor, period, -1))} />
      <Button compact variant="secondary" title={labels.next} onPress={() => setAnchor(moveDiaryPeriod(anchor, period, 1))} />
    </View>
    {!!goal && <ThemedText type="small" themeColor="textSecondary">{labels.currentGoal}</ThemedText>}
    {query.isError && <View>
      <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>
      <Button title={labels.retry} onPress={() => void query.refetch()} />
    </View>}
    {dates.map((day) => {
      const summary = query.data?.days[day];
      const text = summary ? [
        diaryAmount(summary.totals.kcal, summary.completeness.kcal, locale, labels, labels.kcal),
        goal ? `/ ${nutritionNumber(goal, locale)} ${labels.kcal}` : '',
      ].filter(Boolean).join(' ') : query.data ? labels.empty : labels.notLoaded;
      return <LinkRow key={day} title={format(day)} subtitle={text} wrapSubtitle onPress={() => openDay(day)} />;
    })}
  </Panel>;
}

export function RepeatMealForm({ date, meal, account, labels, done }: {
  date: string; meal: Meal; account: string; labels: FoodCopy; done(date: string): void;
}) {
  const [sourceDate, setSourceDate] = useState(date);
  const [sourceMeal, setSourceMeal] = useState(meal);
  const [destinationDate, setDestinationDate] = useState(() =>
    toLocalDate(dateFromCalendarDay(calendarDayIndex(parseWeekDate(date)!) + 1)));
  const [destinationMeal, setDestinationMeal] = useState(meal);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const pending = useRef<RepeatMeal | null>(null);
  const sending = useRef(false);
  const client = useQueryClient();
  const validSource = !!parseWeekDate(sourceDate);
  const validDestination = !!parseWeekDate(destinationDate);
  const source = useDiaryDay(validSource ? sourceDate : date, validSource);
  const entries = validSource ? source.data?.meals[sourceMeal] : undefined;
  const entryIds = entries?.filter(({ id }) => !excluded.includes(id)).map(({ id }) => id) ?? [];

  async function submit() {
    if (sending.current) return;
    if (!pending.current) {
      if (!entryIds.length || !validDestination) return;
      pending.current = { source_date: sourceDate, source_meal: sourceMeal, date: destinationDate,
        meal_type: destinationMeal, entry_ids: entryIds, confirmation: randomUUID() };
    }
    const body = pending.current;
    sending.current = true;
    setSubmitted(true);
    setBusy(true);
    setError(false);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      await foodApi.repeat(body, account, controller.signal);
      void client.invalidateQueries({ queryKey: ['food-diary', account] });
      done(body.date);
    } catch {
      setError(true);
    } finally {
      clearTimeout(timeout);
      sending.current = false;
      setBusy(false);
    }
  }

  function meals(title: string, value: Meal, select: (meal: Meal) => void) {
    return <View style={styles.section}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <View style={styles.options}>
        {MealSchema.options.map((meal) => <Chip key={meal} label={labels.meals[meal]} selected={meal === value}
          disabled={submitted} onPress={() => select(meal)} />)}
      </View>
    </View>;
  }

  return <>
    <Panel>
      <TextField label={labels.sourceDate} value={sourceDate} maxLength={10} editable={!submitted}
        onChangeText={(date) => { setSourceDate(date); setExcluded([]); }} />
      {meals(labels.sourceMeal, sourceMeal, (meal) => { setSourceMeal(meal); setExcluded([]); })}
    </Panel>
    <Panel title={labels.reviewMeal}>
      {validSource && source.isPending && <ThemedText>{labels.loading}</ThemedText>}
      {validSource && source.isError && <View>
        <ThemedText accessibilityRole="alert">{labels.error}</ThemedText>
        <Button title={labels.retry} onPress={() => void source.refetch()} />
      </View>}
      {entries?.length === 0 && <ThemedText>{labels.empty}</ThemedText>}
      {entries?.map((entry) => <Chip key={entry.id} disabled={submitted} multiline
        label={`${entry.food_name_snapshot} · ${entry.grams} ${entry.serving_unit === 'portion'
          ? labels.serving : entry.serving_unit === 'ml' ? labels.ml : labels.grams}`}
        selected={!excluded.includes(entry.id)} onPress={() => {
          if (!submitted) setExcluded((previous) => previous.includes(entry.id)
            ? previous.filter((id) => id !== entry.id) : [...previous, entry.id]);
        }} />)}
    </Panel>
    <Panel>
      <TextField label={labels.destinationDate} value={destinationDate} maxLength={10}
        editable={!submitted} onChangeText={setDestinationDate} />
      {meals(labels.destinationMeal, destinationMeal, setDestinationMeal)}
      {(!validSource || !validDestination) && <ThemedText accessibilityRole="alert">{labels.invalidDate}</ThemedText>}
      {error && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.repeatFailed}</ThemedText>}
      <Button title={error ? labels.retry : labels.confirmRepeat} loading={busy}
        disabled={!submitted && (!entryIds.length || !validDestination)} onPress={() => void submit()} />
    </Panel>
  </>;
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  section: { gap: Spacing.xs },
});
