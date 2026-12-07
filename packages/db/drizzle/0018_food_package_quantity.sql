ALTER TABLE "foods" ADD COLUMN "package_quantity" numeric;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_package_quantity_check" CHECK ("foods"."package_quantity" is null or
    ("foods"."serving_unit" in ('g', 'ml') and "foods"."package_quantity" > 0 and "foods"."package_quantity" <= 10000));