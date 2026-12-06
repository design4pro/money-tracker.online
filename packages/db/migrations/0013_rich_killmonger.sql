ALTER TABLE `user` ADD `demo_expires_at` integer;--> statement-breakpoint
CREATE INDEX `user_demo_expires_idx` ON `user` (`demo_expires_at`);