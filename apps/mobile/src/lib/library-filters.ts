import { countMuscleFilters, type ExerciseSort, isAvailable, searchExercises } from '@mvp/domain';
import type { Exercise, Level } from '@mvp/schemas';
import { create } from 'zustand';

import { useLocale } from '@/hooks/use-locale';
import { exerciseFrequencies } from '@/data/history';

import { useCatalog } from './catalog';
import { useGym } from './gym';
import { useLocal } from './local';
import { usePreferences } from './preferences';

interface LibraryFilters {
  query: string;
  /** Muscle codes. */
  muscles: string[];
  /** Equipment codes. */
  equipment: string[];
  level: Level | null;
  /** Hide exercises the main gym has no equipment for. */
  onlyMyGym: boolean;
  onlyFavorites: boolean;
  onlyCardio: boolean;
  sort: ExerciseSort | 'frequency';
  setQuery(query: string): void;
  setMuscles(codes: string[]): void;
  toggleCardio(): void;
  toggleMuscle(code: string): void;
  toggleEquipment(code: string): void;
  setLevel(level: Level | null): void;
  toggleOnlyMyGym(): void;
  toggleFavorites(): void;
  setSort(sort: LibraryFilters['sort']): void;
  reset(): void;
}

const toggle = (list: string[], code: string) =>
  list.includes(code) ? list.filter((item) => item !== code) : [...list, code];

/** Search and filters of the exercise library: shared by the list and the filter screen. */
export const useLibraryFilters = create<LibraryFilters>((set) => ({
  query: '',
  muscles: [],
  equipment: [],
  level: null,
  onlyMyGym: false,
  onlyFavorites: false,
  onlyCardio: false,
  sort: 'popularity',
  setQuery: (query) => set({ query }),
  setMuscles: (muscles) => set({ muscles, onlyCardio: false }),
  toggleCardio: () => set((state) => ({ onlyCardio: !state.onlyCardio, muscles: [] })),
  toggleMuscle: (code) => set((state) => ({ muscles: toggle(state.muscles, code), onlyCardio: false })),
  toggleEquipment: (code) => set((state) => ({ equipment: toggle(state.equipment, code) })),
  setLevel: (level) => set({ level }),
  toggleOnlyMyGym: () => set((state) => ({ onlyMyGym: !state.onlyMyGym })),
  toggleFavorites: () => set((state) => ({ onlyFavorites: !state.onlyFavorites })),
  setSort: (sort) => set({ sort }),
  reset: () => set({ muscles: [], equipment: [], level: null, onlyMyGym: false, onlyFavorites: false, onlyCardio: false, sort: 'popularity' }),
}));

/** How many restrictions are on. The search text and order are counted separately. */
export const activeFilterCount = (filters: LibraryFilters) =>
  countMuscleFilters(filters.muscles) + filters.equipment.length + Number(filters.level !== null) +
  Number(filters.onlyMyGym) + Number(filters.onlyFavorites) + Number(filters.onlyCardio);

/** The exercises the library shows for the current search and filters. */
export function useFoundExercises(enabled = true): Exercise[] {
  const { catalog } = useCatalog();
  const filters = useLibraryFilters();
  const locale = useLocale();
  const gym = useGym();
  const favorites = usePreferences((state) => state.favoriteExerciseIds);
  const byFrequency = enabled && filters.sort === 'frequency';
  const frequency = useLocal((ctx) => byFrequency ? exerciseFrequencies(ctx) : null, [byFrequency]);

  if (!enabled) return [];
  const eligible = catalog.exercises.filter((exercise) =>
    (!filters.onlyCardio || exercise.kind === 'cardio') &&
    (!filters.onlyFavorites || favorites.includes(exercise.id)) &&
    (!filters.onlyMyGym || !gym || isAvailable(exercise, gym.equipment)),
  );
  const found = searchExercises(eligible, { ...filters, sort: filters.sort === 'alphabet' ? 'alphabet' : 'popularity' }, locale);
  if (frequency) found.sort((a, b) => (frequency.get(b.id) ?? 0) - (frequency.get(a.id) ?? 0));
  return found;
}
