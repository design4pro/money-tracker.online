CREATE TABLE `budget_assignments` (
	`line_id` text NOT NULL,
	`month` text NOT NULL,
	`amount` text NOT NULL,
	PRIMARY KEY(`line_id`, `month`),
	FOREIGN KEY (`line_id`) REFERENCES `budget_lines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `budget_line_categories` (
	`user_id` text NOT NULL,
	`line_id` text NOT NULL,
	`category_id` text NOT NULL,
	PRIMARY KEY(`line_id`, `category_id`),
	FOREIGN KEY (`line_id`) REFERENCES `budget_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_line_categories_user_category_idx` ON `budget_line_categories` (`user_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `budget_lines` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `budget_lines_user_idx` ON `budget_lines` (`user_id`);