import { AppIcon as Ionicons } from '@/components/app-icon';
import { nutritionAmounts, parseNumber, servingAmounts, servingQuantity } from '@mvp/domain';
import { CreateFoodSchema, dailyNutrientKeys, gramsSchema, type DailyNutrientKey, type Food,
  type FoodAmounts, type FoodCompleteness, type FoodDetail, type FoodGoals, type NutritionProfileNameSchema,
  type ServingUnitSchema } from '@mvp/schemas';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import type { z } from 'zod';

import { Layout, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { normalizeBarcode } from '@/lib/barcode';
import { foodApi, foodSearchDebounceMs, foodSearchStaleMs } from '@/lib/food-api';
import { initialProductQuantity } from '@/lib/food-capture';
import { dailyReference, diaryAmount, type FoodCopy, nutrientName, nutrientUnit, nutritionNumber } from '@/lib/food-copy';
import { foodIdentity } from '@/lib/food-identity';

import { Button } from './button';
import { Chip } from './chip';
import { CatalogAction, CatalogActions, CatalogIdentity, CatalogResult, CatalogSearchField, PortionFacts } from './food-catalog-ui';
import { MotionPressable } from './motion';
import { ThemedText } from './themed-text';
import { LinkRow, Panel, ProgressTrack, Screen, ScreenActions, TextField } from './ui';

export const macros = ['kcal', 'protein', 'fat', 'carbs'] as const;
type PickerTab = 'all' | 'recent' | 'mine';
export type FoodSearchState = { tab: PickerTab; query: string };

export function FoodSearch({ labels, locale, account, otherMethods, onSelect, onScan, onCreate, onOfflineSearch, busy,
  tab, initialQuery = '', meal }: Readonly<{
  labels: FoodCopy; locale: string; account: string; onSelect(food: Food, state: FoodSearchState): void; onScan(): void; onCreate(): void;
  tab: PickerTab; initialQuery?: string; meal: string;
  otherMethods?: ReactNode; onOfflineSearch(query: string): void; busy: boolean;
}>) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());

  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(query.trim()), foodSearchDebounceMs);
    return () => clearTimeout(timeout);
  }, [query]);

  const results = useInfiniteQuery({
    queryKey: ['food-search', account, tab, tab === 'recent' ? '' : debounced],
    staleTime: tab === 'recent' ? 0 : foodSearchStaleMs,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ signal, pageParam }) => tab === 'recent'
      ? foodApi.recent(signal, account) : foodApi.search(debounced, tab === 'mine', signal, account, pageParam),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const normalize = (value: string) => value.toLocaleLowerCase(locale).replaceAll('ё', 'е');
  const terms = normalize(query.trim());
  const waiting = tab !== 'recent' && query.trim() !== debounced;
  const shown = waiting ? [] : [...new Map((results.data?.pages ?? []).flatMap(({ foods }) => foods)
    .map((food) => [food.id, food] as const)).values()].filter((food) => tab !== 'recent' ||
      [food.name, food.names?.ru, food.names?.en, food.brand, food.barcode].some((value) => value && normalize(value).includes(terms)));

  return (
    <View style={styles.catalog}>
      <CatalogSearchField query={query} labels={labels} onScan={onScan}
        onChange={(value) => { setQuery(value); if (!value) setDebounced(''); }} />
      <View style={styles.toolbar}>
        <ThemedText type="smallBold" themeColor="textSecondary">{meal}</ThemedText>
        {(waiting || results.isPending || busy) && <ActivityIndicator accessibilityLabel={labels.loading} color={theme.accent} />}
        <MotionPressable accessibilityRole="button" onPress={onCreate} disabled={busy}
          style={({ pressed }) => [styles.create, pressed && styles.pressed]}>
          <Ionicons name="add-circle-outline" size={20} color={theme.accent} aria-hidden />
          <ThemedText type="smallBold" themeColor="accent" style={styles.createText}>{labels.create}</ThemedText>
        </MotionPressable>
      </View>
      <CatalogActions labels={labels} loading={results.isFetchingNextPage}
        onMore={!waiting && results.hasNextPage ? () => void results.fetchNextPage() : undefined}>
        {otherMethods && <CatalogAction title={t('food.otherMethod')} expanded={expanded} disabled={busy}
          onPress={() => setExpanded((open) => !open)} />}
      </CatalogActions>
      {expanded && otherMethods}
      {!waiting && results.isError && <Panel>
        <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>
        <Button variant="secondary" title={labels.retry} onPress={() => void results.refetch()} />
      </Panel>}
      {!waiting && results.isSuccess && !shown.length && <Panel>
        <View style={styles.empty}>
          <Ionicons name="search-outline" size={26} color={theme.textSecondary} aria-hidden />
          <ThemedText type="smallBold" themeColor="textSecondary">{labels.noResults}</ThemedText>
        </View>
      </Panel>}
      {!waiting && (results.isError || (results.isSuccess && tab === 'all' && !!terms && !shown.length)) &&
        <Button variant="secondary" title={labels.offlineSearch} onPress={() => onOfflineSearch(query.trim())} />}
      <View style={styles.results}>
        {shown.map((food) =>
          <FoodResult key={food.id} food={food} labels={labels} locale={locale} disabled={busy} onPress={() => onSelect(food, { query, tab })} />
        )}
      </View>
    </View>
  );
}

