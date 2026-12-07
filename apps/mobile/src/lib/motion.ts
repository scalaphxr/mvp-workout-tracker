import { Easing, ReduceMotion } from 'react-native-reanimated';

export const motionTokens = {
  spring: { type: 'spring', stiffness: 260, damping: 28 },
  transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
  progressDuration: 0.4,
  stagger: 0.02,
  staggerLimit: 6,
  distance: 16,
  pressScale: 0.97,
  headerScale: 0.94,
} as const;

export const transitionMs = motionTokens.transition.duration * 1000;
export const nativeTiming = {
  duration: transitionMs,
  easing: Easing.bezier(...motionTokens.transition.ease),
  reduceMotion: ReduceMotion.System,
};
export const nativeSpring = {
  stiffness: motionTokens.spring.stiffness,
  damping: motionTokens.spring.damping,
  reduceMotion: ReduceMotion.System,
};

export function revealDelay(index: number): number {
  return index < motionTokens.staggerLimit ? index * motionTokens.stagger : 0;
}

export function circleProgressPath(center: number, radius: number): string {
  const top = center - radius;
  const bottom = center + radius;
  return `M ${center} ${top} A ${radius} ${radius} 0 0 1 ${center} ${bottom} A ${radius} ${radius} 0 0 1 ${center} ${top}`;
}
