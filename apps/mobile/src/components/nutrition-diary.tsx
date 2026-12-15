import { AppIcon as Ionicons } from '@/components/app-icon';
import { normalizeBarcode, parseNumber, summarizeDiary } from '@mvp/domain';
import {
  type CreateFoodSchema, type DailyNutrientKey, type DiaryEntry, type DiaryResponse, type FoodDetail, type FoodGoals,
  gramsSchema, MealSchema, type Meal, NutritionGoalsSchema, type NutritionProfileNameSchema,
} from '@mvp/schemas';
import { useQueryClient } from '@tanstack/react-query';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentProps, Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { z } from 'zod';

import { ContentLayout, Layout, Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { foodDiaryPreview, foodDiaryPreviewDate } from '@/dev/food-diary-preview';
import { useLocale } from '@/hooks/use-locale';
import { useFoodGoals, useFoodTransfer } from '@/hooks/use-food-account';
import { useFoodCalendarDays } from '@/hooks/use-food-calendar-days';
import { useFoodStreak } from '@/hooks/use-food-streak';
import { useTheme } from '@/hooks/use-theme';
import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { ApiRequestError } from '@/lib/api';
import { foodApi, foodProductQuery } from '@/lib/food-api';
import { asTargets, hasUnclaimedGuestGoals, saveAccountGoals } from '@/lib/food-goals';
import { dailyReference, diaryAmount, diaryEntryMacroTotals, diaryGoalShare, diaryMacroProgress, diaryMacroTotals, diaryNutrients, type FoodCopy, foodCopy, nutrientName, nutrientUnit, nutritionNumber } from '@/lib/food-copy';
import { foodSummary, readFoodEntries } from '@/lib/food-log';
import { confirmedServing, createFoodScan, type DiaryTarget } from '@/lib/food-scan';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { nativeTiming } from '@/lib/motion';
import { macroKeys } from '@/lib/nutrition';
import { usePreferences } from '@/lib/preferences';
import { calendarDayIndex, dateFromCalendarDay, parseWeekDate } from '@/lib/week';

import { Button } from './button';
import { Chip } from './chip';
import { EntrancePressable, EntranceView } from './entrance';
import { CustomFoodForm, FoodProduct, FoodSearch, type FoodSearchState, NutrientRows } from './food-product';
import { FoodScanner } from './food-scanner';
import { FoodSearchSheet } from './food-search-sheet';
import { HeaderTabs } from './header-strip';
import { FoodTotals } from './food-totals';
import { ScreenGlow } from './gradients';
import { ScrollReveal } from './motion';
import { NutritionProgress } from './nutrition-progress';
import { ScreenHeader } from './screen-header';
import { ScrollEdge } from './scroll-edge';
import { SwipePage, SwipeViewport, useSwipePager } from './swipe-pager';
import { ThemedText } from './themed-text';
import { ToggleSwitch } from './toggle-switch';
import { LinkRow, Panel, Screen, ScreenActions, ScreenScroll, TabFooter, TextField } from './ui';
import { DateHeaderStrip } from './week-strip';

type Dialog = { mode: 'search'; target: DiaryTarget; tab?: FoodSearchState['tab']; query?: string } |
  { mode: 'scanner'; target: DiaryTarget; scan: ReturnType<typeof createFoodScan> } |
  { mode: 'product'; target: DiaryTarget; food: FoodDetail; sourceId: string; fromScanner?: boolean; returnTo?: FoodSearchState } |
  { mode: 'create'; target: DiaryTarget; barcode: string; needsReview?: boolean } |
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
  const { date: routeDate, calendarDate, addMeal } = useLocalSearchParams<{
    date?: string; calendarDate?: string; addMeal?: string;
  }>();
  const theme = useTheme();
  const query = useQueryClient();
  const today = calendarDayIndex(new Date());
  const initialDate = routeDate ? parseWeekDate(routeDate) : null;
  const initialDay = initialDate ? calendarDayIndex(initialDate) : today;
  const { page: day, position, width, gesture, jumpTo, turnTo } = useSwipePager(initialDay);
  const date = toLocalDate(dateFromCalendarDay(day));
  const [showPreview, setShowPreview] = useState(true);
  const preview = useMemo(() => __DEV__ && Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? foodDiaryPreview(locale) : undefined, [locale]);
  const previewFor = (value: string) => value === foodDiaryPreviewDate && showPreview ? preview : undefined;
  const { days: recorded } = useFoodCalendarDays(date, 'strip');
  const streak = useFoodStreak(today, account);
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

  const show = useCallback((next: Dialog | null) => {
    if (activeDialog.current?.mode === 'scanner') activeDialog.current.scan.cancel();
    activeDialog.current = next;
    setScanPending(false);
    setScanError(null);
    setError(false);
    setDialog(next);
  }, []);

  useFocusEffect(useCallback(() => {
    if (!addMeal) return;
    const meal = MealSchema.safeParse(addMeal).data;
    const targetDay = routeDate ? parseWeekDate(routeDate) : null;
    router.setParams({ addMeal: undefined });
    if (!account || !meal || !targetDay) return;
    jumpTo(calendarDayIndex(targetDay));
    show({ mode: 'search', target: { date: toLocalDate(targetDay), meal } });
  }, [account, addMeal, jumpTo, routeDate, router, show]));

  const cardKey = (code: string) => ['food-card-by-barcode', account, code];
  function showProduct(target: DiaryTarget, food: FoodDetail, fromScanner = false, lookupCode?: string, returnTo?: FoodSearchState) {
    const code = lookupCode ?? (food.barcode && normalizeBarcode(food.barcode));
    if (code) query.setQueryData(cardKey(code), food);
    query.setQueryData(foodProductQuery(food.id, account).queryKey, food);
    show({ mode: 'product', target, food, sourceId: randomUUID(), fromScanner, returnTo });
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
  function addToMeal(target: DiaryTarget) {
    if (account) show({ mode: 'search', target });
    else openFoodSearch(target);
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
  let dialogTabs: ReactNode = null;
  let dialogBody: ReactNode = null;

  if (dialog?.mode === 'search' && account) {
    const search = dialog;
    const { target } = search;
    dialogTitle = labels.catalog;
    const tab = search.tab ?? 'all';
    dialogTabs = <HeaderTabs options={(['all', 'recent', 'mine'] as const).map((value) => ({ value, label: labels[value] }))}
      value={tab} onChange={(next) => { if (!busy && next !== tab) show({ ...search, tab: next }); }} />;
    dialogBody = <FoodSearch labels={labels} locale={locale} account={account} busy={busy}
      tab={tab} initialQuery={search.query} meal={labels.meals[target.meal]}
      onScan={() => showScanner(target)} onCreate={() => show({ mode: 'create', target, barcode: '' })}
      onOfflineSearch={(search) => openFoodSearch(target, { search, localOnly: true })}
      otherMethods={<>
        <Button variant="secondary" title={t('food.manual')} onPress={() => openLog(target, 'manual')} />
        <Button variant="secondary" title={t('food.photo')} onPress={() => openLog(target, 'photo')} />
        <Button variant="secondary" title={t('food.voice')} onPress={() => openLog(target, 'voice')} />
        <Button variant="secondary" title={t('recipes.title')} onPress={() => openLog(target, 'recipes')} />
      </>}
      onSelect={(food, state) => run(async () => {
        const card = await query.fetchQuery(foodProductQuery(food.id, account));
        if (activeDialog.current === search) showProduct(target, card, false, undefined, state);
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

  const streakBadge = (
    <View accessible
      accessibilityLabel={streak === undefined ? t('food.streakTitle')
        : `${t('food.streakTitle')}: ${t('food.streakDays', { count: streak })}`}
      style={[styles.streakBadge, { backgroundColor: theme.nutritionSoft }]}>
      <Ionicons name="flame-outline" size={17} color={theme.nutritionInk} aria-hidden />
      <ThemedText type="smallBold" themeColor="nutritionInk" style={styles.numeric}>
        {streak === undefined ? '—' : nutritionNumber(streak, locale, 0)}
      </ThemedText>
    </View>
  );
  const transferNotice = account && (transfer.isFetching || transfer.isError || !!transfer.data) ? (
    <Panel>
      <ThemedText accessibilityLiveRegion="polite">
        {transfer.isFetching ? labels.transferBusy : transfer.isError ? labels.transferFailed : labels.transferDone}
      </ThemedText>
      {transfer.isError && <Button compact title={labels.retry} onPress={() => void transfer.refetch()} />}
    </Panel>
  ) : null;

  return (
    <GestureHandlerRootView style={styles.grow}>
      <EntranceView screen instant style={[styles.grow, { backgroundColor: theme.background }]}>
        <ScreenGlow />
        <ScreenHeader title={labels.title} titleTrailing={streakBadge} tab>
          <DateHeaderStrip today={today} selected={day} position={position} recorded={recorded} onSelect={turnTo}
            kind="food" calendarTestID="open-food-calendar"
            onOpenCalendar={() => router.navigate({ pathname: '/calendar', params: { source: 'food', date } })} />
          <DiaryHeaderTotals date={date} signedIn={!!account} labels={labels} preview={previewFor(date)} />
        </ScreenHeader>
        <ScrollEdge>
          <SwipeViewport gesture={gesture}>
            {[-2, -1, 0, 1, 2].map((offset) => {
              const index = day + offset;
              const pageDate = toLocalDate(dateFromCalendarDay(index));
              return (
                <SwipePage key={index} index={index} active={offset === 0} position={position} width={width}>
                  {Math.abs(offset) <= 1 && <DiaryDay date={pageDate} preview={previewFor(pageDate)}
                    previewToggle={preview && pageDate === foodDiaryPreviewDate ? (
                      <EntrancePressable accessibilityRole="button" onPress={() => setShowPreview((visible) => !visible)}
                        style={({ pressed }) => [styles.previewToggle, pressed && styles.pressed]}>
                        <ThemedText type="small" themeColor="textSecondary">
                          {t(showPreview ? 'food.hidePreviewEntries' : 'food.showPreviewEntries')}
                        </ThemedText>
                      </EntrancePressable>
                    ) : undefined}
                    active={offset === 0} hasFooter={footer !== undefined} signedIn={!!account}
                    error={offset === 0 && error && !dialog} labels={labels} locale={locale}
                    transferNotice={transferNotice} onDialog={show} onAddMeal={addToMeal} />}
                </SwipePage>
              );
            })}
          </SwipeViewport>
        </ScrollEdge>
        {footer && <TabFooter>{footer}</TabFooter>}
      </EntranceView>
      {account && dialog && <DiarySheet title={dialogTitle} tabs={dialogTabs} busy={busy} mode={dialog.mode} close={() => {
        if (dialog.mode === 'product' && dialog.fromScanner || dialog.mode === 'create' && dialog.barcode) showScanner(dialog.target);
        else if (dialog.mode === 'scanner' || dialog.mode === 'product' || dialog.mode === 'create') {
          show({ mode: 'search', target: dialog.target, ...(dialog.mode === 'product' && dialog.returnTo) });
        } else show(null);
      }}>
        {error && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>}
        {dialogBody}
      </DiarySheet>}
    </GestureHandlerRootView>
  );
}

function useDiaryCalorieGoal(signedIn: boolean, goals: FoodGoals | null, preview?: DiaryResponse) {
  const localGoal = usePreferences((state) => state.nutritionGoals.kcal);
  if (preview) return preview.goals?.kcal_target ?? null;
  if (signedIn) return goals?.kcal_target ?? null;
  return hasUnclaimedGuestGoals() ? localGoal ?? null : null;
}

function DiaryHeaderTotals({ date, signedIn, labels, preview }: Readonly<{
  date: string; signedIn: boolean; labels: FoodCopy; preview?: DiaryResponse;
}>) {
  const theme = useTheme();
  const { data: saved, goals, isError } = useDiaryDay(date, !preview);
  const data = preview ?? saved;
  const localTotals = useLocal(() => signedIn ? undefined : foodSummary(readFoodEntries(date)), [date, signedIn]);
  const totals = data ? diaryMacroProgress(data) : localTotals;
  const calorieGoal = useDiaryCalorieGoal(signedIn, goals, preview);
  return (
    <View style={[styles.dailyTotals, { borderColor: theme.separator }]}>
      {totals ? <FoodTotals summary={totals} columns="day" calorieGoal={calorieGoal} /> : (
        <ThemedText type="small" themeColor="textSecondary">
          {isError ? labels.notLoaded : labels.loading}
        </ThemedText>
      )}
    </View>
  );
}

function DiaryDay({ date, active, hasFooter, signedIn, error, labels, locale, transferNotice, onDialog, onAddMeal,
  preview, previewToggle,
}: Readonly<{
  date: string; active: boolean; hasFooter: boolean; signedIn: boolean; error: boolean;
  labels: FoodCopy; locale: string; transferNotice: ReactNode; onDialog: (dialog: Dialog) => void;
  preview?: DiaryResponse; previewToggle?: ReactNode;
  onAddMeal: (target: DiaryTarget) => void;
}>) {
  const router = useRouter();
  const theme = useTheme();
  const day = useDiaryDay(date, !preview);
  const data = preview ?? day.data;
  const calorieGoal = useDiaryCalorieGoal(signedIn, day.goals, preview);
  const localEntries = useLocal(() => signedIn ? undefined : readFoodEntries(date), [date, signedIn]);
  const [expansion, setExpansion] = useState<Partial<Record<Meal, boolean>>>({});
  const firstPopulatedMeal = data && meals.find((meal) => data.meals[meal].length > 0);
  const openOffline = () => router.push({ pathname: '/food-offline', params: { date } });

  return (
    <ScreenScroll tab active={active} hasFooter={hasFooter} contentContainerStyle={styles.diaryContent}>
      <View style={styles.meals}>
        {previewToggle}
        {meals.map((meal) => {
          const entries = data?.meals[meal];
          const summary = entries?.length ? diaryMacroTotals(summarizeDiary(entries))
            : localEntries && foodSummary(localEntries.filter((entry) => entry.meal === meal));
          const hasDetails = !!entries?.length;
          const expanded = hasDetails && (expansion[meal] ?? (meal === firstPopulatedMeal));
          return (
            <View key={meal} style={[styles.meal, { backgroundColor: theme.backgroundElement }]}>
              <DiaryMealHeader meal={meal} title={labels.meals[meal]} hasTotals={!!summary?.count}
                expanded={expanded} addLabel={`${labels.add} · ${labels.meals[meal]}`}
                onToggle={hasDetails ? () => setExpansion((current) => ({ ...current, [meal]: !expanded })) : undefined}
                onAdd={preview ? undefined : () => {
                  setExpansion((current) => ({ ...current, [meal]: true }));
                  onAddMeal({ date, meal });
                }} />
              {!!summary?.count && (
                <View style={[styles.mealTotals, !expanded && { backgroundColor: theme.nutritionMealSummary }]}>
                  <FoodTotals summary={summary} columns="meal" calorieGoal={calorieGoal} />
                </View>
              )}
              {hasDetails && <MealDisclosure expanded={expanded}>
                {entries?.map((entry) => (
                  <Fragment key={entry.id}>
                    <View aria-hidden style={[styles.mealDivider, styles.mealInset, { backgroundColor: theme.separator }]} />
                    <DiaryProductRow entry={entry} locale={locale} labels={labels} calorieGoal={calorieGoal}
                      onPress={preview ? undefined : () => onDialog({ mode: 'edit', entry })} />
                  </Fragment>
                ))}
              </MealDisclosure>}
            </View>
          );
        })}
      </View>
      {!preview && transferNotice}
      {preview ? null : !signedIn ? (
        <Panel title={labels.title}>
          <Button title={labels.signIn} onPress={() => router.push('/sign-in')} />
          <Button variant="secondary" title={labels.previousLocal} onPress={openOffline} />
        </Panel>
      ) : <>
        {error && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>}
        {day.isPending && <ThemedText>{labels.loading}</ThemedText>}
        {day.isError && <Panel>
          <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>
          <Button variant="secondary" title={labels.retry} onPress={() => void day.refetch()} />
          <Button variant="secondary" title={labels.previousLocal} onPress={openOffline} />
        </Panel>}
        {data && <ScrollReveal>
          <Summary data={{ ...data, goals: day.goals, training_day: day.training }} labels={labels}
            past={date < toLocalDate(new Date())}
            onMicros={() => onDialog({ mode: 'micro' })} onGoals={() => onDialog({ mode: 'goals' })} />
        </ScrollReveal>}
      </>}
    </ScreenScroll>
  );
}

function MealDisclosure({ expanded, children }: Readonly<{ expanded: boolean; children: ReactNode }>) {
  const contentHeight = useSharedValue(0);
  const progress = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    progress.set(withTiming(expanded ? 1 : 0, mealExpandTiming));
  }, [expanded, progress]);

  const reveal = useAnimatedStyle(() => ({
    height: contentHeight.get() * progress.get(),
    opacity: progress.get(),
  }));
  const webAccessibility = Platform.OS === 'web' ? { inert: !expanded } : undefined;

  return (
    <Animated.View {...webAccessibility} aria-hidden={!expanded} accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'} pointerEvents={expanded ? 'auto' : 'none'}
      style={[styles.mealDisclosure, reveal]}>
      <View style={styles.mealDisclosureContent} onLayout={({ nativeEvent }) => contentHeight.set(nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

function DiaryMealHeader({ meal, title, hasTotals, expanded, addLabel, onToggle, onAdd }: Readonly<{
  meal: Meal; title: string; hasTotals: boolean; expanded: boolean; addLabel: string;
  onToggle?: () => void; onAdd?: () => void;
}>) {
  const theme = useTheme();
  const appearance = mealAppearance[meal];
  const heading = (
    <View style={styles.mealHeading}>
      <View aria-hidden style={[styles.mealIcon, { backgroundColor: theme[appearance.background] }]}>
        <Ionicons name={appearance.icon} size={19} color={theme[appearance.color]} />
      </View>
      <ThemedText type={hasTotals ? 'section' : 'smallBold'} style={[styles.grow, hasTotals ? styles.mealTitle : styles.emptyMealTitle]}
        accessibilityRole={onToggle ? undefined : 'header'}>{title}</ThemedText>
    </View>
  );

  return (
    <View style={[styles.mealHeader, styles.mealInset]}>
      {onToggle ? (
        <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded }}
          testID={`food-meal-${meal}-toggle`} onPress={onToggle}
          style={({ pressed }) => [styles.mealHeaderBody, pressed && styles.pressed]}>
          {heading}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={theme.textSecondary} aria-hidden />
        </Pressable>
      ) : <View style={styles.mealHeaderBody}>{heading}</View>}
      {onAdd && <EntrancePressable accessibilityRole="button" accessibilityLabel={addLabel} onPress={onAdd}
        style={({ pressed }) => [styles.mealAdd, { backgroundColor: theme.accentSoft }, pressed && styles.pressed]}>
        <Ionicons name="add" size={23} color={theme.accent} aria-hidden />
      </EntrancePressable>}
    </View>
  );
}

function DiaryProductRow({ entry, locale, labels, calorieGoal, onPress }: Readonly<{
  entry: DiaryEntry; locale: string; labels: FoodCopy; calorieGoal: number | null; onPress?: () => void;
}>) {
  const { t } = useTranslation();
  const theme = useTheme();
  const summary = diaryEntryMacroTotals(entry);
  const portion = `${nutritionNumber(entry.grams, locale)}\u00a0${entryUnit(entry, labels)}`;
  const content = <>
    <View style={[styles.row, styles.mealInset]}>
      <ThemedText type="small" style={[styles.grow, styles.productTitle]}>
        {entry.food_name_snapshot}{' '}
        <ThemedText type="small" themeColor="textSecondary" style={styles.numeric}>{portion}</ThemedText>
      </ThemedText>
      {onPress && <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} aria-hidden />}
    </View>
    <FoodTotals summary={summary} columns="product" calorieGoal={calorieGoal} />
  </>;

  if (!onPress) return <View style={styles.mealEntry}>{content}</View>;
  const spoken = macroKeys.map((key) => {
    const status = entry.unknown_macros.includes(key) ? 'missing' : entry.partial_macros.includes(key) ? 'partial' : 'complete';
    const amount = diaryAmount(entry[key], status, locale, labels, key === 'kcal' ? labels.kcal : labels.grams);
    return `${t(`food.nutrients.${key}`)}: ${amount}`;
  });
  const goalShare = diaryGoalShare(summary, calorieGoal, locale);
  if (goalShare !== null) spoken.splice(1, 0, `${t('nutritionSetup.calorieGoalShare')}: ${goalShare}`);
  return (
    <EntrancePressable accessibilityRole="button" accessibilityLabel={[entry.food_name_snapshot, portion, ...spoken].join(', ')}
      onPress={onPress} style={({ pressed }) => [styles.mealEntry, pressed && styles.pressed]}>
      {content}
    </EntrancePressable>
  );
}

function DiarySheet({ title, tabs, children, busy, mode, close }: Readonly<{
  title: string; tabs: ReactNode; children: ReactNode; busy: boolean; mode: Dialog['mode']; close(): void;
}>) {
  const theme = useTheme();
  const isSearch = mode === 'search';
  // Product owns its scroll view so the portion action stays above the keyboard.
  const body = mode === 'product' ? children : <Screen key={mode}>{children}</Screen>;
  // Keep the same native modal mounted while switching from search to a product or scanner.
  const [openedFromSearch] = useState(isSearch);
  const renderHeader = (onBack: () => void, topSpacing: number = Spacing.lg) => (
    <ScreenHeader title={title} safeTop={false} topSpacing={topSpacing} backInTitle onBack={onBack} backDisabled={busy}>
      {tabs}
    </ScreenHeader>
  );
  if (openedFromSearch) {
    return (
      <FoodSearchSheet draggable={isSearch} busy={busy} onClose={close}
        header={(dismiss) => isSearch ? renderHeader(dismiss, 0) : renderHeader(close)}>
        {body}
      </FoodSearchSheet>
    );
  }
  return (
    <Modal animationType="none" presentationStyle="pageSheet" onRequestClose={() => { if (!busy) close(); }}>
      <SafeAreaView edges={['top']} style={[styles.grow, { backgroundColor: theme.background }]}>
        {renderHeader(close)}
        {body}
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
  diaryContent: { paddingTop: Spacing.xs },
  dailyTotals: {
    ...ContentLayout.frame, paddingHorizontal: Layout.gutter, paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  streakBadge: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
    paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, borderRadius: Radius.control,
  },
  meals: { gap: Spacing.sm },
  mealDivider: { height: 1.5, opacity: 0.6 },
  meal: { borderRadius: Radius.control, overflow: 'hidden' },
  mealHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  mealHeaderBody: { flex: 1, minWidth: 0, minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  mealHeading: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  mealIcon: { width: 32, height: 32, flexShrink: 0, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  mealAdd: { width: Layout.touchTarget, height: Layout.touchTarget, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  mealTotals: { paddingVertical: Spacing.sm },
  mealDisclosure: { overflow: 'hidden' },
  mealDisclosureContent: { position: 'absolute', top: 0, left: 0, right: 0 },
  mealEntry: { minHeight: Layout.touchTarget, paddingVertical: Spacing.sm, gap: Spacing.xs },
  mealInset: { marginHorizontal: Spacing.md },
  productTitle: { fontSize: 16, lineHeight: 22 },
  previewToggle: { alignSelf: 'flex-end', justifyContent: 'center', minHeight: Layout.touchTarget, paddingHorizontal: Spacing.md },
  pressed: { opacity: 0.65 },
  mealTitle: { fontSize: 21, lineHeight: 27 },
  emptyMealTitle: { fontSize: 16, lineHeight: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  numeric: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
});
