import { Pressable, StyleSheet, View } from 'react-native';

import { Layout, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function ToggleSwitch({ label, value, onValueChange }: Readonly<{
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}>) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
      <View style={[
        styles.track,
        value && styles.checked,
        { backgroundColor: value ? theme.accent : theme.backgroundSelected, borderColor: theme.separator },
      ]}>
        <View style={[styles.thumb, { backgroundColor: value ? theme.onAccent : theme.textSecondary }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { width: Layout.touchTarget, height: Layout.touchTarget, justifyContent: 'center', flexShrink: 0 },
  track: {
    height: Spacing.xxl,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.7 },
  checked: { alignItems: 'flex-end' },
  thumb: { width: Spacing.lg, height: Spacing.lg, borderRadius: Radius.control },
});
