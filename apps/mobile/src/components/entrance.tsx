import { Pressable, type PressableProps, type ViewProps } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
export const screenEntrance = FadeIn.duration(240).easing(easeOut).reduceMotion(ReduceMotion.System);
export const elementEntrance = FadeIn.duration(220).easing(easeOut).reduceMotion(ReduceMotion.System);
export const elementExit = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

export function EntrancePressable(props: PressableProps) {
  // Pressable resolves styles from its press state. Keep that callback on Pressable.
  return (
    <EntranceView>
      <Pressable {...props} />
    </EntranceView>
  );
}

export function EntranceView({ screen = false, ...props }: ViewProps & { screen?: boolean }) {
  return <Animated.View entering={screen ? screenEntrance : elementEntrance} {...props} />;
}
