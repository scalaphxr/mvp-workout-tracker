import { useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';

import { foodApi } from '@/lib/food-api';
import { readFoodEntries } from '@/lib/food-log';
import { currentFoodStreak, loadFoodStreak } from '@/lib/food-streak';
import { useLocal } from '@/lib/local';

export function useFoodStreak(today: number, account: string | null) {
  const focused = useIsFocused();
  const local = useLocal(() => account ? undefined : currentFoodStreak(today, (date) => readFoodEntries(date).length > 0),
    [account, today]);
  const remote = useQuery({
    queryKey: ['food-diary', account, 'streak', today],
    enabled: focused && !!account,
    queryFn: ({ signal }) => loadFoodStreak(today, async (start, end) => {
      const history = await foodApi.history(start, end, account!, signal);
      return new Set(Object.keys(history.days));
    }),
  });
  return account ? remote.data : local;
}
