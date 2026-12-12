import type { Food } from '@mvp/schemas';

/** A brand and a product label are separate; never infer a brand from a product name. */
export function foodIdentity(food: Pick<Food, 'brand' | 'name' | 'names'>, locale: string) {
  const name = ((locale.startsWith('ru') ? food.names?.ru : food.names?.en) || food.name).trim();
  const brand = food.brand?.trim() || null;
  // Store labels sometimes include the line name or brand; don't remove parts of a real label.
  return { name, brand };
}
