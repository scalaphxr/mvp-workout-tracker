import { AppIcon as Ionicons } from '@/components/app-icon';
import { parseNumber } from '@mvp/domain';
import { Children, type ComponentProps, isValidElement, type ReactNode, type Ref, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Image,
  type ImageSourcePropType,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type ScrollViewProps,
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContentLayout, FloatingTabBarAddonSpace, FloatingTabBarSpace, Layout, Radius, safeBottomPadding, Spacing, Typeface, Typography } from '@/constants/theme';
import { useLocale } from '@/hooks/use-locale';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber } from '@/lib/format';
import { useRestTimer } from '@/lib/rest-timer';

import { Button } from './button';
import { EntrancePressable, EntranceView } from './entrance';
import { ScreenGlow } from './gradients';
import { ActiveIndicator, ActiveIndicatorGroup, AnimatedNumber, AnimatedProgressBar, ScrollReveal } from './motion';
import { ScreenHeader } from './screen-header';
import { ScrollEdge } from './scroll-edge';
import { useScreenScroll } from './scroll-motion';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * A scrolling screen with the usual padding, centred on wide windows.
 * The optional footer stays visible below the scrolling content.
 * A title adds the fixed tab header and leaves room for the bottom navigation.
 */
export function Screen({
  title,
  avoidKeyboard,
  footer,
  ...rest
}: ScrollViewProps & {
  title?: string;
  avoidKeyboard?: boolean;
  footer?: ReactNode;
}) {
  const theme = useTheme();
  const isTab = title !== undefined;

  return (
    <EntranceView screen instant={isTab} style={[styles.fill, { backgroundColor: theme.background }]}>
      <ScreenGlow />
      {isTab && <ScreenHeader title={title} tab />}
      <KeyboardAvoidingView
        style={styles.fill}
        enabled={avoidKeyboard ?? (footer !== undefined && !isTab)}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollEdge>
          <ScreenScroll {...rest} tab={isTab} hasFooter={footer !== undefined} />
        </ScrollEdge>
        {isTab && footer !== undefined ? <TabFooter>{footer}</TabFooter> : footer}
      </KeyboardAvoidingView>
    </EntranceView>
  );
}

function useTabBottom(enabled: boolean, bottomInset: number) {
  const resting = useRestTimer((state) => enabled && state.endsAt !== null);
  return bottomInset + FloatingTabBarSpace + (resting ? FloatingTabBarAddonSpace : 0);
}

export function TabFooter({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const paddingBottom = useTabBottom(true, bottom);
  return <View style={{ paddingBottom }}>{children}</View>;
}

export function ScreenScroll({ children, tab = false, hasFooter = false, active = true, scrollRef,
  contentContainerStyle, onScroll, ...rest }: ScrollViewProps & {
  tab?: boolean;
  hasFooter?: boolean;
  active?: boolean;
  scrollRef?: Ref<ScrollViewInstance>;
}) {
  const insets = useSafeAreaInsets();
  const tabBottom = useTabBottom(tab && !hasFooter, insets.bottom);
  const trackScroll = useScreenScroll(active);

  return (
    <ScrollView
      ref={scrollRef}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets={!hasFooter && !tab}
      {...rest}
      onScroll={(event) => { trackScroll(event); onScroll?.(event); }}
      scrollEventThrottle={16}
      style={[styles.fill, { marginLeft: insets.left, marginRight: insets.right }, rest.style]}
      contentContainerStyle={[
        styles.screen,
        !tab && !hasFooter && { paddingBottom: Spacing.lg + insets.bottom },
        contentContainerStyle,
        tab && { paddingBottom: hasFooter ? Spacing.lg : tabBottom },
      ]}>
      {revealCards(children)}
    </ScrollView>
  );
}

function revealCards(children: ReactNode) {
  let index = 0;
  return Children.map(children, (child) =>
    isValidElement(child) && (child.type === Card || child.type === Panel || child.type === MetricCard ||
      child.type === PictureNote)
      ? <ScrollReveal index={index++}>{child}</ScrollReveal>
      : child,
  );
}

/** A bold heading over a group of cards, with an optional action on the right. */
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { title: string; onPress: () => void };
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <ThemedText type="section" accessibilityRole="header" style={styles.shrink}>
          {title}
        </ThemedText>
        {action && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.title}
            onPress={action.onPress}
            hitSlop={8}
            style={({ pressed }) => [styles.sectionAction, pressed && styles.pressed]}>
            <ThemedText type="smallBold" themeColor="accent">
              {action.title}
            </ThemedText>
            <Ionicons name="chevron-forward" size={18} color={theme.accent} />
          </Pressable>
        )}
      </View>
      {revealCards(children)}
    </View>
  );
}

