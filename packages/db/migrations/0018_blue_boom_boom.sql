CREATE TABLE `budget_line_groups` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `budget_line_groups_user_idx` ON `budget_line_groups` (`user_id`);--> statement-breakpoint
CREATE TABLE `budget_line_notes` (
	`line_id` text NOT NULL,
	`month` text NOT NULL,
	`note` text NOT NULL,
	PRIMARY KEY(`line_id`, `month`),
	FOREIGN KEY (`line_id`) REFERENCES `budget_lines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `budget_month_notes` (
	`user_id` text NOT NULL,
	`month` text NOT NULL,
	`note` text NOT NULL,
	PRIMARY KEY(`user_id`, `month`)
);
--> statement-breakpoint
ALTER TABLE `budget_lines` ADD `group_id` text REFERENCES budget_line_groups(id) ON DELETE set null;