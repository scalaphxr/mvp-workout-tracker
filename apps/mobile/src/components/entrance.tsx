import { type PressableProps, View, type ViewProps } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { nativeTiming, transitionMs } from '@/lib/motion';

import { MotionPressable, PageTransition } from './motion';

export const screenEntrance = FadeIn.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion);
export const elementEntrance = screenEntrance;
export const elementExit = FadeOut.duration(transitionMs).easing(nativeTiming.easing).reduceMotion(nativeTiming.reduceMotion);

export function EntrancePressable(props: PressableProps) {
  return <MotionPressable {...props} />;
}

export function EntranceView({ screen = false, instant = false, ...props }: ViewProps & { screen?: boolean; instant?: boolean }) {
  if (instant) return <View {...props} />;
  if (screen) return <PageTransition><View {...props} /></PageTransition>;
  return <Animated.View entering={elementEntrance} {...props} />;
}
