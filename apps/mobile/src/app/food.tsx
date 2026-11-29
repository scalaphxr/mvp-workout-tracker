import { parseNumber } from '@mvp/domain';
import type { FoodRecognitionResponse } from '@mvp/schemas';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FoodMedia } from '@/components/food-media';
import { FoodTotals } from '@/components/food-totals';
import { NutritionProgress } from '@/components/nutrition-progress';
import { ThemedText } from '@/components/themed-text';
import { Card, LinkRow, Panel, Screen, Section, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { addFoodEntry, foodSummary, readFoodEntries } from '@/lib/food-log';
import { formatNumber, toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import {
  type FoodProduct, macroKeys, matchFood, type Macro, type MealItem, type Nutrients,
  nutrientsFor, parseFoodQuery, searchFood, summarizeNutrition, validGrams,
} from '@/lib/nutrition';
import { parseWeekDate } from '@/lib/week';
import { usePreferences } from '@/lib/preferences';

type Mode = 'choose' | 'search' | 'photo' | 'voice' | 'manual' | 'review';
type DraftItem = { id: number; text: string; grams: string; food?: FoodProduct; manual?: Nutrients; estimated?: boolean };
const emptyMacros: Record<Macro, string> = { kcal: '', protein: '', fat: '', carbs: '' };

function toMealItem(draft: DraftItem): MealItem | null {
  const grams = parseNumber(draft.grams);
  if (draft.food) {
    if (!validGrams(grams)) return null;
    return {
      text: draft.text, grams, foodId: draft.food.id, estimated: draft.estimated,
      nutrients: nutrientsFor(draft.food, grams),
    };
  }
  if (!draft.manual) return null;
  return { text: draft.text, ...(validGrams(grams) && { grams }), nutrients: draft.manual };
}

export default function FoodScreen() {
  const { date: requested } = useLocalSearchParams<{ date?: string }>();
  const today = new Date();
  const selected = typeof requested === 'string' ? parseWeekDate(requested) : null;
  const date = selected && toLocalDate(selected) <= toLocalDate(today) ? selected : today;
  return <FoodDay key={toLocalDate(date)} date={date} />;
}

function FoodDay({ date }: { date: Date }) {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const day = toLocalDate(date);
  const entries = useLocal(() => readFoodEntries(day), [day]);
  const targets = usePreferences((state) => state.nutritionGoals);
  const nutritionProfile = usePreferences((state) => state.nutritionProfile);
  const targetMode = usePreferences((state) => state.nutritionTargetMode);
  const hasTargets = Object.values(targets).some((value) => value && value > 0);
  const summary = useMemo(() => foodSummary(entries), [entries]);
  const [mode, setMode] = useState<Mode>('choose');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualMacros, setManualMacros] = useState(emptyMacros);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [showMicros, setShowMicros] = useState(false);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const serial = useRef(0);
  const savedDraft = useRef<DraftItem[] | null>(null);
  const parsedQuery = parseFoodQuery(query);
  const results = searchFood(parsedQuery.query);
  const invalidQueryGrams = parsedQuery.grams !== null && !validGrams(parsedQuery.grams);
  const meal = draft.map(toMealItem);
  const plannedTotals = summarizeNutrition(meal.map((item) => item?.nutrients ?? {}));
  const readyMeal = draft.length > 0 && meal.every((item) => item !== null);
  const manualPairs = macroKeys.map((key) => [key, parseNumber(manualMacros[key])] as const);
  const invalidManual = manualPairs.some(([key, value]) => manualMacros[key].trim() && (
    value === null || value < 0 || value > (key === 'kcal' ? 50_000 : 5000)
  ));

  function chooseMode(next: Mode) {
    setEditing(null);
    setQuery('');
    setMode(next);
  }

  function updateDraft(item: Omit<DraftItem, 'id'>) {
    const id = editing ?? ++serial.current;
    setDraft((current) => editing === null
      ? [...current, { ...item, id }]
      : current.map((old) => old.id === id ? { ...item, id } : old));
    chooseMode('review');
  }

  function selectFood(food: FoodProduct) {
    if (invalidQueryGrams) return;
    const previous = draft.find((item) => item.id === editing);
    const grams = parsedQuery.grams ?? parseNumber(previous?.grams ?? '');
    updateDraft({
      text: food.name[locale], food, grams: String(grams ?? food.defaultGrams),
      estimated: parsedQuery.grams === null && (previous?.estimated || grams === null),
    });
  }

  function editProduct(item: DraftItem) {
    setEditing(item.id);
    setQuery(item.text);
    setMode('search');
  }

  function openManual(item?: DraftItem) {
    setEditing(item?.id ?? null);
    setManualName(item?.text ?? parseFoodQuery(query).query);
    setManualMacros(Object.fromEntries(macroKeys.map((key) => [
      key, item?.manual?.[key] === undefined ? '' : String(item.manual[key]),
    ])) as Record<Macro, string>);
    setMode('manual');
  }

  function recognize(result: FoodRecognitionResponse) {
    if (result.transcript) setTranscript(result.transcript);
    if (!result.items.length) return;
    const suggestions = result.items.map((item) => {
      const food = matchFood(item.query);
      const id = ++serial.current;
      return {
        id, text: food?.name[locale] ?? item.query, food,
        grams: item.grams === null ? '' : String(item.grams), estimated: item.estimated,
      };
    });
    setDraft((current) => [...current, ...suggestions]);
    chooseMode('review');
  }

  function save() {
    if (!readyMeal || savedDraft.current === draft) return;
    try {
      mutate((ctx) => addFoodEntry(day, {
        id: ctx.newId(),
        text: draft.map(({ text }) => text).join(', '),
        kcal: plannedTotals.amounts.kcal,
        items: meal.filter((item) => item !== null),
      }));
      savedDraft.current = draft;
      setDraft([]);
      setTranscript(null);
      setSaveError(false);
      chooseMode('choose');
    } catch {
      setSaveError(true);
    }
  }

  return (
    <Screen>
      <Card>
        <View style={styles.card}>
          <ThemedText type="section" accessibilityRole="header">
            {day === toLocalDate(new Date())
              ? t('tabs.today')
              : new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date)}
          </ThemedText>
          {nutritionProfile && targetMode === 'estimated' && (
            <ThemedText type="smallBold" themeColor="accent">{t(`nutritionSetup.goals.${nutritionProfile.goal}`)}</ThemedText>
          )}
          {hasTargets ? <NutritionProgress summary={summary} targets={targets} /> : entries.length > 0
            ? <FoodTotals summary={summary} headline />
            : <ThemedText type="small" themeColor="textSecondary">{t('food.noEntries')}</ThemedText>}
          {mode === 'choose' && (
            <Button compact variant="secondary" title={t(hasTargets ? 'nutritionSetup.recalculate' : 'nutritionSetup.calculate')}
              onPress={() => router.push('/nutrition-setup')} />
          )}
        </View>
      </Card>

      {mode === 'choose' ? (
        <View style={styles.stack}>
          <Button title={t('food.search')} onPress={() => chooseMode('search')} />
          <View style={styles.actions}>
            <View style={styles.action}><Button title={t('food.photo')} variant="secondary" onPress={() => chooseMode('photo')} /></View>
            <View style={styles.action}><Button title={t('food.voice')} variant="secondary" onPress={() => chooseMode('voice')} /></View>
          </View>
        </View>
      ) : (
        <Button
          title={t(draft.length > 0 ? 'food.backToMeal' : 'food.otherMethod')}
          variant="secondary"
          disabled={busy}
          onPress={() => chooseMode(mode !== 'review' && draft.length ? 'review' : 'choose')}
        />
      )}

      {mode === 'search' && (
        <View style={styles.stack}>
          <TextField
            label={t('food.searchPlaceholder')}
            placeholder={t('food.searchPlaceholder')}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            maxLength={160}
            returnKeyType="search"
          />
          {invalidQueryGrams && <ThemedText themeColor="danger">{t('food.invalidGrams')}</ThemedText>}
          {results.map((food) => {
            const grams = validGrams(parsedQuery.grams) ? parsedQuery.grams : food.defaultGrams;
            const values = nutrientsFor(food, grams);
            return (
              <Button
                key={food.id}
                title={t('food.productResult', { name: food.name[locale], grams, kcal: Math.round(values.kcal ?? 0) })}
                variant="secondary"
                disabled={invalidQueryGrams}
                onPress={() => selectFood(food)}
              />
            );
          })}
          {results.length === 0 && <ThemedText>{t('food.noProduct')}</ThemedText>}
          <Button
            title={t('food.manual')}
            variant="secondary"
            onPress={() => openManual(draft.find((item) => item.id === editing))}
          />
        </View>
      )}

      {(mode === 'photo' || mode === 'voice') && (
        <FoodMedia key={mode} mode={mode} onRecognized={recognize} onBusy={setBusy} />
      )}

      {mode === 'manual' && (
        <View style={styles.stack}>
          <TextField label={t('food.description')} value={manualName} onChangeText={setManualName} maxLength={160} />
          <ThemedText type="small" themeColor="textSecondary">{t('food.manualHint')}</ThemedText>
          {macroKeys.map((key) => (
            <TextField
              key={key}
              label={t(`food.nutrients.${key}`)}
              value={manualMacros[key]}
              onChangeText={(value) => setManualMacros((current) => ({ ...current, [key]: value }))}
              keyboardType="decimal-pad"
              maxLength={10}
            />
          ))}
          {invalidManual && <ThemedText themeColor="danger">{t('food.invalidCalories')}</ThemedText>}
          <Button
            title={t('food.addItem')}
            disabled={!manualName.trim() || invalidManual}
            onPress={() => {
              const previous = draft.find((item) => item.id === editing);
              const manual = Object.fromEntries(manualPairs.filter(([, value]) => value !== null)) as Nutrients;
              updateDraft({ text: manualName.trim(), grams: previous?.grams ?? '', manual });
            }}
          />
        </View>
      )}

      {transcript && mode === 'voice' && (
        <ThemedText type="small" themeColor="textSecondary">{t('food.transcript', { text: transcript })}</ThemedText>
      )}
      {draft.length > 0 && (mode === 'review' || mode === 'choose') && (
        <Section title={t('food.review')}>
          {transcript && <ThemedText type="small" themeColor="textSecondary">{t('food.transcript', { text: transcript })}</ThemedText>}
          {draft.map((item, index) => (
            <Card key={item.id}>
              <View style={styles.card}>
                <ThemedText type="smallBold">{item.text}</ThemedText>
                {item.food && (
                  <TextField
                    label={t('food.gramsFor', { name: item.text })}
                    placeholder={t('food.grams')}
                    value={item.grams}
                    keyboardType="decimal-pad"
                    maxLength={8}
                    onChangeText={(grams) => setDraft((current) => current.map((entry) => entry.id === item.id ? {
                      ...entry, grams, estimated: false,
                    } : entry))}
                  />
                )}
                {item.food && !validGrams(parseNumber(item.grams)) && (
                  <ThemedText themeColor="danger">{t('food.invalidGrams')}</ThemedText>
                )}
                {item.estimated && item.grams !== '' && <ThemedText type="small" themeColor="textSecondary">{t('food.estimated')}</ThemedText>}
                {meal[index] && <FoodTotals summary={summarizeNutrition([meal[index]!.nutrients])} />}
                {!item.food && !item.manual && <ThemedText type="small">{t('food.reviewUnmatched')}</ThemedText>}
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <Button title={t(item.manual ? 'food.manual' : 'food.changeProduct')} variant="secondary"
                      onPress={() => item.manual ? openManual(item) : editProduct(item)} />
                  </View>
                  <View style={styles.action}>
                    <Button title={t('food.remove')} variant="secondary"
                      onPress={() => setDraft((current) => current.filter(({ id }) => id !== item.id))} />
                  </View>
                </View>
                {!item.food && !item.manual && <Button title={t('food.manual')} variant="secondary" onPress={() => openManual(item)} />}
              </View>
            </Card>
          ))}
          <FoodTotals summary={plannedTotals} />
          <Button title={t('food.addMore')} variant="secondary" onPress={() => chooseMode('choose')} />
          <Button title={t('food.save')} disabled={!readyMeal} onPress={save} />
          {saveError && <ThemedText accessibilityRole="alert" themeColor="danger">{t('food.saveError')}</ThemedText>}
        </Section>
      )}

      {entries.length > 0 && (
        <Panel title={t('food.entries')}>
          {entries.map((entry) => (
            <View key={entry.id} style={styles.entry}>
              <LinkRow icon="restaurant-outline" title={entry.text}
                subtitle={entry.kcal == null ? undefined : t('summary.kcalValue', { kcal: formatNumber(Math.round(entry.kcal), locale) })}
                expanded={openEntry === entry.id} onPress={() => setOpenEntry((current) => current === entry.id ? null : entry.id)} />
              {openEntry === entry.id && <View style={styles.entryBody}>
                {(entry.items ?? [{ text: entry.text, grams: undefined }]).map((item, index) => (
                  <ThemedText key={index}>{item.text}{item.grams === undefined ? '' :
                    ` · ${t('food.weight', { value: formatNumber(item.grams, locale) })}`}</ThemedText>
                ))}
                <FoodTotals summary={foodSummary([entry])} />
              </View>}
            </View>
          ))}
          <Button compact title={t(showMicros ? 'food.hideMicros' : 'food.showMicros')}
            aria-expanded={showMicros} variant="secondary" onPress={() => setShowMicros((shown) => !shown)} />
          {showMicros && <FoodTotals summary={summary} micros microsOnly />}
        </Panel>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  entry: { gap: Spacing.one },
  entryBody: { gap: Spacing.one, paddingBottom: Spacing.two, paddingLeft: Spacing.two },
  stack: { gap: Spacing.two },
  actions: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  action: { flex: 1, minWidth: 116 },
  card: { padding: Spacing.three, gap: Spacing.two },
});
