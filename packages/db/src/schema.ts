import type { CatalogAttributes, CustomExerciseDefinition, DailyNutrientKey, FoodAmounts, Micronutrients, NutritionRecord,
  OptionalFoodNutrient, RecipeIngredient, ServingConversion } from '@mvp/schemas';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
const amount = (name: string) => numeric(name, { mode: 'number' });

export const foods = pgTable('foods', {
  id: uuid('id').primaryKey().defaultRandom(),
  owner_id: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
  source_key: text('source_key').unique(),
  provider_id: text('provider_id'),
  provider_revision: bigint('provider_revision', { mode: 'number' }).notNull().default(0),
  quality: integer('quality').notNull().default(0),
  import_digest: text('import_digest'),
  barcode: text('barcode'),
  barcode_raw: text('barcode_raw'),
  gtin_key: text('gtin_key').generatedAlwaysAs(sql`catalog_gtin_key("barcode")`),
  name: text('name').notNull(),
  name_ru: text('name_ru'),
  name_en: text('name_en'),
  aliases: text('aliases').notNull().default(''),
  brand: text('brand'),
  source: text('source', { enum: ['usda', 'off', 'user', 'recipe', 'label'] }).notNull(),
  verified: boolean('verified').notNull().default(false),
  catalog_hidden: boolean('catalog_hidden').notNull().default(false),
  serving_unit: text('serving_unit', { enum: ['g', 'ml', 'portion'] }).notNull().default('g'),
  package_quantity: amount('package_quantity'),
  kcal: amount('kcal'),
  protein: amount('protein'),
  fat: amount('fat'),
  carbs: amount('carbs'),
  fiber: amount('fiber'),
  sugar: amount('sugar'),
  saturated_fat: amount('saturated_fat'),
  sodium_mg: amount('sodium_mg'),
  micronutrients: jsonb('micronutrients').$type<Micronutrients>().notNull().default({}),
  nutrition_record: jsonb('nutrition_record').$type<NutritionRecord>(),
  catalog_attributes: jsonb('catalog_attributes').$type<CatalogAttributes>(),
  created_at: timestamptz('created_at').notNull().defaultNow(),
  updated_at: timestamptz('updated_at').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('foods_provider_barcode_idx').on(t.source, t.barcode).where(sql`${t.source} <> 'user' and ${t.barcode} is not null`),
  uniqueIndex('foods_owner_barcode_idx').on(t.owner_id, t.barcode).where(sql`${t.source} = 'user' and ${t.barcode} is not null`),
  index('foods_lookup_barcode_idx').on(t.barcode),
  index('foods_gtin_key_idx').on(t.gtin_key),
  index('foods_owner_idx').on(t.owner_id),
  index('foods_search_name_trgm_idx').using('gin',
    sql`replace(lower((${t.name} || ' ' || coalesce(${t.name_ru}, '') || ' ' || coalesce(${t.name_en}, '') || ' ' || ${t.aliases}) collate "und-x-icu"), 'ё', 'е') gin_trgm_ops`),
  index('foods_search_brand_trgm_idx').using('gin', sql`replace(lower(coalesce(${t.brand}, '') collate "und-x-icu"), 'ё', 'е') gin_trgm_ops`),
  index('foods_search_name_translit_idx').using('gin',
    sql`catalog_search_trigrams(replace(lower((${t.name} || ' ' || coalesce(${t.name_ru}, '') || ' ' || coalesce(${t.name_en}, '') || ' ' || ${t.aliases}) collate "und-x-icu"), 'ё', 'е')) gin_trgm_ops`),
  index('foods_search_brand_translit_idx').using('gin',
    sql`catalog_search_trigrams(replace(lower(coalesce(${t.brand}, '') collate "und-x-icu"), 'ё', 'е')) gin_trgm_ops`),
  index('foods_browse_idx').on(
    sql`(case when ${t.source} = 'user' then 1 else 0 end * 10000 -
      (case when ${t.verified} then 1000 else 0 end) - ${t.quality})`,
    sql`replace(lower(${t.name} collate "und-x-icu"), 'ё', 'е')`, t.id,
  ),
  index('foods_search_name_prefix_idx').on(
    sql`left(replace(lower((${t.name} || ' ' || coalesce(${t.name_ru}, '') || ' ' || coalesce(${t.name_en}, '') || ' ' || ${t.aliases}) collate "und-x-icu"), 'ё', 'е'), 2) text_pattern_ops`,
  ),
  index('foods_search_brand_prefix_idx').on(
    sql`left(replace(lower(coalesce(${t.brand}, '') collate "und-x-icu"), 'ё', 'е'), 2) text_pattern_ops`,
  ),
  check('foods_amounts_check', sql`${t.kcal} >= 0 and ${t.protein} >= 0 and ${t.fat} >= 0 and ${t.carbs} >= 0
    and coalesce(${t.kcal}, 0) <= case ${t.serving_unit} when 'g' then 900 when 'ml' then 1350 else 10000 end
    and coalesce(${t.protein}, 0) + coalesce(${t.fat}, 0) + coalesce(${t.carbs}, 0) <=
      case ${t.serving_unit} when 'g' then 105 when 'ml' then 150 else 2000 end`),
  check('foods_source_check', sql`${t.source} in ('usda', 'off', 'user', 'recipe', 'label') and ${t.serving_unit} in ('g', 'ml', 'portion')`),
  check('foods_package_quantity_check', sql`${t.package_quantity} is null or
    (${t.serving_unit} in ('g', 'ml') and ${t.package_quantity} > 0 and ${t.package_quantity} <= 10000)`),
]);