/** A small coloured icon with a label: what a card is about. */
export function CardLabel({ icon, title, color }: { icon: IconName; title: string; color?: string }) {
  const theme = useTheme();
  const tint = color ?? theme.highlight;
  return (
    <View style={styles.cardLabel}>
      <Ionicons name={icon} size={18} color={tint} />
      <ThemedText type="smallBold" style={[styles.shrink, { color: tint }]}>
        {title}
      </ThemedText>
    </View>
  );
}

/** A big number with its unit in small grey type after it. */
export function Metric({ value, unit }: { value: string; unit?: string }) {
  return (
    <AnimatedNumber value={value} adjustsFontSizeToFit>
      {unit !== undefined && (
        <ThemedText type="default" themeColor="textSecondary" style={styles.unit}>
          {` ${unit}`}
        </ThemedText>
      )}
    </AnimatedNumber>
  );
}

/** A few bars, the last one lit: how the latest value compares with the ones before. */
export function MiniBars({ values, label }: { values: readonly number[]; label?: string }) {
  const theme = useTheme();
  const high = Math.max(...values, 0);
  return (
    <View
      style={styles.bars}
      accessible={label !== undefined}
      accessibilityRole={label !== undefined ? 'image' : undefined}
      accessibilityLabel={label}>
      {values.map((value, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            {
              // An empty bar keeps a stub, so the row of bars reads as a row.
              height: Math.max(8, high > 0 ? (value / high) * BARS_HEIGHT : 8),
              // The latest bar in the accent, the ones before it in a soft emerald.
              backgroundColor: index === values.length - 1 ? theme.accent : theme.chart,
            },
          ]}
        />
      ))}
    </View>
  );
}

const BARS_HEIGHT = 56;

/**
 * A metric on a card: a coloured label, the time it was taken, the value and a few bars.
 * Pressed, it leads to the details.
 */
export function MetricCard({
  icon,
  title,
  meta,
  value,
  unit,
  note,
  bars,
  barsLabel,
  onPress,
  children,
}: {
  icon: IconName;
  title: string;
  /** A quiet note on the right of the label, e.g. the date. */
  meta?: string;
  value?: string;
  unit?: string;
  /** A line under the value. */
  note?: string;
  bars?: readonly number[];
  barsLabel?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const body = (
    <>
      <View style={styles.metricHeader}>
        <CardLabel icon={icon} title={title} />
        <View style={styles.metricMeta}>
          {meta !== undefined && (
            <ThemedText type="small" themeColor="textSecondary">
              {meta}
            </ThemedText>
          )}
          {onPress && <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />}
        </View>
      </View>
      {(value !== undefined || bars) && (
        <View style={styles.metricBody}>
          <View style={styles.shrink}>
            {value !== undefined && <Metric value={value} unit={unit} />}
            {note !== undefined && (
              <ThemedText type="small" themeColor="textSecondary">
                {note}
              </ThemedText>
            )}
          </View>
          {bars && bars.length > 1 && <MiniBars values={bars} label={barsLabel} />}
        </View>
      )}
      {children}
    </>
  );

  if (!onPress) {
    return (
      <ThemedView type="backgroundElement" style={styles.metricCard}>
        {body}
      </ThemedView>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.metricCard,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.pressedCard,
      ]}>
      {body}
    </Pressable>
  );
}

/**
 * A square-ish button for a quick entry, two to a row: the picture on top, the title under it
 * across the whole width, so a long word never pushes the picture out of the tile.
 */
export function Tile({
  icon,
  color,
  title,
  picture,
  onPress,
}: {
  icon: IconName;
  color: string;
  title: string;
  /** An illustration in place of the icon. */
  picture?: ImageSourcePropType;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.pressedCard,
      ]}>
      {picture ? (
        <Image source={picture} style={styles.tilePicture} accessibilityIgnoresInvertColors />
      ) : (
        <IconPlate icon={icon} color={color} />
      )}
      <ThemedText style={styles.tileTitle} numberOfLines={2}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

