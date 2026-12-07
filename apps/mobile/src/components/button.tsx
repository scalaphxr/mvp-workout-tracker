import { ActivityIndicator, StyleSheet, type PressableProps } from 'react-native';

import { Layout, Radius, Spacing, Typeface, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { EntrancePressable } from './entrance';
import { AccentGradient } from './gradients';
import { ThemedText } from './themed-text';

export type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'contrast';
  compact?: boolean;
  loading?: boolean;
};

export function Button({ title, variant = 'primary', compact, loading, disabled, ...rest }: ButtonProps) {
  const theme = useTheme();
  const inactive = disabled || loading;
  const foreground = variant === 'primary' ? theme.onAction : variant === 'contrast' ? theme.background : theme.text;
  const background = variant === 'primary' ? theme.action : variant === 'contrast' ? theme.text : theme.backgroundSelected;

  return (
    <EntrancePressable
      accessibilityRole="button"
      // The title is the name; a screen may still give a longer one through `rest`.
      accessibilityLabel={title}
      aria-disabled={!!inactive}
      aria-busy={!!loading}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compact,
        { backgroundColor: background },
        pressed && styles.pressed,
        inactive && styles.inactive,
      ]}
      {...rest}>
      {variant === 'primary' && <AccentGradient />}
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <ThemedText style={[styles.title, { color: foreground }]}>{title}</ThemedText>
      )}
    </EntrancePressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: Layout.controlHeight,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.control,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    minHeight: Layout.touchTarget,
    minWidth: 132,
    paddingHorizontal: Spacing.xxl,
    paddingVertical: Spacing.xs,
  },
  title: {
    ...Typography.body,
    fontFamily: Typeface.semibold,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  inactive: {
    opacity: 0.5,
  },
});
