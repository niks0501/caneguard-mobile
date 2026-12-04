CREATE TABLE `farmer_inquiry_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_identity` text NOT NULL,
	`inquiry_id` text NOT NULL,
	`scan_record_id` text NOT NULL,
	`sync_status` text DEFAULT 'pending' NOT NULL,
	`sync_attempt_count` integer DEFAULT 0 NOT NULL,
	`last_sync_error_code` text,
	`last_sync_attempt_at` text,
	`last_synced_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`inquiry_id`) REFERENCES `farmer_inquiries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scan_record_id`) REFERENCES `scan_records`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "farmer_inquiry_photos_sync_status_check" CHECK("farmer_inquiry_photos"."sync_status" in ('local_only', 'pending', 'syncing', 'synced', 'failed')),
	CONSTRAINT "farmer_inquiry_photos_sync_attempt_count_check" CHECK("farmer_inquiry_photos"."sync_attempt_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `farmer_inquiry_photos_inquiry_scan_idx` ON `farmer_inquiry_photos` (`inquiry_id`,`scan_record_id`);--> statement-breakpoint
CREATE INDEX `farmer_inquiry_photos_owner_status_idx` ON `farmer_inquiry_photos` (`owner_identity`,`sync_status`,`created_at`);