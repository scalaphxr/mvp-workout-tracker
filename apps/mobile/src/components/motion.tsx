import { type ComponentRef, createContext, type PropsWithChildren, useContext, useEffect, useRef } from 'react';
import { Pressable, type PressableProps, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn, FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight, measure, useAnimatedProps, useAnimatedReaction, useAnimatedRef, useAnimatedStyle,
  useReducedMotion, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';
import { Path } from 'react-native-svg';

import { Radius, Spacing } from '@/constants/theme';
import { motionTokens, nativeSpring, nativeTiming, revealDelay, transitionMs } from '@/lib/motion';

import { ScrollMotionProvider, useScrollPosition } from './scroll-motion';
import { ThemedText, type ThemedTextProps } from './themed-text';

const enterPage = FadeInRight.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion)
  .withInitialValues({ transform: [{ translateX: motionTokens.distance }] });
const exitPage = FadeOutLeft.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion)
  .withTargetValues({ transform: [{ translateX: -motionTokens.distance }] });
const enterBack = FadeInLeft.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion)
  .withInitialValues({ transform: [{ translateX: -motionTokens.distance }] });
const exitBack = FadeOutRight.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion)
  .withTargetValues({ transform: [{ translateX: motionTokens.distance }] });
const fade = FadeIn.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion);
const progressTiming = { ...nativeTiming, duration: motionTokens.progressDuration * 1000 };
const AnimatedPath = Animated.createAnimatedComponent(Path);
const IndicatorPosition = createContext<{ current: { x: number; width: number } | null } | null>(null);

export function MotionProvider({ children }: PropsWithChildren) {
  return <ScrollMotionProvider>{children}</ScrollMotionProvider>;
}

export function PageTransition({ children, transitionKey, direction = 1, fill = true }:
  PropsWithChildren<{ transitionKey?: string; direction?: 1 | -1; fill?: boolean }>) {
  return <Animated.View key={transitionKey} style={fill && styles.page}
    entering={direction === 1 ? enterPage : enterBack} exiting={direction === 1 ? exitPage : exitBack}>
    {children}
  </Animated.View>;
}

export function ScrollReveal({ children, index = 0 }: PropsWithChildren<{ index?: number }>) {
  const anchor = useAnimatedRef<View>();
  const { height: viewportHeight } = useWindowDimensions();
  const position = useScrollPosition();
  const reduced = useReducedMotion();
  const mounted = useSharedValue(false);
  const shown = useSharedValue(reduced);
  const progress = useSharedValue(reduced ? 1 : 0);
  const delay = revealDelay(index) * 1000;

  useAnimatedReaction(
    () => [mounted.get(), position?.get() ?? 0] as const,
    ([ready]) => {
      if (!ready || shown.get()) return;
      const rect = measure(anchor);
      if (!rect || rect.pageY >= viewportHeight || rect.pageY + rect.height <= 0) return;
      shown.set(true);
      progress.set(withDelay(delay, withTiming(1, nativeTiming)));
    },
  );
  const style = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * motionTokens.distance }],
  }));

  return <Animated.View ref={anchor} collapsable={false} style={style} onLayout={() => mounted.set(true)}>
    {children}
  </Animated.View>;
}

export function AnimatedNumber({ value, children, ...props }: ThemedTextProps & { value: string }) {
  return (
    <Animated.View key={value} entering={fade}>
      <ThemedText type="metric" numberOfLines={1} {...props}>{value}{children}</ThemedText>
    </Animated.View>
  );
}

export function AnimatedProgressBar({ progress, color }: { progress: number; color: string }) {
  const scale = useAnimatedProgress(progress);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: scale.get() }] }));
  return <Animated.View style={[styles.fill, { backgroundColor: color }, style]} />;
}

export function AnimatedProgressPath({ path, length, progress, color, width }: Readonly<{
  path: string; length: number; progress: number; color: string; width: number;
}>) {
  const scale = useAnimatedProgress(progress);
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - Math.max(0, Math.min(1, scale.get()))),
  }));
  return <AnimatedPath d={path} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round"
    strokeDasharray={[length, length]} animatedProps={animatedProps} />;
}

function useAnimatedProgress(progress: number) {
  const reduced = useReducedMotion();
  const value = useSharedValue(reduced ? progress : 0);
  useEffect(() => {
    value.set(reduced ? progress : withTiming(progress, progressTiming));
  }, [progress, reduced, value]);
  return value;
}

export function MotionPressable({ onPressIn, onPressOut, stretch, ...props }: PressableProps & { stretch?: boolean }) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <Animated.View style={[styles.pressable, stretch && styles.stretch, style]}>
      <Pressable
        {...props}
        onPressIn={(event) => {
          if (!reduce) scale.set(withSpring(motionTokens.pressScale, nativeSpring));
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          if (!reduce) scale.set(withSpring(1, nativeSpring));
          onPressOut?.(event);
        }}
      />
    </Animated.View>
  );
}

export function ActiveIndicatorGroup({ children }: PropsWithChildren) {
  const position = useRef<{ x: number; width: number } | null>(null);
  return <IndicatorPosition.Provider value={position}>{children}</IndicatorPosition.Provider>;
}

export function ActiveIndicator({ color }: { layoutId: string; color: string }) {
  const position = useContext(IndicatorPosition);
  const node = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const offset = useSharedValue(0);
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }, { scaleX: scale.get() }] }));

  function measurePosition() {
    node.current?.measureInWindow((x, _y, width) => {
      const previous = position?.current;
      if (position) position.current = { x, width };
      if (reduced || !previous || width <= 0 || previous.width <= 0) return;
      offset.set(previous.x + (previous.width - width) / 2 - x);
      scale.set(previous.width / width);
      offset.set(withSpring(0, nativeSpring));
      scale.set(withSpring(1, nativeSpring));
    });
  }

  return <Animated.View ref={node} pointerEvents="none" onLayout={measurePosition}
    style={[styles.indicator, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, minWidth: 0, minHeight: 0 },
  pressable: { maxWidth: '100%', minWidth: 0 },
  stretch: { flex: 1 },
  fill: { height: '100%', width: '100%', transformOrigin: 'left center', borderRadius: Radius.control },
  indicator: { position: 'absolute', bottom: 0, left: Spacing.sm, right: Spacing.sm, height: Spacing.xs,
    borderRadius: Radius.control },
});
