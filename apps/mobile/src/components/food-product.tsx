import { AppIcon as Ionicons } from '@/components/app-icon';
import { nutritionAmounts, parseNumber, servingAmounts, servingQuantity } from '@mvp/domain';
import { CreateFoodSchema, dailyNutrientKeys, gramsSchema, type DailyNutrientKey, type Food,
  type FoodAmounts, type FoodCompleteness, type FoodDetail, type FoodGoals, type NutritionProfileNameSchema,
  type ServingUnitSchema } from '@mvp/schemas';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import type { z } from 'zod';

import { ContentLayout, Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { normalizeBarcode } from '@/lib/barcode';
import { foodApi, foodSearchDebounceMs, foodSearchStaleMs } from '@/lib/food-api';
import { initialProductQuantity } from '@/lib/food-capture';
import { dailyReference, diaryAmount, type FoodCopy, nutrientName, nutrientUnit, nutritionNumber } from '@/lib/food-copy';
import { foodIdentity } from '@/lib/food-identity';

import { Button } from './button';
import { Chip } from './chip';
import { AnimatedNumber, MotionPressable } from './motion';
import { ThemedText } from './themed-text';
import { LinkRow, Panel, ProgressTrack, Segmented, TextField } from './ui';

export const macros = ['kcal', 'protein', 'fat', 'carbs'] as const;
type PickerTab = 'all' | 'recent' | 'mine';

export function FoodIconButton({ icon, label, onPress, disabled }: Readonly<{
  icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress(): void; disabled?: boolean;
}>) {
  const theme = useTheme();
  return (
    <MotionPressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityState={{ disabled }} onPress={onPress}
      style={[styles.iconButton, { backgroundColor: theme.backgroundSelected }]}>
      <Ionicons name={icon} size={24} color={theme.text} />
    </MotionPressable>
  );
}

function FoodIdentityLabel({ name, brand, heading = false }: ReturnType<typeof foodIdentity> & { heading?: boolean }) {
  return (
    <View style={[styles.identity, !heading && styles.grow]}>
      {brand && <ThemedText type="small" themeColor="textSecondary">{brand}</ThemedText>}
      <ThemedText type={heading ? 'heading' : 'smallBold'} accessibilityRole={heading ? 'header' : undefined}>
        {name}
      </ThemedText>
    </View>
  );
}

export function FoodSearch({ labels, locale, account, mealPicker, otherMethods, onSelect, onScan, onCreate, onOfflineSearch }: Readonly<{
  labels: FoodCopy; locale: string; account: string; onSelect(food: Food): void; onScan(): void; onCreate(): void;
  mealPicker?: ReactNode; otherMethods?: ReactNode; onOfflineSearch(query: string): void;
}>) {
  const [tab, setTab] = useState<PickerTab>('all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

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
  const shown = [...new Map((results.data?.pages ?? []).flatMap(({ foods }) => foods)
    .map((food) => [food.id, food] as const)).values()].filter((food) => tab !== 'recent' ||
      [food.name, food.names?.ru, food.names?.en, food.brand, food.barcode].some((value) => value && normalize(value).includes(terms)));

  return (
    <>
      <View style={styles.searchRow}>
        <View style={styles.grow}>
          <TextField label={labels.search} placeholder={labels.placeholder} value={query}
            onChangeText={setQuery} autoCorrect={false} maxLength={100} returnKeyType="search" />
        </View>
        {!!query && <FoodIconButton icon="close" label={labels.clear} onPress={() => { setQuery(''); setDebounced(''); }} />}
        <FoodIconButton icon="barcode-outline" label={labels.scan} onPress={onScan} />
      </View>
      {mealPicker}
      <Segmented options={(['all', 'recent', 'mine'] as const).map((value) => ({ value, label: labels[value] }))}
        value={tab} onChange={setTab} />
      <Button variant="secondary" title={labels.create} onPress={onCreate} />
      {results.isPending && <ThemedText>{labels.loading}</ThemedText>}
      {results.isError && <Panel>
        <ThemedText accessibilityRole="alert" themeColor="danger">{labels.error}</ThemedText>
        <Button variant="secondary" title={labels.retry} onPress={() => void results.refetch()} />
      </Panel>}
      {results.isSuccess && !shown.length && <ThemedText themeColor="textSecondary">{labels.noResults}</ThemedText>}
      {(results.isError || (results.isSuccess && tab === 'all' && !!terms && !shown.length)) &&
        <Button variant="secondary" title={labels.offlineSearch} onPress={() => onOfflineSearch(query.trim())} />}
      <View style={styles.results}>
        {shown.map((food) =>
          <FoodResult key={food.id} food={food} labels={labels} locale={locale} onPress={() => onSelect(food)} />
        )}
      </View>
      {results.hasNextPage && <Button variant="secondary" title={labels.moreResults} loading={results.isFetchingNextPage}
        onPress={() => void results.fetchNextPage()} />}
      {otherMethods}
    </>
  );
}

export function FoodResult({ food, labels, locale, disabled = false, onPress }: Readonly<{
  food: Food; labels: FoodCopy; locale: string; disabled?: boolean; onPress(): void;
}>) {
  const theme = useTheme();
  const source = food.source === 'user' ? labels.privateProduct : null;
  const netContent = food.attributes?.net_content ?? (food.package_quantity != null && food.serving_unit !== 'portion'
    ? { amount: food.package_quantity, unit: food.serving_unit } : null);
  const packageSize = netContent
    ? `${nutritionNumber(netContent.amount, locale, 2)} ${netContent.unit === 'ml' ? labels.ml : labels.grams}` : null;
  const identity = foodIdentity(food, locale);
  const subtitle = [packageSize, source].filter(Boolean).join(' · ');
  const basis = food.serving_unit === 'portion' ? `1 ${labels.serving.toLowerCase()}`
    : `100 ${food.serving_unit === 'ml' ? labels.ml : labels.grams}`;
  return (
    <MotionPressable accessibilityRole="button" accessibilityLabel={[identity.brand, identity.name].filter(Boolean).join(', ')}
      onPress={onPress} disabled={disabled} accessibilityState={{ disabled }}
      style={[styles.result, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.resultTitle}>
        <FoodIdentityLabel {...identity} />
        <Ionicons name="chevron-forward" size={20} color={theme.accent} />
      </View>
      {!!subtitle && <ThemedText type="small" themeColor="textSecondary">{subtitle}</ThemedText>}
      <View style={styles.chips}>
        <ThemedText type="small" themeColor="textSecondary">{basis}</ThemedText>
        {macros.map((key) => <ThemedText key={key} type="small" style={styles.numeric} themeColor="textSecondary">
          {food.unknown_macros.includes(key) ? '—' : nutritionNumber(food[key], locale)} {labels[key]}
        </ThemedText>)}
      </View>
    </MotionPressable>
  );
}

function AmountBoxes({ amounts, labels, locale, missing }: {
  amounts: FoodAmounts; labels: FoodCopy; locale: string; missing: Food['unknown_macros'];
}) {
  const theme = useTheme();
  return (
    <View style={styles.chips}>
      {macros.map((key) => <View key={key} style={[styles.amount, { backgroundColor: theme.background }]}>
        <ThemedText type="small" themeColor="textSecondary">{labels[key]}</ThemedText>
        <AnimatedNumber type="heading" value={missing.includes(key) ? '—' : nutritionNumber(amounts[key], locale)} style={styles.numeric} />
      </View>)}
    </View>
  );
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
  return (
    <>
      <Panel>
        <FoodIdentityLabel {...foodIdentity(food, locale)} heading />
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
        {!unavailable && (!scanned || entered.success) &&
          <AmountBoxes amounts={amounts} labels={labels} locale={locale} missing={missing} />}
        {missing.length > 0 && <>
          <ThemedText themeColor="textSecondary">{labels.incompleteProduct}</ThemedText>
          {onComplete && <Button title={labels.completeProduct} variant="secondary" onPress={onComplete} />}
        </>}
      </Panel>
      <Panel title={labels.serving}>
        {netContent && (packageSize == null || netContent.unit !== basis) && <ThemedText type="small" themeColor="textSecondary">
          {labels.packageSize} · {nutritionNumber(netContent.amount, locale, 2)} {netContent.unit === 'ml' ? labels.ml : labels.grams}
        </ThemedText>}
        {scanned && selected === 'as_sold' && !byServing && packageSize == null && !netContent &&
          <ThemedText type="small" themeColor="textSecondary">{labels.unknownPackageQuantity}</ThemedText>}
        <View style={styles.chips}>
          {servings.map((item) => <Chip key={item.id} onCard label={item.label}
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
            <Chip onCard label={`${labels.packageSize} · ${nutritionNumber(packageSize, locale, 2)} ${unit}`}
              selected={option?.id === 'package' && entered.success && entered.data === 1} onPress={() => {
                setOptionId(food.serving_options ? 'package' : undefined);
                setQuantity(String(food.serving_options ? 1 : packageSize));
              }} />
            <Chip onCard label={labels.halfPackage} selected={option?.id === 'package' && entered.success && entered.data === 0.5} onPress={() => {
              setOptionId(food.serving_options ? 'package' : undefined);
              setQuantity(String(food.serving_options ? 0.5 : packageSize / 2));
            }} />
          </>}
          {option && <Chip onCard label={unit} selected={false} onPress={() => { setOptionId(undefined); setQuantity(valid ? String(resolved) : ''); }} />}
        </View>
        <TextField label={`${labels.weight}, ${option?.conversion?.kind === 'package' ? labels.packageSize : option?.conversion?.kind === 'piece'
          ? labels.piece : option?.conversion?.kind === 'slice' ? labels.slice : option ? labels.serving : unit}`}
          value={quantity} onChangeText={setQuantity} inputMode="decimal" />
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
          {expanded === label && <NutrientRows amounts={amounts} keys={keys} targets={goals?.micro_targets}
            labels={labels} locale={locale} />}
        </View>)}
      </Panel>
      <Button title={addLabel} disabled={!valid || unavailable} loading={busy}
        onPress={() => { if (valid && !unavailable) onAdd(entered.data, selected, option?.id); }} />
    </>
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
  iconButton: {
    width: Layout.touchTarget, height: Layout.touchTarget, borderRadius: Radius.control,
    alignItems: 'center', justifyContent: 'center',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  results: { gap: Spacing.sm, minWidth: 0 },
  result: { ...ContentLayout.card, gap: Spacing.xs, minHeight: Layout.touchTarget },
  identity: { gap: Spacing.xs },
  resultTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  numeric: { fontVariant: ['tabular-nums'], flexShrink: 1 },
  nutrientValue: { fontVariant: ['tabular-nums'], flex: 1, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  amount: { flexBasis: '44%', flexGrow: 1, borderRadius: Radius.control, padding: Spacing.md, minWidth: 0 },
  nutrient: { gap: Spacing.xs },
});
