import { type ReactNode, useState } from 'react';
import { Keyboard, Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const slide = { duration: 240, easing: Easing.out(Easing.cubic) };
const dismissDistance = 96;

export function FoodSearchSheet({ header, children, draggable, busy, onClose }: Readonly<{
  header: (dismiss: () => void) => ReactNode;
  children: ReactNode;
  draggable: boolean;
  busy: boolean;
  onClose: () => void;
}>) {
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const offset = useSharedValue(reduced ? 0 : height);
  const [closing, setClosing] = useState(false);

  function dismiss() {
    if (busy || closing) return;
    Keyboard.dismiss();
    if (reduced) {
      onClose();
      return;
    }
    setClosing(true);
    offset.set(withTiming(height, slide, (finished) => {
      if (finished) scheduleOnRN(onClose);
    }));
  }

  const drag = usePanGesture({
    enabled: draggable && !busy && !closing,
    activeOffsetY: 8,
    failOffsetX: [-16, 16],
    maxPointers: 1,
    onUpdate: ({ translationY }) => {
      'worklet';
      offset.set(Math.max(translationY, 0));
    },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      'worklet';
      if (!canceled && (translationY >= dismissDistance || (translationY >= 24 && velocityY >= 700))) {
        scheduleOnRN(dismiss);
      } else {
        offset.set(withTiming(0, slide));
      }
    },
  });
  const sheetMotion = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const backdropMotion = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, offset.get() / height) }));
  const title = header(dismiss);

  return (
    <Modal transparent animationType="none" onRequestClose={() => {
      if (draggable) dismiss();
      else if (!busy) onClose();
    }} onShow={() => {
      if (!reduced) offset.set(withTiming(0, slide));
    }}>
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View pointerEvents="none" style={[styles.backdrop, backdropMotion]} />
        <SafeAreaView edges={['top']} style={styles.fill}>
          <Animated.View accessibilityViewIsModal pointerEvents={closing ? 'none' : 'auto'}
            style={[styles.sheet, { backgroundColor: theme.background }, sheetMotion]}>
            {draggable ? (
              <GestureDetector gesture={drag} touchAction="none">
                <View collapsable={false}>
                  <View aria-hidden style={styles.gripArea}>
                    <View style={[styles.grip, { backgroundColor: theme.textSecondary }]} />
                  </View>
                  {title}
                </View>
              </GestureDetector>
            ) : title}
            {children}
          </Animated.View>
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.42)' },
  sheet: {
    flex: 1, marginTop: Spacing.md, overflow: 'hidden',
    borderTopLeftRadius: Radius.card, borderTopRightRadius: Radius.card,
  },
  gripArea: { height: Layout.touchTarget / 2, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 36, height: 4, borderRadius: 2, opacity: 0.5 },
});