export const foodMerges = pgTable('food_merges', {
  alias_id: uuid('alias_id').primaryKey().references(() => foods.id, { onDelete: 'restrict' }),
  canonical_id: uuid('canonical_id').notNull().references(() => foods.id, { onDelete: 'restrict' }),
  gtin_key: text('gtin_key').notNull(),
  evidence_url: text('evidence_url').notNull(),
  reason: text('reason').notNull(),
  reviewed_at: timestamptz('reviewed_at').notNull().defaultNow(),
}, (t) => [index('food_merges_canonical_idx').on(t.canonical_id),
  check('food_merges_distinct_check', sql`${t.alias_id} <> ${t.canonical_id}`)]);

export const foodImportRuns = pgTable('food_import_runs', {
  id: text('id').primaryKey(),
  consumed: integer('consumed').notNull(),
  report: jsonb('report').notNull(),
  finished: boolean('finished').notNull().default(false),
});

export const foodNutritionHistory = pgTable('food_nutrition_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  food_id: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'cascade' }),
  archived_at: timestamptz('archived_at').notNull().defaultNow(),
  nutrition_record: jsonb('nutrition_record').$type<NutritionRecord>().notNull(),
}, (t) => [index('food_nutrition_history_food_idx').on(t.food_id)]);

export const foodMarketEvidence = pgTable('food_market_evidence', {
  barcode: text('barcode').notNull(),
  country: text('country').notNull(),
  source: text('source', { enum: ['off_country', 'open_prices', 'retailer_product_page'] }).notNull(),
  snapshot: text('snapshot').notNull(),
}, (t) => [
  primaryKey({ columns: [t.barcode, t.country, t.source, t.snapshot] }),
  index('food_market_evidence_country_idx').on(t.country),
]);

export const foodServings = pgTable('food_servings', {
  id: uuid('id').primaryKey().defaultRandom(),
  food_id: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  grams: amount('grams').notNull(),
  conversion: jsonb('conversion').$type<ServingConversion>(),
  is_default: boolean('is_default').notNull().default(false),
}, (t) => [
  uniqueIndex('food_servings_food_label_idx').on(t.food_id, t.label),
  uniqueIndex('food_servings_default_idx').on(t.food_id).where(sql`${t.is_default}`),
  check('food_servings_grams_check', sql`${t.grams} > 0 and ${t.grams} <= 10000`),
]);

