DROP INDEX "foods_search_name_trgm_idx";--> statement-breakpoint
DROP INDEX "foods_search_brand_trgm_idx";--> statement-breakpoint
DROP INDEX "foods_browse_idx";--> statement-breakpoint
DROP INDEX "foods_search_name_prefix_idx";--> statement-breakpoint
DROP INDEX "foods_search_brand_prefix_idx";--> statement-breakpoint
CREATE INDEX "foods_search_name_trgm_idx" ON "foods" USING gin (replace(lower(("name" || ' ' || coalesce("name_ru", '') || ' ' || coalesce("name_en", '') || ' ' || "aliases") collate "und-x-icu"), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_search_brand_trgm_idx" ON "foods" USING gin (replace(lower(coalesce("brand", '') collate "und-x-icu"), 'ё', 'е') gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_browse_idx" ON "foods" USING btree ((case when "source" = 'user' then 1 else 0 end * 10000 -
      (case when "verified" then 1000 else 0 end) - "quality"),replace(lower("name" collate "und-x-icu"), 'ё', 'е'),"id");--> statement-breakpoint
CREATE INDEX "foods_search_name_prefix_idx" ON "foods" USING btree (left(replace(lower(("name" || ' ' || coalesce("name_ru", '') || ' ' || coalesce("name_en", '') || ' ' || "aliases") collate "und-x-icu"), 'ё', 'е'), 2) text_pattern_ops);--> statement-breakpoint
CREATE INDEX "foods_search_brand_prefix_idx" ON "foods" USING btree (left(replace(lower(coalesce("brand", '') collate "und-x-icu"), 'ё', 'е'), 2) text_pattern_ops);
