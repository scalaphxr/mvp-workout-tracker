CREATE TABLE `custom_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	`definition` text NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER `outbox_custom_exercises_insert` AFTER INSERT ON `custom_exercises`
WHEN NOT EXISTS (SELECT 1 FROM `sync_state` WHERE `key` = 'applying')
BEGIN
  INSERT OR IGNORE INTO `outbox` (`table_name`, `row_id`) VALUES ('custom_exercises', NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `outbox_custom_exercises_update` AFTER UPDATE ON `custom_exercises`
WHEN NOT EXISTS (SELECT 1 FROM `sync_state` WHERE `key` = 'applying')
BEGIN
  INSERT OR IGNORE INTO `outbox` (`table_name`, `row_id`) VALUES ('custom_exercises', NEW.`id`);
END;
