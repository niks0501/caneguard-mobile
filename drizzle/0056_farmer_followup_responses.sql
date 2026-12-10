CREATE TABLE `farmer_followup_responses` (
	`owner_identity` text NOT NULL,
	`inquiry_id` text NOT NULL,
	`round_id` text NOT NULL,
	`round_json` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`photo_uri` text,
	`client_uuid` text NOT NULL,
	`send_state` text DEFAULT 'draft' NOT NULL,
	`attempted_at` text,
	`error_code` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_identity`, `inquiry_id`, `round_id`)
);
--> statement-breakpoint
CREATE INDEX `farmer_followup_response_owner_state_idx` ON `farmer_followup_responses` (`owner_identity`,`send_state`);