export const recipes = pgTable('recipes', {
  id: uuid('id').primaryKey().defaultRandom(),
  owner_id: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  servings: amount('servings').notNull(),
  finished_weight: amount('finished_weight'),
  instructions: text('instructions'),
  ingredients: jsonb('ingredients').$type<RecipeIngredient[]>().notNull(),
  manual_nutrition: jsonb('manual_nutrition').$type<FoodAmounts>(),
  source: text('source', { enum: ['user', 'usda_fndds'] }).notNull(),
  external_id: text('external_id'),
}, (t) => [
  uniqueIndex('recipes_source_external_idx').on(t.source, t.external_id),
  index('recipes_owner_idx').on(t.owner_id),
  index('recipes_name_trgm_idx').using('gin', sql`replace(lower(${t.name}), 'ё', 'е') gin_trgm_ops`),
  check('recipes_source_check', sql`(${t.source} = 'user' and ${t.owner_id} is not null and ${t.external_id} is null)
    or (${t.source} = 'usda_fndds' and ${t.owner_id} is null and ${t.external_id} is not null)`),
  check('recipes_nutrition_source_check', sql`${t.manual_nutrition} is null
    or (${t.source} = 'user' and jsonb_typeof(${t.manual_nutrition}) = 'object' and ${t.ingredients} = '[]'::jsonb)`),
  check('recipes_servings_check', sql`${t.servings} > 0 and ${t.servings} <= 10000 and
    (${t.finished_weight} is null or (${t.finished_weight} > 0 and ${t.finished_weight} <= 10000))`),
]);

export const diaryEntries = pgTable('diary_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  user_id: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  meal_type: text('meal_type', { enum: ['breakfast', 'lunch', 'dinner', 'snack'] }).notNull(),
  food_id: uuid('food_id').references(() => foods.id, { onDelete: 'set null' }),
  food_name_snapshot: text('food_name_snapshot').notNull(),
  source_id: text('source_id'),
  serving_unit: text('serving_unit', { enum: ['g', 'ml', 'portion'] }).notNull().default('g'),
  nutrition_profile: text('nutrition_profile', { enum: ['as_sold', 'as_prepared'] }),
  serving_snapshot: jsonb('serving_snapshot').$type<{ option: string; quantity: number; label: string; conversion: ServingConversion }>(),
  unknown_macros: jsonb('unknown_macros').$type<('kcal' | 'protein' | 'fat' | 'carbs')[]>().notNull().default([]),
  partial_macros: jsonb('partial_macros').$type<('kcal' | 'protein' | 'fat' | 'carbs')[]>().notNull().default([]),
  partial_nutrients: jsonb('partial_nutrients').$type<OptionalFoodNutrient[]>().notNull().default([]),
  per_100_snapshot: jsonb('per_100_snapshot').$type<FoodAmounts>().notNull(),
  grams: amount('grams').notNull(),
  kcal: amount('kcal').notNull(),
  protein: amount('protein').notNull(),
  fat: amount('fat').notNull(),
  carbs: amount('carbs').notNull(),
  fiber: amount('fiber'),
  sugar: amount('sugar'),
  saturated_fat: amount('saturated_fat'),
  sodium_mg: amount('sodium_mg'),
  micronutrients_snapshot: jsonb('micronutrients_snapshot').$type<Micronutrients>().notNull(),
  created_at: timestamptz('created_at').notNull().defaultNow(),
  deleted_at: timestamptz('deleted_at'),
}, (t) => [
  index('diary_entries_user_date_idx').on(t.user_id, t.date),
  index('diary_entries_user_food_idx').on(t.user_id, t.food_id),
  uniqueIndex('diary_entries_user_source_idx').on(t.user_id, t.source_id),
  check('diary_entries_values_check', sql`${t.grams} > 0 and ${t.grams} <= 10000
    and ${t.meal_type} in ('breakfast', 'lunch', 'dinner', 'snack')`),
]);

export const nutritionGoals = pgTable('nutrition_goals', {
  id: uuid('id').primaryKey().defaultRandom(),
  user_id: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  kcal_target: amount('kcal_target').notNull(),
  protein_g: amount('protein_g').notNull(),
  fat_g: amount('fat_g').notNull(),
  carbs_g: amount('carbs_g').notNull(),
  training_day_kcal_delta: amount('training_day_kcal_delta'),
  training_day_carbs_delta: amount('training_day_carbs_delta'),
  micro_targets: jsonb('micro_targets').$type<Partial<Record<DailyNutrientKey, number>>>().notNull().default({}),
}, (t) => [
  check('nutrition_goals_values_check', sql`${t.kcal_target} > 0 and ${t.protein_g} >= 0
    and ${t.fat_g} >= 0 and ${t.carbs_g} >= 0 and coalesce(${t.training_day_kcal_delta}, 0) >= 0
    and coalesce(${t.training_day_carbs_delta}, 0) >= 0`),
]);

