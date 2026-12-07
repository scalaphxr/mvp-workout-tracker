import { type PropsWithChildren, useState } from 'react';
import { I18nManager, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { ContentLayout, Layout, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const underlineWidth = Spacing.xl * 2;

export function HeaderStrip({ children, tabs }: PropsWithChildren<{
  tabs?: { count: number; position: SharedValue<number> };
}>) {
  const [width, setWidth] = useState(0);
  const tabWidth = tabs ? (width - 2 * Layout.gutter - (tabs.count - 1) * Spacing.xs) / tabs.count : 0;
  return (
    <View
      accessibilityRole={tabs ? 'tablist' : undefined}
      onLayout={tabs ? ({ nativeEvent }) => setWidth(nativeEvent.layout.width) : undefined}
      style={styles.row}>
      {children}
      {tabs && tabWidth > 0 && (
        <SlidingUnderline position={tabs.position} firstCenter={Layout.gutter + tabWidth / 2} step={tabWidth + Spacing.xs} />
      )}
    </View>
  );
}

export function HeaderUnderline({ center }: { center?: number }) {
  const { accent } = useTheme();
  return <View pointerEvents="none" style={[styles.underline, {
    backgroundColor: accent,
    left: center === undefined ? undefined : center - underlineWidth / 2,
  }]} />;
}

export function SlidingUnderline({ position, firstCenter, step }: {
  position: SharedValue<number>;
  firstCenter: number;
  step: number;
}) {
  const { accent } = useTheme();
  const direction = I18nManager.isRTL ? -1 : 1;
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: position.get() * step * direction }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.underline, {
    backgroundColor: accent,
    start: firstCenter - underlineWidth / 2,
  }, slide]} />;
}

const styles = StyleSheet.create({
  row: { ...ContentLayout.frame, paddingHorizontal: Layout.gutter, flexDirection: 'row', gap: Spacing.xs },
  underline: { position: 'absolute', alignSelf: 'center', bottom: 0, width: underlineWidth, height: 2, borderRadius: 1 },
});
