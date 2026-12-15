import { type ReactNode, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ContentLayout, Layout, nutritionMacroColors, Radius, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type FoodCopy, nutritionNumber } from '@/lib/food-copy';

import { AppIcon } from './app-icon';
import { AnimatedNumber, MotionPressable } from './motion';
import { ThemedText } from './themed-text';
import { TextField } from './ui';

const nutrients = ['protein', 'fat', 'carbs'] as const;
type Amounts = Partial<Record<'kcal' | typeof nutrients[number], number | null>>;
type Facts = { amounts: Amounts; labels: FoodCopy; locale: string };

export function CatalogAction({ title, onPress, expanded, loading, disabled }: {
  title: string; onPress(): void; expanded?: boolean; loading?: boolean; disabled?: boolean;
}) {
  const theme = useTheme();
  const inactive = !!(disabled || loading);
  return (
    <View style={styles.actionSlot}>
      <MotionPressable accessibilityRole="button" accessibilityLabel={title} disabled={inactive} onPress={onPress}
        accessibilityState={{ expanded, busy: loading, disabled: inactive }}
        style={({ pressed }) => [styles.action, { backgroundColor: theme.accentSoft }, (pressed || inactive) && styles.pressed]}>
        {loading ? <ActivityIndicator color={theme.accent} /> : <>
          <ThemedText type="smallBold" themeColor="categorySelected" style={styles.actionText}>{title}</ThemedText>
          {expanded !== undefined && <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={theme.categorySelected} />}
        </>}
      </MotionPressable>
    </View>
  );
}

export function CatalogActions({ children, labels, onMore, loading }: {
  children: ReactNode; labels: FoodCopy; onMore?: () => void; loading: boolean;
}) {
  return (
    <View style={styles.actions}>
      {children}
      {onMore && <CatalogAction title={labels.moreResults} loading={loading} onPress={onMore} />}
    </View>
  );
}

export function CatalogSearchField({ labels, query, onChange, onScan, placeholder = labels.placeholder, maxLength = 100 }: {
  labels: FoodCopy; query: string; onChange(value: string): void; onScan?(): void; placeholder?: string; maxLength?: number;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.searchRow}>
      <View style={[styles.field, { backgroundColor: theme.backgroundElement, borderColor: focused ? theme.accent : theme.separator }]}>
        <AppIcon name="search-outline" size={20} color={focused ? theme.accent : theme.textSecondary} aria-hidden />
        <TextField label={labels.search} placeholder={placeholder} value={query} onChangeText={onChange}
          style={styles.input} autoCorrect={false} autoCapitalize="none" maxLength={maxLength} returnKeyType="search"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
        {!!query && <MotionPressable accessibilityRole="button" accessibilityLabel={labels.clear} onPress={() => onChange('')}
          style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <AppIcon name="close-circle" size={20} color={theme.textSecondary} />
        </MotionPressable>}
      </View>
      {onScan && <MotionPressable accessibilityRole="button" accessibilityLabel={labels.scan} onPress={onScan}
        style={({ pressed }) => [styles.scan, { backgroundColor: theme.accent }, pressed && styles.pressed]}>
        <AppIcon name="barcode-outline" size={28} color={theme.onAccent} />
      </MotionPressable>}
    </View>
  );
}

export function CatalogIdentity({ name, brand, heading = false, subtitle }: {
  name: string; brand?: string | null; heading?: boolean; subtitle?: string;
}) {
  return (
    <View style={styles.identity}>
      {(!!brand || !!subtitle) && <View style={styles.metadata}>
        {!!brand && <ThemedText type="smallBold" themeColor="accent" style={styles.shrink}>{brand}</ThemedText>}
        {!!subtitle && <ThemedText type="small" themeColor="textSecondary">{subtitle}</ThemedText>}
      </View>}
      <ThemedText type={heading ? 'heading' : 'smallBold'} style={!heading && styles.name}
        accessibilityRole={heading ? 'header' : undefined}>{name}</ThemedText>
    </View>
  );
}

function format(value: number | null | undefined, locale: string) {
  return value == null ? '—' : nutritionNumber(value, locale);
}