/** Fields shared by every table with user data (spec, section 7). Ids are UUID v7. */
const common = {
  id: uuid('id').primaryKey(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  deletedAt: timestamptz('deleted_at'),
};

export const users = pgTable('users', {
  ...common,
  email: text('email').unique(),
  appleSub: text('apple_sub').unique(),
  googleSub: text('google_sub').unique(),
  displayName: text('display_name'),
  locale: text('locale', { enum: ['ru', 'en'] }).notNull().default('en'),
  aiEnabled: boolean('ai_enabled').notNull().default(false),
  units: text('units', { enum: ['kg', 'lb'] }).notNull().default('kg'),
  defaultRestSec: integer('default_rest_sec').notNull().default(120),
  // No foreign key yet: `programs` arrives with stage 2.
  activeProgramId: uuid('active_program_id'),
});

/** One-time login codes sent by email. Only an HMAC of the code is stored. */
export const emailCodes = pgTable(
  'email_codes',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamptz('expires_at').notNull(),
    consumedAt: timestamptz('consumed_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('email_codes_email_created_at_idx').on(t.email, t.createdAt)],
);

/**
 * Refresh tokens with rotation. Every rotation keeps the `familyId`, so reuse
 * of an already rotated token revokes the whole family.
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamptz('expires_at').notNull(),
    revokedAt: timestamptz('revoked_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('refresh_tokens_family_id_idx').on(t.familyId)],
);

export type UserRow = typeof users.$inferSelect;

// --- Reference data (spec, section 7 "Справочники") ---
// Loaded by the admin import from the seed files of `packages/content`.

export const equipment = pgTable('equipment', {
  id: uuid('id').primaryKey(),
  code: text('code').notNull().unique(),
  nameRu: text('name_ru').notNull(),
  nameEn: text('name_en').notNull(),
  category: text('category').notNull(),
  /** `null` for equipment that carries no load (a bench, a rack). */
  defaultIncrementKg: doublePrecision('default_increment_kg'),
  defaultIncrementLb: doublePrecision('default_increment_lb'),
});

export const muscles = pgTable('muscles', {
  id: uuid('id').primaryKey(),
  code: text('code').notNull().unique(),
  nameRu: text('name_ru').notNull(),
  nameEn: text('name_en').notNull(),
  /** Region of the body map and the view (front/back/both) it is drawn on. */
  svgRegion: text('svg_region').notNull(),
  svgSide: text('svg_side', { enum: ['front', 'back', 'both'] }).notNull(),
});

export const exercises = pgTable('exercises', {
  ...common,
  slug: text('slug').notNull().unique(),
  /** `null` – an exercise of the catalog, otherwise a user's own exercise. */
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  syncSeq: bigint('sync_seq', { mode: 'number' }).notNull().default(sql`0`),
  customDefinition: jsonb('custom_definition').$type<CustomExerciseDefinition>(),
  kind: text('kind').notNull(),
  tracking: text('tracking').notNull(),
  movementPattern: text('movement_pattern').notNull(),
  mechanics: text('mechanics').notNull(),
  level: text('level').notNull(),
  isUnilateral: boolean('is_unilateral').notNull().default(false),
}, (t) => [index('exercises_owner_sync_idx').on(t.ownerId, t.syncSeq)]);

const exerciseId = () =>
  uuid('exercise_id')
    .notNull()
    .references(() => exercises.id, { onDelete: 'cascade' });

export const exerciseTranslations = pgTable(
  'exercise_translations',
  {
    exerciseId: exerciseId(),
    locale: text('locale', { enum: ['ru', 'en'] }).notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    techniqueSteps: jsonb('technique_steps').$type<string[]>().notNull(),
    commonMistakes: jsonb('common_mistakes').$type<string[]>().notNull(),
    warnings: jsonb('warnings').$type<string[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.locale] })],
);

export const exerciseMuscles = pgTable(
  'exercise_muscles',
  {
    exerciseId: exerciseId(),
    muscleId: uuid('muscle_id')
      .notNull()
      .references(() => muscles.id),
    role: text('role', { enum: ['primary', 'secondary'] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.muscleId] })],
);

