CREATE TABLE `transfer_suggestion_dismissals` (
	`user_id` text NOT NULL,
	`expense_id` text NOT NULL,
	`income_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `expense_id`, `income_id`),
	FOREIGN KEY (`expense_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`income_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `transfer_suggestion_dismissals_expense_idx` ON `transfer_suggestion_dismissals` (`expense_id`);--> statement-breakpoint
CREATE INDEX `transfer_suggestion_dismissals_income_idx` ON `transfer_suggestion_dismissals` (`income_id`);