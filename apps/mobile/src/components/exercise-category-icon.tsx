import { categoryOfMuscles, type MuscleCategory } from '@mvp/domain';
import type { Exercise } from '@mvp/schemas';

import { useColorScheme } from '@/hooks/use-color-scheme';

import { AppIcon, type AppIconName } from './app-icon';

export type ExerciseCategory = MuscleCategory | 'cardio';

const glyphs = {
  chest: 'shirt',
  back: 'move-vertical',
  legs: 'footprints',
  shoulders: 'accessibility',
  arms: 'biceps-flexed',
  core: 'panels-top-left',
  cardio: 'heart-pulse',
} as const satisfies Record<ExerciseCategory, AppIconName>;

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
  return <AppIcon name={glyphs[category]} color={color} size={size} />;
}
