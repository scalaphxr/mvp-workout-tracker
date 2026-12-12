import { AppIcon as Ionicons } from '@/components/app-icon';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { type LayoutRectangle, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ContentLayout, Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { nativeTiming } from '@/lib/motion';

import { ThemedText } from './themed-text';

type IconName = ComponentProps<typeof Ionicons>['name'];

export function ProfileSection({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.section, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.sectionTitle}>
        <Ionicons name={icon} size={21} color={theme.accent} aria-hidden />
        <ThemedText type="section" accessibilityRole="header" style={styles.title}>{title}</ThemedText>
      </View>
      {children}
    </View>
  );
}

export function ProfileDivider() {
  const theme = useTheme();
  return <View aria-hidden style={[styles.divider, { backgroundColor: theme.separator }]} />;
}

export function ProfileRow({ icon, title, subtitle, value, trailing, onPress, expanded }: {
  icon: IconName;
  title: string;
  subtitle?: string;
  value?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  expanded?: boolean;
}) {
  const theme = useTheme();
  const body = <View style={styles.rowBody}>
    <View aria-hidden style={[styles.icon, { backgroundColor: theme.background }]}>
      <Ionicons name={icon} size={19} color={theme.textSecondary} />
    </View>
    <View style={styles.rowText}>
      <ThemedText style={styles.rowTitle}>{title}</ThemedText>
      {subtitle !== undefined && <ThemedText type="small" themeColor="textSecondary">{subtitle}</ThemedText>}
    </View>
  </View>;

  if (!onPress) return <View style={styles.row}>{body}{trailing}</View>;

  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" aria-expanded={expanded}
        accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')} onPress={onPress}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
        {body}
        {value !== undefined && <ThemedText type="smallBold" themeColor="accent" style={styles.rowValue}>{value}</ThemedText>}
        {trailing === undefined && (
          <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={18} color={theme.textSecondary} aria-hidden />
        )}
      </Pressable>
      {trailing}
    </View>
  );
}

export interface ProfileOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
}

export function ProfileOptions<T extends string>({ options, value, onChange, compact = false, animateSelection = true }: {
  options: readonly ProfileOption<T>[];
  value: T;
  onChange: (value: T) => void;
  compact?: boolean;
  animateSelection?: boolean;
}) {
  const theme = useTheme();
  const [layouts, setLayouts] = useState<Partial<Record<T, LayoutRectangle>>>({});
  const selectedLayout = animateSelection ? layouts[value] : undefined;
  const position = useSharedValue<LayoutRectangle | null>(null);

  useEffect(() => {
    if (!selectedLayout) return;
    position.set(position.get() === null
      ? selectedLayout
      : withTiming(selectedLayout, { ...nativeTiming, duration: 260 }));
  }, [position, selectedLayout]);

  const indicatorStyle = useAnimatedStyle(() => {
    const layout = position.get();
    return {
      opacity: layout ? 1 : 0,
      width: layout?.width ?? 0,
      height: layout?.height ?? 0,
      transform: [{ translateX: layout?.x ?? 0 }, { translateY: layout?.y ?? 0 }],
    };
  });
  const indicatorColor = compact ? theme.backgroundElement : theme.accent;

  return (
    <View accessibilityRole="radiogroup" style={[styles.options, { backgroundColor: theme.background }]}>
      {animateSelection && <View pointerEvents="none" aria-hidden style={styles.indicatorTrack}>
        <Animated.View style={[styles.indicator, { backgroundColor: indicatorColor }, indicatorStyle]} />
      </View>}
      {options.map((option) => {
        const selected = value === option.value;
        const color = selected && !compact ? theme.onAccent : selected ? theme.accent : theme.textSecondary;
        return (
          <Pressable key={option.value} accessibilityRole="radio" aria-checked={selected}
            accessibilityLabel={option.label} onPress={() => onChange(option.value)}
            onLayout={animateSelection ? ({ nativeEvent: { layout } }) => setLayouts((previous) => ({
              ...previous, [option.value]: layout,
            })) : undefined}
            style={({ pressed }) => [styles.option, compact ? styles.compactOption : styles.fullOption,
              selected && !selectedLayout && { backgroundColor: indicatorColor },
              pressed && (selected ? styles.pressed : { backgroundColor: theme.backgroundSelected })]}>
            {option.icon && <Ionicons name={option.icon} size={15} color={color} aria-hidden />}
            <ThemedText type="smallBold" style={[styles.optionLabel, { color }]}>{option.label}</ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { ...ContentLayout.card, borderRadius: Radius.modal, gap: Spacing.xs },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.xs, paddingHorizontal: Spacing.xs },
  title: { fontSize: 18, lineHeight: 24, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  rowBody: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    minHeight: 56, paddingVertical: Spacing.sm },
  trigger: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontWeight: '600' },
  rowValue: { maxWidth: '34%', textAlign: 'right' },
  icon: { width: 36, height: 36, borderRadius: Spacing.sm, alignItems: 'center', justifyContent: 'center' },
  divider: { height: StyleSheet.hairlineWidth },
  pressed: { opacity: 0.72 },
  options: { flexDirection: 'row', flexWrap: 'wrap', padding: Spacing.xs, gap: Spacing.xs, borderRadius: Spacing.sm },
  indicatorTrack: { ...StyleSheet.absoluteFill, ...(Platform.OS !== 'web' && { direction: 'ltr' as const }) },
  indicator: { position: 'absolute', top: 0, start: 0, borderRadius: Spacing.xs },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, borderRadius: Spacing.xs },
  fullOption: { flex: 1, minHeight: Layout.touchTarget, paddingHorizontal: Spacing.xs },
  compactOption: { minHeight: Layout.touchTarget, paddingHorizontal: Spacing.sm },
  optionLabel: { textAlign: 'center', flexShrink: 1 },
});
