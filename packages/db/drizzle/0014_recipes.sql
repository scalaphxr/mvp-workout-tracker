CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"name" text NOT NULL,
	"servings" numeric NOT NULL,
	"finished_weight" numeric,
	"instructions" text,
	"ingredients" jsonb NOT NULL,
	"source" text NOT NULL,
	"external_id" text,
	CONSTRAINT "recipes_source_check" CHECK (("recipes"."source" = 'user' and "recipes"."owner_id" is not null and "recipes"."external_id" is null)
    or ("recipes"."source" = 'usda_fndds' and "recipes"."owner_id" is null and "recipes"."external_id" is not null)),
	CONSTRAINT "recipes_servings_check" CHECK ("recipes"."servings" > 0 and "recipes"."servings" <= 10000 and
    ("recipes"."finished_weight" is null or ("recipes"."finished_weight" > 0 and "recipes"."finished_weight" <= 10000)))
);
--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "partial_macros" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recipes_source_external_idx" ON "recipes" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "recipes_owner_idx" ON "recipes" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "recipes_name_trgm_idx" ON "recipes" USING gin (replace(lower("name"), 'ё', 'е') gin_trgm_ops);