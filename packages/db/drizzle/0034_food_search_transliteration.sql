-- pg_trgm uses database character classification. Keep Cyrillic fuzzy search
-- usable even when the database was initialized with the C locale.
CREATE FUNCTION catalog_search_trigrams(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT translate(
    replace(replace(replace(replace(replace(replace(replace(replace(value,
      'ё', 'e'), 'ж', 'zh'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'), 'щ', 'shch'), 'ю', 'yu'), 'я', 'ya'),
    'абвгдезийклмнопрстуфхыэәғқңөұүһіьъ', 'abvgdeziiklmnoprstufhyeagqnouuhi')
$$;
--> statement-breakpoint
CREATE INDEX "foods_search_name_translit_idx" ON "foods" USING gin (catalog_search_trigrams(replace(lower(("name" || ' ' || coalesce("name_ru", '') || ' ' || coalesce("name_en", '') || ' ' || "aliases") collate "und-x-icu"), 'ё', 'е')) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_search_brand_translit_idx" ON "foods" USING gin (catalog_search_trigrams(replace(lower(coalesce("brand", '') collate "und-x-icu"), 'ё', 'е')) gin_trgm_ops);
