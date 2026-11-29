ALTER TABLE "exercises" ADD COLUMN "sync_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "custom_definition" jsonb;--> statement-breakpoint
CREATE INDEX "exercises_owner_sync_idx" ON "exercises" USING btree ("owner_id","sync_seq");