CREATE TABLE `transaction_automations` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`position` integer NOT NULL,
	`conditions` text NOT NULL,
	`actions` text NOT NULL,
	`match_count` integer DEFAULT 0 NOT NULL,
	`last_matched_at` integer,
	`paused_reason` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	CONSTRAINT "transaction_automations_position_check" CHECK("transaction_automations"."position" >= 0),
	CONSTRAINT "transaction_automations_match_count_check" CHECK("transaction_automations"."match_count" >= 0)
);
--> statement-breakpoint
CREATE INDEX `transaction_automations_user_position_idx` ON `transaction_automations` (`user_id`,`position`);