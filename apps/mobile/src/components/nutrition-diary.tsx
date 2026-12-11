import { normalizeBarcode, parseNumber, summarizeDiary } from '@mvp/domain';
import {
  type CreateFoodSchema, type DailyNutrientKey, type DiaryEntry, type DiaryResponse, type FoodDetail, type FoodGoals,
  gramsSchema, MealSchema, type Meal, NutritionGoalsSchema, type NutritionProfileNameSchema,
} from '@mvp/schemas';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { z } from 'zod';

import { ContentLayout, Layout, Radius, Spacing } from '@/constants/theme';
import { workoutCalendarDays } from '@/data/history';
import { useLocale } from '@/hooks/use-locale';
import { useFoodGoals, useFoodTransfer } from '@/hooks/use-food-account';
import { useTheme } from '@/hooks/use-theme';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { ApiRequestError } from '@/lib/api';
import { foodApi, foodProductQuery } from '@/lib/food-api';
import { asTargets, saveAccountGoals } from '@/lib/food-goals';
import { dailyReference, diaryAmount, diaryMacroProgress, diaryNutrients, type FoodCopy, foodCopy, nutrientName, nutrientUnit, nutritionNumber } from '@/lib/food-copy';
import { confirmedServing, createFoodScan, type DiaryTarget } from '@/lib/food-scan';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate } from '@/lib/week';

import { Button } from './button';
import { Chip } from './chip';
import { DiaryHistory, RepeatMealForm } from './diary-tools';
import { EntranceView } from './entrance';
import { CustomFoodForm, FoodIconButton, FoodProduct, FoodSearch, NutrientRows } from './food-product';
import { FoodScanner } from './food-scanner';
import { ScreenGlow } from './gradients';
import { ScrollReveal } from './motion';
import { NutritionProgress } from './nutrition-progress';
import { ScreenHeader } from './screen-header';
import { ScrollEdge } from './scroll-edge';
import { SwipePage, SwipeViewport, useSwipePager } from './swipe-pager';
import { ThemedText } from './themed-text';
import { ToggleSwitch } from './toggle-switch';
import { LinkRow, Panel, Screen, ScreenActions, ScreenScroll, TextField } from './ui';
import { DateHeaderStrip } from './week-strip';

type Dialog = { mode: 'search'; target: DiaryTarget; chooseMeal?: boolean } |
  { mode: 'scanner'; target: DiaryTarget; scan: ReturnType<typeof createFoodScan> } |
  { mode: 'product'; target: DiaryTarget; food: FoodDetail; sourceId: string; fromScanner?: boolean } |
  { mode: 'create'; target: DiaryTarget; barcode: string; needsReview?: boolean } |
  { mode: 'history'; date: string } |
  { mode: 'repeat'; target: DiaryTarget } |
  { mode: 'edit'; entry: DiaryEntry } |
  { mode: 'micro' | 'goals' };

const goalFields = [
  ['kcal_target', 'kcal'], ['protein_g', 'protein'], ['fat_g', 'fat'], ['carbs_g', 'carbs'],
] as const;
const meals = MealSchema.options;
const mealExpandTiming = { ...nativeTiming, duration: 220 };
const mealAppearance = {
  breakfast: { icon: 'partly-sunny-outline', color: 'highlight', background: 'highlightSoft' },
  lunch: { icon: 'sunny-outline', color: 'accent', background: 'accentSoft' },
  dinner: { icon: 'moon-outline', color: 'activityInk', background: 'activitySoft' },
  snack: { icon: 'cafe-outline', color: 'nutritionInk', background: 'nutritionSoft' },
} as const satisfies Record<Meal, { icon: ComponentProps<typeof Ionicons>['name']; color: ThemeColor; background: ThemeColor }>;
const displayNutrients = [
  'calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg', 'sodium_mg', 'zinc_mg',
  'vit_a_mcg', 'vit_c_mg', 'vit_d_mcg', 'vit_b12_mcg',
] as const satisfies readonly DailyNutrientKey[];
const entryUnit = (entry: DiaryEntry, labels: FoodCopy) =>
  entry.serving_unit === 'portion' ? labels.serving : labels[entry.serving_unit === 'ml' ? 'ml' : 'grams'];
