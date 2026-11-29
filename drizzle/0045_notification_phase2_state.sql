CREATE TABLE `notification_state_outbox` (
	`owner_identity` text NOT NULL,
	`notification_id` text NOT NULL,
	`is_read` integer,
	`archived` integer,
	`queued_at` text NOT NULL,
	`wait_reason` text,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_attempt_at` text,
	PRIMARY KEY(`owner_identity`, `notification_id`),
	CONSTRAINT "notification_state_outbox_wait_reason_check" CHECK("notification_state_outbox"."wait_reason" is null or "notification_state_outbox"."wait_reason" in ('no_connection', 'sign_in_needed', 'office_not_ready')),
	CONSTRAINT "notification_state_outbox_attempt_check" CHECK("notification_state_outbox"."attempt_count" >= 0),
	CONSTRAINT "notification_state_outbox_change_check" CHECK("notification_state_outbox"."is_read" is not null or "notification_state_outbox"."archived" is not null)
);
--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `category` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `priority` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `title_key` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `params_json` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `actions_json` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `group_key` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `archived_at` text;--> statement-breakpoint
ALTER TABLE `notifications_cache` ADD `has_archive_field` integer;