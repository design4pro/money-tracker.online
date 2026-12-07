-- Clears the occurrence mark of every transaction, trashed ones included, whose recurring payment does not exist.
UPDATE `transactions`
SET `recurring_id` = NULL, `occurrence_date` = NULL
WHERE `recurring_id` IS NOT NULL
	AND NOT EXISTS (SELECT 1 FROM `recurring_payments` WHERE `recurring_payments`.`id` = `transactions`.`recurring_id`);
