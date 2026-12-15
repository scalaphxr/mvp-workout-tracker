import { parseNumber } from '@mvp/domain';
import { MealSchema, type Food, type FoodRecognitionResponse, type Meal } from '@mvp/schemas';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { CatalogAction, CatalogActions, CatalogIdentity, CatalogResult, CatalogSearchField, PortionFacts } from '@/components/food-catalog-ui';
import { FoodMedia } from '@/components/food-media';
import { FoodResult } from '@/components/food-product';
import { FoodTotals } from '@/components/food-totals';
import { NutritionProgress } from '@/components/nutrition-progress';
import { Recipes } from '@/components/recipes';
import { ThemedText } from '@/components/themed-text';
import { Card, LinkRow, Panel, Screen, Section, TextField } from '@/components/ui';
import { Layout, Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { refreshFoodTransfer } from '@/hooks/use-food-account';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { foodCopy, nutritionNumber } from '@/lib/food-copy';
import { foodIdentity } from '@/lib/food-identity';
import { foodApi, foodProductQuery, foodSearchDebounceMs, foodSearchStaleMs } from '@/lib/food-api';
import { capturedProduct, type DiaryUnit } from '@/lib/food-capture';
import { asTargets, hasUnclaimedGuestGoals } from '@/lib/food-goals';
import { addFoodEntry, foodSummary, queueDiaryPositions, readFoodEntries } from '@/lib/food-log';
import { foodPositions } from '@/lib/food-transfer';
import { formatNumber, toLocalDate } from '@/lib/format';
import { mutate, useLocal } from '@/lib/local';
import {
  type FoodProduct, macroKeys, matchFood, type Macro, type MealItem, type Nutrients,
  nutrientsFor, parseFoodQuery, searchFood, summarizeNutrition, validGrams,
} from '@/lib/nutrition';
import { offlineDiaryMicroRows, offlinePortionMicros } from '@/lib/offline-diary-micros';
import { parseWeekDate } from '@/lib/week';
import { usePreferences } from '@/lib/preferences';

type Mode = 'choose' | 'search' | 'photo' | 'voice' | 'manual' | 'review';
type DraftItem = {
  id: string; text: string; grams: string; food?: FoodProduct; catalog?: Food; portionSize?: number;
  unit?: DiaryUnit; manual?: Nutrients; estimated?: boolean; uncertain?: boolean;
};
const emptyMacros: Record<Macro, string> = { kcal: '', protein: '', fat: '', carbs: '' };

function toMealItem(draft: DraftItem): MealItem | null {
  const grams = parseNumber(draft.grams);
  if (draft.catalog) {
    if (!validGrams(grams)) return null;
    const position = capturedProduct({ date: '', meal: 'snack' }, '', draft.catalog, grams, draft.unit ?? 'g', draft.portionSize);
    if (!position || !('snapshot' in position)) return null;
    const { amounts, unknown_macros } = position.snapshot;
    const macros = Object.fromEntries(macroKeys.filter((key) => !unknown_macros?.includes(key))
      .map((key) => [key, amounts[key]]));
    return { text: draft.text, grams, unit: draft.unit, nutrients: { ...macros, ...offlinePortionMicros(amounts) } };
  }
  if (draft.food) {
    if (!validGrams(grams)) return null;
    return {
      text: draft.text, grams, foodId: draft.food.id, estimated: draft.estimated,
      nutrients: nutrientsFor(draft.food, grams),
    };
  }
  if (!draft.manual) return null;
  if (draft.grams.trim() && !validGrams(grams)) return null;
  return { text: draft.text, ...(validGrams(grams) && { grams }), unit: draft.unit, nutrients: draft.manual };
}

export default function FoodScreen() {
  const { date: requested, meal, method, name, search, localOnly } = useLocalSearchParams<{
    date?: string; meal?: string; method?: string; name?: string; search?: string; localOnly?: string;
  }>();
  const account = useNutritionAccount();
  const [openedAsGuest] = useState(!account);
  const today = new Date();
  const selected = typeof requested === 'string' ? parseWeekDate(requested) : null;
  const date = selected && (account || toLocalDate(selected) <= toLocalDate(today)) ? selected : today;
  if (account && openedAsGuest) return <Redirect href={{ pathname: '/food', params: { date: toLocalDate(date) } }} />;
  const parsedMeal = MealSchema.safeParse(meal).data;
  const key = [toLocalDate(date), account, parsedMeal, method, localOnly].join(':');
  if (account && method === 'recipes' && parsedMeal) return <Recipes key={key} date={toLocalDate(date)} meal={parsedMeal} account={account} />;
  return <FoodDay key={key} date={date} account={account} fixedMeal={!!account && !!parsedMeal}
    initialName={typeof name === 'string' ? name.slice(0, 160) : ''}
    initialSearch={method === 'search' && typeof search === 'string' ? search.slice(0, 160) : ''}
    localOnly={localOnly === '1'}
    initialMeal={parsedMeal}
    initialMode={method === 'search' || method === 'manual' || method === 'photo' || method === 'voice' ? method : 'choose'} />;
}

function FoodDay({ date, account, fixedMeal, initialMeal, initialMode, initialName, initialSearch, localOnly }: {
  date: Date; account: string | null; fixedMeal: boolean; initialMeal?: Meal; initialMode: Mode; initialName: string;
  initialSearch: string;
  localOnly: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const client = useQueryClient();
  const day = toLocalDate(date);
  const entries = useLocal(() => readFoodEntries(day, account), [day, account]);
  const localTargets = usePreferences((state) => state.nutritionGoals);
  const { goals } = useDiaryDay(day);
  const targets = account ? asTargets(goals) : hasUnclaimedGuestGoals() ? localTargets : {};
  const nutritionProfile = usePreferences((state) => state.nutritionProfile);
  const targetMode = usePreferences((state) => state.nutritionTargetMode);
  const hasTargets = Object.values(targets).some((value) => value && value > 0);
  const summary = useMemo(() => foodSummary(entries), [entries]);
  const [mode, setMode] = useState(initialMode);
  const [mealType, setMealType] = useState<Meal>(initialMeal ?? 'snack');
  const [query, setQuery] = useState(initialSearch);
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [manualName, setManualName] = useState(initialName);
  const [manualMacros, setManualMacros] = useState(emptyMacros);
  const [saveError, setSaveError] = useState(false);
  const [showMicros, setShowMicros] = useState(false);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const submission = useRef<string | null>(null);
  const saving = useRef(false);
  const parsedQuery = parseFoodQuery(query);
  const term = parsedQuery.query.trim().slice(0, 100);
  const [submittedTerm, setSubmittedTerm] = useState(term);
  const useRemoteCatalog = !localOnly && mode === 'search';
  useEffect(() => {
    if (!useRemoteCatalog) return;
    const timer = setTimeout(() => setSubmittedTerm(term), foodSearchDebounceMs);
    return () => clearTimeout(timer);
  }, [term, useRemoteCatalog]);
  const results = useMemo(() => mode === 'search' ? searchFood(parsedQuery.query) : [], [mode, parsedQuery.query]);
  const searchCurrent = useRemoteCatalog && submittedTerm === term;
  const productQuery = useInfiniteQuery({
    queryKey: ['food-search', account, 'draft', submittedTerm],
    enabled: searchCurrent,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ signal, pageParam }) => foodApi.search(submittedTerm, false, signal, account ?? undefined, pageParam),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    staleTime: foodSearchStaleMs,
    retry: false,
  });
  const allCatalogFoods = useMemo(() => [...new Map((productQuery.data?.pages ?? [])
    .flatMap(({ foods }) => foods.map((food) => [food.id, food] as const))).values()], [productQuery.data]);
  const catalogFoods = searchCurrent ? allCatalogFoods : [];
  const searching = useRemoteCatalog && (!searchCurrent || productQuery.isPending);
  const [loadingProduct, setLoadingProduct] = useState(false);
  const [productError, setProductError] = useState(false);
  const lookup = useRef(0);
  const invalidQueryGrams = parsedQuery.grams !== null && !validGrams(parsedQuery.grams);
  const meal = draft.map(toMealItem);
  const plannedTotals = summarizeNutrition(meal.map((item) => item?.nutrients ?? {}));
  const readyMeal = draft.length > 0 && meal.every((item) => item !== null);
  const manualPairs = macroKeys.map((key) => [key, parseNumber(manualMacros[key])] as const);
  const invalidManual = manualPairs.some(([key, value]) => manualMacros[key].trim() && (
    value === null || value < 0 || value > (key === 'kcal' ? 50_000 : 5000)
  ));

  function chooseMode(next: Mode) {
    lookup.current++;
    setLoadingProduct(false);
    setProductError(false);
    setEditing(null);
    setQuery('');
    setMode(next);
  }

  function updateDraft(item: Omit<DraftItem, 'id'>) {
    const id = editing ?? randomUUID();
    setDraft((current) => editing === null
      ? [...current, { ...item, id }]
      : current.map((old) => old.id === id ? { ...item, id } : old));
    chooseMode('review');
  }

  async function selectCatalog(food: Food) {
    if (invalidQueryGrams || loadingProduct) return;
    const current = ++lookup.current;
    setLoadingProduct(true);
    setProductError(false);
    try {
      const card = await client.fetchQuery(foodProductQuery(food.id, account));
      if (current !== lookup.current || account !== nutritionAccount(useAuthStore.getState().session)) return;
      const previous = draft.find((item) => item.id === editing);
      const quantity = parsedQuery.grams ?? (card.serving_unit === (previous?.unit ?? 'g') ? parseNumber(previous?.grams ?? '') : null);
      const portionSize = card.servings.find((serving) => !serving.is_default)?.grams;
      updateDraft({ text: card.name, catalog: card, portionSize, unit: card.serving_unit,
        grams: String(quantity ?? (card.serving_unit === 'portion' ? 1 : portionSize ?? 100)),
        estimated: quantity === null || previous?.estimated });
    } catch {
      if (current === lookup.current) setProductError(true);
    } finally {
      if (current === lookup.current) setLoadingProduct(false);
    }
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
      const id = randomUUID();
      return {
        id, text: food?.name[locale] ?? item.query, food, uncertain: true,
        grams: item.grams === null ? '' : String(item.grams), estimated: item.estimated,
      };
    });
    setDraft((current) => [...current, ...suggestions]);
    chooseMode('review');
  }

  function save() {
    if (!readyMeal || saving.current || account !== nutritionAccount(useAuthStore.getState().session)) return;
    saving.current = true;
    const id = submission.current ??= randomUUID();
    try {
      const positions = draft.map((item, index) => {
        const sourceId = 'capture:' + id + ':' + item.id;
        if (item.catalog) return capturedProduct({ date: day, meal: mealType }, sourceId, item.catalog,
          parseNumber(item.grams)!, item.unit ?? 'g', item.portionSize)!;
        return { ...foodPositions(day, { id, text: item.text, meal: mealType, items: [meal[index]!] })[0]!, source_id: sourceId };
      });
      const text = draft.map((item) => item.text).join(', ');
      const local = { kcal: plannedTotals.amounts.kcal, items: meal.filter((item) => item !== null) };
      mutate(() => account
        ? queueDiaryPositions(account, day, mealType, id, text, positions, local)
        : addFoodEntry(day, { id, text, meal: mealType, ...local }));
      setDraft([]);
      setTranscript(null);
      setSaveError(false);
      chooseMode('choose');
      if (account) {
        void refreshFoodTransfer(client, account);
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/food', params: { date: day } });
      } else {
        submission.current = null;
        saving.current = false;
      }
    } catch {
      saving.current = false;
      setSaveError(true);
    }
  }

  return (
    <Screen>
      {mode !== 'search' && <Card>
        <View style={styles.card}>
          <ThemedText type="section" accessibilityRole="header">
            {day === toLocalDate(new Date())
              ? t('tabs.today')
              : new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date)}
          </ThemedText>
          {fixedMeal && <ThemedText type="smallBold">{labels.meals[mealType]}</ThemedText>}
          {!account && hasUnclaimedGuestGoals() && nutritionProfile && targetMode === 'estimated' && (
            <ThemedText type="smallBold" themeColor="accent">{t(`nutritionSetup.goals.${nutritionProfile.goal}`)}</ThemedText>
          )}
          {hasTargets || entries.length > 0 ? <NutritionProgress summary={summary} targets={targets} />
            : <ThemedText type="small" themeColor="textSecondary">{t('food.noEntries')}</ThemedText>}
          {mode === 'choose' && (
            <Button compact variant="secondary" title={t(hasTargets ? 'nutritionSetup.recalculate' : 'nutritionSetup.calculate')}
              onPress={() => router.push('/nutrition-setup')} />
          )}
        </View>
      </Card>}

      {mode === 'choose' ? (
        <View style={styles.stack}>
          <Button title={t('food.search')} onPress={() => chooseMode('search')} />
          <View style={styles.actions}>
            <View style={styles.action}><Button title={t('food.photo')} variant="secondary" onPress={() => chooseMode('photo')} /></View>
            <View style={styles.action}><Button title={t('food.voice')} variant="secondary" onPress={() => chooseMode('voice')} /></View>
          </View>
        </View>
      ) : mode !== 'search' && (
        <Button
          title={t(draft.length > 0 ? 'food.backToMeal' : 'food.otherMethod')}
          variant="secondary"
          onPress={() => chooseMode(mode !== 'review' && draft.length ? 'review' : 'choose')}
        />
      )}

      {mode === 'search' && (
        <View style={styles.stack}>
          {initialMeal && <ThemedText type="smallBold" themeColor="textSecondary">
            {`${labels.meals[mealType]} · ${new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)}`}
          </ThemedText>}
          <CatalogSearchField labels={labels} query={query} placeholder={t('food.searchPlaceholder')} maxLength={160}
            onChange={(text) => { lookup.current++; setLoadingProduct(false); setProductError(false); setQuery(text); }} />
          <CatalogActions labels={labels} loading={productQuery.isFetchingNextPage}
            onMore={searchCurrent && productQuery.hasNextPage ? () => void productQuery.fetchNextPage() : undefined}>
            <CatalogAction title={t('food.manual')} disabled={loadingProduct}
              onPress={() => openManual(draft.find((item) => item.id === editing))} />
            <CatalogAction title={t('food.otherMethod')} onPress={() => chooseMode('choose')} />
            {draft.length > 0 && <CatalogAction title={t('food.backToMeal')} onPress={() => chooseMode('review')} />}
          </CatalogActions>
          {loadingProduct && <ThemedText type="small" themeColor="textSecondary">{labels.loading}</ThemedText>}
          {invalidQueryGrams && <ThemedText themeColor="danger">{t('food.invalidGrams')}</ThemedText>}
          {catalogFoods.map((food) =>
            <FoodResult key={food.id} food={food} labels={labels} locale={locale}
              disabled={loadingProduct || invalidQueryGrams} onPress={() => void selectCatalog(food)} />)}
          {(productError || (searchCurrent && productQuery.isError)) &&
            <ThemedText themeColor="danger">{t('food.networkError')}</ThemedText>}
          {results.map((food) => {
            const grams = validGrams(parsedQuery.grams) ? parsedQuery.grams : food.defaultGrams;
            const values = nutrientsFor(food, grams);
            return (
              <CatalogResult key={food.id} name={food.name[locale]} amounts={values} labels={labels} locale={locale}
                basis={`${nutritionNumber(grams, locale)} ${labels.grams}`} disabled={invalidQueryGrams || loadingProduct}
                onPress={() => selectFood(food)} />
            );
          })}
          {searching && results.length === 0 && <ThemedText themeColor="textSecondary">{labels.loading}</ThemedText>}
          {results.length === 0 && catalogFoods.length === 0 && !searching && !productQuery.isError &&
            <ThemedText>{t('food.noProduct')}</ThemedText>}
        </View>
      )}

      {(mode === 'photo' || mode === 'voice') && (
        <View style={styles.stack}>
          <FoodMedia key={mode} mode={mode} onRecognized={recognize} />
          <Button title={t('food.search')} variant="secondary" onPress={() => chooseMode('search')} />
          <Button title={t('food.manual')} variant="secondary" onPress={() => openManual()} />
        </View>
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
              updateDraft({ text: manualName.trim(), grams: previous?.grams || '1', unit: previous?.unit ?? (previous?.grams ? 'g' : 'portion'), manual });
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
                <CatalogIdentity {...(item.catalog ? foodIdentity(item.catalog, locale) : { name: item.text })} heading />
                {meal[index] && !item.manual && <PortionFacts labels={labels} locale={locale} amounts={meal[index]!.nutrients}
                  basis={`${item.grams} ${t(`recipes.units.${item.unit ?? 'g'}`)}`} />}
                {(item.food || item.catalog || item.manual) && (
                  <TextField
                    label={t('recipes.quantity')}
                    value={item.grams}
                    keyboardType="decimal-pad"
                    maxLength={8}
                    onChangeText={(grams) => setDraft((current) => current.map((entry) => entry.id === item.id ? {
                      ...entry, grams, estimated: false,
                    } : entry))}
                  />
                )}
                {(item.catalog || item.manual) && <View style={styles.actions}>
                  {(item.manual ? ['g', 'ml', 'portion'] as const
                    : item.catalog!.serving_unit !== 'portion' && item.portionSize
                      ? [item.catalog!.serving_unit, 'portion'] as const : [item.catalog!.serving_unit]).map((unit) =>
                    <Chip key={unit} label={t(`recipes.units.${unit}`)} selected={item.unit === unit}
                      onPress={() => setDraft((current) => current.map((entry) => entry.id === item.id ? { ...entry, unit } : entry))} />)}
                </View>}
                {(item.food || item.catalog || item.manual) && !validGrams(parseNumber(item.grams)) && (
                  <ThemedText themeColor="danger">{t('food.invalidGrams')}</ThemedText>
                )}
                {item.estimated && item.grams !== '' && <ThemedText type="small" themeColor="textSecondary">{t('food.estimated')}</ThemedText>}
                {item.uncertain && <ThemedText type="small" themeColor="textSecondary">
                  {t(item.food ? 'food.tentativeMatch' : 'food.reviewUnmatched')}
                </ThemedText>}
                {meal[index] && item.manual && <FoodTotals summary={summarizeNutrition([meal[index]!.nutrients])} />}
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
                {!item.manual && <Button title={t('food.manual')} variant="secondary" onPress={() => openManual(item)} />}
              </View>
            </Card>
          ))}
          {draft.length > 1 && <FoodTotals summary={plannedTotals} />}
          <Button title={t('food.addMore')} variant="secondary" onPress={() => chooseMode('choose')} />
          {!fixedMeal && <View style={styles.actions}>
            {MealSchema.options.map((option) => <Chip key={option} selected={mealType === option}
              label={labels.meals[option]} onPress={() => setMealType(option)} />)}
          </View>}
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
          {showMicros && <View style={styles.stack}>
            {offlineDiaryMicroRows(summary, locale, labels).map(({ key, name, value }) => (
              <View key={key} style={styles.microRow}>
                <ThemedText type="small">{name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">{value}</ThemedText>
              </View>
            ))}
          </View>}
        </Panel>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  microRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.sm },
  entry: { gap: Spacing.xs },
  entryBody: { gap: Spacing.xs, paddingBottom: Spacing.sm, paddingLeft: Spacing.sm },
  stack: { gap: Spacing.sm },
  actions: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  action: { flex: 1, minWidth: 116 },
  card: { padding: Layout.cardPadding, gap: Spacing.sm },
});
