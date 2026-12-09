CREATE TABLE `tracker_categories` (
	`tracker_id` text NOT NULL,
	`category_id` text NOT NULL,
	PRIMARY KEY(`tracker_id`, `category_id`),
	FOREIGN KEY (`tracker_id`) REFERENCES `trackers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tracker_categories_category_idx` ON `tracker_categories` (`category_id`);--> statement-breakpoint
CREATE TABLE `tracker_transactions` (
	`tracker_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`excluded` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`tracker_id`, `transaction_id`),
	FOREIGN KEY (`tracker_id`) REFERENCES `trackers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tracker_transactions_transaction_idx` ON `tracker_transactions` (`transaction_id`);--> statement-breakpoint
CREATE TABLE `trackers` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`auto_add` integer DEFAULT false NOT NULL,
	`start_date` text,
	`end_date` text,
	`limit_amount` text,
	`limit_currency_code` text,
	`archived_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`limit_currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trackers_user_idx` ON `trackers` (`user_id`);