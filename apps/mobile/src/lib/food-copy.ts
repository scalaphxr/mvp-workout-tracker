import { type DailyNutrientKey, type DiaryEntry, type DiaryResponse, type FoodCompleteness, foodMacroKeys, type Meal } from '@mvp/schemas';

import { formatNumber } from './format';
import { nutritionProgressValue, type summarizeNutrition } from './nutrition';

export const diaryNutrients = ['vit_d_mcg', 'vit_c_mg', 'vit_b12_mcg', 'iron_mg', 'magnesium_mg',
  'potassium_mg', 'calcium_mg', 'fiber', 'sodium_mg'] as const;

/** FDA adult Nutrition Facts label Daily Values. Users can override them in their goals. */
export const dailyReference: Partial<Record<DailyNutrientKey, number>> = {
  vit_a_mcg: 900, vit_c_mg: 90, vit_d_mcg: 20, vit_e_mg: 15, vit_k_mcg: 120, vit_b1_mg: 1.2, vit_b2_mg: 1.3,
  vit_b3_mg: 16, vit_b6_mg: 1.7, vit_b9_mcg: 400, vit_b12_mcg: 2.4, calcium_mg: 1300, iron_mg: 18,
  magnesium_mg: 420, potassium_mg: 4700, zinc_mg: 11, fiber: 28, sodium_mg: 2300,
};

const nutrientNames: Record<DailyNutrientKey, readonly [en: string, ru: string]> = {
  vit_a_mcg: ['Vitamin A', 'Витамин A'], vit_c_mg: ['Vitamin C', 'Витамин C'], vit_d_mcg: ['Vitamin D', 'Витамин D'],
  vit_e_mg: ['Vitamin E', 'Витамин E'], vit_k_mcg: ['Vitamin K', 'Витамин K'], vit_b1_mg: ['Vitamin B1', 'Витамин B1'],
  vit_b2_mg: ['Vitamin B2', 'Витамин B2'], vit_b3_mg: ['Vitamin B3', 'Витамин B3'],
  vit_b6_mg: ['Vitamin B6', 'Витамин B6'], vit_b9_mcg: ['Vitamin B9', 'Витамин B9'],
  vit_b12_mcg: ['Vitamin B12', 'Витамин B12'], calcium_mg: ['Calcium', 'Кальций'], iron_mg: ['Iron', 'Железо'],
  magnesium_mg: ['Magnesium', 'Магний'], potassium_mg: ['Potassium', 'Калий'], zinc_mg: ['Zinc', 'Цинк'],
  omega3_g: ['Omega-3', 'Омега-3'], fiber: ['Fiber', 'Клетчатка'], sodium_mg: ['Sodium', 'Натрий'],
  selenium_mcg: ['Selenium', 'Селен'], iodine_mcg: ['Iodine', 'Йод'],
};

