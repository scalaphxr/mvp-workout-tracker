import { type PropsWithChildren, useCallback, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, type SharedValue, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { horizontalClip } from '@/constants/theme';
import { nativeTiming } from '@/lib/motion';

export function useSwipePager(initialPage: number, { pageCount, direction = 1, onPageChange, interruptible = false }: {
  pageCount?: number;
  direction?: 1 | -1;
  onPageChange?: (page: number) => void;
  interruptible?: boolean;
} = {}) {
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(initialPage);
  const position = useSharedValue(initialPage);
  const settledPage = useSharedValue(initialPage);
  const settling = useSharedValue(false);
  const dragStart = useSharedValue(initialPage);

  const jumpTo = useCallback((target: number) => {
    scheduleOnUI(() => {
      'worklet';
      cancelAnimation(position);
      position.set(target);
      settledPage.set(target);
      settling.set(false);
    });
    setPage(target);
  }, [position, settledPage, settling]);

  function commit(target: number) {
    setPage(target);
    onPageChange?.(target);
  }

  function finishTurn(target: number) {
    'worklet';
    cancelAnimation(position);
    settling.set(true);
    position.set(withTiming(target, nativeTiming, (finished) => {
      if (!finished) return;
      const changed = settledPage.get() !== target;
      settledPage.set(target);
      settling.set(false);
      if (changed) scheduleOnRN(commit, target);
    }));
  }

  const canSwipe = useDerivedValue(() => interruptible || !settling.get());
  const gesture = usePanGesture({
    enabled: canSwipe,
    activeOffsetX: [-8, 8],
    failOffsetY: [-16, 16],
    maxPointers: 1,
    onActivate: () => {
      'worklet';
      cancelAnimation(position);
      dragStart.set(position.get());
    },
    onUpdate: ({ translationX }) => {
      'worklet';
      const travel = Math.max(-1, Math.min(1, translationX / width));
      const current = settledPage.get();
      const target = Math.max(current - 1, Math.min(current + 1, dragStart.get() - travel * direction));
      position.set(pageCount === undefined ? target : Math.max(0, Math.min(pageCount - 1, target)));
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      'worklet';
      const shouldTurn = !canceled && (
        Math.abs(translationX) > width * 0.2 ||
        (Math.abs(translationX) > 12 && Math.abs(velocityX) > 450)
      );
      const current = settledPage.get();
      const target = shouldTurn ? current + (translationX < 0 ? direction : -direction)
        : canceled ? current : Math.round(position.get());
      finishTurn(pageCount === undefined ? target : Math.max(0, Math.min(pageCount - 1, target)));
    },
  });

  return { page, position, width, gesture, jumpTo, turnTo: (target: number) => scheduleOnUI(finishTurn, target) };
}

export function SwipeViewport({ gesture, children }: PropsWithChildren<{ gesture: ReturnType<typeof usePanGesture> }>) {
  return (
    <GestureDetector gesture={gesture} touchAction="pan-y">
      <View collapsable={false} style={styles.viewport}>{children}</View>
    </GestureDetector>
  );
}

export function SwipePage({ index, active, position, width, direction = 1, children }: PropsWithChildren<{
  index: number;
  active: boolean;
  position: SharedValue<number>;
  width: number;
  direction?: 1 | -1;
}>) {
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: (index - position.get()) * width * direction }],
  }));
  const webAccessibility = Platform.OS === 'web' ? { inert: !active } : undefined;
  return (
    <Animated.View {...webAccessibility}
      pointerEvents={active ? 'box-none' : 'none'}
      aria-hidden={!active}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, slide]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, ...horizontalClip },
});
