import { parseNumber, recipePortion } from '@mvp/domain';
import { gramsSchema, type RecipeDetail } from '@mvp/schemas';

export type RecipeDiaryBasis = 'g' | 'portion' | 'fraction';

export function recipeDiaryPortion(recipe: Pick<RecipeDetail, 'nutrition' | 'servings' | 'finished_weight'>,
  text: string, basis: RecipeDiaryBasis) {
  const value = parseNumber(text);
  if (value === null || (basis === 'fraction' && (value <= 0 || value > 1))) return null;

  const unit = basis === 'fraction' ? 'portion' : basis;
  const quantity = gramsSchema.safeParse(basis === 'fraction' ? value * recipe.servings : value);
  if (!quantity.success) return null;
  const amounts = recipePortion(recipe, quantity.data, unit);
  // The diary's `grams` field stores the quantity in the snapshot's unit.
  return amounts ? { grams: quantity.data, unit, amounts } : null;
}
