import { useFocusEffect, useIsFocused } from 'expo-router';
import { createContext, type PropsWithChildren, useCallback, useContext } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { type SharedValue, useSharedValue } from 'react-native-reanimated';

const ScrollPosition = createContext<SharedValue<number> | null>(null);

export function ScrollMotionProvider({ children }: PropsWithChildren) {
  const position = useSharedValue(0);
  return <ScrollPosition.Provider value={position}>{children}</ScrollPosition.Provider>;
}

export function useScrollPosition() {
  return useContext(ScrollPosition);
}

export function useScreenScroll(active = true) {
  const position = useScrollPosition();
  const focused = useIsFocused();

  useFocusEffect(useCallback(() => {
    if (active) position?.set(0);
  }, [active, position]));

  return (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (active && focused) position?.set(event.nativeEvent.contentOffset.y);
  };
}

