import type { Meal } from '@mvp/schemas';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { useDiaryDay, useNutritionAccount } from '@/hooks/use-diary-day';
import { useLocale } from '@/hooks/use-locale';
import { diaryMacroProgress, foodCopy } from '@/lib/food-copy';
import { asTargets, hasUnclaimedGuestGoals } from '@/lib/food-goals';
import { foodSummary, readFoodEntries } from '@/lib/food-log';
import { toLocalDate } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { usePreferences } from '@/lib/preferences';

import { homeFoodModel } from './home-food-model';
import { HomeFoodPanel } from './home-food-panel';

export function HomeFood({ date, interactive }: { date: string; interactive: boolean }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const labels = foodCopy(locale);
  const router = useRouter();
  const account = useNutritionAccount();
  const local = useLocal(() => {
    const entries = account ? [] : readFoodEntries(date);
    return foodSummary(entries);
  }, [date, account]);
  const localTargets = usePreferences((state) => state.nutritionGoals);
  const { data, goals, isError } = useDiaryDay(date, interactive);
  const targets = account ? asTargets(goals) : hasUnclaimedGuestGoals() ? localTargets : {};
  const summary = data ? diaryMacroProgress(data) : local;
  const loaded = !account || !!data;
  const today = toLocalDate(new Date());
  const model = loaded ? homeFoodModel(summary, targets, date === today) : null;
  const subtitle = !loaded ? isError ? labels.error : labels.notLoaded
    : `${t('food.entries')} · ${summary.count}`;

  function addToMeal(meal: Meal) {
    router.push({ pathname: '/food-offline', params: { date, meal, method: 'search' } });
  }

  return <HomeFoodPanel key={date} date={date} interactive={interactive} locale={locale} labels={labels}
    copy={{ add: t('food.homeAdd'), diary: t('food.homeDiary'), noTarget: t('food.homeNoTarget') }}
    subtitle={subtitle} model={model}
    historicalGoal={!!model?.calories.target && !!account && summary.count > 0 && date < today}
    onDiary={() => router.navigate({ pathname: '/food', params: { date, calendarDate: date } })}
    onAdd={addToMeal} />;
}
