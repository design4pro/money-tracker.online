CREATE TABLE `category_tags` (
	`category_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`category_id`, `tag_id`),
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `category_tags_tag_idx` ON `category_tags` (`tag_id`);