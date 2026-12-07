import { categoryOfMuscles, type MuscleCategory } from '@mvp/domain';
import type { Exercise } from '@mvp/schemas';
import Svg, { Path } from 'react-native-svg';

import { useColorScheme } from '@/hooks/use-color-scheme';

export type ExerciseCategory = MuscleCategory | 'cardio';

const torso = 'M9 3v2L5.5 6.3a3 3 0 0 0-2 2.5L3 13m12-10v2l3.5 1.3a3 3 0 0 1 2 2.5l.5 4.2M6.5 12.5c1.2 2.8 1.4 4.6.7 8.5h9.6c-.7-3.9-.5-5.7.7-8.5';

const artwork: Record<ExerciseCategory, { outline: string; accent: string }> = {
  chest: {
    outline: torso,
    accent: 'M6.3 8.5c2-1 4.3-.6 5.7 1.3 1.4-1.9 3.7-2.3 5.7-1.3l.6 3.5c-1.3 2-4.1 2.2-6.3.8-2.2 1.4-5 1.2-6.3-.8z',
  },
  back: {
    outline: 'M9 3.3v2L5.5 6.6A3 3 0 0 0 4 9.5c.3 2.9 2.5 5.5 4.2 7.5L9 21h6l.8-4c1.7-2 3.9-4.6 4.2-7.5a3 3 0 0 0-1.5-2.9L15 5.3v-2M12 6.5v12',
    accent: 'M6.8 9.1 10 10l.5 6L7 12.1zM17.2 9.1 14 10l-.5 6 3.5-3.9z',
  },
  legs: {
    outline: 'M6.8 3h10.4l1.5 4.2c.4 1.7-.3 4.4-1.1 6l.5 5 1.5 2.3-5.2.5-1.2-6 .1-5.5h-2.6l.1 5.5-1.2 6-5.2-.5 1.5-2.3.5-5C5.6 11.6 4.9 8.9 5.3 7.2zM6.5 14.2l3-.2m5 .2 3-.2',
    accent: 'M7.5 6.8c1-.7 2.2-.5 3 .3l-1.1 5c-.9.4-1.6-.4-1.8-1.3zm9 0c-1-.7-2.2-.5-3 .3l1.1 5c.9.4 1.6-.4 1.8-1.3z',
  },
  shoulders: {
    outline: torso,
    accent: 'M7.8 6.9c-2.5-.7-4.6.9-4.9 3.2-.2 1.3.4 2.4 1.3 3.2l3-2.3zm8.4 0c2.5-.7 4.6.9 4.9 3.2.2 1.3-.4 2.4-1.3 3.2l-3-2.3z',
  },
  arms: {
    outline: 'M3.3 16.3c.4-3 1.1-6.6 2.2-9.3l2.4-3.4 3.2.2 1.5 2.6-2 1.7-2-.6-.9 4.8c1.7-2.4 4.9-3.5 7.9-2.7 3.5.8 5.4 4.8 3.1 7.7-2.1 2.6-6.6 3.3-10.4 2.5-2.1-.5-3.8-1.6-5-3.5z',
    accent: 'M9.6 14.1c1.6-2.3 4.5-3.2 6.4-1.6 1.6 1.4 1.3 3.3-.7 4.3-2.2 1.1-4.3.5-5.7-.5z',
  },
  core: {
    outline: 'M8 3.5 5.5 7l.8 5.5L8 18.3l4 2.3 4-2.3 1.7-5.8.8-5.5L16 3.5',
    accent: 'M9.2 6.8h1.7v2.4H9.2zm3.9 0h1.7v2.4h-1.7zM9.2 11h1.7v2.4H9.2zm3.9 0h1.7v2.4h-1.7zM10 15.2h1v2.3l-1.3-.8zm4 0h-1v2.3l1.3-.8z',
  },
  cardio: {
    outline: 'M12 20.5C9.4 18.7 3 14.6 3 9.1 3 4.7 8.5 3.2 12 7c3.5-3.8 9-2.3 9 2.1 0 5.5-6.4 9.6-9 11.4z',
    accent: 'M5.2 12h3.5l1.8-3.4 2.4 6 1.6-2.6h4.2',
  },
};

const colors = {
  chest: { light: ['#9E3F29', '#F8E3DB'], dark: ['#FFA88E', '#45241C'] },
  back: { light: ['#275CA4', '#E0EDFF'], dark: ['#A4CAFF', '#1C3254'] },
  legs: { light: ['#865400', '#F8EDD0'], dark: ['#F6CB69', '#483512'] },
  shoulders: { light: ['#6F43A3', '#EFE5FA'], dark: ['#D7B3FF', '#39264D'] },
  arms: { light: ['#28653A', '#E1F2DF'], dark: ['#96DDA0', '#1D3D25'] },
  core: { light: ['#086A72', '#DDF3F1'], dark: ['#82DAD8', '#1A3B3B'] },
  cardio: { light: ['#AA305C', '#FBE2ED'], dark: ['#FF9BC3', '#4E2035'] },
} as const;

export function exerciseCategory(exercise: Pick<Exercise, 'kind' | 'primary_muscles'>): ExerciseCategory | null {
  return exercise.kind === 'cardio' ? 'cardio' : categoryOfMuscles(exercise.primary_muscles.slice(0, 1));
}

export function useExerciseCategoryColors() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (category: ExerciseCategory) => colors[category][scheme];
}

export function ExerciseCategoryIcon({ category, color, size }: {
  category: ExerciseCategory; color: string; size: number;
}) {
  const { outline, accent } = artwork[category];
  return (
    <Svg aria-hidden width={size} height={size} viewBox="0 0 24 24">
      <Path d={outline} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={accent} fill={category === 'cardio' ? 'none' : color} fillOpacity={0.28} stroke={color}
        strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
