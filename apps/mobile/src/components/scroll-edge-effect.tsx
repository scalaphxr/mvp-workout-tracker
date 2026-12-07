import type { BlurViewProps } from 'expo-blur';

export type ScrollEdgeEffectProps = { target: BlurViewProps['blurTarget'] };

// On web the containing view provides the progressive backdrop filter.
export function ScrollEdgeEffect(_props: ScrollEdgeEffectProps) {
  return null;
}
