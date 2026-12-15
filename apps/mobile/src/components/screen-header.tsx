import { AppIcon as Ionicons } from '@/components/app-icon';
import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, I18nManager, Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContentLayout, Layout, Radius, Spacing, Typeface, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { motionTokens } from '@/lib/motion';

import { useScrollPosition } from './scroll-motion';
import { ThemedText } from './themed-text';

type ScreenHeaderProps = Readonly<{
  title: string;
  titleStyle?: StyleProp<TextStyle>;
  titleTrailing?: ReactNode;
  titleCaption?: ReactNode;
  subtitle?: string;
  onBack?: () => void;
  backInTitle?: boolean;
  backDisabled?: boolean;
  showHelp?: boolean;
  safeTop?: boolean;
  topSpacing?: number;
  compactTitle?: boolean;
  tab?: boolean;
  trailing?: ReactNode;
  children?: ReactNode;
}>;

export function ScreenHeader({
  title,
  titleStyle,
  titleTrailing,
  titleCaption,
  subtitle,
  onBack,
  backInTitle,
  backDisabled,
  showHelp,
  safeTop = true,
  topSpacing = 0,
  compactTitle,
  tab = false,
  trailing,
  children,
}: ScreenHeaderProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  const position = useScrollPosition();
  const reduceMotion = useHeaderReducedMotion();
  const hasContent = children != null;
  const hasInlineBack = Boolean(onBack && backInTitle && title);
  const hasControls = Boolean((onBack && !hasInlineBack) || subtitle || trailing || showHelp);
  const expandedHeight = tab || hasContent ? Layout.touchTarget
    : hasControls ? Typography.heading.lineHeight + Spacing.sm : Layout.headerHeight;
  const collapsedHeight = hasInlineBack || (!tab && !hasContent && !hasControls)
    ? Layout.touchTarget : Typography.heading.lineHeight;
  const progress = useDerivedValue(() => {
    if (reduceMotion) return 0;
    return Math.max(0, Math.min(1, (position?.get() ?? 0) / Layout.headerHeight));
  });
  const rowMotion = useAnimatedStyle(() => ({
    minHeight: expandedHeight - (expandedHeight - collapsedHeight) * progress.get(),
  }));
  const headingMotion = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - motionTokens.headerScale) * progress.get() }],
  }));
  const titleLines = compactTitle || subtitle || Typography.heading.lineHeight * fontScale * 2 > Layout.headerHeight
    ? 1
    : 2;
  const backIcon = <Ionicons name={I18nManager.isRTL ? 'arrow-forward' : 'arrow-back'} size={22} color={theme.accent} />;
  const backButton = onBack && (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('questionnaire.back')}
      accessibilityState={{ disabled: backDisabled }}
      disabled={backDisabled}
      onPress={onBack}
      style={({ pressed }) => [styles.target, (pressed || backDisabled) && styles.pressed]}>
      {hasInlineBack ? <Animated.View style={headingMotion}>{backIcon}</Animated.View> : backIcon}
    </Pressable>
  );

  return (
    <View style={[styles.surface, {
      backgroundColor: tab ? theme.background : 'transparent',
      paddingTop: (safeTop ? insets.top : 0) + topSpacing,
      paddingLeft: insets.left,
      paddingRight: insets.right,
    }]}>
      {(title !== '' || hasContent) && (
        <View>
          <Animated.View style={[styles.row, { minHeight: expandedHeight }, rowMotion]}>
            {hasInlineBack && backButton}
            <Animated.View style={[styles.heading, headingMotion]}>
              <ThemedText accessibilityRole="header" type="section" numberOfLines={titleLines} adjustsFontSizeToFit
                style={[styles.title, compactTitle && width <= 360 && styles.compactTitle, titleStyle]}
                minimumFontScale={0.72} maxFontSizeMultiplier={subtitle ? 1.25 : 1.75}>
                {title}
              </ThemedText>
              {titleCaption}
            </Animated.View>
            {titleTrailing}
          </Animated.View>
          {(tab || hasContent) && <View pointerEvents="none" style={[styles.separator, { backgroundColor: theme.separator }]} />}
          {children}
        </View>
      )}
      {hasControls && (
        <View style={styles.row}>
          {!hasInlineBack && backButton}
          <View style={styles.controlLabel}>
            {subtitle && (
              <>
                <View style={[styles.dot, { backgroundColor: theme.accent }]} />
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} maxFontSizeMultiplier={1.25}
                  style={styles.subtitleText}>
                  {subtitle}
                </ThemedText>
              </>
            )}
          </View>
          {trailing}
          {showHelp && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('stitch.help')}
              onPress={() => router.push('/help')}
              style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
              <Ionicons name="chatbox-ellipses-outline" size={21} color={theme.text} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function useHeaderReducedMotion() {
  // Reanimated's hook only reads the preference at startup. Scroll-linked styles
  // aren't timing animations, so listen for changes rather than relying on ReduceMotion.System.
  const initial = useReducedMotion();
  const [reduced, setReduced] = useState(initial);
  useEffect(() => {
    let useInitialRead = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      useInitialRead = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (useInitialRead) setReduced(value);
    }, () => { /* Keep the initial Reanimated value if the system read fails. */ });
    return () => {
      useInitialRead = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

const styles = StyleSheet.create({
  surface: { width: '100%' },
  row: {
    ...ContentLayout.frame,
    paddingHorizontal: Layout.gutter,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  heading: { flex: 1, minWidth: 0, transformOrigin: I18nManager.isRTL ? 'right center' : 'left center' },
  title: { fontFamily: Typeface.display },
  compactTitle: Typography.subheading,
  controlLabel: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  subtitleText: { flexShrink: 1, ...Typography.caption },
  dot: { width: Spacing.sm, height: Spacing.sm, borderRadius: Radius.control },
  target: { width: Layout.touchTarget, height: Layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  separator: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 },
  pressed: { opacity: 0.68 },
});
