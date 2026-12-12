import { type PropsWithChildren, useState } from 'react';
import { I18nManager, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { ContentLayout, Layout, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { nativeTiming } from '@/lib/motion';

import { ThemedText } from './themed-text';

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

/** Section switches on a tab header use the same height and underline as the date strip. */
export function HeaderTabs<T extends string>({ options, value, onChange, position }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T, index: number) => void;
  position?: SharedValue<number>;
}) {
  const { fontScale } = useWindowDimensions();
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selection = useDerivedValue(() => withTiming(selectedIndex, nativeTiming));
  return (
    <HeaderStrip tabs={{ count: options.length, position: position ?? selection }}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={option.label} aria-selected={selected}
            onPress={() => onChange(option.value, index)}
            style={({ pressed }) => [styles.tab, { minHeight: Layout.touchTarget * Math.max(1, fontScale) }, pressed && styles.pressed]}>
            <ThemedText type={selected ? 'smallBold' : 'small'} themeColor={selected ? 'text' : 'textSecondary'}
              numberOfLines={1} adjustsFontSizeToFit style={styles.tabLabel}>
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </HeaderStrip>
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
  tab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xs },
  tabLabel: { ...Typography.caption, maxWidth: '100%' },
  pressed: { opacity: 0.68 },
  underline: { position: 'absolute', alignSelf: 'center', bottom: 0, width: underlineWidth, height: 2, borderRadius: 1 },
});
