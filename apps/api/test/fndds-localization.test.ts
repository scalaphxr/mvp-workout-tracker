import { expect, it } from 'vitest';
import { localizeFndds } from '../scripts/fndds-localization';

// Fixed SurveyFoods excerpts, independent of the local download.
const fixtures = [
  [2705384, 'Milk, NFS', 'Молоко (вид не указан)'],
  [2705385, 'Milk, whole', 'Молоко цельное'],
  [2705386, 'Milk, reduced fat (2%)', 'Молоко пониженной жирности 2%'],
  [2705387, 'Milk, low fat (1%)', 'Молоко низкой жирности 1%'],
  [2705388, 'Milk, fat free (skim)', 'Молоко обезжиренное'],
  [2705389, 'Milk, lactose free, low fat (1%)', 'Молоко безлактозное низкой жирности 1%'],
  [2705390, 'Milk, lactose free, fat free (skim)', 'Молоко безлактозное обезжиренное'],
  [2705391, 'Milk, lactose free, reduced fat (2%)', 'Молоко безлактозное пониженной жирности 2%'],
  [2705392, 'Milk, lactose free, whole', 'Молоко безлактозное цельное'],
  [2705394, 'Kefir', 'Кефир'],
  [2705395, 'Goat milk', 'Молоко козье'],
  [2705396, 'Milk, dry, reconstituted, nonfat', 'Молоко обезжиренное, восстановленное из сухого'],
  [2705397, 'Milk, dry, reconstituted, whole', 'Молоко цельное, восстановленное из сухого'],
  [2705398, 'Milk, evaporated, NS as to fat content', 'Молоко концентрированное без сахара (жирность не указана)'],
  [2705399, 'Milk, evaporated, whole', 'Молоко цельное концентрированное без сахара'],
  [2705400, 'Milk, evaporated, reduced fat (2%)', 'Молоко концентрированное без сахара пониженной жирности 2%'],
  [2705401, 'Milk, evaporated, fat free (skim)', 'Молоко обезжиренное концентрированное без сахара'],
  [2705402, 'Milk, condensed, sweetened', 'Молоко сгущённое с сахаром'],
  [2709168, 'Lemon, raw', 'Лимон свежий'],
  [2709171, 'Orange, raw', 'Апельсин свежий'],
  [2709215, 'Apple, raw', 'Яблоко свежее'],
  [2709221, 'Apricot, raw', 'Абрикос свежий'],
  [2709224, 'Banana, raw', 'Банан свежий'],
  [2709226, 'Cantaloupe, raw', 'Дыня канталупа свежая'],
  [2709228, 'Starfruit, raw', 'Карамбола свежая'],
  [2709235, 'Fig, raw', 'Инжир свежий'],
  [2709239, 'Kiwi fruit, raw', 'Киви свежий'],
  [2709248, 'Passion fruit, raw', 'Маракуйя свежая'],
  [2709249, 'Peach, raw', 'Персик свежий'],
  [2709254, 'Pear, raw', 'Груша свежая'],
  [2709255, 'Pear, Asian, raw', 'Азиатская груша свежая'],
  [2709574, 'Chard, raw', 'Мангольд сырой'],
  [2709590, 'Romaine lettuce, raw', 'Салат ромэн свежий'],
  [2709599, 'Kale, raw', 'Капуста кейл сырая'],
  [2709660, 'Carrots, raw', 'Морковь сырая'],
  [2709719, 'Tomatoes, raw', 'Помидоры свежие'],
  [2709769, 'Green beans, raw', 'Стручковая фасоль сырая'],
  [2709770, 'Beets, raw', 'Свёкла сырая'],
  [2709775, 'Cabbage, red, raw', 'Краснокочанная капуста сырая'],
  [2709782, 'Cilantro, raw', 'Кинза свежая'],
  [2709784, 'Cucumber, raw', 'Огурец свежий'],
  [2709785, 'Eggplant, raw', 'Баклажан сырой'],
  [2709791, 'Lettuce, arugula, raw', 'Рукола свежая'],
  [2709800, 'Peppers, sweet, green, raw', 'Перец сладкий зелёный сырой'],
  [2709801, 'Peppers, sweet, red, raw', 'Перец сладкий красный сырой'],
] as const;

it('covers distinct reviewed IDs and rejects swapped descriptions', () => {
  expect(fixtures.length).toBeGreaterThanOrEqual(45);
  expect(new Set(fixtures.map(([id]) => id)).size).toBe(fixtures.length);
  for (const [id, description, name] of fixtures) {
    const result = localizeFndds(id, description);
    expect(result?.name).toBe(name);
    const aliases = result?.aliases ?? [];
    expect(new Set(aliases).size).toBeGreaterThanOrEqual(2);
    for (const alias of aliases) expect(alias).toMatch(/[а-яё]/i);
    for (const [otherId] of fixtures) {
      if (otherId !== id) expect(localizeFndds(otherId, description)).toBeUndefined();
    }
  }
});

it('requires an exact description and a known ID', () => {
  for (const text of ['', 'apple, raw', 'Apple, raw ', 'Apple, cooked']) {
    expect(localizeFndds(2709215, text)).toBeUndefined();
  }
  for (const id of [-1, 99999999, NaN, 2709215.1]) {
    expect(localizeFndds(id, 'Apple, raw')).toBeUndefined();
  }
});

it('keeps processing and fat content in dairy aliases', () => {
  expect(localizeFndds(2705391, 'Milk, lactose free, reduced fat (2%)')?.aliases).toContain('молоко без лактозы 2%');
  expect(localizeFndds(2705397, 'Milk, dry, reconstituted, whole')?.aliases).toContain('восстановленное цельное молоко');
  expect(localizeFndds(2705400, 'Milk, evaporated, reduced fat (2%)')?.aliases).toContain('сгущённое молоко без сахара 2%');
  expect(localizeFndds(2705402, 'Milk, condensed, sweetened')?.aliases).toContain('сгущёнка с сахаром');
  expect(localizeFndds(2705397, 'Milk, dry, whole')).toBeUndefined();
  expect(localizeFndds(2705402, 'Milk, condensed')).toBeUndefined();
});

it('returns fresh aliases on repeat import', () => {
  const first = localizeFndds(2709719, 'Tomatoes, raw');
  first?.aliases.splice(0);
  expect(localizeFndds(2709719, 'Tomatoes, raw')?.aliases).toContain('томат');
});
