CREATE TABLE `user_currencies` (
	`user_id` text NOT NULL,
	`currency_code` text NOT NULL,
	PRIMARY KEY(`user_id`, `currency_code`),
	FOREIGN KEY (`currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action
);
