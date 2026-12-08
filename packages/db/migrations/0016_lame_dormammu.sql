CREATE TABLE `demo_start_count` (
	`day` text NOT NULL,
	`address_hash` text NOT NULL,
	`starts` integer NOT NULL,
	PRIMARY KEY(`day`, `address_hash`)
);