/** An icon on a soft rounded plate: the mark of a row or a tile. */
export function IconPlate({ icon, color, size = 48 }: { icon: IconName; color?: string; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.plate,
        { width: size, height: size, borderRadius: size * 0.32, backgroundColor: theme.accentSoft },
      ]}>
      <Ionicons name={icon} size={size * 0.5} color={color ?? theme.accent} />
    </View>
  );
}

/** Tiles two to a row. */
export function TileGrid({ children }: { children: ReactNode }) {
  return <View style={styles.tiles}>{children}</View>;
}

/**
 * An empty-state card with a symbol, a title and a line on what to do.
 * An action, if any, goes under the text.
 */
export function PictureNote({
  icon,
  picture,
  title,
  text,
  children,
}: {
  icon?: IconName;
  picture?: ImageSourcePropType;
  title?: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <ThemedView type="backgroundElement" style={styles.note}>
      {icon ? <IconPlate icon={icon} size={60} /> : picture && (
        <Image source={picture} style={styles.notePicture} accessibilityIgnoresInvertColors />
      )}
      <View style={styles.noteText}>
        {title !== undefined && <ThemedText style={styles.noteTitle}>{title}</ThemedText>}
        <ThemedText themeColor="textSecondary" style={styles.centered}>
          {text}
        </ThemedText>
      </View>
      {children}
    </ThemedView>
  );
}

/** One of a few options, side by side in a rounded track. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  const indicator = useId();
  const { width } = useWindowDimensions();
  return (
    <ActiveIndicatorGroup>
      <EntranceView style={styles.segments} accessibilityRole="tablist">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="tab"
              accessibilityLabel={option.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={styles.segment}>
              {/* Headings side by side: the chosen one in the accent, underlined. */}
              <ThemedText
                type="section"
                numberOfLines={2}
                style={[styles.segmentText, width <= 390 && Typography.body,
                  { color: selected ? theme.highlight : theme.text }]}>
                {option.label}
              </ThemedText>
              {selected && <ActiveIndicator layoutId={indicator} color={theme.bright} />}
            </Pressable>
          );
        })}
      </EntranceView>
    </ActiveIndicatorGroup>
  );
}

/** A heading above a group of controls. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <EntranceView style={styles.group}>
      {title !== undefined && (
        <ThemedText type="section" accessibilityRole="header" style={styles.groupTitle}>
          {title}
        </ThemedText>
      )}
      {children}
    </EntranceView>
  );
}

/** A rounded block that holds rows. */
export function Card({ children }: { children: ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      {children}
    </ThemedView>
  );
}

export function Panel({ title, children }: Readonly<{ title?: string; children: ReactNode }>) {
  return (
    <ThemedView type="backgroundElement" style={styles.panel}>
      {title && <ThemedText type="section" accessibilityRole="header" style={styles.groupTitle}>{title}</ThemedText>}
      {children}
    </ThemedView>
  );
}

export function ProgressTrack({ label, value, color }: Readonly<{ label: string; value: number; color?: string }>) {
  const theme = useTheme();
  const progress = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
      style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
      <AnimatedProgressBar progress={progress / 100} color={color ?? theme.accent} />
    </View>
  );
}

export function ScreenActions({ children }: Readonly<{ children: ReactNode }>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.actionSurface, {
      backgroundColor: theme.background,
      borderTopColor: theme.separator,
      paddingBottom: safeBottomPadding(insets.bottom),
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      <View style={styles.actionContent}>{children}</View>
    </View>
  );
}

/** A row that leads somewhere. */
export function LinkRow({
  title,
  subtitle,
  badge,
  icon,
  iconColor,
  selected,
  expanded,
  wrapSubtitle,
  onPress,
}: {
  title: string;
  subtitle?: string;
  /** A short mark next to the title, e.g. "Main". */
  badge?: string;
  icon?: IconName;
  iconColor?: string;
  selected?: boolean;
  expanded?: boolean;
  wrapSubtitle?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <EntrancePressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, badge].filter(Boolean).join(', ')}
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {icon && <IconPlate icon={icon} color={iconColor} size={40} />}
      <View style={styles.rowText}>
        <View style={styles.rowTitle}>
          <ThemedText style={[styles.shrink, styles.linkRowTitle]} numberOfLines={2}>{title}</ThemedText>
          {badge !== undefined && (
            <View style={[styles.badge, { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="small" style={styles.numeric} numberOfLines={1}>{badge}</ThemedText>
            </View>
          )}
        </View>
        {subtitle !== undefined && (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={wrapSubtitle ? undefined : 2}>
            {subtitle}
          </ThemedText>
        )}
      </View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-forward'} size={20} color={theme.textSecondary} aria-hidden />
    </EntrancePressable>
  );
}

/** A text field with a label a screen reader announces. */
export function TextField({ label, style, onFocus, onBlur, ...rest }: TextInputProps & { label: string }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor={theme.textSecondary}
      style={[
        styles.input,
        { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: focused ? theme.accent : theme.separator },
        style,
      ]}
      onFocus={(event) => { setFocused(true); onFocus?.(event); }}
      onBlur={(event) => { setFocused(false); onBlur?.(event); }}
      {...rest}
    />
  );
}

