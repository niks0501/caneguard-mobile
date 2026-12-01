DROP INDEX `field_validation_assignments_owner_report_uuid_unique`;--> statement-breakpoint
ALTER TABLE `field_validation_assignments` ADD `round_number` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `field_validation_assignments` ADD `purpose` text DEFAULT 'initial_validation' NOT NULL;--> statement-breakpoint
ALTER TABLE `field_validation_assignments` ADD `advisory_context_json` text;--> statement-breakpoint
ALTER TABLE `field_validation_assignments` ADD `prior_rounds_json` text;--> statement-breakpoint
CREATE INDEX `field_validation_assignments_owner_report_uuid_idx` ON `field_validation_assignments` (`owner_identity`,`report_uuid`);--> statement-breakpoint
UPDATE `sync_checkpoints` SET `version` = NULL WHERE `feed` = 'assignments';
