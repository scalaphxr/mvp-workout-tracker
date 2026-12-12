import { parseNumber, recipePortion } from '@mvp/domain';
import { foodMacroKeys, RecipeInputSchema, type Meal, type RecipeDetail } from '@mvp/schemas';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { refreshFoodTransfer } from '@/hooks/use-food-account';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { foodApi } from '@/lib/food-api';
import { foodCopy, nutritionNumber } from '@/lib/food-copy';
import { queueDiaryPositions } from '@/lib/food-log';
import { mutate } from '@/lib/local';
import { recipeApi } from '@/lib/recipe-api';
import { type RecipeDiaryBasis, recipeDiaryPortion } from '@/lib/recipe-diary-portion';
import { manualNutritionFields, recipeEditorNutrition } from '@/lib/recipe-editor-nutrition';
import { Button } from './button';
import { Chip } from './chip';
import { ThemedText } from './themed-text';
import { Card, Screen, TextField } from './ui';

const row = { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs } as const;
const stack = { padding: Spacing.md, gap: Spacing.sm } as const;
const sameAccount = (account: string) => nutritionAccount(useAuthStore.getState().session) === account;

export function Recipes({ date, meal, account }: { date: string; meal: Meal; account: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const router = useRouter();
  const client = useQueryClient();
  const [scope, setScope] = useState<'catalog' | 'mine'>('catalog');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const list = useInfiniteQuery({
    queryKey: ['recipes', account, scope, q], initialPageParam: 0, enabled: !selected && !editing,
    queryFn: ({ pageParam, signal }) => recipeApi.search(account, scope, q, pageParam, signal),
    getNextPageParam: (last, pages) => last.more ? pages.length : undefined,
  });
  const detail = useQuery({
    queryKey: ['recipe', account, selected], enabled: !!selected,
    queryFn: ({ signal }) => recipeApi.detail(account, selected!, signal),
  });

  function show(recipe: RecipeDetail) {
    client.setQueryData(['recipe', account, recipe.id], recipe);
    void client.invalidateQueries({ queryKey: ['recipes', account] });
    setSelected(recipe.id);
    setEditing(false);
  }

  return <Screen>
    <ThemedText type="section" accessibilityRole="header">{t('recipes.title')}</ThemedText>
    <ThemedText>{date} · {labels.meals[meal]}</ThemedText>
    {editing ? <RecipeEditor account={account} initial={selected ? detail.data : undefined} onSaved={show} onCancel={() => setEditing(false)} />
      : selected ? <>
        <Button title={t('recipes.back')} variant="secondary" onPress={() => setSelected(null)} />
        {detail.isPending && <ThemedText>{labels.loading}</ThemedText>}
        {detail.isError && <Button title={t('food.retry')} onPress={() => void detail.refetch()} />}
        {detail.data && <RecipeCard key={detail.data.id} recipe={detail.data} account={account} date={date} meal={meal}
          edit={() => setEditing(true)} onRemoved={() => {
            setSelected(null);
            client.removeQueries({ queryKey: ['recipe', account, selected] });
            void client.invalidateQueries({ queryKey: ['recipes', account] });
          }} onAdded={() => {
            void refreshFoodTransfer(client, account);
            if (router.canGoBack()) router.back();
            else router.replace({ pathname: '/food', params: { date } });
          }} />}
      </> : <>
        <View style={row}>
          <Chip label={t('recipes.catalog')} selected={scope === 'catalog'} onPress={() => setScope('catalog')} />
          <Chip label={t('recipes.mine')} selected={scope === 'mine'} onPress={() => setScope('mine')} />
        </View>
        <TextField label={t('recipes.search')} value={q} onChangeText={setQ} maxLength={100} />
        <Button title={t('recipes.create')} onPress={() => setEditing(true)} />
        {list.isPending && <ThemedText>{labels.loading}</ThemedText>}
        {list.isError && <Button title={t('food.retry')} onPress={() => void list.refetch()} />}
        {!list.isPending && !list.isError && !list.data?.pages[0]?.recipes.length && <ThemedText>{t('recipes.empty')}</ThemedText>}
        {list.data?.pages.flatMap(({ recipes }) => recipes).map((recipe) =>
          <Button key={recipe.id} title={recipe.name} variant="secondary" onPress={() => setSelected(recipe.id)} />)}
        {list.hasNextPage && <Button title={t('recipes.more')} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />}
      </>}
  </Screen>;
}

function RecipeCard({ recipe, account, date, meal, edit, onRemoved, onAdded }: {
  recipe: RecipeDetail; account: string; date: string; meal: Meal; edit: () => void; onRemoved: () => void; onAdded: () => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [basis, setBasis] = useState<RecipeDiaryBasis>('portion');
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const writing = useRef(false);
  const submission = useRef<string | null>(null);
  const portion = recipeDiaryPortion(recipe, quantity, basis);
  const incomplete = recipe.unknown_macros.length + recipe.partial_macros.length + recipe.partial_nutrients.length > 0;
  function add() {
    if (writing.current || !portion || !sameAccount(account)) return;
    writing.current = true;
    const id = submission.current ??= randomUUID();
    try {
      mutate(() => queueDiaryPositions(account, date, meal, id, recipe.name, [{
        date, meal_type: meal, source_id: 'recipe:' + id, grams: portion.grams,
        snapshot: {
          name: recipe.name, unit: portion.unit, amounts: portion.amounts,
          unknown_macros: recipe.unknown_macros, partial_macros: recipe.partial_macros,
          partial_nutrients: recipe.partial_nutrients,
        },
      }]));
      onAdded();
    } catch {
      writing.current = false;
      setError(true);
    }
  }
  function remove() {
    if (writing.current || !sameAccount(account)) return;
    writing.current = true;
    setRemoving(true);
    setError(false);
    void recipeApi.remove(account, recipe.id).then(() => { if (sameAccount(account)) onRemoved(); })
      .catch(() => setError(true)).finally(() => { writing.current = false; setRemoving(false); });
  }
  const values = (amounts: RecipeDetail['nutrition']) => foodMacroKeys.map((key) => {
    const value = recipe.unknown_macros.includes(key) ? '—'
      : (recipe.partial_macros.includes(key) ? '≥' : '') + nutritionNumber(amounts[key], locale);
    return t(`food.nutrients.${key}`) + ' ' + value;
  }).join(' · ');
  const per100 = recipePortion(recipe, 100, 'g');
  return <Card><View style={stack}>
    <ThemedText type="section">{recipe.name}</ThemedText>
    {recipe.source === 'usda_fndds' && <ThemedText type="small">{t('recipes.attribution')} · {recipe.external_id}</ThemedText>}
    {recipe.instructions && <ThemedText>{recipe.instructions}</ThemedText>}
    {recipe.ingredients.map((item, index) => <ThemedText key={index}>
      {item.text} · {nutritionNumber(item.quantity, locale)} {t(`recipes.units.${item.unit}`)}
      {item.status !== 'matched' ? ' · ' + t(`recipes.${item.status}`) : ''}
    </ThemedText>)}
    {incomplete && <ThemedText themeColor="textSecondary">{t('recipes.incomplete')}</ThemedText>}
    <ThemedText>{t('recipes.batch')} · {values(recipe.nutrition)}</ThemedText>
    <ThemedText>{t('recipes.oneServing')} · {values(recipePortion(recipe, 1, 'portion')!)}</ThemedText>
    {per100 && <ThemedText>{t('recipes.per100')} · {values(per100)}</ThemedText>}
    <View style={row}>
      <Chip label={t('recipes.units.portion')} selected={basis === 'portion'} onPress={() => { setBasis('portion'); setQuantity('1'); }} />
      {!!recipe.finished_weight && <Chip label={t('recipes.units.g')} selected={basis === 'g'} onPress={() => { setBasis('g'); setQuantity('100'); }} />}
      <Chip label={t('recipes.fraction')} selected={basis === 'fraction'} onPress={() => {
        setBasis('fraction');
        setQuantity(nutritionNumber(0.25, locale, 2));
      }} />
    </View>
    <TextField label={basis === 'fraction' ? t('recipes.fractionQuantity') : t('recipes.quantity')}
      value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" maxLength={10} />
    {basis === 'fraction' && !portion && !!quantity.trim() &&
      <ThemedText accessibilityRole="alert">{t('recipes.fractionInvalid')}</ThemedText>}
    {portion && <ThemedText>{values(portion.amounts)}</ThemedText>}
    <Button title={t('food.save')} disabled={!portion || confirmRemoval} onPress={add} />
    {recipe.source === 'user' && <>
      <Button title={t('recipes.edit')} variant="secondary" disabled={confirmRemoval} onPress={edit} />
      {confirmRemoval ? <>
        <ThemedText>{t('common.confirm')}</ThemedText>
        <Button title={t('recipes.delete')} variant="secondary" loading={removing} onPress={remove} />
        <Button title={t('common.cancel')} variant="secondary" disabled={removing} onPress={() => setConfirmRemoval(false)} />
      </> : <Button title={t('recipes.delete')} variant="secondary" onPress={() => setConfirmRemoval(true)} />}
    </>}
    {error && <ThemedText themeColor="danger" accessibilityRole="alert">{t('food.saveError')}</ThemedText>}
  </View></Card>;
}

type IngredientDraft = { id: string; text: string; foodId: string | null; quantity: string; density: string; unit: 'g' | 'ml' | 'portion' };

function RecipeEditor({ account, initial, onSaved, onCancel }: {
  account: string; initial?: RecipeDetail; onSaved: (recipe: RecipeDetail) => void; onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? '');
  const [servings, setServings] = useState(String(initial?.servings ?? 1));
  const [weight, setWeight] = useState(initial?.finished_weight == null ? '' : String(initial.finished_weight));
  const [instructions, setInstructions] = useState(initial?.instructions ?? '');
  const [mode, setMode] = useState<'ingredients' | 'manual'>(initial?.manual_nutrition ? 'manual' : 'ingredients');
  const [manual, setManual] = useState(() => manualNutritionFields(initial?.manual_nutrition));
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() => initial?.ingredients.map((item) => ({
    id: randomUUID(), text: item.text, foodId: item.status === 'unresolved' ? null : item.food_id,
    quantity: String(item.quantity), unit: item.unit, density: item.density == null ? '' : String(item.density),
  })) ?? []);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const products = useQuery({
    queryKey: ['food-search', account, 'recipe', search], enabled: mode === 'ingredients' && search.trim().length >= 2,
    queryFn: ({ signal }) => foodApi.search(search, false, signal, account),
  });
  const input = RecipeInputSchema.safeParse({ name, servings: parseNumber(servings),
    finished_weight: weight.trim() ? parseNumber(weight) ?? Number.NaN : null, instructions: instructions || null,
    ...recipeEditorNutrition(mode === 'manual' ? { mode, fields: manual, saved: initial?.manual_nutrition } : {
      mode, ingredients: ingredients.map(({ text, foodId, quantity, unit, density }) => ({
        text, food_id: foodId, quantity: parseNumber(quantity) ?? Number.NaN, unit,
        density: density.trim() ? parseNumber(density) ?? Number.NaN : null,
      })),
    }),
  });
  function change(id: string, patch: Partial<IngredientDraft>) {
    setIngredients((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  }
  function append(text: string, foodId: string | null, unit: IngredientDraft['unit']) {
    setIngredients((items) => [...items, { id: randomUUID(), text, foodId, unit, density: '', quantity: unit === 'portion' ? '1' : '100' }]);
    setSearch('');
  }
  async function save() {
    if (lock.current || !input.success || !sameAccount(account)) return;
    lock.current = true;
    setSaving(true);
    setError(false);
    try {
      const saved = await recipeApi.save(account, input.data, initial?.id);
      if (sameAccount(account)) onSaved(saved);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
      lock.current = false;
    }
  }
  return <>
    <Button title={t('recipes.back')} variant="secondary" disabled={saving} onPress={onCancel} />
    <TextField label={t('recipes.name')} value={name} onChangeText={setName} maxLength={200} />
    <TextField label={t('recipes.servings')} value={servings} onChangeText={setServings} keyboardType="decimal-pad" />
    <TextField label={t('recipes.weight')} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
    <TextField label={t('recipes.instructions')} value={instructions} onChangeText={setInstructions} multiline maxLength={8000} />
    <View style={row}>
      <Chip label={t('recipes.ingredientsMode')} selected={mode === 'ingredients'} disabled={saving}
        onPress={() => setMode('ingredients')} />
      <Chip label={t('recipes.manualMode')} selected={mode === 'manual'} disabled={saving}
        onPress={() => { setSearch(''); setMode('manual'); }} />
    </View>
    {mode === 'manual' && <Card><View style={stack}>
      <ThemedText type="smallBold">{t('recipes.manualWholeDish')}</ThemedText>
      <ThemedText type="small">{t('recipes.manualWholeDishHint')}</ThemedText>
      {foodMacroKeys.map((key) => <TextField key={key} label={t(`food.nutrients.${key}`)}
        value={manual[key]} keyboardType="decimal-pad" editable={!saving}
        onChangeText={(text) => setManual((fields) => ({ ...fields, [key]: text }))} />)}
      {!input.success && foodMacroKeys.some((key) => {
        const value = parseNumber(manual[key]);
        return !!manual[key].trim() && (value === null || !Number.isFinite(value) || value < 0);
      }) && <ThemedText accessibilityRole="alert">{t('recipes.manualInvalid')}</ThemedText>}
    </View></Card>}
    {mode === 'ingredients' && ingredients.map((item) => <Card key={item.id}><View style={stack}>
      <ThemedText type="smallBold">{item.text}</ThemedText>
      {!item.foodId && <ThemedText>{t('recipes.unresolved')}</ThemedText>}
      <TextField label={t('recipes.quantity')} value={item.quantity} keyboardType="decimal-pad"
        onChangeText={(quantity) => change(item.id, { quantity })} />
      <View style={row}>{(['g', 'ml', 'portion'] as const).map((unit) =>
        <Chip key={unit} label={t(`recipes.units.${unit}`)} selected={unit === item.unit} onPress={() => change(item.id, { unit })} />)}</View>
      {item.unit !== 'portion' && <TextField label={t('recipes.density')} value={item.density}
        keyboardType="decimal-pad" onChangeText={(density) => change(item.id, { density })} />}
      <Button title={t('food.remove')} variant="secondary" onPress={() => setIngredients((items) => items.filter(({ id }) => id !== item.id))} />
    </View></Card>)}
    {mode === 'ingredients' && ingredients.length < 100 && <>
      <TextField label={t('recipes.ingredient')} value={search} onChangeText={setSearch} maxLength={100} />
      {products.isError && <Button title={t('food.retry')} onPress={() => void products.refetch()} />}
      {products.data?.foods.map((food) => <Button key={food.id}
        title={food.brand ? food.name + ' · ' + food.brand : food.name} variant="secondary"
        onPress={() => append(food.name, food.id, food.serving_unit)} />)}
      {search.trim() && <Button title={t('recipes.addUnresolved')} variant="secondary" onPress={() => append(search.trim(), null, 'g')} />}
    </>}
    {error && <ThemedText themeColor="danger" accessibilityRole="alert">{t('food.saveError')}</ThemedText>}
    <Button title={t('recipes.save')} loading={saving} disabled={!input.success} onPress={() => void save()} />
  </>;
}
