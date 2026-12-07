import NativeMaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { type ComponentType, type ReactElement, useId } from 'react';
import { Platform, StyleSheet, type ViewProps } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

import type { ScrollEdgeEffectProps } from './scroll-edge-effect';

// The package still declares its component with the legacy NativeMethods constructor.
const MaskedView = NativeMaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

export function ScrollEdgeEffect({ target }: ScrollEdgeEffectProps) {
  const tint = useColorScheme();
  const theme = useTheme();
  // UIKit's blur view cannot be rendered inside an ancestor with a mask.
  if (Platform.OS !== 'android') return <EdgeGradient color={theme.background} opacity={0.75} />;

  return (
    <MaskedView style={StyleSheet.absoluteFill} maskElement={<EdgeGradient color="black" opacity={1} />}>
      <BlurView
        blurTarget={target}
        blurMethod="dimezisBlurViewSdk31Plus"
        intensity={16}
        tint={tint}
        style={StyleSheet.absoluteFill}
      />
    </MaskedView>
  );
}

function EdgeGradient({ color, opacity }: { color: string; opacity: number }) {
  const id = `edge-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={color} stopOpacity={opacity} />
          <Stop offset="35%" stopColor={color} stopOpacity={opacity * 0.72} />
          <Stop offset="72%" stopColor={color} stopOpacity={opacity * 0.24} />
          <Stop offset="100%" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
