import { describe, expect, it } from 'vitest';

import { foodIdentity } from './food-identity';

describe('foodIdentity', () => {
  it('uses the localized full product label and keeps the declared brand on its own', () => {
    expect(foodIdentity({ brand: 'Bon Giorno', name: 'Chanterelle chips Milanese', names: {
      ru: 'Чипсы Лисички по-Милански', en: 'Chanterelle chips Milanese',
    } }, 'ru-RU')).toEqual({ name: 'Чипсы Лисички по-Милански', brand: 'Bon Giorno' });
  });

  it('does not shorten a printed label or fall back from the requested language to a different translation', () => {
    expect(foodIdentity({ brand: 'Добрый', name: 'Добрый Кола без сахара', names: {
      ru: 'Добрый Кола без сахара', en: null,
    } }, 'en').name).toBe('Добрый Кола без сахара');
    expect(foodIdentity({ brand: 'Лис', name: 'Лисички сушёные' }, 'ru').name).toBe('Лисички сушёные');
  });

  it('leaves unbranded dishes and unknown brands untouched', () => {
    expect(foodIdentity({ brand: null, name: 'Лагман с бараниной' }, 'ru')).toEqual({ name: 'Лагман с бараниной', brand: null });
    expect(foodIdentity({ brand: ' ', name: 'Сок' }, 'ru')).toEqual({ name: 'Сок', brand: null });
  });
});
