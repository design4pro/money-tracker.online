CREATE TABLE `refund_links` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`user_id` text NOT NULL,
	`original_id` text NOT NULL,
	`refund_id` text NOT NULL,
	`amount` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`original_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`refund_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refund_links_pair_idx` ON `refund_links` (`refund_id`,`original_id`);--> statement-breakpoint
CREATE INDEX `refund_links_user_idx` ON `refund_links` (`user_id`);--> statement-breakpoint
CREATE INDEX `refund_links_original_idx` ON `refund_links` (`original_id`);