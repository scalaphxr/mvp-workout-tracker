CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "diary_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"meal_type" text NOT NULL,
	"food_id" uuid,
	"food_name_snapshot" text NOT NULL,
	"per_100_snapshot" jsonb NOT NULL,
	"grams" numeric NOT NULL,
	"kcal" numeric NOT NULL,
	"protein" numeric NOT NULL,
	"fat" numeric NOT NULL,
	"carbs" numeric NOT NULL,
	"fiber" numeric,
	"sugar" numeric,
	"saturated_fat" numeric,
	"sodium_mg" numeric,
	"micronutrients_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "diary_entries_values_check" CHECK ("diary_entries"."grams" > 0 and "diary_entries"."grams" <= 10000
    and "diary_entries"."meal_type" in ('breakfast', 'lunch', 'dinner', 'snack'))
);
--> statement-breakpoint
CREATE TABLE "food_servings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"label" text NOT NULL,
	"grams" numeric NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "food_servings_grams_check" CHECK ("food_servings"."grams" > 0 and "food_servings"."grams" <= 10000)
);
--> statement-breakpoint
CREATE TABLE "foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"source_key" text,
	"barcode" text,
	"name" text NOT NULL,
	"brand" text,
	"source" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"serving_unit" text DEFAULT 'g' NOT NULL,
	"kcal" numeric NOT NULL,
	"protein" numeric NOT NULL,
	"fat" numeric NOT NULL,
	"carbs" numeric NOT NULL,
	"fiber" numeric,
	"sugar" numeric,
	"saturated_fat" numeric,
	"sodium_mg" numeric,
	"micronutrients" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "foods_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "foods_amounts_check" CHECK ("foods"."kcal" between 0 and 900 and "foods"."protein" >= 0 and "foods"."fat" >= 0
    and "foods"."carbs" >= 0 and "foods"."protein" + "foods"."fat" + "foods"."carbs" <= 105),
	CONSTRAINT "foods_source_check" CHECK ("foods"."source" in ('usda', 'off', 'user') and "foods"."serving_unit" in ('g', 'ml'))
);
--> statement-breakpoint
CREATE TABLE "nutrition_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kcal_target" numeric NOT NULL,
	"protein_g" numeric NOT NULL,
	"fat_g" numeric NOT NULL,
	"carbs_g" numeric NOT NULL,
	"training_day_kcal_delta" numeric,
	"training_day_carbs_delta" numeric,
	"micro_targets" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "nutrition_goals_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "nutrition_goals_values_check" CHECK ("nutrition_goals"."kcal_target" > 0 and "nutrition_goals"."protein_g" >= 0
    and "nutrition_goals"."fat_g" >= 0 and "nutrition_goals"."carbs_g" >= 0 and coalesce("nutrition_goals"."training_day_kcal_delta", 0) >= 0
    and coalesce("nutrition_goals"."training_day_carbs_delta", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_servings" ADD CONSTRAINT "food_servings_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_goals" ADD CONSTRAINT "nutrition_goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diary_entries_user_date_idx" ON "diary_entries" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "diary_entries_user_food_idx" ON "diary_entries" USING btree ("user_id","food_id");--> statement-breakpoint
CREATE UNIQUE INDEX "food_servings_food_label_idx" ON "food_servings" USING btree ("food_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "food_servings_default_idx" ON "food_servings" USING btree ("food_id") WHERE "food_servings"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "foods_barcode_idx" ON "foods" USING btree ("barcode");--> statement-breakpoint
CREATE INDEX "foods_owner_idx" ON "foods" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "foods_name_brand_trgm_idx" ON "foods" USING gin (lower("name") gin_trgm_ops,lower("brand") gin_trgm_ops);
