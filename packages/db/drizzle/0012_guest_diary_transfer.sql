ALTER TABLE "diary_entries" ADD COLUMN "source_id" text;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "serving_unit" text DEFAULT 'g' NOT NULL;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "unknown_macros" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "diary_entries" AS entry SET "serving_unit" = food."serving_unit"
FROM "foods" AS food WHERE food."id" = entry."food_id" AND food."serving_unit" = 'ml';--> statement-breakpoint
CREATE UNIQUE INDEX "diary_entries_user_source_idx" ON "diary_entries" USING btree ("user_id","source_id");
