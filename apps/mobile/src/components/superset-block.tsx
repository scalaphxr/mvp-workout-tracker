import { AppIcon as Ionicons } from '@/components/app-icon';
import type { PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { CardShadow, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

export function SupersetBlock({ children }: PropsWithChildren) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View style={[styles.block, { backgroundColor: `${theme.accentSoft}80`, borderColor: `${theme.accent}33` }]}>
      <View style={styles.heading}>
        <Ionicons name="link" size={18} color={theme.accent} aria-hidden />
        <ThemedText type="smallBold" themeColor="accent">{t('workout.superset')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>{t('workout.supersetRest')}</ThemedText>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { ...CardShadow, borderWidth: 1, borderRadius: Radius.exerciseCard, padding: Spacing.sm, gap: Spacing.sm },
  heading: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    paddingHorizontal: Spacing.sm, gap: Spacing.xs,
  },
  hint: { marginStart: 'auto' },
});
