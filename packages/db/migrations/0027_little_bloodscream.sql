ALTER TABLE `transactions` ADD `original_amount` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `original_currency_code` text REFERENCES currencies(code) CONSTRAINT "transactions_original_pair_check" CHECK(("original_amount" IS NULL) = ("original_currency_code" IS NULL));
