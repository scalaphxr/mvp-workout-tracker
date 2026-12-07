import { BlurTargetView } from 'expo-blur';
import { type ComponentRef, type PropsWithChildren, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { Spacing } from '@/constants/theme';

import { ScrollEdgeEffect } from './scroll-edge-effect';
import { useScrollPosition } from './scroll-motion';

export function ScrollEdge({ children }: PropsWithChildren) {
  const position = useScrollPosition();
  const target = useRef<ComponentRef<typeof View>>(null);
  const visibility = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (position?.get() ?? 0) / Spacing.xxl)),
  }));

  return (
    <View style={styles.viewport}>
      <BlurTargetView ref={target} style={styles.viewport}>
        {children}
      </BlurTargetView>
      <Animated.View aria-hidden pointerEvents="none" style={[styles.edge, visibility]}>
        <ScrollEdgeEffect target={target} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  edge: {
    position: 'absolute', top: 0, left: 0, right: 0, height: Spacing.xxl,
    ...Platform.select({ web: {
      backdropFilter: 'blur(3.2px)',
      maskImage: 'linear-gradient(to bottom, black, rgb(0 0 0 / 72%) 35%, rgb(0 0 0 / 24%) 72%, transparent)',
    } }),
  },
});
