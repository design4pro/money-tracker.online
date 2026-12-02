CREATE TABLE `payee_aliases` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`payee_id` text NOT NULL,
	`alias` text NOT NULL,
	FOREIGN KEY (`payee_id`) REFERENCES `payees`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payee_aliases_user_alias_idx` ON `payee_aliases` (`user_id`,`alias`);--> statement-breakpoint
CREATE INDEX `payee_aliases_payee_idx` ON `payee_aliases` (`payee_id`);--> statement-breakpoint
CREATE TABLE `payees` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payees_user_name_idx` ON `payees` (`user_id`,`name`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `payee_id` text REFERENCES payees(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `transactions_payee_idx` ON `transactions` (`payee_id`);