import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { nextWeightCheckInUpdate, WEIGHT_RECEIPT_MS } from '@/lib/weight-check-in';

type Receipt = { date: string; until: number };
const useReceipt = create<{ receipt: Receipt | null }>(() => ({ receipt: null }));

export function showWeightReceipt(date: string) {
  useReceipt.setState({ receipt: { date, until: Date.now() + WEIGHT_RECEIPT_MS } });
}

export function useWeightCheckInClock(time: string) {
  const receipt = useReceipt((state) => state.receipt);
  const [now, setNow] = useState(() => new Date());

  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      const current = new Date();
      setNow(current);
      timer = setTimeout(update, nextWeightCheckInUpdate(current, time, receipt?.until) - current.getTime());
    }
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [time, receipt]));

  return { now, receipt };
}
