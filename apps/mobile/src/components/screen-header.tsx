import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

type ScreenHeaderProps = Readonly<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  showProfile?: boolean;
  showReminders?: boolean;
  showHelp?: boolean;
  safeTop?: boolean;
  compactTitle?: boolean;
  trailing?: ReactNode;
}>;

export function ScreenHeader({
  title,
  subtitle,
  onBack,
  showProfile = true,
  showReminders,
  showHelp,
  safeTop = true,
  compactTitle,
  trailing,
}: ScreenHeaderProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.surface, {
      backgroundColor: theme.background,
      paddingTop: safeTop ? insets.top : 0,
      borderBottomColor: theme.separator,
      borderBottomWidth: onBack ? StyleSheet.hairlineWidth : 0,
    }]}>
      <View style={[styles.row, {
        paddingLeft: insets.left + Spacing.three,
        paddingRight: insets.right + Spacing.three,
      }]}>
        {onBack && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('questionnaire.back')}
            onPress={onBack}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <Ionicons name={I18nManager.isRTL ? 'arrow-forward' : 'arrow-back'} size={22} color={theme.accent} />
          </Pressable>
        )}
        <View style={styles.heading}>
          {title !== '' && <ThemedText accessibilityRole="header" type="section" style={styles.title}
            numberOfLines={compactTitle ? 1 : undefined} adjustsFontSizeToFit={compactTitle}
            minimumFontScale={compactTitle ? 0.72 : undefined}>{title}</ThemedText>}
          {subtitle && (
            <View style={styles.subtitle}>
              <View style={[styles.dot, { backgroundColor: theme.accent }]} />
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.subtitleText}>
                {subtitle}
              </ThemedText>
            </View>
          )}
        </View>
        {trailing}
        {showReminders && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('stitch.notifications')}
            onPress={() => router.push('/reminders')}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <Ionicons name="notifications-outline" size={22} color={theme.text} />
          </Pressable>
        )}
        {showHelp && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('stitch.help')}
            onPress={() => router.push('/help')}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <Ionicons name="chatbox-ellipses-outline" size={21} color={theme.text} />
          </Pressable>
        )}
        {showProfile && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('tabs.profile')}
            onPress={() => router.navigate('/(tabs)/profile')}
            style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
            <View style={[styles.avatar, { backgroundColor: theme.accent }]}>
              <Ionicons name="person-outline" size={18} color={theme.onAccent} />
            </View>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { width: '100%' },
  row: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    minHeight: 56,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  heading: { flex: 1, minWidth: 0 },
  title: { fontSize: 24, lineHeight: 28 },
  subtitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  subtitleText: { flexShrink: 1, fontSize: 12, lineHeight: 16 },
  dot: { width: 6, height: 6, borderRadius: Radius.pill },
  target: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.68 },
});
