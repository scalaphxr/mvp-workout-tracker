import { useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';

import { diaryPeriod } from '@/lib/diary-period';
import { foodHistoryQuery } from '@/lib/food-api';
import { recordedFoodDays } from '@/lib/food-log';
import { useLocal } from '@/lib/local';

import { useNutritionAccount } from './use-diary-day';

const emptyDays: ReadonlySet<string> = new Set();

export function useFoodCalendarDays(date: string, scope: 'month' | 'strip', enabled = true) {
  const account = useNutritionAccount();
  const focused = useIsFocused();
  const { dates, start, end } = diaryPeriod(date, scope === 'month' ? 'month' : 'week', scope === 'strip');
  const localDays = useLocal(() => enabled && !account ? recordedFoodDays(dates) : emptyDays, [enabled, account, start, end]);
  const history = useQuery({
    ...foodHistoryQuery(start, end, account),
    enabled: enabled && focused && !!account,
    select: (data) => new Set(Object.keys(data.days)),
  });
  return {
    days: !enabled ? emptyDays : account ? history.data ?? emptyDays : localDays,
    isLoading: enabled && !!account && history.isPending,
    isError: enabled && !!account && history.isError,
    refetch: history.refetch,
  };
}