export function FoodResult({ food, labels, locale, disabled = false, onPress }: Readonly<{
  food: Food; labels: FoodCopy; locale: string; disabled?: boolean; onPress(): void;
}>) {
  const source = food.source === 'user' ? labels.privateProduct : null;
  const netContent = food.attributes?.net_content ?? (food.package_quantity != null && food.serving_unit !== 'portion'
    ? { amount: food.package_quantity, unit: food.serving_unit } : null);
  const packageSize = netContent
    ? `${nutritionNumber(netContent.amount, locale, 2)} ${netContent.unit === 'ml' ? labels.ml : labels.grams}` : null;
  const identity = foodIdentity(food, locale);
  const subtitle = [packageSize, source].filter(Boolean).join(' · ');
  const basis = food.serving_unit === 'portion' ? `1 ${labels.serving.toLowerCase()}`
    : `100 ${food.serving_unit === 'ml' ? labels.ml : labels.grams}`;
  return <CatalogResult {...identity} basis={basis} subtitle={subtitle} labels={labels} locale={locale}
    amounts={visibleMacros(food, food.unknown_macros)} onPress={onPress} disabled={disabled} />;
}

function visibleMacros(amounts: FoodAmounts, missing: Food['unknown_macros']) {
  return Object.fromEntries(macros.filter((key) => !missing.includes(key)).map((key) => [key, amounts[key]]));
}

export function NutrientRows({ amounts, keys, targets, labels, locale, completeness, progress = false }: Readonly<{
  amounts: FoodAmounts;
  keys: readonly (DailyNutrientKey | 'saturated_fat' | 'sugar')[];
  targets?: FoodGoals['micro_targets'];
  completeness?: FoodCompleteness;
  labels: FoodCopy;
  locale: string;
  progress?: boolean;
}>) {
  const theme = useTheme();
  return (
    <View style={styles.results}>
      {keys.map((key) => {
        const standard = key !== 'saturated_fat' && key !== 'sugar';
        const value = key === 'fiber' || key === 'sodium_mg' || !standard ? amounts[key] : amounts.micronutrients[key];
        const target = standard ? targets?.[key] ?? dailyReference[key] : undefined;
        const status = completeness?.[key];
        const percent = value != null && target && (!completeness || status === 'complete') ? Math.round(value / target * 100) : null;
        const label = standard ? nutrientName(key, locale) : labels[key === 'sugar' ? 'sugar' : 'saturated'];
        const unit = standard ? nutrientUnit(key, labels) : labels.grams;
        const tint = key === 'sodium_mg' ? (percent !== null && percent > 100 ? theme.danger : theme.accent)
          : percent !== null && percent < 80 ? theme.highlight : theme.accent;
        return (
          <View key={key} style={styles.nutrient}>
            <View style={styles.resultTitle}>
              <ThemedText style={styles.grow} type="smallBold">{label}</ThemedText>
              <ThemedText style={styles.nutrientValue} type="small">
                {completeness ? diaryAmount(value, status, locale, labels, unit, 3)
                  : value == null ? '—' : `${nutritionNumber(value, locale, 3)} ${unit}`}
                {percent !== null ? ` · ${nutritionNumber(percent, locale)}%` : ''}
              </ThemedText>
            </View>
            {progress && percent !== null && <ProgressTrack label={label} value={percent} color={tint} />}
          </View>
        );
      })}
    </View>
  );
}

