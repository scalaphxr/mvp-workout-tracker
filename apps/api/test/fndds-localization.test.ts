import { expect, it } from 'vitest';
import { localizeFndds } from '../scripts/fndds-localization';

// Fixed SurveyFoods excerpts, independent of the local download.
const fixtures = [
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

it('covers at least 25 distinct IDs and rejects swapped descriptions', () => {
  expect(new Set(fixtures.map(([id]) => id)).size).toBeGreaterThanOrEqual(25);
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

it('returns fresh aliases on repeat import', () => {
  const first = localizeFndds(2709719, 'Tomatoes, raw');
  first?.aliases.splice(0);
  expect(localizeFndds(2709719, 'Tomatoes, raw')?.aliases).toContain('томат');
});
