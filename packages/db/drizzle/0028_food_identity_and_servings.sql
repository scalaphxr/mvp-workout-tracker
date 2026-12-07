CREATE FUNCTION catalog_gtin_key(code text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN code ~ '^(?:[0-9]{8}|[0-9]{12,14})$' AND code !~ '^0+$' THEN
    CASE WHEN (SELECT sum(substr(code, i, 1)::int *
      CASE WHEN (length(code) - i) % 2 = 1 THEN 3 ELSE 1 END)
      FROM generate_series(1, length(code)) AS digits(i)) % 10 = 0 THEN lpad(code, 14, '0') END
  END
$$;
--> statement-breakpoint
CREATE TABLE "food_merges" (
	"alias_id" uuid PRIMARY KEY NOT NULL,
	"canonical_id" uuid NOT NULL,
	"gtin_key" text NOT NULL,
	"evidence_url" text NOT NULL,
	"reason" text NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_merges_distinct_check" CHECK ("food_merges"."alias_id" <> "food_merges"."canonical_id")
);
--> statement-breakpoint
ALTER TABLE "foods" DROP CONSTRAINT "foods_source_check";--> statement-breakpoint
ALTER TABLE "diary_entries" ADD COLUMN "serving_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "food_servings" ADD COLUMN "conversion" jsonb;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "barcode_raw" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "gtin_key" text GENERATED ALWAYS AS (catalog_gtin_key("barcode")) STORED;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "catalog_attributes" jsonb;--> statement-breakpoint
ALTER TABLE "food_merges" ADD CONSTRAINT "food_merges_alias_id_foods_id_fk" FOREIGN KEY ("alias_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_merges" ADD CONSTRAINT "food_merges_canonical_id_foods_id_fk" FOREIGN KEY ("canonical_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_merges_canonical_idx" ON "food_merges" USING btree ("canonical_id");--> statement-breakpoint
CREATE INDEX "foods_gtin_key_idx" ON "foods" USING btree ("gtin_key");--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_source_check" CHECK ("foods"."source" in ('usda', 'off', 'user', 'recipe', 'label') and "foods"."serving_unit" in ('g', 'ml', 'portion'));