const groups = [
  { label: 'vitamins', keys: dailyNutrientKeys.filter((key) => key.startsWith('vit_')) },
  { label: 'minerals', keys: dailyNutrientKeys.filter((key) => !key.startsWith('vit_') && key !== 'fiber' && key !== 'omega3_g') },
  { label: 'fiberFat', keys: ['fiber', 'omega3_g', 'saturated_fat', 'sugar'] as const },
] as const;

export function FoodProduct({ food, labels, locale, goals, busy, addLabel, onAdd, onComplete, scanned = false }: Readonly<{
  food: FoodDetail; labels: FoodCopy; locale: string; goals: FoodGoals | null; busy: boolean;
  addLabel: string; onAdd(grams: number, profile: z.infer<typeof NutritionProfileNameSchema>, option?: string): void;
  onComplete?: () => void; scanned?: boolean;
}>) {
  const [selected, setSelected] = useState<z.infer<typeof NutritionProfileNameSchema>>('as_sold');
  const [quantity, setQuantity] = useState(() => String(initialProductQuantity(food, scanned) ?? ''));
  const [expanded, setExpanded] = useState<string | null>(null);
  const [optionId, setOptionId] = useState<string>();
  const profile = food.nutrition?.profiles[selected];
  const basis = profile?.normalized?.unit ?? food.serving_unit;
  const byServing = basis === 'portion';
  const unavailable = profile?.normalized === null;
  const panel = profile ? nutritionAmounts(profile.values) : food;
  const known = { ...panel, kcal: panel.kcal ?? 0, protein: panel.protein ?? 0, fat: panel.fat ?? 0, carbs: panel.carbs ?? 0 };
  const missing = profile ? macros.filter((key) => panel[key] === null) : food.unknown_macros;
  const entered = gramsSchema.safeParse(parseNumber(quantity));
  const option = food.serving_options?.find(({ id }) => id === optionId);
  const resolved = entered.success ? servingQuantity(entered.data, option) : 0;
  const valid = entered.success && gramsSchema.safeParse(resolved).success;
  const amounts = servingAmounts(known, valid ? resolved : 0, basis);
  const unit = byServing ? profile?.reference.basis === 'package' ? labels.packageSize : labels.serving
    : basis === 'ml' ? labels.ml : labels.grams;
  const servings = selected === 'as_sold' ? food.servings : [];
  const packageSize = selected === 'as_sold' && !byServing ? food.package_quantity : null;
  const netContent = selected === 'as_sold' ? food.attributes?.net_content : null;
  const label = food.nutrition?.label;
  const allergenText = (values: string[] | null) => values?.map((value) => value.replace(/^\w{2}:/, '').replaceAll('-', ' ')).join(', ')
    ?? labels.unknownAllergens;
  const inputUnit = option?.conversion?.kind === 'package' ? labels.packageSize : option?.conversion?.kind === 'piece'
    ? labels.piece : option?.conversion?.kind === 'slice' ? labels.slice : option ? labels.serving : unit;
  const portion = valid ? `${nutritionNumber(resolved, locale, 2)} ${byServing ? unit.toLowerCase() : unit}` : labels.serving;
  return (
    <Screen contentContainerStyle={styles.catalog} footer={<ScreenActions>
      <Button title={addLabel} disabled={!valid || unavailable} loading={busy}
        onPress={() => { if (valid && !unavailable) onAdd(entered.data, selected, option?.id); }} />
    </ScreenActions>}>
      <CatalogIdentity {...foodIdentity(food, locale)} heading />
      <Panel>
        {food.nutrition?.profiles.as_prepared && <View style={styles.chips}>
          {(['as_sold', 'as_prepared'] as const).map((next) => <Chip key={next} onCard
            label={next === 'as_sold' ? labels.asSold : labels.asPrepared} selected={next === selected} disabled={busy}
            onPress={() => {
              setSelected(next);
              setOptionId(undefined);
              setQuantity(String((next === 'as_sold' ? initialProductQuantity(food, scanned)
                : food.nutrition?.profiles.as_prepared?.normalized?.amount) ?? ''));
            }} />)}
        </View>}
        {profile?.state === 'review' && <ThemedText themeColor="textSecondary">{labels.nutritionReview}</ThemedText>}
        {unavailable && <ThemedText themeColor="textSecondary">{labels.unavailableBasis}</ThemedText>}
        {!unavailable && <PortionFacts basis={portion} amounts={valid ? visibleMacros(amounts, missing) : {}}
          labels={labels} locale={locale} />}
        {missing.length > 0 && <>
          <ThemedText themeColor="textSecondary">{labels.incompleteProduct}</ThemedText>
          {onComplete && <Button title={labels.completeProduct} variant="secondary" onPress={onComplete} />}
        </>}
      </Panel>
      <Panel>
        <View style={styles.resultTitle}>
          <ThemedText type="smallBold" style={[styles.grow, styles.sectionTitle]}>{labels.serving}</ThemedText>
          <TextField label={`${labels.weight}, ${inputUnit}`} placeholder="—" style={styles.quantity} selectTextOnFocus
            value={quantity} onChangeText={setQuantity} inputMode="decimal" editable={!busy} />
          <ThemedText type="smallBold" style={styles.unit} themeColor="textSecondary">{inputUnit}</ThemedText>
        </View>
        {netContent && (packageSize == null || netContent.unit !== basis) && <ThemedText type="small" themeColor="textSecondary">
          {labels.packageSize} · {nutritionNumber(netContent.amount, locale, 2)} {netContent.unit === 'ml' ? labels.ml : labels.grams}
        </ThemedText>}
        {scanned && selected === 'as_sold' && !byServing && packageSize == null && !netContent &&
          <ThemedText type="small" themeColor="textSecondary">{labels.unknownPackageQuantity}</ThemedText>}
        <View style={styles.chips}>
          {servings.map((item) => <Chip key={item.id} onCard disabled={busy} label={item.label}
            selected={option?.id === item.id || (!option && entered.success && item.grams === entered.data)} onPress={() => {
              const reference = food.serving_options?.find(({ id }) => id === item.id);
              if (!reference || item.is_default) {
                setOptionId(undefined);
                setQuantity(String(item.grams));
              } else {
                setOptionId(item.id);
                setQuantity(String(reference.conversion?.count ?? 1));
              }
            }} />)}
          {packageSize != null && <>
            <Chip onCard disabled={busy} label={`${labels.packageSize} · ${nutritionNumber(packageSize, locale, 2)} ${unit}`}
              selected={option?.id === 'package' && entered.success && entered.data === 1} onPress={() => {
                setOptionId(food.serving_options ? 'package' : undefined);
                setQuantity(String(food.serving_options ? 1 : packageSize));
              }} />
            <Chip onCard disabled={busy} label={labels.halfPackage} selected={option?.id === 'package' && entered.success && entered.data === 0.5} onPress={() => {
              setOptionId(food.serving_options ? 'package' : undefined);
              setQuantity(String(food.serving_options ? 0.5 : packageSize / 2));
            }} />
          </>}
          {option && <Chip onCard disabled={busy} label={unit} selected={false} onPress={() => { setOptionId(undefined); setQuantity(valid ? String(resolved) : ''); }} />}
        </View>
        {!!quantity && !valid && <ThemedText type="small" accessibilityRole="alert" themeColor="danger">{labels.invalid}</ThemedText>}
      </Panel>
      <Panel>
        {label && <View>
          <LinkRow title={labels.labelDetails} expanded={expanded === 'label'}
            onPress={() => setExpanded(expanded === 'label' ? null : 'label')} />
          {expanded === 'label' && <>
            {label.ingredients && <ThemedText>{labels.ingredients} · {label.ingredients}</ThemedText>}
            <ThemedText>{labels.contains} · {allergenText(label.contains)}</ThemedText>
            <ThemedText>{labels.mayContain} · {allergenText(label.may_contain)}</ThemedText>
            {label.photos.map((url, index) => <Button key={url} variant="secondary"
              title={label.photos.length === 1 ? labels.labelPhoto : `${labels.labelPhoto} ${index + 1}`}
              onPress={() => void Linking.openURL(url).catch(() => undefined)} />)}
          </>}
        </View>}
        {groups.map(({ label, keys }) => <View key={label}>
          <LinkRow title={labels[label]} expanded={expanded === label}
            onPress={() => setExpanded(expanded === label ? null : label)} />
          {expanded === label && (valid && !unavailable ? <NutrientRows amounts={amounts} keys={keys} targets={goals?.micro_targets}
            labels={labels} locale={locale} /> : <ThemedText type="small" themeColor="textSecondary">{labels.noValue}</ThemedText>)}
        </View>)}
      </Panel>
    </Screen>
  );
}

