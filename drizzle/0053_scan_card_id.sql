ALTER TABLE `scan_records` ADD `scan_card_id` text;--> statement-breakpoint
CREATE INDEX `scan_records_owner_card_id_idx` ON `scan_records` (`owner_identity`,`scan_card_id`);