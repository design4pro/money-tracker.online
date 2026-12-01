CREATE TABLE `accounts` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT 'general' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`currency_code` text NOT NULL,
	`initial_balance` text DEFAULT '0' NOT NULL,
	`ref_initial_balance` text DEFAULT '0' NOT NULL,
	`current_balance` text DEFAULT '0' NOT NULL,
	`ref_current_balance` text DEFAULT '0' NOT NULL,
	`credit_limit` text DEFAULT '0' NOT NULL,
	`ref_credit_limit` text DEFAULT '0' NOT NULL,
	`exclude_from_stats` integer DEFAULT false NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "accounts_version_nonnegative" CHECK("accounts"."version" >= 0)
);
--> statement-breakpoint
CREATE INDEX `accounts_user_idx` ON `accounts` (`user_id`);--> statement-breakpoint
CREATE TABLE `balances` (
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`amount` text NOT NULL,
	PRIMARY KEY(`account_id`, `date`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text,
	`key` text,
	`type` text DEFAULT 'custom' NOT NULL,
	`parent_id` text,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `categories_user_idx` ON `categories` (`user_id`);--> statement-breakpoint
CREATE TABLE `currencies` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`decimals` integer DEFAULT 2 NOT NULL,
	`is_crypto` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`base_code` text NOT NULL,
	`quote_code` text NOT NULL,
	`date` text NOT NULL,
	`rate` text NOT NULL,
	`provider` text DEFAULT 'unknown' NOT NULL,
	PRIMARY KEY(`base_code`, `quote_code`, `date`),
	FOREIGN KEY (`base_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`quote_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `exchange_rates_date_idx` ON `exchange_rates` (`date`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`category_id` text,
	`currency_code` text NOT NULL,
	`amount` text NOT NULL,
	`ref_amount` text NOT NULL,
	`type` text NOT NULL,
	`payment_type` text DEFAULT 'creditCard' NOT NULL,
	`transfer_nature` text DEFAULT 'not_transfer' NOT NULL,
	`transfer_id` text,
	`time` integer NOT NULL,
	`note` text,
	`is_planned` integer DEFAULT false NOT NULL,
	`exclude_from_stats` integer DEFAULT false NOT NULL,
	`deleted_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `transactions_user_time_idx` ON `transactions` (`user_id`,`time`);--> statement-breakpoint
CREATE INDEX `transactions_account_time_idx` ON `transactions` (`account_id`,`time`);--> statement-breakpoint
CREATE INDEX `transactions_transfer_idx` ON `transactions` (`transfer_id`);--> statement-breakpoint
CREATE INDEX `transactions_category_idx` ON `transactions` (`category_id`);--> statement-breakpoint
CREATE TABLE `user_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`base_currency_code` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`base_currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action
);
