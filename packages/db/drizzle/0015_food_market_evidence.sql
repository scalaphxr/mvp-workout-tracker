CREATE TABLE "food_market_evidence" (
	"barcode" text NOT NULL,
	"country" text NOT NULL,
	"source" text NOT NULL,
	"snapshot" text NOT NULL,
	CONSTRAINT "food_market_evidence_barcode_country_source_snapshot_pk" PRIMARY KEY("barcode","country","source","snapshot")
);
--> statement-breakpoint
CREATE INDEX "food_market_evidence_country_idx" ON "food_market_evidence" USING btree ("country");