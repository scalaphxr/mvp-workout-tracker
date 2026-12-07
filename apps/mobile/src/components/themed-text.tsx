import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { bodyFace, Fonts, ThemeColor, Typeface, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?:
    | 'default'
    | 'title'
    | 'heading'
    | 'largeTitle'
    | 'section'
    | 'metric'
    | 'small'
    | 'smallBold'
    | 'subtitle'
    | 'link'
    | 'linkPrimary'
    | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  // A screen may set its own weight: the body face follows it, since every weight is a file.
  const own = StyleSheet.flatten(style);
  const face = own?.fontFamily ?? (
    type === 'code' ? Fonts.mono
      : type === 'title' || type === 'largeTitle' ? Typeface.display
        : bodyFace(own?.fontWeight ?? WEIGHTS[type])
  );

  return (
    <Text
      style={[
        { color: theme[type === 'linkPrimary' ? 'accent' : themeColor ?? 'text'] },
        styles[type],
        style,
        { fontFamily: face },
        // The weight lives in the face; a weight on top of it would make Android fall back.
        type !== 'code' && styles.customFace,
      ]}
      {...rest}
    />
  );
}

/** The weight each body type is set in. */
const WEIGHTS: Partial<Record<NonNullable<ThemedTextProps['type']>, number>> = {
  heading: 700,
  section: 700,
  metric: 600,
  small: 500,
  smallBold: 600,
  subtitle: 600,
  link: 500,
  linkPrimary: 600,
};

const styles = StyleSheet.create({
  small: {
    ...Typography.small,
  },
  smallBold: {
    ...Typography.small,
  },
  default: {
    ...Typography.body,
  },
  title: {
    ...Typography.hero,
  },
  heading: {
    ...Typography.heading,
  },
  largeTitle: {
    ...Typography.display,
  },
  /** The heading of a group of cards. */
  section: {
    ...Typography.heading,
  },
  /** A measured number with steady digit widths. */
  metric: {
    ...Typography.display,
    fontVariant: ['tabular-nums'],
  },
  subtitle: {
    ...Typography.title,
  },
  link: Typography.small,
  linkPrimary: Typography.small,
  code: {
    fontFamily: Fonts.mono,
    fontWeight: Platform.select({ android: 700 }) ?? 500,
    ...Typography.caption,
  },
  customFace: { fontWeight: 'normal' },
});