export function CustomFoodForm({ barcode, labels, busy, onSave }: Readonly<{
  barcode: string; labels: FoodCopy; busy: boolean; onSave(food: z.input<typeof CreateFoodSchema>): void;
}>) {
  const [fields, setFields] = useState<Record<string, string>>({ barcode });
  const [unit, setUnit] = useState<z.infer<typeof ServingUnitSchema>>('g');
  const [invalid, setInvalid] = useState(false);
  const [showNutrients, setShowNutrients] = useState(false);
  const edit = (key: string) => (value: string) => { setFields((old) => ({ ...old, [key]: value })); setInvalid(false); };

  function save() {
    const code = fields.barcode?.trim() ? normalizeBarcode(fields.barcode) : null;
    const optionalFields = ['fiber', 'sugar', 'saturated_fat', 'sodium_mg'] as const;
    const micronutrients = Object.fromEntries(dailyNutrientKeys.filter((key) =>
      key !== 'fiber' && key !== 'sodium_mg' && fields[key]?.trim(),
    ).map((key) => [key, parseNumber(fields[key] ?? '')]));
    const parsed = CreateFoodSchema.safeParse({
      name: fields.name ?? '', brand: fields.brand || null, barcode: code, serving_unit: unit,
      ...Object.fromEntries(macros.map((key) => [key, parseNumber(fields[key] ?? '')])),
      ...Object.fromEntries(optionalFields.map((key) => [key, parseNumber(fields[key] ?? '')])),
      micronutrients,
    });
    const badOptional = optionalFields.some((key) => fields[key]?.trim() && parseNumber(fields[key]!) === null);
    if (!parsed.success || badOptional || fields.barcode?.trim() && !code) {
      setInvalid(true);
      return;
    }
    onSave(parsed.data);
  }

  return (
    <>
      <Panel>
        <TextField label={labels.name} value={fields.name ?? ''} onChangeText={edit('name')} maxLength={200} />
        <TextField label={labels.brand} value={fields.brand ?? ''} onChangeText={edit('brand')} maxLength={150} />
        <TextField label={labels.barcode} value={fields.barcode ?? ''} onChangeText={edit('barcode')} maxLength={100} />
        <View style={styles.chips}>
          <Chip onCard label={labels.grams} selected={unit === 'g'} onPress={() => setUnit('g')} />
          <Chip onCard label={labels.ml} selected={unit === 'ml'} onPress={() => setUnit('ml')} />
        </View>
      </Panel>
      <Panel title={labels.per100}>
        {macros.map((key) => <TextField key={key} label={labels[key]} value={fields[key] ?? ''}
          onChangeText={edit(key)} inputMode="decimal" />)}
        <LinkRow title={labels.micro} expanded={showNutrients} onPress={() => setShowNutrients(!showNutrients)} />
        {showNutrients && <>
          {dailyNutrientKeys.map((key) => <TextField key={key} label={nutrientName(key, labels.kcal === 'ккал' ? 'ru' : 'en')}
            value={fields[key] ?? ''} onChangeText={edit(key)} inputMode="decimal" />)}
          <TextField label={labels.sugar} value={fields.sugar ?? ''} onChangeText={edit('sugar')} inputMode="decimal" />
          <TextField label={labels.saturated} value={fields.saturated_fat ?? ''} onChangeText={edit('saturated_fat')} inputMode="decimal" />
        </>}
      </Panel>
      {invalid && <ThemedText accessibilityRole="alert" themeColor="danger">{labels.invalid}</ThemedText>}
      <Button title={labels.save} loading={busy} onPress={save} />
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  catalog: { gap: Spacing.md },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs },
  createText: { flexShrink: 1 },
  create: { maxWidth: '100%', flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', minHeight: Layout.touchTarget },
  pressed: { opacity: 0.65 },
  empty: { gap: Spacing.sm, alignItems: 'center', paddingVertical: Spacing.lg },
  sectionTitle: { ...Typography.subheading },
  quantity: { width: '34%', textAlign: 'center', ...Typography.subheading, paddingHorizontal: Spacing.xs, fontVariant: ['tabular-nums'] },
  unit: { maxWidth: '30%' },
  results: { gap: Spacing.sm, minWidth: 0 },
  resultTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  nutrientValue: { fontVariant: ['tabular-nums'], flex: 1, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  nutrient: { gap: Spacing.xs },
});
