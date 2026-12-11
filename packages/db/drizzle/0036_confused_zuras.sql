CREATE TABLE "session_position_outcomes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"owner_id" uuid NOT NULL,
	"sync_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"session_id" uuid NOT NULL,
	"program_item_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"replacement_exercise_id" uuid,
	CONSTRAINT "session_position_outcomes_kind_check" CHECK ("session_position_outcomes"."outcome" in ('performed', 'removed', 'skipped', 'unknown', 'replaced')
      and ("session_position_outcomes"."outcome" = 'replaced') = ("session_position_outcomes"."replacement_exercise_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "session_position_outcomes" ADD CONSTRAINT "session_position_outcomes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_position_outcomes" ADD CONSTRAINT "session_position_outcomes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "session_position_outcomes_position_idx" ON "session_position_outcomes" USING btree ("session_id","program_item_id");--> statement-breakpoint
CREATE INDEX "session_position_outcomes_sync_idx" ON "session_position_outcomes" USING btree ("owner_id","sync_seq");