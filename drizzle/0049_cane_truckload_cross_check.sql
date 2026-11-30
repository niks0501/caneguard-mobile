CREATE TABLE `cane_reference_cache` (
	`id` text PRIMARY KEY DEFAULT 'current' NOT NULL,
	`version` integer NOT NULL,
	`yield_t_per_ha` real NOT NULL,
	`truckload_t` real NOT NULL,
	`fetched_at` text NOT NULL,
	CONSTRAINT "cane_reference_cache_row_check" CHECK("cane_reference_cache"."id" = 'current'),
	CONSTRAINT "cane_reference_cache_values_check" CHECK("cane_reference_cache"."version" >= 0 and "cane_reference_cache"."yield_t_per_ha" > 0 and "cane_reference_cache"."truckload_t" > 0)
);
--> statement-breakpoint
ALTER TABLE `field_surveys` ADD `farmer_reported_truckloads` integer;--> statement-breakpoint
ALTER TABLE `field_surveys` ADD `cane_reference_version` integer;