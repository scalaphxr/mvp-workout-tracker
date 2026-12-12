import type { ImageSourcePropType } from 'react-native';

/** Transparent illustrations used in tiles, empty states, and workout summaries. */
export const Pictures = {
  arm: require('@/assets/images/illustrations/arm.png'),
  calendar: require('@/assets/images/illustrations/calendar.png'),
  clipboard: require('@/assets/images/illustrations/clipboard.png'),
  dumbbell: require('@/assets/images/illustrations/dumbbell.png'),
  stopwatch: require('@/assets/images/illustrations/stopwatch.png'),
  trophy: require('@/assets/images/illustrations/trophy.png'),
} satisfies Record<string, ImageSourcePropType>;
