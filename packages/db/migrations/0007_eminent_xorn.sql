CREATE TABLE `recurring_payments` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`account_id` text NOT NULL,
	`category_id` text,
	`type` text NOT NULL,
	`amount` text NOT NULL,
	`note` text,
	`unit` text NOT NULL,
	`interval` integer DEFAULT 1 NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`next_date` text,
	`auto_record` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `recurring_user_idx` ON `recurring_payments` (`user_id`);--> statement-breakpoint
CREATE INDEX `recurring_due_idx` ON `recurring_payments` (`status`,`auto_record`,`next_date`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `recurring_id` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `occurrence_date` text;--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_occurrence_idx` ON `transactions` (`recurring_id`,`occurrence_date`);