/** An exercise needs every piece of equipment listed for it. */
export const exerciseEquipment = pgTable(
  'exercise_equipment',
  {
    exerciseId: exerciseId(),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipment.id),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.equipmentId] })],
);

export const exerciseMedia = pgTable(
  'exercise_media',
  {
    exerciseId: exerciseId(),
    provider: text('provider', { enum: ['youtube'] }).notNull(),
    videoId: text('video_id').notNull(),
    startSec: integer('start_sec').notNull().default(0),
    lang: text('lang', { enum: ['ru', 'en'] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.provider, t.videoId] })],
);

/** Hand-made links for replacements: weight of the alternative = weight × `weightRatio`. */
export const exerciseAlternatives = pgTable(
  'exercise_alternatives',
  {
    exerciseId: exerciseId(),
    altExerciseId: uuid('alt_exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    weightRatio: doublePrecision('weight_ratio'),
    priority: integer('priority').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.altExerciseId] })],
);

/** Other names of an exercise, for search and import from text. */
export const exerciseAliases = pgTable(
  'exercise_aliases',
  {
    exerciseId: exerciseId(),
    locale: text('locale', { enum: ['ru', 'en'] }).notNull(),
    alias: text('alias').notNull(),
  },
  (t) => [primaryKey({ columns: [t.exerciseId, t.locale, t.alias] })],
);

/**
 * Every import that changed the catalog. `snapshot` is the whole catalog exactly as clients
 * receive it; the tables above hold the same data in relational form.
 */
