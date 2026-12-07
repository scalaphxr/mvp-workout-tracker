ALTER TABLE "diary_entries" ADD COLUMN IF NOT EXISTS "nutrition_profile" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN IF NOT EXISTS "nutrition_record" jsonb;
