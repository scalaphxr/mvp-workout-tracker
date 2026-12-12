/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import { type DimensionValue, Platform } from 'react-native';

export const horizontalClip =
  Platform.select({ web: { overflowX: 'clip' }, default: { overflow: 'hidden' } } as const);

/**
 * Emerald and gold. The page is a grey leaning green with white sheets on it; emerald is what can
 * be pressed, gold is what was measured, amber marks what stands out (a record, something new).
 * The dark theme turns it round: a near-black page, a brighter emerald and a yellow gold.
 */
export const Colors = {
  light: {
    text: '#0B1410',
    background: '#F1F5F3',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E2E9E5',
    // The greys lean slightly green, towards the accent.
    textSecondary: '#5B6B63',
    // Emerald: what can be pressed – buttons, links, the chosen tab and day.
    accent: '#047857',
    onAccent: '#FFFFFF',
    action: '#11666D',
    actionEnd: '#087653',
    onAction: '#FFFFFF',
    // Gold: what was measured – metric labels, numbers.
    highlight: '#AA640A',
    highlightSoft: '#F4E4CD',
    activityInk: '#525D9D',
    activitySoft: '#E7E9F7',
    nutritionInk: '#A34D52',
    nutritionSoft: '#F6E2E1',
    nutritionEnergyInk: '#377659',
    nutritionMealSummary: '#FAFAFA',
    onHighlight: '#FFFFFF',
    // A bright emerald for marks: the line under a chosen heading, a day trained.
    bright: '#10B981',
    // Emerald as a soft surface: the plate under an icon.
    accentSoft: '#D9F2E6',
    categorySelected: '#005D42',
    categoryLabel: '#3E4943',
    // Bars of a chart other than the latest one.
    chart: '#A7DFC3',
    // Amber: a record, a badge, something new.
    hot: '#F4A64C',
    // The glow behind the large title of the first screen, fading into the background.
    hero: '#D5EAE0',
    separator: '#D3DCD7',
    tabBar: '#FFFFFF',
    danger: '#B3261E',
    // The body map: muscles an exercise works, on a neutral body.
    musclePrimary: '#D7263D',
    muscleSecondary: '#F3B0A6',
    bodyFill: '#D6DED9',
  },
  dark: {
    text: '#F3F8F5',
    background: '#030705',
    backgroundElement: '#111916',
    backgroundSelected: '#1D2722',
    textSecondary: '#93A39B',
    accent: '#10B981',
    onAccent: '#03140D',
    action: '#135F65',
    actionEnd: '#157659',
    onAction: '#FFFFFF',
    highlight: '#FACC15',
    highlightSoft: '#483A12',
    activityInk: '#AEB9FC',
    activitySoft: '#2E3553',
    nutritionInk: '#F3A69F',
    nutritionSoft: '#442B2E',
    nutritionEnergyInk: '#86CDA9',
    nutritionMealSummary: '#323634',
    onHighlight: '#1A1400',
    bright: '#34D399',
    accentSoft: '#0F3326',
    categorySelected: '#10B981',
    categoryLabel: '#93A39B',
    chart: '#1E4D3A',
    hot: '#FBBF24',
    hero: '#112A21',
    separator: '#2A3530',
    tabBar: '#161E1B',
    danger: '#FF8A80',
    musclePrimary: '#FF4D5E',
    muscleSecondary: '#8A3A44',
    bodyFill: '#33403A',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const nutritionMacroColors = {
  kcal: 'accent', protein: 'activityInk', fat: 'highlight', carbs: 'nutritionInk',
} as const satisfies Record<string, ThemeColor>;

export const Surface = {
  scrim: 'rgba(0, 0, 0, 0.5)',
  shadow: Colors.light.text,
  video: '#000000',
  qr: '#FFFFFF',
} as const;

// Android 7–8 still need elevation for an outer shadow.
export const CardShadow = Platform.OS === 'android' && Number(Platform.Version) < 28
  ? { elevation: 1 }
  : { boxShadow: `0px 2px 6px ${Surface.shadow}14` };

export const WorkoutHistoryTheme = {
  light: {
    secondaryText: '#3E4943',
    icon: '#6E7A73',
    badges: [
      { color: '#005D42', backgroundColor: '#D9F2E6' },
      { color: '#15686F', backgroundColor: '#A6EFF6' },
      { color: '#AA640A', backgroundColor: '#F4E4CD' },
    ],
  },
  dark: {
    secondaryText: Colors.dark.textSecondary,
    icon: Colors.dark.textSecondary,
    badges: [
      { color: Colors.dark.accent, backgroundColor: Colors.dark.accentSoft },
      { color: '#8BD2DA', backgroundColor: '#12363A' },
      { color: Colors.dark.highlight, backgroundColor: Colors.dark.highlightSoft },
    ],
  },
} as const;

/**
 * Unbounded is reserved for screen titles and countdowns. Source Sans 3 covers the interface.
 * Each native weight is registered separately in the root layout.
 */
export const Typeface = {
  display: 'Unbounded_600SemiBold',
  regular: 'SourceSans3_400Regular',
  medium: 'SourceSans3_500Medium',
  semibold: 'SourceSans3_600SemiBold',
  bold: 'SourceSans3_700Bold',
} as const;

/** The body face for a weight: a custom face has a file per weight, not a weight per file. */
export function bodyFace(weight: string | number | undefined): string {
  const value = Number(weight ?? 400);
  if (value >= 700 || weight === 'bold') return Typeface.bold;
  if (value >= 600) return Typeface.semibold;
  if (value >= 500) return Typeface.medium;
  return Typeface.regular;
}

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
});

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const Radius = {
  control: 12,
  card: 24,
  exerciseCard: 28,
  modal: 32,
} as const;

export const Typography = {
  categoryPill: { fontSize: 13, lineHeight: 19.5, letterSpacing: 0.325 },
  categoryCount: { fontSize: 10, lineHeight: 15, letterSpacing: 0.325 },
  caption: { fontSize: 12, lineHeight: 16 },
  small: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 16, lineHeight: 24 },
  subheading: { fontSize: 20, lineHeight: 28 },
  heading: { fontSize: 24, lineHeight: 32 },
  title: { fontSize: 32, lineHeight: 40 },
  display: { fontSize: 40, lineHeight: 48 },
  hero: { fontSize: 48, lineHeight: 56 },
  timer: { fontSize: 72, lineHeight: 84 },
} as const;

export const MaxContentWidth = 800;

export const Layout = {
  gutter: Spacing.lg,
  cardPadding: Spacing.lg,
  sectionGap: Spacing.xxl,
  headerHeight: 64,
  controlHeight: 56,
  touchTarget: 44,
} as const;

export function safeBottomPadding(inset: number, minimum: number = Spacing.sm): DimensionValue {
  const padding = Math.max(inset, minimum);
  // React Native Web accepts CSS lengths here as well as native dimensions.
  return Platform.OS === 'web'
    ? `max(${padding}px, env(safe-area-inset-bottom, 0px))` as DimensionValue
    : padding;
}

const contentFrame = { width: '100%', minWidth: 0, maxWidth: MaxContentWidth, alignSelf: 'center' } as const;

export const ContentLayout = {
  frame: contentFrame,
  screen: { ...contentFrame, padding: Layout.gutter, gap: Layout.sectionGap },
  card: { padding: Layout.cardPadding, borderRadius: Radius.card, ...CardShadow },
} as const;

/** The floating tab bar covers the bottom of a tab screen: its content scrolls out from under it. */
export const FloatingTabBarSpace = 96;
export const FloatingTabBarAddonSpace = Layout.touchTarget + Spacing.lg;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
