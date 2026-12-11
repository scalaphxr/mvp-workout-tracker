CREATE TABLE `session_position_outcomes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	`session_id` text NOT NULL,
	`program_item_id` text NOT NULL,
	`outcome` text NOT NULL,
	`replacement_exercise_id` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "session_position_outcomes_kind_check" CHECK("session_position_outcomes"."outcome" in ('performed', 'removed', 'skipped', 'unknown', 'replaced')
      and ("session_position_outcomes"."outcome" = 'replaced') = ("session_position_outcomes"."replacement_exercise_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_position_outcomes_position_idx` ON `session_position_outcomes` (`session_id`,`program_item_id`);