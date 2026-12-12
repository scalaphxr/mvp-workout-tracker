CREATE TRIGGER `outbox_session_position_outcomes_insert` AFTER INSERT ON `session_position_outcomes`
WHEN NOT EXISTS (SELECT 1 FROM `sync_state` WHERE `key` = 'applying')
BEGIN
  INSERT OR IGNORE INTO `outbox` (`table_name`, `row_id`) VALUES ('session_position_outcomes', NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `outbox_session_position_outcomes_update` AFTER UPDATE ON `session_position_outcomes`
WHEN NOT EXISTS (SELECT 1 FROM `sync_state` WHERE `key` = 'applying')
BEGIN
  INSERT OR IGNORE INTO `outbox` (`table_name`, `row_id`) VALUES ('session_position_outcomes', NEW.`id`);
END;
