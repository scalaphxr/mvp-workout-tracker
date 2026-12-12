ALTER TABLE "recipes" ADD COLUMN "manual_nutrition" jsonb;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_nutrition_source_check" CHECK ("recipes"."manual_nutrition" is null
    or ("recipes"."source" = 'user' and jsonb_typeof("recipes"."manual_nutrition") = 'object' and "recipes"."ingredients" = '[]'::jsonb));