CREATE TABLE "food_import_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"consumed" integer NOT NULL,
	"report" jsonb NOT NULL,
	"finished" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "foods" DROP CONSTRAINT "foods_amounts_check";--> statement-breakpoint
ALTER TABLE "foods" DROP CONSTRAINT "foods_source_check";--> statement-breakpoint
DROP INDEX "foods_barcode_idx";--> statement-breakpoint
DROP INDEX "foods_name_brand_trgm_idx";--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "kcal" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "protein" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "fat" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "carbs" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "provider_revision" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "quality" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "import_digest" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "name_ru" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "name_en" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "aliases" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "foods" SET "source_key" = 'off:' || "barcode"
WHERE "source" = 'off' AND "barcode" IS NOT NULL AND "source_key" IS NULL;--> statement-breakpoint
UPDATE "foods" SET "provider_id" = split_part("source_key", ':', 2)
WHERE "source" IN ('off', 'usda') AND "source_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "foods_provider_barcode_idx" ON "foods" USING btree ("source","barcode") WHERE "foods"."source" <> 'user' and "foods"."barcode" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "foods_owner_barcode_idx" ON "foods" USING btree ("owner_id","barcode") WHERE "foods"."source" = 'user' and "foods"."barcode" is not null;--> statement-breakpoint
CREATE INDEX "foods_lookup_barcode_idx" ON "foods" USING btree ("barcode");--> statement-breakpoint
CREATE INDEX "foods_search_name_trgm_idx" ON "foods" USING gin (replace(lower("name" || ' ' || coalesce("name_ru", '') || ' ' || coalesce("name_en", '') || ' ' || "aliases"), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_search_brand_trgm_idx" ON "foods" USING gin (replace(lower(coalesce("brand", '')), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_amounts_check" CHECK ("foods"."kcal" >= 0 and "foods"."protein" >= 0 and "foods"."fat" >= 0 and "foods"."carbs" >= 0
    and coalesce("foods"."kcal", 0) <= case "foods"."serving_unit" when 'g' then 900 when 'ml' then 1350 else 10000 end
    and coalesce("foods"."protein", 0) + coalesce("foods"."fat", 0) + coalesce("foods"."carbs", 0) <=
      case "foods"."serving_unit" when 'g' then 105 when 'ml' then 150 else 2000 end);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_source_check" CHECK ("foods"."source" in ('usda', 'off', 'user') and "foods"."serving_unit" in ('g', 'ml', 'portion'));
