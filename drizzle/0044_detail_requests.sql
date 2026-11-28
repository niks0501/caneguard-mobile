CREATE TABLE `field_report_detail_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_identity` text NOT NULL,
	`report_client_id` text NOT NULL,
	`report_remote_id` text NOT NULL,
	`reference_code` text,
	`barangay` text,
	`fields_json` text NOT NULL,
	`message` text,
	`status` text NOT NULL,
	`requested_at` text NOT NULL,
	`answered_at` text,
	`cached_at` text NOT NULL,
	CONSTRAINT "field_report_detail_requests_status_check" CHECK("field_report_detail_requests"."status" in ('open', 'answered', 'withdrawn', 'closed_with_case'))
);
--> statement-breakpoint
CREATE INDEX `field_report_detail_requests_owner_status_idx` ON `field_report_detail_requests` (`owner_identity`,`status`,`requested_at`);--> statement-breakpoint
CREATE INDEX `field_report_detail_requests_owner_report_idx` ON `field_report_detail_requests` (`owner_identity`,`report_remote_id`);--> statement-breakpoint
CREATE TABLE `field_report_detail_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_identity` text NOT NULL,
	`request_uuid` text NOT NULL,
	`report_remote_id` text NOT NULL,
	`answers_json` text NOT NULL,
	`sync_status` text DEFAULT 'pending' NOT NULL,
	`sync_attempt_count` integer DEFAULT 0 NOT NULL,
	`last_sync_error_code` text,
	`last_sync_attempt_at` text,
	`last_synced_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "field_report_detail_responses_sync_status_check" CHECK("field_report_detail_responses"."sync_status" in ('local_only', 'pending', 'syncing', 'synced', 'failed')),
	CONSTRAINT "field_report_detail_responses_sync_attempt_count_check" CHECK("field_report_detail_responses"."sync_attempt_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `field_report_detail_responses_owner_request_unique` ON `field_report_detail_responses` (`owner_identity`,`request_uuid`);--> statement-breakpoint
CREATE INDEX `field_report_detail_responses_owner_status_idx` ON `field_report_detail_responses` (`owner_identity`,`sync_status`,`created_at`);