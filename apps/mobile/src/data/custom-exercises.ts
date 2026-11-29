import { custom_exercises } from '@mvp/db/sqlite';
import { asCustomExercise, CustomExerciseRowSchema, type CustomExerciseDefinition } from '@mvp/schemas';

import { type DataContext, fresh } from './context';

export function listCustomExercises(ctx: DataContext) {
  return ctx.db.select().from(custom_exercises).all()
    .filter((row) => row.deleted_at === null)
    .map(({ id, definition }) => asCustomExercise(id, definition));
}

export function createCustomExercise(ctx: DataContext, definition: CustomExerciseDefinition) {
  const row = CustomExerciseRowSchema.parse({ ...fresh(ctx), definition });
  ctx.db.insert(custom_exercises).values(row).run();
  return row;
}