/** The round − or + button of a number. */
export function StepButton({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: 'remove' | 'add';
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stepButton,
        { backgroundColor: theme.backgroundSelected },
        (pressed || disabled) && styles.pressed,
      ]}>
      <Ionicons name={icon} size={24} color={theme.text} />
    </Pressable>
  );
}

/** A number changed with − and + buttons: reps, sets, rest. */
export function Stepper({
  label,
  value,
  text,
  onChange,
  min,
  max,
  step = 1,
  typed,
}: {
  label: string;
  value: number;
  /** How the value is shown, when not as the bare number. */
  text?: string;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /**
   * The value can also be typed in: a tap on it opens a field. `value` is the number as the
   * user types it (in their units), `apply` takes a typed number back.
   */
  typed?: { value: number; apply: (typed: number) => void };
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const theme = useTheme();
  const [draft, setDraft] = useState<string | null>(null);

  const button = (delta: number, icon: 'remove' | 'add', hint: string) => {
    const next = value + delta;
    return (
      <StepButton
        label={`${label}: ${hint}`}
        icon={icon}
        disabled={next < min || next > max}
        onPress={() => onChange(next)}
      />
    );
  };

  return (
    <View style={styles.stepper}>
      <ThemedText style={styles.shrink}>{label}</ThemedText>
      <View style={styles.stepControls}>
        {button(-step, 'remove', t('item.decrease'))}
        {typed && draft !== null ? (
          <TextInput
            accessibilityLabel={label}
            value={draft}
            autoFocus
            selectTextOnFocus
            keyboardType="decimal-pad"
            returnKeyType="done"
            style={[styles.stepValue, styles.stepInput, { color: theme.text, borderColor: theme.accent }]}
            onChangeText={(next) => {
              setDraft(next);
              // Applied as it is typed: "done" pressed right after the typing gets the new value.
              const number = parseNumber(next);
              if (number !== null) typed.apply(number);
            }}
            onBlur={() => setDraft(null)}
            onSubmitEditing={() => setDraft(null)}
          />
        ) : typed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${text ?? value}`}
            accessibilityHint={t('item.typeHint')}
            style={styles.stepValueTarget}
            onPress={() => setDraft(formatNumber(typed.value, locale))}>
            <ThemedText
              numberOfLines={1}
              style={[styles.stepValue, styles.stepTappable, { borderColor: theme.backgroundSelected }]}>
              {text ?? value}
            </ThemedText>
          </Pressable>
        ) : (
          <ThemedText style={styles.stepValue} numberOfLines={1} accessibilityLabel={`${label}: ${text ?? value}`}>
            {text ?? value}
          </ThemedText>
        )}
        {button(step, 'add', t('item.increase'))}
      </View>
    </View>
  );
}

export function DestructiveTextButton({ title, icon, onPress }: {
  title: string;
  icon: IconName;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
      style={({ pressed }) => [styles.destructiveTextButton, pressed && styles.destructiveTextPressed]}>
      <Ionicons name={icon} size={16} color={theme.danger} aria-hidden />
      <ThemedText type="small" themeColor="danger" style={styles.destructiveTextLabel}>{title}</ThemedText>
    </Pressable>
  );
}

/** A destructive action that asks once more before it happens. */
export function ConfirmButton({ title, onConfirm, renderTrigger, confirmIcon, compact = false }: {
  title: string;
  onConfirm: () => void;
  renderTrigger?: (onPress: () => void) => ReactNode;
  confirmIcon?: IconName;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);

  if (!asking) {
    const ask = () => setAsking(true);
    return renderTrigger ? renderTrigger(ask) : <Button compact={compact} variant="secondary" title={title} onPress={ask} />;
  }
  return (
    <EntranceView style={styles.confirm}>
      <ThemedText themeColor="danger" style={styles.shrink}>
        {t('common.confirm')}
      </ThemedText>
      <Button compact={compact || !!confirmIcon} variant="secondary" title={t('common.cancel')} onPress={() => setAsking(false)} />
      {confirmIcon
        ? <DestructiveTextButton title={title} icon={confirmIcon} onPress={onConfirm} />
        : <Button compact={compact} title={t('common.yes')} onPress={onConfirm} />}
    </EntranceView>
  );
}

const styles = StyleSheet.create({
  groupTitle: { ...Typography.subheading },
  panel: { ...ContentLayout.card, gap: Spacing.sm },
  track: { height: Spacing.sm, borderRadius: Radius.card, overflow: 'hidden' },
  actionSurface: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm },
  actionContent: {
    ...ContentLayout.frame,
    paddingHorizontal: Layout.gutter,
    gap: Spacing.sm,
  },
  fill: {
    flex: 1,
  },
  screen: {
    ...ContentLayout.screen,
    paddingBottom: Spacing.xxxl,
  },
  section: {
    gap: Spacing.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.lg,
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    minWidth: Layout.touchTarget,
  },
  cardLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexShrink: 1,
  },
  unit: {
    fontWeight: 600,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.xs,
    height: BARS_HEIGHT,
  },
  bar: {
    width: Spacing.sm,
    borderRadius: Radius.control,
  },
  metricCard: {
    ...ContentLayout.card,
    gap: Spacing.lg,
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  metricMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  metricBody: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Spacing.lg,
  },
  pressedCard: {
    opacity: 0.75,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '40%',
    alignItems: 'flex-start',
    gap: Spacing.md,
    ...ContentLayout.card,
    overflow: 'hidden',
  },
  tileTitle: {
    ...Typography.body,
    fontFamily: Typeface.semibold,
  },
  tilePicture: {
    width: 56,
    height: 56,
  },
  note: {
    alignItems: 'center',
    gap: Spacing.lg,
    ...ContentLayout.card,
  },
  notePicture: {
    width: 112,
    height: 112,
  },
  noteText: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  noteTitle: {
    ...Typography.subheading,
    fontFamily: Typeface.bold,
    textAlign: 'center',
  },
  centered: {
    textAlign: 'center',
  },
  plate: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  segments: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  segment: {
    flex: 1,
    minWidth: 0,
    minHeight: Layout.touchTarget,
    justifyContent: 'center',
    paddingBottom: Spacing.sm,
  },
  segmentText: {
    ...Typography.subheading,
    textAlign: 'center',
  },
  group: {
    gap: Spacing.sm,
  },
  card: {
    ...ContentLayout.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 56,
    paddingVertical: Spacing.sm,
  },
  rowIcon: {
    width: 28,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  linkRowTitle: {
    fontFamily: Typeface.semibold,
  },
  shrink: {
    flexShrink: 1,
  },
  badge: {
    maxWidth: '45%',
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.control,
  },
  numeric: { fontVariant: ['tabular-nums'] },
  pressed: {
    opacity: 0.5,
  },
  input: {
    minHeight: Layout.controlHeight,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.control,
    borderWidth: 1,
    fontSize: Typography.body.fontSize,
    fontFamily: Typeface.medium,
  },
  stepper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.lg,
    minHeight: 64,
  },
  stepControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginLeft: 'auto',
    maxWidth: '100%',
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    minWidth: 64,
    maxWidth: 144,
    textAlign: 'center',
    fontSize: Typography.subheading.fontSize,
    fontWeight: 600,
    fontFamily: Typeface.semibold,
    fontVariant: ['tabular-nums'],
  },
  stepValueTarget: { minHeight: Layout.touchTarget, justifyContent: 'center', flexShrink: 1 },
  /** A value that can be typed in looks like a field: underlined. */
  stepTappable: {
    paddingVertical: Spacing.xs,
    borderBottomWidth: 2,
  },
  stepInput: {
    minWidth: 80,
    minHeight: 48,
    paddingHorizontal: Spacing.sm,
    borderWidth: 2,
    borderRadius: Radius.control,
  },
  confirm: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  destructiveTextButton: {
    alignSelf: 'center',
    maxWidth: '100%',
    minHeight: Layout.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  destructiveTextLabel: { flexShrink: 1, textAlign: 'center' },
  destructiveTextPressed: { opacity: 0.7 },
});
