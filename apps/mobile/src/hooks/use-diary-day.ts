import { dailyFoodGoals } from '@mvp/schemas';
import { useQuery } from '@tanstack/react-query';

import { workoutCalendarDays } from '@/data/history';
import { nutritionAccount, useAuthStore } from '@/lib/auth-store';
import { foodApi } from '@/lib/food-api';
import { useLocal } from '@/lib/local';
import { usePlannedWorkouts } from '@/lib/planned-workouts';
import { localWorkoutOwner } from '@/lib/sync';

import { useFoodGoals } from './use-food-account';

export function useNutritionAccount() {
  return useAuthStore((state) => nutritionAccount(state.session));
}

export function useDiaryDay(date: string, enabled = true) {
  const account = useNutritionAccount();
  const hasPlan = usePlannedWorkouts((state) => !!state.plans[date]);
  const { local, completed } = useLocal((ctx) => {
    const owner = localWorkoutOwner(ctx);
    const local = !owner || owner === account;
    return { local, completed: local && workoutCalendarDays(ctx).workouts.has(date) };
  }, [date, account]);
  const planned = local && hasPlan;
  const { data: goalState } = useFoodGoals(enabled);
  const day = useQuery({
    queryKey: ['food-diary', account, date, planned, completed],
    queryFn: ({ signal }) => foodApi.day(date, planned, signal, account!),
    enabled: enabled && !!account,
  });
  const training = planned || completed || !!(day.data?.completed_workout ?? day.data?.training_day);
  const goals = goalState === undefined ? day.data?.goals ?? null : dailyFoodGoals(goalState.goals, training);
  return { ...day, goals, training };
}
