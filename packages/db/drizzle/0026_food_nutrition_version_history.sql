CREATE TABLE "food_nutrition_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nutrition_record" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "food_nutrition_history" ADD CONSTRAINT "food_nutrition_history_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_nutrition_history_food_idx" ON "food_nutrition_history" USING btree ("food_id");