const copy = {
  ru: {
    barcodeReview: 'У этого штрихкода есть противоречивые записи. Сверьте упаковку и введите данные вручную.',
    halfPackage: '½ упаковки', piece: 'шт.', slice: 'ломт.',
    asSold: 'В упаковке', asPrepared: 'После приготовления', nutritionReview: 'Часть данных требует проверки.',
    unavailableBasis: 'Основа расчёта неизвестна.', labelDetails: 'Данные этикетки', ingredients: 'Состав',
    contains: 'Содержит', mayContain: 'Может содержать', unknownAllergens: 'Нет данных', labelPhoto: 'Фото этикетки',
    incompleteProduct: 'В источнике отсутствует часть данных о составе.',
    completeProduct: 'Ввести состав вручную',
    title: 'Питание', search: 'Поиск продуктов', catalog: 'Продукты', placeholder: 'Продукт, бренд, код', clear: 'Очистить поиск',
    offlineSearch: 'Поиск на устройстве',
    all: 'Все', recent: 'Недавние', mine: 'Мои продукты', create: 'Создать свой продукт', product: 'Продукт',
    moreResults: 'Ещё продукты', privateProduct: 'Личный продукт',
    name: 'Название продукта', brand: 'Бренд', barcode: 'Штрих-код', scan: 'Сканировать код', close: 'Закрыть',
    previous: 'Предыдущий день', next: 'Следующий день', summary: 'Итоги дня', kcal: 'ккал', protein: 'Белки',
    fat: 'Жиры', carbs: 'Углеводы', eaten: 'Съедено', remaining: 'Осталось', excess: 'Перебор',
    micro: 'Микронутриенты дня', vitamins: 'Витамины', minerals: 'Минералы', fiberFat: 'Клетчатка и жиры',
    serving: 'Порция', weight: 'Количество', grams: 'г', ml: 'мл', mg: 'мг', mcg: 'мкг', add: 'Добавить',
    packageSize: 'Упаковка',
    unknownPackageQuantity: 'Размер упаковки неизвестен. Введите количество или выберите порцию.',
    save: 'Сохранить', goals: 'Цели питания', adjust: 'Повышать норму в день тренировки', training: 'День тренировки',
    moreKcal: 'Дополнительно, ккал', moreCarbs: 'Дополнительно углеводов, г', edit: 'Изменить запись',
    remove: 'Удалить', undo: 'Отменить', removed: 'Продукт удалён', empty: 'Пока пусто', loading: 'Загрузка…',
    noResults: 'Продукты не найдены', invalid: 'Проверьте значения в полях', error: 'Не удалось загрузить или сохранить данные',
    retry: 'Повторить', previousLocal: 'Локальный дневник', signIn: 'Войти для синхронизации',
    transferBusy: 'Переносим записи с этого устройства…', transferDone: 'Локальные записи добавлены в аккаунт.',
    transferFailed: 'Перенос прервался. Оставшиеся записи сохранены на устройстве.',
    useLocalGoals: 'Применить цели с устройства',
    localGoalsConflict: 'На устройстве сохранены другие цели. Цели аккаунта можно заменить вручную.',
    torch: 'Фонарик', scanSubmit: 'Найти по коду', badCode: 'Этот код не поддерживается для поиска продуктов.',
    scanManual: 'Добавить вручную', scanMiss: 'Продукт с таким кодом не найден. Можно создать свою карточку.',
    repeatMeal: 'Повторить приём пищи', sourceDate: 'Дата исходного приёма (ГГГГ-ММ-ДД)', sourceMeal: 'Исходный приём пищи',
    destinationDate: 'Дата назначения (ГГГГ-ММ-ДД)', destinationMeal: 'Приём пищи назначения',
    reviewMeal: 'Выберите записи для повтора', confirmRepeat: 'Подтвердить повтор', invalidDate: 'Введите дату в указанном формате.',
    repeatFailed: 'Не удалось повторить приём пищи. Повторите отправку или откройте форму заново.',
    history: 'История питания', weekHistory: 'Неделя', monthHistory: 'Месяц', currentGoal: 'Сравнение с текущей целью',
    notLoaded: 'Данные ещё не загружены', noValue: 'Нет данных', partialValue: 'Неполные данные',
    scanOffline: 'Устройство не подключено к интернету.', scanTimeout: 'Поиск продукта занял слишком много времени.',
    scanUpstream: 'Источник данных о продуктах временно недоступен.', scanNetwork: 'Не удалось связаться с сервером.',
    secureCamera: 'Для камеры нужен HTTPS. Введите код вручную.',
    noCamera: 'Камера не найдена. Введите код вручную.',
    deniedCamera: 'Нет доступа к камере. Введите код вручную.',
    startCamera: 'Включить камеру', scanHint: 'Поместите код с упаковки в центр кадра',
    per100: 'На 100 г или мл', saturated: 'Насыщенные жиры', sugar: 'Сахара', reference: 'От дневной нормы',
    meals: { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин', snack: 'Перекус' },
  },
  en: {
    barcodeReview: 'This barcode has conflicting records. Check the package and enter the values manually.',
    halfPackage: '½ package', piece: 'pieces', slice: 'slices',
    asSold: 'As sold', asPrepared: 'As prepared', nutritionReview: 'Some nutrition data needs review.',
    unavailableBasis: 'The nutrition basis is unavailable.', labelDetails: 'Label information', ingredients: 'Ingredients',
    contains: 'Contains', mayContain: 'May contain', unknownAllergens: 'Unknown', labelPhoto: 'Label photo',
    incompleteProduct: 'Some nutrition values are missing from the source.',
    completeProduct: 'Enter nutrition manually',
    title: 'Nutrition', search: 'Find food', catalog: 'Foods', placeholder: 'Name, brand, code', clear: 'Clear search',
    offlineSearch: 'Search on device',
    all: 'All', recent: 'Recent', mine: 'My foods', create: 'Create a food', product: 'Food',
    moreResults: 'More products', privateProduct: 'Personal product',
    name: 'Food name', brand: 'Brand', barcode: 'Barcode', scan: 'Scan code', close: 'Close',
    previous: 'Previous day', next: 'Next day', summary: 'Daily summary', kcal: 'kcal', protein: 'Protein',
    fat: 'Fat', carbs: 'Carbs', eaten: 'Eaten', remaining: 'Remaining', excess: 'Over goal',
    micro: 'Daily micronutrients', vitamins: 'Vitamins', minerals: 'Minerals', fiberFat: 'Fiber and fats',
    serving: 'Serving', weight: 'Amount', grams: 'g', ml: 'ml', mg: 'mg', mcg: 'µg', add: 'Add',
    packageSize: 'Package',
    unknownPackageQuantity: 'Package size is unknown. Enter an amount or choose a serving.',
    save: 'Save', goals: 'Nutrition goals', adjust: 'Raise targets on workout days', training: 'Workout day',
    moreKcal: 'Additional calories', moreCarbs: 'Additional carbs, g', edit: 'Edit entry',
    remove: 'Delete', undo: 'Undo', removed: 'Food removed', empty: 'Nothing added yet', loading: 'Loading…',
    noResults: 'No foods found', invalid: 'Check the field values', error: 'Could not load or save data',
    retry: 'Retry', previousLocal: 'Offline diary', signIn: 'Sign in to sync the diary',
    transferBusy: 'Moving entries from this device…', transferDone: 'Local entries were added to your account.',
    transferFailed: 'Transfer interrupted. Remaining entries are saved on this device.',
    useLocalGoals: 'Apply goals from this device',
    localGoalsConflict: 'Different goals are saved on this device. You can apply them to your account.',
    torch: 'Flashlight', scanSubmit: 'Find by code', badCode: 'This code is unsupported for food lookup.',
    scanManual: 'Add manually', scanMiss: 'No product was found for this code. You can create a food card.',
    repeatMeal: 'Repeat a meal', sourceDate: 'Source date (YYYY-MM-DD)', sourceMeal: 'Source meal',
    destinationDate: 'Destination date (YYYY-MM-DD)', destinationMeal: 'Destination meal',
    reviewMeal: 'Select the entries to repeat', confirmRepeat: 'Confirm repeat', invalidDate: 'Enter a date in the format shown.',
    repeatFailed: 'Could not repeat the meal. Retry the confirmation or reopen the form.',
    history: 'Diary history', weekHistory: 'Week', monthHistory: 'Month', currentGoal: 'Comparison uses the current goal',
    notLoaded: 'Data not loaded', noValue: 'No value available', partialValue: 'Partial data',
    scanOffline: 'This device is offline.', scanTimeout: 'The product lookup timed out.',
    scanUpstream: 'The product data source is temporarily unavailable.', scanNetwork: 'Could not reach the server.',
    secureCamera: 'The camera needs HTTPS. Enter the code manually.',
    noCamera: 'No camera found. Enter the code manually.',
    deniedCamera: 'Camera access unavailable. Enter the code manually.',
    startCamera: 'Enable camera', scanHint: 'Center the code on the package in the camera preview',
    per100: 'Per 100 g or ml', saturated: 'Saturated fat', sugar: 'Sugars', reference: 'of daily value',
    meals: { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' },
  },
} satisfies Record<string, { meals: Record<Meal, string> } & Record<string, string | Record<Meal, string>>>;

export type FoodCopy = typeof copy.en;
export const foodCopy = (locale: string): FoodCopy => locale === 'ru' ? copy.ru : copy.en;
export const nutrientName = (key: DailyNutrientKey, locale: string) => nutrientNames[key][locale === 'ru' ? 1 : 0];
export const nutrientUnit = (key: DailyNutrientKey, labels: FoodCopy) =>
  key.endsWith('_mcg') ? labels.mcg : key.endsWith('_mg') ? labels.mg : labels.grams;

export function nutritionNumber(value: number, locale: string, places = 1): string {
  return formatNumber(value, locale, places);
}

export function diaryAmount(value: number | null | undefined, status: FoodCompleteness[keyof FoodCompleteness],
  locale: string, labels: FoodCopy, unit: string, places = 1) {
  if (value == null || status === 'missing') return labels.noValue;
  return `${nutritionNumber(value, locale, places)} ${unit}${status === 'partial' ? ' · ' + labels.partialValue : ''}`;
}

export function diaryGoalShare(summary: ReturnType<typeof summarizeNutrition>, target: number | null | undefined, locale: string) {
  const { percent, partial } = nutritionProgressValue(summary, 'kcal', target ?? undefined, 1);
  return summary.count > 0 && percent !== null ? `${partial ? '≥' : ''}${nutritionNumber(percent, locale)}%` : null;
}

export function diaryMacroProgress(data: DiaryResponse) {
  const count = Object.values(data.meals).reduce((sum, meal) => sum + meal.length, 0);
  return diaryMacroTotals({ count, totals: data.totals, completeness: data.completeness });
}

export function diaryEntryMacroTotals(entry: DiaryEntry) {
  const completeness = Object.fromEntries(foodMacroKeys.map((key) => [key,
    entry.unknown_macros.includes(key) ? 'missing' : entry.partial_macros.includes(key) ? 'partial' : 'complete'] as const));
  return diaryMacroTotals({ count: 1, totals: entry, completeness });
}

export function diaryMacroTotals({ count, totals, completeness }: {
  count: number; totals: Pick<DiaryResponse['totals'], typeof foodMacroKeys[number]>; completeness: FoodCompleteness;
}) {
  const amounts = Object.fromEntries(foodMacroKeys.filter((key) => completeness[key] !== 'missing')
    .map((key) => [key, totals[key]]));
  const coverage = Object.fromEntries(foodMacroKeys.map((key) => [key, completeness[key] === 'complete' ? count : 0]));
  return { count, amounts, coverage };
}
