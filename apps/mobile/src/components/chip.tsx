import { StyleSheet } from 'react-native';

import { Layout, Radius, Spacing, Typeface } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { EntrancePressable } from './entrance';
import { ThemedText } from './themed-text';

/** A filter option that is either on or off. */
export function Chip({
  label,
  selected,
  onPress,
  onCard,
  disabled,
  multiline,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** On a card of the element colour: an unselected chip takes a darker one to stay visible. */
  onCard?: boolean;
  disabled?: boolean;
  multiline?: boolean;
}) {
  const theme = useTheme();

  return (
    <EntrancePressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      aria-checked={selected}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected
          ? { backgroundColor: theme.accentSoft, borderColor: theme.accent }
          : {
              backgroundColor: onCard ? theme.backgroundSelected : theme.backgroundElement,
              borderColor: onCard ? theme.backgroundSelected : theme.separator,
            },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <ThemedText
        type={selected ? 'smallBold' : 'small'}
        numberOfLines={multiline ? undefined : 2}
        style={!selected && styles.label}
        themeColor={selected ? 'accent' : 'text'}>
        {label}
      </ThemedText>
    </EntrancePressable>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: Typeface.semibold },
  chip: {
    minHeight: Layout.touchTarget,
    minWidth: Layout.touchTarget,
    maxWidth: '100%',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.control,
    overflow: 'hidden',
    borderWidth: 1,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.4,
  },
});
