import { ActivityIndicator, StyleSheet, type PressableProps } from 'react-native';

import { Radius, Spacing, Typeface } from '@/constants/theme';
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
        variant === 'contrast' && styles.contrast,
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
    minHeight: 56,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    minHeight: 44,
    minWidth: 132,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.one,
  },
  contrast: { borderRadius: Radius.field },
  title: {
    fontSize: 17,
    lineHeight: 24,
    fontFamily: Typeface.displayMedium,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  inactive: {
    opacity: 0.5,
  },
});
