CREATE TABLE `recurring_candidate_resolutions` (
	`user_id` text NOT NULL,
	`signature` text NOT NULL,
	`resolution` text NOT NULL,
	`resolved_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `signature`)
);
