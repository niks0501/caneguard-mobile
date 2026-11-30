UPDATE `field_reports`
SET `farmer_link_reason_code` = 'legacy_unrecorded'
WHERE `sync_status` = 'synced'
  AND `farmer_user_uuid` IS NOT NULL
  AND `farmer_link_status` IS NULL
  AND `farmer_link_rejected_at` IS NULL;