export const catalogVersions = pgTable('catalog_versions', {
  version: integer('version').primaryKey(),
  contentHash: text('content_hash').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

// --- User data (spec, section 7): created on the phone, arrives here through sync ---

/** A trainer and a client. The trainer's cabinet comes later; access checks use it already. */
export const coachClients = pgTable('coach_clients', {
  ...common,
  coachId: uuid('coach_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['invited', 'active', 'ended'] }).notNull(),
});

/** Numbers every write of a synced row; a phone pulls what is above the number it has seen. */
export const syncSequence = pgSequence('sync_seq');

/**
 * Fields of every synced table. The owner is stored on each row, children included, so
 * that access checks and sync pull need no joins.
 */
const synced = (ownerColumn: 'user_id' | 'owner_id') => ({
  ...common,
  ownerId: uuid(ownerColumn)
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  syncSeq: bigint('sync_seq', { mode: 'number' })
    .notNull()
    .default(sql`nextval('sync_seq')`),
});

export const gymProfiles = pgTable(
  'gym_profiles',
  {
    ...synced('user_id'),
    name: text('name').notNull(),
    locationType: text('location_type', {
      enum: ['gym', 'home', 'home_no_equipment', 'outdoor'],
    }).notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [index('gym_profiles_sync_idx').on(t.ownerId, t.syncSeq)],
);

export const gymEquipment = pgTable(
  'gym_equipment',
  {
    ...synced('owner_id'),
    gymProfileId: uuid('gym_profile_id')
      .notNull()
      .references(() => gymProfiles.id, { onDelete: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => equipment.id),
    /** The weight step in this gym; `null` – the default of the equipment. */
    incrementKg: doublePrecision('increment_kg'),
  },
  (t) => [index('gym_equipment_sync_idx').on(t.ownerId, t.syncSeq)],
);

export const programs = pgTable(
  'programs',
  {
    ...synced('owner_id'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    goal: text('goal', {
      enum: ['mass', 'strength', 'cut', 'maintenance', 'endurance', 'fitness'],
    }),
    level: text('level', { enum: ['beginner', 'intermediate', 'advanced'] }),
    daysPerWeek: integer('days_per_week'),
    visibility: text('visibility', { enum: ['private', 'code', 'public'] })
      .notNull()
      .default('private'),
    // Not a foreign key: the copy outlives the original.
    forkedFromId: uuid('forked_from_id'),
    /** The trainer who assigned the program; such a program gets no auto-progression. */
    assignedById: uuid('assigned_by_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [index('programs_sync_idx').on(t.ownerId, t.syncSeq)],
);

export const programDays = pgTable(
  'program_days',
  {
    ...synced('owner_id'),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    kind: text('kind', { enum: ['regular', 'every_session'] }).notNull(),
  },
  (t) => [
    index('program_days_program_id_idx').on(t.programId),
    index('program_days_sync_idx').on(t.ownerId, t.syncSeq),
  ],
);

export const programItems = pgTable(
  'program_items',
  {
    ...synced('owner_id'),
    programDayId: uuid('program_day_id')
      .notNull()
      .references(() => programDays.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercises.id),
    sets: integer('sets').notNull(),
    // The range is two numbers, never a string.
    repMin: integer('rep_min').notNull(),
    repMax: integer('rep_max').notNull(),
    restSec: integer('rest_sec').notNull(),
    targetRir: integer('target_rir'),
    supersetGroup: integer('superset_group'),
    incrementKg: doublePrecision('increment_kg'),
    notes: text('notes').notNull().default(''),
  },
  (t) => [
    index('program_items_program_day_id_idx').on(t.programDayId),
    index('program_items_sync_idx').on(t.ownerId, t.syncSeq),
  ],
);

/** Where the user is in a program: the next day of the round and the number of the round. */
export const programState = pgTable(
  'program_state',
  {
    ...synced('user_id'),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    nextDayPosition: integer('next_day_position').notNull(),
    cycleNumber: integer('cycle_number').notNull(),
    deloadCycle: integer('deload_cycle'),
  },
  (t) => [index('program_state_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** The plan of a program item for the next workout and why it is what it is. */
export const progressionState = pgTable(
  'progression_state',
  {
    ...synced('user_id'),
    programItemId: uuid('program_item_id')
      .notNull()
      .references(() => programItems.id, { onDelete: 'cascade' }),
    nextWeightKg: doublePrecision('next_weight_kg'),
    nextTargetReps: integer('next_target_reps').notNull(),
    failStreak: integer('fail_streak').notNull().default(0),
    reasonCode: text('reason_code').notNull(),
    reasonParams: jsonb('reason_params').$type<Record<string, number>>().notNull(),
  },
  (t) => [index('progression_state_sync_idx').on(t.ownerId, t.syncSeq)],
);

export const sessions = pgTable(
  'sessions',
  {
    ...synced('user_id'),
    // Both are null for a workout without a program.
    programId: uuid('program_id').references(() => programs.id, { onDelete: 'cascade' }),
    programDayId: uuid('program_day_id').references(() => programDays.id, { onDelete: 'cascade' }),
    cycleNumber: integer('cycle_number').notNull(),
    status: text('status', { enum: ['active', 'finished', 'abandoned'] }).notNull(),
    startedAt: timestamptz('started_at').notNull(),
    finishedAt: timestamptz('finished_at'),
    wellbeing: integer('wellbeing'),
    notes: text('notes').notNull().default(''),
  },
  (t) => [index('sessions_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** An exercise of a workout; `substitutedFromId` records a replacement made for that workout. */
export const sessionExercises = pgTable(
  'session_exercises',
  {
    ...synced('owner_id'),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    // Not a foreign key: the workout outlives the item of the program.
    programItemId: uuid('program_item_id'),
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercises.id),
    substitutedFromId: uuid('substituted_from_id').references(() => exercises.id),
    plannedSets: integer('planned_sets'),
  },
  (t) => [index('session_exercises_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** Historical evidence captured by the workout completion writer. */
export const sessionPositionOutcomes = pgTable(
  'session_position_outcomes',
  {
    ...synced('owner_id'),
    sessionId: uuid('session_id').notNull().references(() => sessions.id, { onDelete: 'cascade' }),
    // Historical identity, not an FK to the mutable program or exercise catalog.
    programItemId: uuid('program_item_id').notNull(),
    outcome: text('outcome', { enum: ['performed', 'removed', 'skipped', 'unknown', 'replaced'] }).notNull(),
    replacementExerciseId: uuid('replacement_exercise_id'),
    slotRevision: text('slot_revision'),
  },
  (t) => [
    uniqueIndex('session_position_outcomes_position_idx').on(t.sessionId, t.programItemId),
    index('session_position_outcomes_sync_idx').on(t.ownerId, t.syncSeq),
    check('session_position_outcomes_kind_check', sql`${t.outcome} in ('performed', 'removed', 'skipped', 'unknown', 'replaced')
      and (${t.outcome} = 'replaced') = (${t.replacementExerciseId} is not null)`),
  ],
);

/** One set. Sets are only added and softly deleted. */
export const setLogs = pgTable(
  'set_logs',
  {
    ...synced('owner_id'),
    sessionExerciseId: uuid('session_exercise_id')
      .notNull()
      .references(() => sessionExercises.id, { onDelete: 'cascade' }),
    setNumber: integer('set_number').notNull(),
    isWarmup: boolean('is_warmup').notNull().default(false),
    plannedWeightKg: doublePrecision('planned_weight_kg'),
    plannedRepMin: integer('planned_rep_min'),
    plannedRepMax: integer('planned_rep_max'),
    weightKg: doublePrecision('weight_kg'),
    reps: integer('reps'),
    rir: integer('rir'),
    durationSec: integer('duration_sec'),
    distanceM: doublePrecision('distance_m'),
    speedKmh: doublePrecision('speed_kmh'),
    inclinePct: doublePrecision('incline_pct'),
    resistanceLevel: doublePrecision('resistance_level'),
    avgHr: integer('avg_hr'),
    calories: integer('calories'),
    completedAt: timestamptz('completed_at').notNull(),
  },
  (t) => [index('set_logs_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** A morning weight, one row per entry; the phone keeps one per calendar day. */
export const bodyLogs = pgTable(
  'body_logs',
  {
    ...synced('user_id'),
    date: date('date', { mode: 'string' }).notNull(),
    weightKg: doublePrecision('weight_kg').notNull(),
    measuredAt: timestamptz('measured_at').notNull(),
  },
  (t) => [index('body_logs_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** The user's own presets of the interval timer. */
export const intervalPresets = pgTable(
  'interval_presets',
  {
    ...synced('user_id'),
    title: text('title').notNull(),
    workSec: integer('work_sec').notNull(),
    restSec: integer('rest_sec').notNull(),
    rounds: integer('rounds').notNull(),
    cycles: integer('cycles').notNull(),
    cycleRestSec: integer('cycle_rest_sec').notNull(),
  },
  (t) => [index('interval_presets_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** Free records of any activity outside the program. */
export const activityLogs = pgTable(
  'activity_logs',
  {
    ...synced('user_id'),
    activityType: text('activity_type').notNull(),
    startedAt: timestamptz('started_at').notNull(),
    durationSec: integer('duration_sec').notNull(),
    intensity: integer('intensity'),
    distanceM: doublePrecision('distance_m'),
    avgHr: integer('avg_hr'),
    calories: integer('calories'),
    notes: text('notes').notNull().default(''),
  },
  (t) => [index('activity_logs_sync_idx').on(t.ownerId, t.syncSeq)],
);

/** Codes a program is shared by. The code is stored without the dash. */
export const programShares = pgTable(
  'program_shares',
  {
    code: text('code').primaryKey(),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamptz('expires_at'),
    revokedAt: timestamptz('revoked_at'),
    usesCount: integer('uses_count').notNull().default(0),
    maxUses: integer('max_uses'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('program_shares_program_id_idx').on(t.programId)],
);

/** Every attempt to enter a code: what the limits against guessing count. */
export const shareCodeAttempts = pgTable(
  'share_code_attempts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ip: text('ip').notNull(),
    succeeded: boolean('succeeded').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('share_code_attempts_user_id_idx').on(t.userId, t.createdAt),
    index('share_code_attempts_ip_idx').on(t.ip, t.createdAt),
  ],
);
/** Messages from the support form of the app, with what helps to answer them. */
export const supportMessages = pgTable(
  'support_messages',
  {
    id: uuid('id').primaryKey(),
    /** `null` – sent by a guest. The message goes with the account when it is deleted. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    email: text('email'),
    message: text('message').notNull(),
    appVersion: text('app_version').notNull(),
    device: text('device').notNull(),
    lastSyncAt: timestamptz('last_sync_at'),
    locale: text('locale', { enum: ['ru', 'en'] }).notNull(),
    ip: text('ip').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [index('support_messages_ip_idx').on(t.ip, t.createdAt)],
);