const scanErrors = {
  offline: 'scanOffline', food_lookup_timeout: 'scanTimeout', food_lookup_upstream: 'scanUpstream', network: 'scanNetwork',
} as const;

export function NutritionDiary() {
  const account = useNutritionAccount();
  return <Diary key={account ?? 'guest'} account={account} />;
}

function Diary({ account }: { account: string | null }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const router = useRouter();
  const { date: routeDate, calendarDate } = useLocalSearchParams<{ date?: string; calendarDate?: string }>();
  const theme = useTheme();
  const query = useQueryClient();
  const today = calendarDayIndex(new Date());
  const initialDate = routeDate ? parseWeekDate(routeDate) : null;
  const initialDay = initialDate ? calendarDayIndex(initialDate) : today;
  const { page: day, position, width, gesture, jumpTo, turnTo } = useSwipePager(initialDay);
  const date = toLocalDate(dateFromCalendarDay(day));
  const { recorded } = useLocal(workoutCalendarDays);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const activeDialog = useRef<Dialog | null>(null);
  const [scanPending, setScanPending] = useState(false);
  const [scanError, setScanError] = useState<typeof scanErrors[keyof typeof scanErrors] | 'error' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [removed, setRemoved] = useState<DiaryEntry | null>(null);
  const operation = useRef(false);
  const { data, goals: dailyGoals } = useDiaryDay(dialog?.mode === 'product' ? dialog.target.date : date,
    dialog?.mode === 'product' || dialog?.mode === 'micro');
  const goals = useFoodGoals(dialog?.mode === 'goals');
  const transfer = useFoodTransfer();

  useEffect(() => {
    jumpTo(initialDay);
  }, [initialDay, jumpTo]);

  useFocusEffect(useCallback(() => {
    if (!calendarDate) return;
    const selected = parseWeekDate(calendarDate);
    if (selected) jumpTo(calendarDayIndex(selected));
    router.setParams({ calendarDate: undefined });
  }, [calendarDate, jumpTo, router]));

  useFocusEffect(useCallback(() => () => {
    if (activeDialog.current?.mode === 'scanner') activeDialog.current.scan.cancel();
    activeDialog.current = null;
    setDialog(null);
  }, []));

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), 8000);
    return () => clearTimeout(timer);
  }, [removed]);

  function show(next: Dialog | null) {
    if (activeDialog.current?.mode === 'scanner') activeDialog.current.scan.cancel();
    activeDialog.current = next;
    setScanPending(false);
    setScanError(null);
    setError(false);
    setDialog(next);
  }
  const cardKey = (code: string) => ['food-card-by-barcode', account, code];
  function showProduct(target: DiaryTarget, food: FoodDetail, fromScanner = false, lookupCode?: string) {
    const code = lookupCode ?? (food.barcode && normalizeBarcode(food.barcode));
    if (code) query.setQueryData(cardKey(code), food);
    query.setQueryData(foodProductQuery(food.id, account).queryKey, food);
    show({ mode: 'product', target, food, sourceId: randomUUID(), fromScanner });
  }
  function showScanner(target: DiaryTarget) {
    const scan = createFoodScan(target, (barcode, signal) => foodApi.barcode(barcode, account ?? undefined, signal));
    show({ mode: 'scanner', target, scan });
  }
  function openLog({ date, meal }: DiaryTarget, method: 'manual' | 'photo' | 'voice' | 'recipes', name?: string) {
    show(null);
    router.push({ pathname: '/food-offline', params: { date, meal, method, name } });
  }
  function openFoodSearch({ date, meal }: DiaryTarget, { search, localOnly }: { search?: string; localOnly?: boolean } = {}) {
    show(null);
    router.push({ pathname: '/food-offline', params: { date, meal, method: 'search', search, localOnly: localOnly ? '1' : undefined } });
  }
  function openDay(day: string) {
    const selected = parseWeekDate(day);
    if (selected) jumpTo(calendarDayIndex(selected));
    show(null);
  }
  function run(action: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(false);
    void action().catch(() => setError(true)).finally(() => {
      operation.current = false;
      setBusy(false);
    });
  }
  async function reload() {
    await Promise.all([
      query.invalidateQueries({ queryKey: ['food-diary', account] }),
      query.invalidateQueries({ queryKey: ['food-search', account] }),
    ]);
  }
  async function add(product: Extract<Dialog, { mode: 'product' }>, grams: number, profile: z.infer<typeof NutritionProfileNameSchema>, option?: string) {
    if (!account) return;
    await foodApi.savePosition({ ...confirmedServing(product.target, product.food.id, grams, product.sourceId), nutrition_profile: profile,
      serving_option: option }, account);
    if (activeDialog.current === product) show(null);
    await reload();
  }

  const footer = account && removed ? <ScreenActions>
    <View style={styles.row} accessibilityLiveRegion="polite">
      <ThemedText style={styles.grow}>{labels.removed}</ThemedText>
      <Button compact title={labels.undo} loading={busy} onPress={() => run(async () => {
        await foodApi.restore(removed.id, account);
        setRemoved(null);
        await reload();
      })} />
    </View>
  </ScreenActions> : undefined;
  let dialogTitle = '';
  let dialogBody: ReactNode = null;

  if (dialog?.mode === 'search' && account) {
    const search = dialog;
    const { target } = search;
    dialogTitle = search.chooseMeal ? labels.search : `${labels.search} · ${labels.meals[target.meal]}`;
    dialogBody = <FoodSearch labels={labels} locale={locale} account={account}
      mealPicker={search.chooseMeal && <View style={styles.chips}>
        {meals.map((meal) => <Chip key={meal} label={labels.meals[meal]} selected={target.meal === meal}
          disabled={busy} onPress={() => show({ ...search, target: { ...target, meal } })} />)}
      </View>}
      onScan={() => showScanner(target)} onCreate={() => show({ mode: 'create', target, barcode: '' })}
      onOfflineSearch={(search) => openFoodSearch(target, { search, localOnly: true })}
      otherMethods={<>
        <Button variant="secondary" title={t('food.manual')} onPress={() => openLog(target, 'manual')} />
        <Button variant="secondary" title={t('food.photo')} onPress={() => openLog(target, 'photo')} />
        <Button variant="secondary" title={t('food.voice')} onPress={() => openLog(target, 'voice')} />
        <Button variant="secondary" title={t('recipes.title')} onPress={() => openLog(target, 'recipes')} />
      </>}
      onSelect={(food) => run(async () => {
        const card = await query.fetchQuery(foodProductQuery(food.id, account));
        if (activeDialog.current === search) showProduct(target, card);
      })} />;
  } else if (dialog?.mode === 'scanner') {
    dialogTitle = labels.scan;
    const { scan, target } = dialog;
    dialogBody = <FoodScanner labels={labels} busy={scanPending} lookupError={scanError && labels[scanError]}
      onRetry={() => showScanner(target)} onManual={() => openLog(target, 'manual')}
      onCode={(barcode) => void scan.submit(barcode, {
        start: () => setScanPending(true),
        resolved: (result, target) => {
          if (result.found) showProduct(target, result.food, true, barcode);
          else show({ mode: 'create', target, barcode, needsReview: !!result.review_reasons?.length });
        },
        failed: (error) => {
          setScanPending(false);
          setScanError(error instanceof ApiRequestError ? scanErrors[error.code as keyof typeof scanErrors] ?? 'error' : 'error');
        },
      })} />;
  } else if (dialog?.mode === 'product') {
    dialogTitle = labels.product;
    const product = dialog;
    const { food, target } = product;
    dialogBody = <FoodProduct key={food.id} food={food} labels={labels} locale={locale} goals={dailyGoals}
      scanned={product.fromScanner}
      busy={busy} addLabel={`${labels.add} · ${labels.meals[target.meal]}`} onAdd={(grams, profile, option) => run(() => add(product, grams, profile, option))}
      onComplete={() => openLog(target, 'manual', food.name)} />;
  } else if (dialog?.mode === 'create' && account) {
    dialogTitle = labels.create;
    const form = dialog;
    const { target, barcode } = form;
    dialogBody = <>
      {!!barcode && <ThemedText accessibilityRole="alert">{form.needsReview ? labels.barcodeReview : labels.scanMiss}</ThemedText>}
      <CustomFoodForm barcode={barcode} labels={labels} busy={busy}
        onSave={(input: z.input<typeof CreateFoodSchema>) => run(async () => {
          const food = await foodApi.create(input, account);
          if (activeDialog.current === form) showProduct(target, food, !!barcode);
        })} />
    </>;
  } else if (dialog?.mode === 'history' && account) {
    dialogTitle = labels.history;
    dialogBody = <DiaryHistory date={dialog.date} account={account} labels={labels} locale={locale} openDay={openDay} />;
  } else if (dialog?.mode === 'repeat' && account) {
    dialogTitle = labels.repeatMeal;
    const repeat = dialog;
    dialogBody = <RepeatMealForm {...repeat.target} account={account} labels={labels}
      done={(day) => { if (activeDialog.current === repeat) openDay(day); }} />;
  } else if (dialog?.mode === 'micro') {
    dialogTitle = labels.micro;
    dialogBody = data && <Panel>
      <NutrientRows amounts={data.totals} completeness={data.completeness}
        keys={displayNutrients} targets={dailyGoals?.micro_targets} labels={labels}
        locale={locale} progress />
    </Panel>;
  } else if (dialog?.mode === 'goals' && account) {
    dialogTitle = labels.goals;
    dialogBody = goals.isSuccess ? <GoalEditor initial={goals.data.goals} labels={labels} locale={locale} busy={busy}
      onSave={(value) => run(async () => {
        await saveAccountGoals(query, account, value);
        show(null);
      })} /> : goals.isError ? <Button title={labels.retry} onPress={() => void goals.refetch()} /> :
      <ThemedText>{labels.loading}</ThemedText>;
  } else if (dialog?.mode === 'edit' && account) {
    dialogTitle = labels.edit;
    const { entry } = dialog;
    dialogBody = <EntryEditor entry={entry} labels={labels} busy={busy} onSave={(grams, meal_type) => run(async () => {
      await foodApi.change(entry.id, { grams, meal_type }, account);
      show(null);
      await reload();
    })} onRemove={() => run(async () => {
      setRemoved(await foodApi.remove(entry.id, account));
      show(null);
      await reload();
    })} />;
  }

  return (
    <GestureHandlerRootView style={styles.grow}>
      <EntranceView screen style={[styles.grow, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <ScreenHeader title={labels.title} solid backInTitle
          onBack={() => router.canGoBack() ? router.back() : router.replace('/')}>
          <DateHeaderStrip today={today} selected={day} position={position} recorded={recorded} onSelect={turnTo}
            onOpenCalendar={() => {
              router.navigate({ pathname: '/calendar', params: { source: 'food' } });
              jumpTo(calendarDayIndex(new Date()));
            }} />
          <View style={styles.searchEntry}>
            <View style={[styles.searchSurface, { backgroundColor: theme.backgroundElement }]}>
              <LinkRow icon="search-outline" title={labels.search} onPress={() => {
                const target: DiaryTarget = { date, meal: 'snack' };
                if (account) show({ mode: 'search', target, chooseMeal: true });
                else openFoodSearch(target);
              }} />
            </View>
          </View>
        </ScreenHeader>
        {account && (transfer.isFetching || transfer.isError || !!transfer.data) && (
          <Panel>
            <ThemedText accessibilityLiveRegion="polite">
              {transfer.isFetching ? labels.transferBusy : transfer.isError ? labels.transferFailed : labels.transferDone}
            </ThemedText>
            {transfer.isError && <Button compact title={labels.retry} onPress={() => void transfer.refetch()} />}
          </Panel>
        )}
        <ScrollEdge>
          <SwipeViewport gesture={gesture}>
            {[-2, -1, 0, 1, 2].map((offset) => {
              const index = day + offset;
              return (
                <SwipePage key={index} index={index} active={offset === 0} position={position} width={width}>
                  {Math.abs(offset) <= 1 && <DiaryDay date={toLocalDate(dateFromCalendarDay(index))}
                    active={offset === 0} hasFooter={footer !== undefined} signedIn={!!account}
                    error={offset === 0 && error && !dialog} labels={labels} locale={locale} onDialog={show} />}
                </SwipePage>
              );
            })}
          </SwipeViewport>
        </ScrollEdge>
        {footer}
      </EntranceView>
      {account && dialog && <DiarySheet title={dialogTitle} labels={labels} busy={busy} close={() => {
        if (dialog.mode === 'product' && dialog.fromScanner || dialog.mode === 'create' && dialog.barcode) showScanner(dialog.target);
        else if (dialog.mode === 'scanner') show({ mode: 'search', target: dialog.target });
        else show(null);
      }}>
        {error && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>}
        {dialogBody}
      </DiarySheet>}
    </GestureHandlerRootView>
  );
}

function DiaryDay({ date, active, hasFooter, signedIn, error, labels, locale, onDialog }: Readonly<{
  date: string; active: boolean; hasFooter: boolean; signedIn: boolean; error: boolean;
  labels: FoodCopy; locale: string; onDialog: (dialog: Dialog) => void;
}>) {
  const router = useRouter();
  const day = useDiaryDay(date);
  const data = day.data;
  const openOffline = () => router.push({ pathname: '/food-offline', params: { date } });

  return (
    <ScreenScroll active={active} hasFooter={hasFooter}>
      {!signedIn ? (
        <Panel title={labels.title}>
          <Button title={labels.signIn} onPress={() => router.push('/sign-in')} />
          <Button variant="secondary" title={labels.previousLocal} onPress={openOffline} />
        </Panel>
      ) : <>
        <LinkRow title={labels.history} icon="calendar-outline" onPress={() => onDialog({ mode: 'history', date })} />
        <LinkRow title={labels.repeatMeal} icon="repeat-outline" onPress={() => onDialog({
          mode: 'repeat', target: { date: toLocalDate(dateFromCalendarDay(calendarDayIndex(parseWeekDate(date)!) - 1)), meal: 'lunch' },
        })} />
        {error && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>}
        {day.isPending && <ThemedText>{labels.loading}</ThemedText>}
        {day.isError && <Panel>
          <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>
          <Button variant="secondary" title={labels.retry} onPress={() => void day.refetch()} />
          <Button variant="secondary" title={labels.previousLocal} onPress={openOffline} />
        </Panel>}
        {data && (
          <View style={styles.day}>
            <ScrollReveal><Summary data={{ ...data, goals: day.goals, training_day: day.training }} labels={labels}
              past={date < toLocalDate(new Date())}
              onMicros={() => onDialog({ mode: 'micro' })} onGoals={() => onDialog({ mode: 'goals' })} /></ScrollReveal>
            {meals.map((meal, index) => {
              const summary = summarizeDiary(data.meals[meal]);
              return <ScrollReveal key={meal} index={index + 1}>
              <Panel>
                <View style={styles.row}>
                  <View style={styles.grow}>
                    <ThemedText type="section" accessibilityRole="header">{labels.meals[meal]}</ThemedText>
                    {!!summary.count && <ThemedText type="small" style={styles.numeric}>
                      {diaryAmount(summary.totals.kcal, summary.completeness.kcal, locale, labels, labels.kcal)}
                    </ThemedText>}
                  </View>
                  <FoodIconButton icon="add" label={`${labels.add} · ${labels.meals[meal]}`}
                    onPress={() => onDialog({ mode: 'search', target: { date, meal } })} />
                </View>
                {!data.meals[meal].length && <ThemedText themeColor="textSecondary">{labels.empty}</ThemedText>}
                {data.meals[meal].map((entry) => (
                  <LinkRow key={entry.id} title={entry.food_name_snapshot}
                    subtitle={`${nutritionNumber(entry.grams, locale)} ${entryUnit(entry, labels)} · ${entry.unknown_macros.includes('kcal') ? '—' : nutritionNumber(entry.kcal, locale) + ' ' + labels.kcal}`}
                    onPress={() => onDialog({ mode: 'edit', entry })} />
                ))}
                {!!summary.count && <Button variant="secondary" title={labels.repeatMeal}
                  onPress={() => onDialog({ mode: 'repeat', target: { date, meal } })} />}
              </Panel>
            </ScrollReveal>;
            })}
          </View>
        )}
      </>}
    </ScreenScroll>
  );
}

function DiarySheet({ title, children, labels, busy, close }: Readonly<{
  title: string; children: ReactNode; labels: FoodCopy; busy: boolean; close(): void;
}>) {
  const theme = useTheme();
  return (
    <Modal animationType="none" presentationStyle="pageSheet" onRequestClose={() => { if (!busy) close(); }}>
      <SafeAreaView edges={['top']} style={[styles.grow, { backgroundColor: theme.background }]}>
        <ScreenHeader title={title} safeTop={false}
          trailing={<FoodIconButton icon="close" label={labels.close} disabled={busy} onPress={close} />} />
        <Screen>{children}</Screen>
      </SafeAreaView>
    </Modal>
  );
}

function Summary({ data, labels, past, onMicros, onGoals }: Readonly<{
  data: DiaryResponse; labels: FoodCopy; past: boolean; onMicros(): void; onGoals(): void;
}>) {
  const summary = diaryMacroProgress(data);
  return (
    <Panel title={labels.summary}>
      {data.training_day && <ThemedText type="small" themeColor="accent">{labels.training}</ThemedText>}
      {summary.count > 0 ? <NutritionProgress summary={summary} targets={asTargets(data.goals)} />
        : <ThemedText themeColor="textSecondary">{labels.empty}</ThemedText>}
      {past && !!data.goals && summary.count > 0 && <ThemedText type="small" themeColor="textSecondary">{labels.currentGoal}</ThemedText>}
      <LinkRow title={labels.micro} icon="nutrition-outline" onPress={onMicros} />
      <LinkRow title={labels.goals} icon="options-outline" onPress={onGoals} />
    </Panel>
  );
}

function EntryEditor({ entry, labels, busy, onSave, onRemove }: Readonly<{
  entry: DiaryEntry; labels: FoodCopy; busy: boolean; onSave(grams: number, meal: Meal): void; onRemove(): void;
}>) {
  const [amount, setAmount] = useState(String(entry.grams));
  const [meal, setMeal] = useState(entry.meal_type);
  const number = gramsSchema.safeParse(parseNumber(amount));
  return (
    <Panel title={entry.food_name_snapshot}>
      <TextField label={`${labels.weight} · ${entryUnit(entry, labels)}`} value={amount} onChangeText={setAmount} inputMode="decimal" />
      <View style={styles.chips}>
        {meals.map((key) => <Chip key={key} onCard label={labels.meals[key]} selected={key === meal}
          onPress={() => setMeal(key)} />)}
      </View>
      <Button title={labels.save} disabled={!number.success} loading={busy}
        onPress={() => { if (number.success) onSave(number.data, meal); }} />
      <Button variant="secondary" title={labels.remove} disabled={busy} onPress={onRemove} />
    </Panel>
  );
}

function GoalEditor({ initial, labels, locale, busy, onSave }: Readonly<{
  initial: FoodGoals | null; labels: FoodCopy; locale: string; busy: boolean; onSave(value: FoodGoals): void;
}>) {
  const [adjust, setAdjust] = useState(Boolean(initial?.training_day_kcal_delta || initial?.training_day_carbs_delta));
  const [values, setValues] = useState<Record<string, string>>({
    kcal_target: String(initial?.kcal_target ?? ''), protein_g: String(initial?.protein_g ?? ''),
    fat_g: String(initial?.fat_g ?? ''), carbs_g: String(initial?.carbs_g ?? ''),
    training_day_kcal_delta: String(initial?.training_day_kcal_delta ?? ''),
    training_day_carbs_delta: String(initial?.training_day_carbs_delta ?? ''),
    ...Object.fromEntries(Object.entries(initial?.micro_targets ?? {}).map(([key, value]) => [key, String(value)])),
  });
  const [invalid, setInvalid] = useState(false);
  const edit = (key: string) => (value: string) => { setValues((old) => ({ ...old, [key]: value })); setInvalid(false); };
  const n = (key: string) => parseNumber(values[key] ?? '');
  function save() {
    const targets = { ...initial?.micro_targets };
    for (const key of diaryNutrients) {
      if (values[key]?.trim()) targets[key] = n(key) ?? -1;
      else delete targets[key];
    }
    const parsed = NutritionGoalsSchema.safeParse({
      ...Object.fromEntries(goalFields.map(([key]) => [key, n(key)])),
      training_day_kcal_delta: adjust && values.training_day_kcal_delta ? n('training_day_kcal_delta') ?? -1 : null,
      training_day_carbs_delta: adjust && values.training_day_carbs_delta ? n('training_day_carbs_delta') ?? -1 : null,
      micro_targets: targets,
    });
    setInvalid(!parsed.success);
    if (parsed.success) onSave(parsed.data);
  }
  return (
    <>
      <Panel>
        {goalFields.map(([key, label]) => <TextField key={key} label={labels[label]} value={values[key] ?? ''}
          onChangeText={edit(key)} inputMode="decimal" />)}
        <View style={styles.row}>
          <ThemedText style={styles.grow}>{labels.adjust}</ThemedText>
          <ToggleSwitch label={labels.adjust} value={adjust} onValueChange={setAdjust} />
        </View>
        {adjust && <>
          <TextField label={labels.moreKcal} value={values.training_day_kcal_delta ?? ''}
            onChangeText={edit('training_day_kcal_delta')} inputMode="decimal" />
          <TextField label={labels.moreCarbs} value={values.training_day_carbs_delta ?? ''}
            onChangeText={edit('training_day_carbs_delta')} inputMode="decimal" />
        </>}
      </Panel>
      <Panel title={labels.micro}>
        {diaryNutrients.map((key) => <TextField key={key} label={`${nutrientName(key, locale)}, ${nutrientUnit(key, labels)}`}
          value={values[key] ?? ''} placeholder={String(dailyReference[key] ?? '')}
          onChangeText={edit(key)} inputMode="decimal" />)}
      </Panel>
      {invalid && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.invalid}</ThemedText>}
      <Button title={labels.save} loading={busy} onPress={save} />
    </>
  );
}

const styles = StyleSheet.create({
  day: { gap: Layout.sectionGap },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  numeric: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  searchEntry: { ...ContentLayout.frame, paddingHorizontal: Layout.gutter, paddingVertical: Spacing.sm },
  searchSurface: { borderRadius: Radius.control, paddingHorizontal: Spacing.md },
});
