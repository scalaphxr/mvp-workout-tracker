import { catalogText, foodCatalogName, hasCatalogName } from '@mvp/domain';

const markets = new Map([
  ['en:russia', 'RU'], ['en:kazakhstan', 'KZ'], ['en:belarus', 'BY'], ['en:uzbekistan', 'UZ'],
  ['en:kyrgyzstan', 'KG'], ['en:armenia', 'AM'], ['en:azerbaijan', 'AZ'],
  ['en:tajikistan', 'TJ'], ['en:moldova', 'MD'],
]);

export function marketTags(input: unknown) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.flatMap((tag: unknown) => {
    const country = typeof tag === 'string' ? markets.get(tag) : undefined;
    return country ? [country] : [];
  }))].sort();
}

const cyrillic = Object.fromEntries([...('абвгдеёжзийклмнопрстуфхцчшщъыьэюяәғқңөұүһі' as const)].map((letter, index) =>
  [letter, 'a b v g d e e zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya a gh q ng o u u h i'.split(' ')[index] ?? '']));

export function regionalNames(row: Record<string, unknown>, previousAliases: string) {
  const original = catalogText(row.product_name, 200);
  const names = ['ru', 'en', 'kk', 'be', 'uz', 'ky', 'hy', 'az', 'tg', 'ro']
    .map((lang) => catalogText(row['product_name_' + lang], 200)).filter(Boolean);
  const transliterated = [original, ...names, catalogText(row.brands, 150)].filter((name) => /\p{Script=Cyrillic}/u.test(name)).map((name) =>
    [...name.toLowerCase()].map((letter) => letter in cyrillic ? cyrillic[letter]!.replace('-', '') : letter).join(''));
  return { name: hasCatalogName(original) ? foodCatalogName(original, row.generic_name) : undefined,
    aliases: [...new Set([previousAliases, ...names, ...transliterated])].filter(Boolean).join(' ').slice(0, 1000) };
}