export function CatalogResult({ name, brand, basis, subtitle, amounts, labels, locale, disabled, onPress }: Facts & {
  name: string; brand?: string | null; basis: string; subtitle?: string; disabled?: boolean; onPress(): void;
}) {
  const theme = useTheme();
  const energy = `${format(amounts.kcal, locale)} ${labels.kcal}`;
  const spoken = nutrients.map((key) => `${labels[key]}: ${amounts[key] == null ? labels.noValue : `${format(amounts[key], locale)} ${labels.grams}`}`);
  return (
    <MotionPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      accessibilityLabel={[brand, name, subtitle, basis, amounts.kcal == null ? `${labels.kcal}: ${labels.noValue}` : energy, ...spoken].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.result, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
        borderColor: theme.separator }, disabled && styles.pressed]}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <CatalogIdentity name={name} brand={brand} subtitle={subtitle} />
        </View>
        <AppIcon name="chevron-forward" size={18} color={theme.textSecondary} aria-hidden />
      </View>
      <View style={styles.facts}>
        <ThemedText type="smallBold" themeColor="accent" style={styles.numeric}>{energy}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">/ {basis}</ThemedText>
        <View style={styles.inlineMacros}>
          {nutrients.map((key) => <ThemedText key={key} type="smallBold" themeColor={nutritionMacroColors[key]} style={styles.numeric}>
            {labels[key].slice(0, 1)} {format(amounts[key], locale)}
          </ThemedText>)}
        </View>
      </View>
    </MotionPressable>
  );
}

export function PortionFacts({ amounts, labels, locale, basis }: Facts & { basis: string }) {
  const theme = useTheme();
  return (
    <View style={styles.summary}>
      <View style={[styles.energy, { backgroundColor: theme.accentSoft }]}>
        <View style={styles.row}>
          <AppIcon name="flame-outline" size={22} color={theme.accent} aria-hidden />
          <AnimatedNumber type="subtitle" themeColor="accent" style={styles.numeric} value={format(amounts.kcal, locale)} />
          <ThemedText type="smallBold" themeColor="accent">{labels.kcal}</ThemedText>
        </View>
        <ThemedText type="smallBold" themeColor="categorySelected">{basis}</ThemedText>
      </View>
      <View style={styles.columns}>
        {nutrients.map((key) => <View key={key} style={styles.column}>
          <View style={styles.legend}>
            <View style={[styles.dot, { backgroundColor: theme[nutritionMacroColors[key]] }]} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.shrink}>{labels[key]}</ThemedText>
          </View>
          <AnimatedNumber type="heading" adjustsFontSizeToFit style={[styles.numeric, styles.amount]}
            value={amounts[key] == null ? '—' : `${format(amounts[key], locale)} ${labels.grams}`} />
        </View>)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  actionSlot: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0 },
  action: { flexDirection: 'row', minHeight: Layout.touchTarget,
    alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, padding: Spacing.sm, borderRadius: Radius.control },
  actionText: { flexShrink: 1, textAlign: 'center' },
  searchRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  field: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingStart: Spacing.md,
    borderWidth: 1, borderRadius: Radius.control, overflow: 'hidden' },
  input: { flex: 1, minWidth: 0, minHeight: Layout.controlHeight - 2, paddingHorizontal: Spacing.sm, borderWidth: 0, backgroundColor: 'transparent' },
  clear: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  scan: { width: Layout.controlHeight, height: Layout.controlHeight, borderRadius: Radius.control, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.65 },
  result: { ...ContentLayout.card, borderWidth: StyleSheet.hairlineWidth, gap: Spacing.sm, minHeight: Layout.touchTarget, paddingVertical: Spacing.md },
  identity: { gap: 2, minWidth: 0 },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.sm },
  name: { ...Typography.body },
  facts: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.xs },
  inlineMacros: { flexDirection: 'row', marginStart: 'auto', gap: Spacing.md, flexWrap: 'wrap' },
  numeric: { fontVariant: ['tabular-nums'] },
  summary: { gap: Spacing.md, paddingVertical: Spacing.xs },
  energy: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm,
    borderRadius: Radius.control, padding: Spacing.md },
  columns: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  column: { flexGrow: 1, flexBasis: 72, minWidth: 0, alignItems: 'center', gap: Spacing.xs },
  legend: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  dot: { width: 7, height: 7, borderRadius: 4 },
  amount: { ...Typography.subheading },
});
