import { create } from 'zustand';

interface WorkoutExerciseFocus {
  /** The exercise of the workout picked in the search: its card scrolls into view. */
  id: string | null;
  set(id: string | null): void;
}

export const useWorkoutExerciseFocus = create<WorkoutExerciseFocus>((set) => ({
  id: null,
  set: (id) => set({ id }),
}));
