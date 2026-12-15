import { type PropsWithChildren, useCallback, useRef, useState } from 'react';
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
  const selectedPage = useSharedValue(initialPage);
  const settling = useSharedValue(false);
  const dragStart = useSharedValue(initialPage);
  const jumpRevision = useRef(0);
  const appliedJump = useSharedValue(0);

  const jumpTo = useCallback((target: number) => {
    const revision = ++jumpRevision.current;
    scheduleOnUI(() => {
      'worklet';
      cancelAnimation(position);
      appliedJump.set(revision);
      position.set(target);
      selectedPage.set(target);
      settling.set(false);
    });
    setPage(target);
  }, [appliedJump, position, selectedPage, settling]);

  function commit(target: number, revision: number) {
    // A queued UI notification must not undo a newer route/date jump on RN.
    if (revision !== jumpRevision.current) return;
    setPage(target);
    onPageChange?.(target);
  }

  function startTurn(target: number) {
    'worklet';
    const current = selectedPage.get();
    if (target === current && (settling.get() || position.get() === target)) return;
    cancelAnimation(position);
    settling.set(true);
    // Mount/activate the destination while it slides in, not at animation end.
    if (target !== current) {
      selectedPage.set(target);
      scheduleOnRN(commit, target, appliedJump.get());
    }
    position.set(withTiming(target, nativeTiming, (finished) => {
      if (finished) settling.set(false);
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
      settling.set(false);
      dragStart.set(position.get());
    },
    onUpdate: ({ translationX }) => {
      'worklet';
      const travel = Math.max(-1, Math.min(1, translationX / width));
      const current = selectedPage.get();
      const target = Math.max(current - 1, Math.min(current + 1, dragStart.get() - travel * direction));
      position.set(pageCount === undefined ? target : Math.max(0, Math.min(pageCount - 1, target)));
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      'worklet';
      const shouldTurn = !canceled && (
        Math.abs(translationX) > width * 0.2 ||
        (Math.abs(translationX) > 12 && Math.abs(velocityX) > 450)
      );
      const current = selectedPage.get();
      const target = shouldTurn ? current + (translationX < 0 ? direction : -direction)
        : canceled ? current : Math.round(position.get());
      startTurn(pageCount === undefined ? target : Math.max(0, Math.min(pageCount - 1, target)));
    },
  });

  return { page, position, width, gesture, jumpTo, turnTo: (target: number) => scheduleOnUI(startTurn, target) };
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
