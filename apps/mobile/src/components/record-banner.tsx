import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { elementEntrance, elementExit } from './entrance';
import { ThemedText } from './themed-text';

/** "Record!" right on the set, visible at a glance between sets. */
export function RecordBanner({ text }: { text: string }) {
  const theme = useTheme();

  return (
    <Animated.View
      key={text}
      entering={elementEntrance}
      exiting={elementExit}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: theme.accent }]}>
      <Ionicons name="trophy" size={24} color={theme.onAccent} />
      <ThemedText style={[styles.text, { color: theme.onAccent }]}>{text}</ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.card,
  },
  text: {
    flex: 1,
    fontWeight: 700,
  },
});
